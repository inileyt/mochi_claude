/*
 * Mochi — Deep Scan "whole-site scan" (crawl). Opens the pages of ONE site, one
 * after another, Deep-scans each and combines them into a single rebuild zip.
 *
 * It never clicks, submits or presses anything: it only *follows links* — it
 * visits same-origin page URLs it found on the start page and in the site's own
 * sitemap.xml, exactly as if you opened each from your bookmarks. Honouring
 * Mochi's promise ("it never acts for you"), risky URLs (login, logout, cart,
 * checkout, delete, account, admin, file downloads…) are left out, robots.txt
 * is respected, and there is a page cap. You see the full list and confirm it
 * before anything runs, and a Stop button is always there.
 *
 * Across page loads the content script is destroyed, so the plan (the queue of
 * pages still to visit) lives in chrome.storage.local and is picked up again on
 * each new page. Each scanned page is stored by the background worker
 * (Mochi.deepScan.project), and at the end they're combined (src/deep-scan/combine.js).
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;
  if (!D) return;

  const KEY = 'mochi.deepCrawl';
  const DEFAULT_CAP = 12;   // how many pages we offer to scan by default
  const HARD_CAP = 25;      // never more than this, whatever the sitemap says
  const STALE_MS = 30 * 60 * 1000; // a plan older than this is abandoned (interrupted crawl)

  // URL paths we never auto-open: actions, auth, destructive, account areas.
  const SKIP_RE = /(^|[/_-])(log[-_]?in|log[-_]?out|sign[-_]?in|sign[-_]?out|sign[-_]?up|register|account|profile|settings|admin|dashboard|cart|bag|basket|checkout|payment|billing|invoice|order|subscribe|unsubscribe|delete|remove|logout|auth|oauth|sso|wp-admin|wp-login)([/_-]|$)/i;
  // Things that aren't pages (files to download, feeds).
  const FILE_RE = /\.(zip|pdf|png|jpe?g|gif|svg|webp|avif|mp4|webm|mov|mp3|wav|dmg|exe|pkg|csv|xlsx?|docx?|pptx?|rss|atom|xml|json|txt|ics|woff2?|ttf|eot)(\?|#|$)/i;

  /** A same-origin page URL, normalised (no hash, no trailing slash), or null if it isn't one. */
  function normalize(href, origin) {
    try {
      const u = new URL(href, location.href);
      if (u.origin !== origin) return null;             // same site only
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null; // no mailto:/tel:/javascript:
      const path = u.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
      return u.origin + path + u.search;
    } catch (_) { return null; }
  }
  /** Is this URL one we must not auto-open (an action, a file, a query that acts)? */
  function looksRisky(url) {
    try {
      const u = new URL(url);
      if (SKIP_RE.test(u.pathname)) return true;
      if (FILE_RE.test(u.pathname)) return true;
      // Query strings that look like actions, not page addresses.
      if (/\b(action|do|cmd|add[-_]?to[-_]?cart|logout|login|delete|remove)\b/i.test(u.search)) return true;
      return false;
    } catch (_) { return true; }
  }

  /** Same-origin page links found in a document (pure; used by the test harness). */
  function discoverLinks(doc, origin) {
    const set = new Set();
    for (const a of doc.querySelectorAll('a[href]')) {
      const n = normalize(a.getAttribute('href'), origin);
      if (n && !looksRisky(n)) set.add(n);
    }
    return [...set];
  }

  // ——— robots.txt (a small, forgiving parser for the "*" group) ———
  function parseRobots(text) {
    const groups = [];
    let cur = null, lastWasAgent = false;
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.replace(/#.*/, '').trim();
      if (!line) continue;
      const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
      if (!m) continue;
      const field = m[1].toLowerCase(), val = m[2].trim();
      if (field === 'user-agent') {
        if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
        cur.agents.push(val.toLowerCase()); lastWasAgent = true;
      } else if (cur && (field === 'disallow' || field === 'allow')) {
        cur.rules.push({ allow: field === 'allow', path: val }); lastWasAgent = false;
      } else { lastWasAgent = false; }
    }
    return groups.filter(g => g.agents.includes('*')).flatMap(g => g.rules);
  }
  /** Does the "*" group block this path? (longest match wins; Allow beats Disallow on a tie.) */
  function robotsBlocks(rules, pathname) {
    let decision = null, best = -1;
    for (const r of rules || []) {
      if (!r.path) continue;             // "Disallow:" with no path = allow everything → no block
      const prefix = r.path.replace(/\*+$/, '');
      if (prefix === '/' || pathname.startsWith(prefix)) {
        if (r.path.length > best || (r.path.length === best && r.allow)) { best = r.path.length; decision = r.allow; }
      }
    }
    return decision === false;
  }

  async function fetchText(url) {
    try { const res = await fetch(url, { credentials: 'omit', redirect: 'follow' }); if (!res.ok) return null; return await res.text(); }
    catch (_) { return null; }
  }
  /** Page URLs listed in the site's own sitemap (one level of sitemap-index expansion). */
  async function fetchSitemap(origin) {
    const out = [];
    for (const name of ['/sitemap.xml', '/sitemap_index.xml', '/sitemap-index.xml']) {
      const text = await fetchText(origin + name);
      if (!text) continue;
      const locs = [...text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, '&'));
      for (const loc of locs.slice(0, 50)) {
        if (/\.xml(\?|#|$)/i.test(loc)) { // a nested sitemap → expand once
          const sub = await fetchText(loc);
          if (sub) for (const l of [...sub.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, '&')).slice(0, 80)) out.push(l);
        } else out.push(loc);
      }
      if (out.length) break;
    }
    return out;
  }

  /**
   * Work out which pages to offer. Current page first, then homepage links, then
   * sitemap — all same-origin, de-risked, robots-respecting, capped.
   */
  async function plan({ cap = DEFAULT_CAP } = {}) {
    const origin = location.origin;
    const rules = await fetchRobots(origin);
    const here = normalize(location.href, origin);
    const fromLinks = discoverLinks(document, origin);
    const fromSitemap = (await fetchSitemap(origin)).map(u => normalize(u, origin)).filter(Boolean).filter(u => !looksRisky(u));
    const ordered = [];
    const seen = new Set();
    const add = u => { if (u && !seen.has(u)) { seen.add(u); ordered.push(u); } };
    add(here);                 // the page you're on is always first
    fromLinks.forEach(add);    // what this page links to
    fromSitemap.forEach(add);  // everything the sitemap knows about
    const allowed = ordered.filter(u => { try { return !robotsBlocks(rules, new URL(u).pathname); } catch (_) { return false; } });
    return { origin, here, urls: allowed.slice(0, Math.min(cap, HARD_CAP)), found: allowed.length };
  }
  async function fetchRobots(origin) { return parseRobots(await fetchText(origin + '/robots.txt')); }

  // ——— the plan, kept across page loads ———
  const getState = async () => { try { return await Mochi.store.get(KEY, null); } catch (_) { return null; } };
  const setState = async s => { try { await Mochi.store.set(KEY, s); } catch (_) { /* best effort */ } };
  const clearState = async () => { try { await Mochi.store.set(KEY, null); } catch (_) { /* best effort */ } };

  // ——— the feature: menu entry, the intro/consent flow, and the resume-on-load driver ———
  Mochi.features = Mochi.features || [];
  Mochi.features.push({
    id: 'deep-crawl',
    init(ctx) {
      const { companion, engine, panel } = ctx;
      const { h } = Mochi.ui;
      const t = Mochi.t;

      Mochi.menu?.addItem?.({ section: 'mochi', id: 'crawl-site', icon: '🗺', label: 'menu.crawlSite', run: () => Mochi.deepCrawl.open() });

      function progressPanel(title) {
        const bar = h('i', { class: 'deep-bar-fill' });
        const step = h('p', { class: 'deep-step', 'aria-live': 'polite', text: t('crawl.starting') });
        const pct = h('span', { class: 'deep-pct', text: '0 %' });
        panel.open(t('crawl.title'), title,
          h('div', { class: 'deep' }, step, h('div', { class: 'deep-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, bar), pct, h('p', { class: 'note', text: t('crawl.safety') })),
          h('div', { class: 'row' }, h('button', { class: 'px-btn', type: 'button', 'data-act': 'crawl-stop', onclick: () => stop() }, t('crawl.stop'))));
        panel.view = 'crawl-progress';
        return { bar, step, pct };
      }

      // Scan the page we're on, store it, then move to the next — or finish.
      async function scanCurrent(state) {
        const i = state.done.length + 1;
        const ui = progressPanel(t('crawl.progress', { i, n: state.total }));
        companion.play?.('sniff');
        try {
          const scan = await D.run({ ownSite: state.ownSite, onProgress: ({ step, fraction }) => {
            if (step) ui.step.textContent = t(step);
            const p = Math.round((fraction || 0) * 100);
            ui.bar.style.width = `${p}%`; ui.pct.textContent = `${p} %`;
          } });
          if (scan) { try { await D.project.add(scan); } catch (_) { /* keep going even if one page won't store */ } }
        } catch (err) {
          if (err?.cancelled) { /* the whole crawl was stopped */ return; }
          // One page failing shouldn't sink the whole site: note it and carry on.
          state.failed = (state.failed || 0) + 1;
        }
        const fresh = await getState();
        if (!fresh || !fresh.active) return; // stopped meanwhile
        fresh.done.push(fresh.queue.shift());
        await setState(fresh);
        if (fresh.queue.length) nextPage(fresh);
        else finish(fresh);
      }

      function nextPage(state) {
        panel.open(t('crawl.title'), t('crawl.progress', { i: state.done.length + 1, n: state.total }),
          h('div', { class: 'deep' }, h('p', { text: t('crawl.next') }), h('p', { class: 'note', text: state.queue[0] })),
          h('div', { class: 'row' }, h('button', { class: 'px-btn', type: 'button', onclick: () => stop() }, t('crawl.stop'))));
        setTimeout(() => { location.href = state.queue[0]; }, 700); // a plain navigation — not a click
      }

      async function finish(state) {
        await clearState();
        let n = 0; try { n = await D.project.count(); } catch (_) { /* ignore */ }
        engine.saved?.();
        companion.say?.(t('crawl.done', { n }), 3200);
        if (!n) { panel.open(t('crawl.title'), t('crawl.doneTitle'), h('div', { class: 'deep' }, h('p', { text: t('crawl.none') })), h('div', { class: 'row' }, h('button', { class: 'px-btn', type: 'button', onclick: () => panel.close() }, t('deep.notNow')))); return; }
        panel.open(t('crawl.title'), t('crawl.doneTitle'),
          h('div', { class: 'deep' }, h('p', { text: t('crawl.done', { n }) }), h('p', { class: 'note', text: t('crawl.combineNote') })),
          h('div', { class: 'row' },
            h('button', { class: 'px-btn primary', type: 'button', 'data-act': 'crawl-download', onclick: () => D.combineDownload(ctx).catch(() => {}) }, `⤓ ${t('crawl.download', { n })}`),
            h('button', { class: 'px-btn', type: 'button', onclick: () => panel.close() }, t('deep.notNow'))));
        panel.view = 'crawl-done';
      }

      async function stop() {
        if (D.running) D.running.cancelled = true;
        await clearState();
        companion.clearFx?.();
        companion.say?.(t('crawl.stopped'), 2800);
        let n = 0; try { n = await D.project.count(); } catch (_) { /* ignore */ }
        if (n) finishStoppedPanel(n); else panel.close();
      }
      function finishStoppedPanel(n) {
        panel.open(t('crawl.title'), t('crawl.stoppedTitle'),
          h('div', { class: 'deep' }, h('p', { text: t('crawl.stopped') }), h('p', { class: 'note', text: t('crawl.keptNote', { n }) })),
          h('div', { class: 'row' },
            h('button', { class: 'px-btn primary', type: 'button', onclick: () => D.combineDownload(ctx).catch(() => {}) }, `⤓ ${t('crawl.download', { n })}`),
            h('button', { class: 'px-btn', type: 'button', onclick: () => panel.close() }, t('deep.notNow'))));
      }

      // The intro: explain, "this is my own site?", then find the pages and confirm the list.
      async function intro() {
        const own = h('input', { type: 'checkbox', id: 'crawl-own' });
        const body = h('div', { class: 'deep' },
          h('p', { text: t('crawl.what') }),
          h('p', { class: 'note', text: t('crawl.safety') }),
          h('p', { class: 'note', text: t('crawl.cap', { cap: DEFAULT_CAP }) }),
          h('label', { class: 'deep-own' }, own, h('span', { text: t('deep.ownSite') })),
          h('p', { class: 'note deep-responsible', text: t('deep.notClone') }));
        panel.open(t('crawl.title'), location.hostname || t('deep.thisPage'), body,
          h('div', { class: 'row' },
            h('button', { class: 'px-btn primary', type: 'button', 'data-act': 'crawl-find', onclick: () => findAndConfirm({ ownSite: own.checked }) }, t('crawl.find')),
            h('button', { class: 'px-btn', type: 'button', onclick: () => panel.close() }, t('deep.notNow'))));
        panel.view = 'crawl-intro';
      }

      async function findAndConfirm({ ownSite }) {
        panel.open(t('crawl.title'), location.hostname || '', h('div', { class: 'deep' }, h('p', { text: t('crawl.finding') })), null);
        let res;
        try { res = await plan({ cap: DEFAULT_CAP }); } catch (_) { res = { urls: [], found: 0 }; }
        if (!res.urls.length) {
          panel.open(t('crawl.title'), location.hostname || '', h('div', { class: 'deep' }, h('p', { text: t('crawl.none') })),
            h('div', { class: 'row' }, h('button', { class: 'px-btn', type: 'button', onclick: () => panel.close() }, t('deep.notNow'))));
          return;
        }
        // The list, each row a checkbox you can clear. All on by default.
        const rows = res.urls.map(u => {
          const cb = h('input', { type: 'checkbox', checked: 'checked' });
          cb.checked = true; cb.dataset.url = u;
          let label; try { label = new URL(u).pathname + new URL(u).search; } catch (_) { label = u; }
          return h('label', { class: 'crawl-row', style: { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '12px' } }, cb, h('span', { text: label || '/' }));
        });
        const more = res.found > res.urls.length ? h('p', { class: 'note', text: t('crawl.capped', { shown: res.urls.length, found: res.found }) }) : null;
        const list = h('div', { class: 'crawl-list', style: { maxHeight: '180px', overflow: 'auto', margin: '6px 0', display: 'flex', flexDirection: 'column', gap: '2px' } }, ...rows);
        panel.open(t('crawl.title'), location.hostname || '',
          h('div', { class: 'deep' }, h('p', { text: t('crawl.found', { n: res.urls.length }) }), list, more, h('p', { class: 'note', text: t('crawl.safety') })),
          h('div', { class: 'row' },
            h('button', { class: 'px-btn primary', type: 'button', 'data-act': 'crawl-start', onclick: () => {
              const picked = rows.map(r => r.querySelector('input')).filter(c => c.checked).map(c => c.dataset.url);
              if (picked.length) begin(picked, { ownSite });
            } }, t('crawl.start')),
            h('button', { class: 'px-btn', type: 'button', onclick: () => panel.close() }, t('deep.notNow'))));
        panel.view = 'crawl-confirm';
      }

      async function begin(urls, { ownSite }) {
        try { await D.project.clear(); } catch (_) { /* fresh start */ }
        const here = normalize(location.href, location.origin);
        // Make sure the page we're on is scanned first if it's in the set.
        const queue = [...urls];
        const hi = queue.indexOf(here);
        if (hi > 0) { queue.splice(hi, 1); queue.unshift(here); }
        const state = { active: true, origin: location.origin, ownSite: !!ownSite, queue, done: [], total: queue.length, startedAt: Date.now() };
        await setState(state);
        drive(state);
      }

      // Decide what to do on this page: scan it if it's the one we're waiting for, else go there.
      function drive(state) {
        if (Mochi.deepScan.running) return;
        if (companion.isTucked) companion.setTucked?.(false);
        const head = state.queue[0];
        const here = normalize(location.href, location.origin);
        if (head === here) scanCurrent(state);
        else nextPage(state);
      }

      // On every page load, pick the plan back up if one is running for this site.
      async function resume() {
        const state = await getState();
        if (!state || !state.active) return;
        if (state.origin !== location.origin) return;            // a different site — leave it be
        if (Date.now() - (state.startedAt || 0) > STALE_MS) { await clearState(); return; } // abandoned
        if (!state.queue || !state.queue.length) { await clearState(); return; }
        // Only act if we can Deep scan here (permission still granted).
        const s = await Mochi.cdp?.status?.().catch(() => ({ permission: false }));
        if (!s || !s.permission || s.api === false) { await clearState(); return; }
        drive(state);
      }

      Mochi.deepCrawl.open = async () => {
        if (Mochi.deepScan.running) return;
        const s = await Mochi.cdp.status().catch(() => ({ permission: false }));
        if (!s.permission) { D.showError?.('no-permission'); return; }
        if (s.api === false) { D.showError?.('restart-needed'); return; }
        intro();
      };
      Mochi.deepCrawl.begin = begin;
      Mochi.deepCrawl.stop = stop;

      // Resume shortly after Mochi has mounted on this page.
      setTimeout(() => { resume().catch(() => {}); }, 1500);

      // Test hooks (local test pages only).
      Mochi.debugHooks.crawlPlan = async () => plan({ cap: DEFAULT_CAP });
      Mochi.debugHooks.crawlState = async () => getState();
      Mochi.debugHooks.crawlClear = async () => { await clearState(); return true; };
    },
  });

  // Pure helpers exposed for tests and reuse.
  Mochi.deepCrawl = Object.assign(Mochi.deepCrawl || {}, { normalize, looksRisky, discoverLinks, parseRobots, robotsBlocks, plan });
})();

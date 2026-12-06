/*
 * Mochi — Deep Scan "Design Watch": after each scan, keep a small, redacted snapshot of the
 * page's design facts (colour roles, CSS variables, fonts, breakpoints, section names, component
 * names, dark-mode support and the accessibility counts) in the extension's own local storage,
 * keyed by URL. On the next scan of the same page, show what changed since last time.
 *
 * Facts only — no copy text, no images, no brand — and it never leaves this computer
 * (chrome.storage.local, not synced). "Forget" clears the history for the current page.
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;
  D.views = D.views || [];
  const KEY = 'mochi.deepHistory'; // { [url]: [snapshot, …] } oldest → newest
  const PER_URL = 12; // keep the last N snapshots per page, prune the rest

  const uniq = a => [...new Set(a)];
  const urlOf = scan => (scan && scan.url) || location.href.split('#')[0];

  /** A small, redacted snapshot of the design — facts only, no copy/brand/images. */
  function snapshot(scan) {
    const tk = scan.spec.tokens || {};
    const regions = (scan.spec.structure?.regions || []).filter(r => !['overlay', 'floating'].includes(r.kind));
    return {
      url: urlOf(scan),
      host: scan.host,
      path: location.pathname + location.search || '/',
      at: new Date().toISOString(),
      ownSite: !!scan.opts.ownSite,
      colors: uniq((tk.colors?.roles || []).map(c => c.hex)),
      vars: Object.keys(tk.customProperties || {}),
      fonts: uniq((tk.typography?.families || []).map(f => (f && f.family) || f).filter(Boolean)),
      typeSteps: (tk.typography?.scale || []).length,
      breakpoints: uniq((scan.spec.responsive?.widths || []).map(w => w.width)).sort((a, b) => a - b),
      sections: regions.map(r => r.name),
      components: uniq((scan.spec.components || []).map(c => c.name || c.type)),
      dark: !!scan.spec.themeVariants?.dark?.responds,
      a11y: scan.spec.a11y ? (scan.spec.a11y.issues || []).length : null,
    };
  }

  const setDiff = (a, b) => ({ added: b.filter(x => !a.includes(x)), removed: a.filter(x => !b.includes(x)) });

  /** What changed between an earlier snapshot and a newer one (facts only). */
  function diff(prev, curr) {
    const changes = [];
    const add = (cat, a = [], b = [], fmt = String) => { const d = setDiff(a, b); if (d.added.length || d.removed.length) changes.push({ cat, added: d.added.map(fmt), removed: d.removed.map(fmt) }); };
    add('colors', prev.colors, curr.colors);
    add('fonts', prev.fonts, curr.fonts);
    add('breakpoints', prev.breakpoints, curr.breakpoints, w => `${w}px`);
    add('sections', prev.sections, curr.sections);
    add('components', prev.components, curr.components);
    const out = { changes, dark: prev.dark !== curr.dark ? (curr.dark ? 'on' : 'off') : null, a11y: null };
    if (typeof prev.a11y === 'number' && typeof curr.a11y === 'number' && prev.a11y !== curr.a11y) out.a11y = { from: prev.a11y, to: curr.a11y };
    out.count = changes.reduce((n, c) => n + c.added.length + c.removed.length, 0) + (out.dark ? 1 : 0) + (out.a11y ? 1 : 0);
    return out;
  }

  async function all() { try { const h = await Mochi.store.get(KEY, {}); return h && typeof h === 'object' ? h : {}; } catch (_) { return {}; } }
  async function recall(url) { return (await all())[url] || []; }
  async function remember(snap) {
    try {
      await Mochi.store.update(KEY, h => {
        const map = h && typeof h === 'object' ? h : {};
        const list = Array.isArray(map[snap.url]) ? map[snap.url] : [];
        list.push(snap);
        map[snap.url] = list.slice(-PER_URL);
        return map;
      }, {});
    } catch (_) { /* no storage: Design Watch is a bonus */ }
  }
  async function forget(url) {
    try { await Mochi.store.update(KEY, h => { const map = h && typeof h === 'object' ? h : {}; delete map[url]; return map; }, {}); } catch (_) { /* ignore */ }
  }
  async function clearAll() { try { await Mochi.store.set(KEY, {}); } catch (_) { /* ignore */ } }

  /** Snapshot this scan and compare it with the most recent prior scan of the same page. Does NOT save. */
  async function review(scan) {
    const snap = snapshot(scan);
    const list = await recall(snap.url);
    const prev = list.length ? list[list.length - 1] : null;
    return { snap, prev, count: list.length, diff: prev ? diff(prev, snap) : null };
  }

  D.history = { snapshot, diff, recall, remember, forget, clearAll, review };

  // Design Watch section of the results panel (output.js sets scan.history before the views run).
  D.views.push((scan, h, t) => {
    const hist = scan.history;
    if (!hist) return null;
    const sec = (...kids) => h('section', { class: 'deep-sec', 'data-sec': 'watch' }, h('h4', { text: t('deep.h.watch') }), ...kids);
    if (!hist.prev) return sec(h('p', { class: 'note', text: t('deep.watch.first') }));
    const when = (() => { try { return new Date(hist.prev.at).toLocaleString(); } catch (_) { return hist.prev.at; } })();
    const d = hist.diff;
    const kids = [];
    if (!d.count) kids.push(h('p', { class: 'note', text: t('deep.watch.none', { when }) }));
    else {
      kids.push(h('p', { class: 'note', text: t('deep.watch.some', { n: d.count, when }) }));
      const lines = d.changes.map(c => `${t('deep.watch.cat.' + c.cat)}: ${[...c.added.map(x => `+${x}`), ...c.removed.map(x => `−${x}`)].join('  ')}`);
      if (d.dark) lines.push(t(d.dark === 'on' ? 'deep.watch.darkOn' : 'deep.watch.darkOff'));
      if (d.a11y) lines.push(`${t('deep.watch.cat.a11y')}: ${d.a11y.from} → ${d.a11y.to}`);
      kids.push(h('pre', { text: lines.join('\n') }));
    }
    kids.push(h('div', { class: 'row' }, h('button', {
      class: 'px-btn', type: 'button', 'data-act': 'deep-forget',
      onclick: async ev => { ev.currentTarget.disabled = true; await forget(hist.snap.url); ev.currentTarget.textContent = '✓'; },
    }, t('deep.watch.forget'))));
    return sec(...kids);
  });

  Mochi.debugHooks = Mochi.debugHooks || {};
  // Test hooks (local test pages only).
  Mochi.debugHooks.deepHistoryReview = () => (D.last && D.last.history) || null;
  Mochi.debugHooks.deepHistoryDiff = pair => (Array.isArray(pair) && pair.length === 2 ? diff(pair[0], pair[1]) : null);
  Mochi.debugHooks.deepHistoryRecall = async url => recall(url || urlOf(D.last));
  Mochi.debugHooks.deepHistoryClear = async () => { await clearAll(); return true; };
})();

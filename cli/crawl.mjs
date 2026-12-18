/*
 * Mochi CLI — whole-site crawl. Opens the pages of ONE site, one after another,
 * scans each (the same quick scan as `mochi scan`) and combines them into a
 * single rebuild kit.
 *
 * Like the browser extension's crawl, it never clicks, submits or presses
 * anything: it only *follows links* — same-origin page URLs found on the start
 * page and in the site's own sitemap.xml, exactly as if you opened each from
 * your bookmarks. Risky URLs (login, logout, cart, checkout, delete, account,
 * admin, file downloads…) are left out, robots.txt is respected, and there is a
 * page cap. Read-only throughout.
 *
 * The planning helpers below are pure (no browser, no network) so the test can
 * drive them directly; crawlSite() is the Playwright orchestration.
 */
import { launchBrowser, newScanContext, scanPage, hostOf } from './gather.mjs';

export const DEFAULT_CAP = 10;  // pages we scan by default
export const HARD_CAP = 25;     // never more than this, whatever the sitemap says

// URL paths we never auto-open: actions, auth, destructive, account areas.
// Boundaries include "." so static pages (login.html, signin.php) are caught too.
const SKIP_RE = /(^|[/_.-])(log[-_]?in|log[-_]?out|sign[-_]?in|sign[-_]?out|sign[-_]?up|register|account|profile|settings|admin|dashboard|cart|bag|basket|checkout|payment|billing|invoice|order|subscribe|unsubscribe|delete|remove|logout|auth|oauth|sso|wp-admin|wp-login)([/_.-]|$)/i;
// Things that aren't pages (files to download, feeds).
const FILE_RE = /\.(zip|pdf|png|jpe?g|gif|svg|webp|avif|mp4|webm|mov|mp3|wav|dmg|exe|pkg|csv|xlsx?|docx?|pptx?|rss|atom|xml|json|txt|ics|woff2?|ttf|eot)(\?|#|$)/i;

/**
 * Turn a shell-style glob into a RegExp, matched against a URL *pathname*:
 *   *  → any run of characters   ?  → one character   everything else literal.
 * Anchored (^…$), case-insensitive. Pure, so the filters can be tested directly.
 */
export function globToRe(glob) {
  let out = '';
  for (const ch of String(glob)) {
    if (ch === '*') out += '.*';
    else if (ch === '?') out += '.';
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + out + '$', 'i');
}

/**
 * A same-site page URL, normalised (no hash, no trailing slash), or null.
 * `scope` is the site origin for http(s); for file:// fixtures (whose origin is
 * "null") it is a directory ("file:///…/site/") and same-site means "under it".
 */
export function normalize(href, scope, base) {
  try {
    const u = base ? new URL(href, base) : new URL(href);
    if (u.protocol === 'file:') {
      const dir = scope.startsWith('file://') ? scope.slice('file://'.length) : scope;
      if (!u.pathname.startsWith(dir)) return null;   // stay inside the start page's folder
      return 'file://' + u.pathname.replace(/\/{2,}/g, '/') + u.search;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.origin !== scope) return null;              // same site only
    const path = u.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
    return u.origin + path + u.search;
  } catch { return null; }
}

/** Is this URL one we must not auto-open (an action, a file, a query that acts)? */
export function looksRisky(url) {
  try {
    const u = new URL(url);
    if (SKIP_RE.test(u.pathname)) return true;
    if (FILE_RE.test(u.pathname)) return true;
    if (/\b(action|do|cmd|add[-_]?to[-_]?cart|logout|login|delete|remove)\b/i.test(u.search)) return true;
    return false;
  } catch { return true; }
}

// ——— robots.txt (a small, forgiving parser for the "*" group) ———
export function parseRobots(text) {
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
export function robotsBlocks(rules, pathname) {
  let decision = null, best = -1;
  for (const r of rules || []) {
    if (!r.path) continue;
    const prefix = r.path.replace(/\*+$/, '');
    if (prefix === '/' || pathname.startsWith(prefix)) {
      if (r.path.length > best || (r.path.length === best && r.allow)) { best = r.path.length; decision = r.allow; }
    }
  }
  return decision === false;
}

/**
 * Work out which pages to scan: start URL first, then links found on it, then
 * the sitemap — all same-origin, de-risked, robots-respecting, capped. Pure.
 */
export function buildPlan({ start, origin, links = [], sitemap = [], robotsRules = [], cap = DEFAULT_CAP, include = [], exclude = [] }) {
  const ordered = [];
  const seen = new Set();
  const add = u => { if (u && !seen.has(u)) { seen.add(u); ordered.push(u); } };
  add(normalize(start, origin, start));
  for (const l of links) { const n = normalize(l, origin, start); if (n && !looksRisky(n)) add(n); }
  for (const s of sitemap) { const n = normalize(s, origin, start); if (n && !looksRisky(n)) add(n); }

  // Caller's glob filters, matched against the pathname. The start page is kept
  // regardless (it's the entry point); include/exclude only shape what's *found*.
  const inc = include.map(globToRe), exc = exclude.map(globToRe);
  const startNorm = normalize(start, origin, start);
  const pathOf = u => { try { return new URL(u).pathname; } catch { return u; } };
  const passesFilters = u => {
    if (u === startNorm) return true;
    const p = pathOf(u);
    if (inc.length && !inc.some(re => re.test(p))) return false;
    if (exc.some(re => re.test(p))) return false;
    return true;
  };

  const allowed = ordered.filter(Boolean).filter(u => {
    try { return !robotsBlocks(robotsRules, new URL(u).pathname); } catch { return false; }
  }).filter(passesFilters);
  return { origin, urls: allowed.slice(0, Math.min(cap, HARD_CAP)), found: allowed.length };
}

// ——— network helpers (Node fetch; failures are non-fatal — the crawl still
// works from the links found on the start page) ———
async function fetchText(url, timeout = 8000) {
  try {
    const ctl = AbortSignal.timeout ? AbortSignal.timeout(timeout) : undefined;
    const res = await fetch(url, { redirect: 'follow', signal: ctl });
    if (!res.ok) return null;
    return await res.text();
  } catch { return null; }
}
export async function fetchRobots(origin) {
  if (!/^https?:$/.test(new URL(origin + '/').protocol)) return [];
  return parseRobots(await fetchText(origin + '/robots.txt'));
}
export async function fetchSitemap(origin) {
  if (!/^https?:$/.test(new URL(origin + '/').protocol)) return [];
  const locsOf = text => [...String(text || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, '&'));
  for (const name of ['/sitemap.xml', '/sitemap_index.xml', '/sitemap-index.xml']) {
    const text = await fetchText(origin + name);
    if (!text) continue;
    const out = [];
    for (const loc of locsOf(text).slice(0, 50)) {
      if (/\.xml(\?|#|$)/i.test(loc)) { const sub = await fetchText(loc); if (sub) for (const l of locsOf(sub).slice(0, 80)) out.push(l); }
      else out.push(loc);
    }
    if (out.length) return out;
  }
  return [];
}

// The same-site scope: the origin for http(s); for file:// (origin "null") the
// start page's own directory, so a stray link can't wander the filesystem.
function scopeOf(startUrl) {
  const u = new URL(startUrl);
  if (u.protocol === 'file:') return 'file://' + u.pathname.replace(/[^/]+$/, '');
  return u.origin;
}

/**
 * Crawl a site: scan the start page, plan from its links + sitemap, then scan
 * each planned page in the same browser context. Returns the start page's full
 * result plus every page, ready for buildCrawlKit().
 */
export async function crawlSite(startUrl, opts = {}) {
  const t0 = Date.now();
  const widths = opts.widths || [1440]; // one width by default — a crawl is many pages
  const cap = Math.min(opts.cap || DEFAULT_CAP, HARD_CAP);
  // How many pages to scan at once. 1 = sequential (default, deterministic order);
  // capped at 4 so we stay a polite guest, never a load test.
  const concurrency = Math.max(1, Math.min(opts.concurrency || 1, 4));
  const scope = scopeOf(startUrl);
  const browser = await launchBrowser(opts);
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
  try {
    const context = await newScanContext(browser, widths[0]);
    const page = await context.newPage();

    onProgress({ phase: 'start', url: startUrl });
    const first = await scanPage(page, startUrl, { ...opts, widths });

    const [robotsRules, sitemap] = await Promise.all([fetchRobots(scope), fetchSitemap(scope)]);
    const plan = buildPlan({
      start: startUrl, origin: scope, links: first.links, sitemap, robotsRules, cap,
      include: opts.include || [], exclude: opts.exclude || [],
    });

    // The rest of the plan (everything but the start page), capped so the start
    // plus these never exceeds `cap`.
    const firstNorm = normalize(startUrl, scope, startUrl);
    const rest = plan.urls.filter(u => u !== firstNorm).slice(0, cap - 1);
    const pages = [first];

    if (concurrency === 1) {
      await page.close();
      const pg = await context.newPage();
      for (const u of rest) {
        onProgress({ phase: 'page', url: u, index: pages.length });
        try { pages.push(await scanPage(pg, u, { ...opts, widths })); }
        catch (err) { onProgress({ phase: 'skip', url: u, error: err.message }); }
      }
      await pg.close();
    } else {
      // A bounded pool: `concurrency` pages, each pulling the next URL off `rest`.
      await page.close();
      let next = 0;
      const worker = async () => {
        const pg = await context.newPage();
        try {
          for (;;) {
            const i = next++;
            if (i >= rest.length) break;
            const u = rest[i];
            onProgress({ phase: 'page', url: u, index: i + 1 });
            try { pages.push(await scanPage(pg, u, { ...opts, widths })); }
            catch (err) { onProgress({ phase: 'skip', url: u, error: err.message }); }
          }
        } finally { await pg.close(); }
      };
      await Promise.all(Array.from({ length: concurrency }, worker));
    }

    return {
      start: startUrl, scope, host: hostOf(startUrl),
      ownSite: !!opts.own, scannedAt: new Date().toISOString(), ms: Date.now() - t0,
      plan: { found: plan.found, scanned: pages.length },
      pages,
    };
  } finally {
    await browser.close();
  }
}

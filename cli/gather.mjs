/*
 * Mochi CLI — the browser side. Opens the URL in headless Chromium (Playwright)
 * and reads the signals the kit needs:
 *   - design-system signals, via the extension's OWN gather() (src/deep-scan/
 *     design-system.js injected into the page — no divergence from the extension)
 *   - design tokens and a quick a11y pass (CLI-side page.evaluate)
 *   - full-page screenshots at four widths
 * Read-only: it loads the page and reads it. It never clicks, types or submits.
 */
import { createRequire } from 'node:module';
import { deepScanPath } from './deep-scan.mjs';
// Playwright resolves via CommonJS from the environment (no local node_modules),
// so load it with createRequire rather than a bare ESM import.
const { chromium } = createRequire(import.meta.url)('playwright');

// Injected into the page to collect design-system signals — resolved so it works
// both from a checkout and from a global install (see deep-scan.mjs).
const DESIGN_SYSTEM_JS = deepScanPath('design-system.js');
const WIDTHS = [1440, 1024, 768, 390];

// ——— in-page gatherers (run in the browser via page.evaluate) ———
function gatherTokens() {
  const varMap = {};
  try {
    for (const sh of document.styleSheets) {
      let rules; try { rules = sh.cssRules; } catch { continue; }
      if (!rules) continue;
      for (const r of rules) { const st = r.style; if (!st) continue; for (let i = 0; i < st.length; i++) { const p = st[i]; if (p.startsWith('--')) varMap[p] = st.getPropertyValue(p).trim(); } }
    }
  } catch { /* ignore */ }
  const root = getComputedStyle(document.documentElement);
  for (const k of Object.keys(varMap)) { const now = root.getPropertyValue(k).trim(); if (now) varMap[k] = now; }

  const bg = {}, text = {}, border = {}, fam = {}, type = {}, space = {}, radius = {}, shadow = {};
  const add = (m, k, w) => { if (!k) return; m[k] = (m[k] || 0) + w; };
  const all = document.querySelectorAll('body *');
  const cap = Math.min(all.length, 4000);
  for (let i = 0; i < cap; i++) {
    const el = all[i];
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    add(bg, cs.backgroundColor, Math.round(r.width * r.height));
    const leaf = el.children.length === 0;
    const txt = leaf ? (el.textContent || '').trim().length : 0;
    if (txt) { add(text, cs.color, txt); add(fam, cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), txt); add(type, `${cs.fontSize}/${cs.lineHeight}/${cs.fontWeight}`, txt); }
    if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') add(border, cs.borderTopColor, 1);
    for (const p of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap']) { const v = Math.round(parseFloat(cs[p])); if (v > 0 && v <= 200) add(space, String(v), 1); }
    if (cs.borderTopLeftRadius !== '0px') add(radius, cs.borderTopLeftRadius, 1);
    if (cs.boxShadow !== 'none') add(shadow, cs.boxShadow, 1);
  }
  return { varMap, bg, text, border, fam, type, space, radius, shadow };
}

function gatherA11y() {
  const lang = document.documentElement.getAttribute('lang') || '';
  const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h => ({ level: +h.tagName[1], text: (h.textContent || '').trim().slice(0, 60) }));
  const imgs = [...document.querySelectorAll('img')];
  const controls = [...document.querySelectorAll('button, a[href], [role="button"]')];
  const named = c => (c.textContent || '').trim() || c.getAttribute('aria-label') || c.getAttribute('title') || c.querySelector('img[alt]:not([alt=""])');

  // Contrast: sample real text, compare it to its effective background (WCAG AA).
  const srgb = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const lum = c => 0.2126 * srgb(c.r) + 0.7152 * srgb(c.g) + 0.0722 * srgb(c.b);
  const parse = s => { const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null; const p = m[1].split(',').map(x => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] }; };
  const effectiveBg = el => { for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
  let checked = 0, failAA = 0, worst = null;
  const textEls = [...document.querySelectorAll('body *')].filter(el => el.children.length === 0 && (el.textContent || '').trim().length >= 3);
  for (const el of textEls.slice(0, 400)) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) continue;
    const fg = parse(cs.color); if (!fg) continue;
    const bg = effectiveBg(el);
    const a = fg.a; // flatten any text alpha over the background
    const fl = { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
    const l1 = lum(fl), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const size = parseFloat(cs.fontSize), weight = parseInt(cs.fontWeight, 10) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const threshold = large ? 3 : 4.5;
    checked++;
    if (ratio < threshold) { failAA++; if (!worst || ratio < worst.ratio) worst = { ratio: Math.round(ratio * 100) / 100, text: (el.textContent || '').trim().slice(0, 40), fg: cs.color, bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})` }; }
  }

  return {
    lang,
    headings: { h1Count: hs.filter(h => h.level === 1).length, outline: hs.slice(0, 40) },
    images: { total: imgs.length, missingAlt: imgs.filter(i => !i.hasAttribute('alt')).length },
    controls: { total: controls.length, unnamed: controls.filter(c => !named(c)).length },
    landmarks: { main: !!document.querySelector('main, [role="main"]'), nav: document.querySelectorAll('nav, [role="navigation"]').length },
    contrast: { checked, failAA, worst },
  };
}

function gatherComponents() {
  const vis = el => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) !== 0; };
  const hasBg = cs => cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
  const hasBorder = cs => parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none';
  // A curated set of CSS props (kebab-case, so they drop straight into a rule).
  const curated = cs => {
    const s = {};
    if (hasBg(cs)) s['background-color'] = cs.backgroundColor;
    if (cs.color) s['color'] = cs.color;
    if (hasBorder(cs)) s['border'] = `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`;
    if (cs.borderTopLeftRadius && cs.borderTopLeftRadius !== '0px') s['border-radius'] = cs.borderTopLeftRadius;
    if (cs.padding && cs.padding !== '0px') s['padding'] = cs.padding;
    if (cs.fontSize) s['font-size'] = cs.fontSize;
    if (cs.fontWeight && cs.fontWeight !== '400' && cs.fontWeight !== 'normal') s['font-weight'] = cs.fontWeight;
    return s;
  };
  const seen = new Map(); // signature → { comp, count }
  const bump = (sig, comp) => { const e = seen.get(sig); if (e) e.count++; else seen.set(sig, { comp, count: 1 }); };

  // Buttons: real <button>, role=button, .btn/.button anchors, submit/button inputs.
  const btns = new Set();
  document.querySelectorAll('button, [role="button"], a[class*="btn" i], a[class*="button" i], input[type="submit"], input[type="button"]').forEach(el => btns.add(el));
  for (const el of btns) {
    if (!vis(el)) continue;
    const cs = getComputedStyle(el);
    const variant = hasBg(cs) ? 'primary' : hasBorder(cs) ? 'secondary' : (el.tagName === 'A' ? 'link' : 'ghost');
    const fs = parseFloat(cs.fontSize) || 16;
    const size = fs >= 18 ? 'large' : fs <= 12.5 ? 'small' : 'medium';
    const styles = curated(cs);
    bump(`button|${variant}|${size}|${styles['background-color'] || ''}|${styles['color'] || ''}`,
      { type: 'button', variant, size: { name: size }, text: (el.textContent || '').trim().slice(0, 40) || null, styles });
  }

  // Text inputs / textareas / selects → one <Field>.
  for (const el of document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]), textarea, select')) {
    if (!vis(el)) continue;
    const styles = curated(getComputedStyle(el));
    bump(`input|${styles['background-color'] || ''}|${styles['border'] || ''}|${styles['border-radius'] || ''}`,
      { type: 'input', text: el.getAttribute('placeholder') || null, styles });
  }

  // Repeated "cards": a boxed, rounded container whose tag.class appears ≥2 times.
  const groups = new Map();
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || el.children.length < 1) continue;
    const cs = getComputedStyle(el);
    const boxed = hasBorder(cs) || cs.boxShadow !== 'none';
    const rounded = cs.borderTopLeftRadius && cs.borderTopLeftRadius !== '0px';
    if (!(boxed && rounded)) continue;
    const cls = (typeof el.className === 'string' && el.className.trim()) ? el.className.trim().split(/\s+/)[0] : '';
    const key = `${el.tagName.toLowerCase()}.${cls}`;
    (groups.get(key) || groups.set(key, []).get(key)).push(el);
  }
  for (const [key, els] of groups) {
    if (els.length < 2) continue;
    const name = key.split('.')[1] || 'card';
    seen.set(`repeated|${name}`, { comp: { type: 'repeated', name, text: null, styles: curated(getComputedStyle(els[0])) }, count: els.length });
  }

  const out = [];
  let i = 0;
  for (const { comp, count } of seen.values()) { comp.count = count; comp.id = 'c' + (i++); out.push(comp); if (out.length >= 24) break; }
  return out;
}

function gatherLinks() {
  // Every same-origin <a href> on the page, absolute. Node decides which to keep.
  const origin = location.origin;
  const out = new Set();
  for (const a of document.querySelectorAll('a[href]')) {
    const raw = a.getAttribute('href');
    if (!raw) continue;
    try { const u = new URL(raw, location.href); if (u.origin === origin) out.add(u.href); } catch { /* ignore */ }
  }
  return [...out];
}

// Launch a browser and give the design-system gather() its harness stub via an
// init script that runs on every navigation (so one context serves a crawl).
export async function launchBrowser(opts = {}) {
  return chromium.launch({ headless: opts.headful ? false : true });
}
export async function newScanContext(browser, firstWidth) {
  const context = await browser.newContext({ viewport: { width: firstWidth, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => { window.Mochi = { deepScan: { addPhase() {}, writers: [] } }; });
  return context;
}

// Scan one already-open page: navigate, read signals, screenshot. No browser
// lifecycle here, so a crawl can reuse one context across many pages.
export async function scanPage(page, url, opts = {}) {
  const t0 = Date.now();
  const widths = opts.widths || WIDTHS;
  const resp = await page.goto(url, { waitUntil: 'load', timeout: opts.timeout || 45000 });
  if (resp && !resp.ok() && resp.status() >= 400) throw new Error(`the page returned HTTP ${resp.status()}`);
  await page.waitForTimeout(opts.settle || 1200); // let late CSS/fonts/JS settle

  await page.addScriptTag({ path: DESIGN_SYSTEM_JS });
  const dsSignals = await page.evaluate(() => window.Mochi.deepDesignSystem.gather());
  const rawTokens = await page.evaluate(gatherTokens);
  const a11y = await page.evaluate(gatherA11y);
  const components = await page.evaluate(gatherComponents);
  const links = await page.evaluate(gatherLinks);
  const title = await page.title();

  const screenshots = [];
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(350);
    screenshots.push({ name: `full-${w}.png`, data: await page.screenshot({ fullPage: true, type: 'png' }) });
  }

  return {
    title,
    source: { url, host: hostOf(url), viewport: { width: widths[0], height: 900 }, ownSite: !!opts.own, scannedAt: new Date().toISOString(), ms: Date.now() - t0 },
    dsSignals, rawTokens, a11y, components, links, screenshots,
  };
}

export async function scanUrl(url, opts = {}) {
  const widths = opts.widths || WIDTHS;
  const browser = await launchBrowser(opts);
  try {
    const context = await newScanContext(browser, widths[0]);
    const page = await context.newPage();
    return await scanPage(page, url, { ...opts, widths });
  } finally {
    await browser.close();
  }
}

export function hostOf(url) { try { return new URL(url).host; } catch { return url; } }

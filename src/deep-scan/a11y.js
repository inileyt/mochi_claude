/*
 * Mochi — Deep Scan: accessibility & semantics. Reads the page as assistive tech
 * would: the heading outline (and where a level is skipped), landmark regions,
 * image alt coverage, interactive controls that have no accessible name, the
 * document language/direction, risky positive tabindex, a skip link — and the
 * WCAG text-contrast ratios (worst offenders), computed from the real colours.
 * Pure DOM: no CDP, no new permission. Writes scan.spec.a11y.
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;
  const selOf = el => Mochi.deepStructure.sel({ tag: el.tagName.toLowerCase(), id: el.id || null, cls: [...el.classList].slice(0, 2) });
  const clip = (s, n = 80) => { s = (s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  /** The colour painted behind an element: the first opaque ancestor background, semi-transparent layers composited. */
  function bgBehind(el) {
    const color = Mochi.color;
    let acc = null; // the colour we see so far (from the element outward), may still be see-through
    for (let e = el; e && e !== document.documentElement.parentElement; e = e.parentElement) {
      const c = color.parseColor(getComputedStyle(e).backgroundColor);
      if (!c) continue;
      acc = acc ? over(acc, c) : c;
      if (acc.a >= 0.98) return acc;
    }
    const page = color.parseColor(getComputedStyle(document.body).backgroundColor) || color.parseColor(getComputedStyle(document.documentElement).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    return acc ? over(acc, page) : page;
  }
  const over = (c, bg) => (c.a >= 0.99 ? c : { r: Math.round(c.r * c.a + bg.r * (1 - c.a)), g: Math.round(c.g * c.a + bg.g * (1 - c.a)), b: Math.round(c.b * c.a + bg.b * (1 - c.a)), a: bg.a + c.a * (1 - bg.a) });

  /** An element's accessible name, roughly: aria-label(ledby), a <label>, title, alt, or its own text. */
  function accName(el) {
    if (el.getAttribute('aria-label')?.trim()) return el.getAttribute('aria-label').trim();
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const txt = lb.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim(); if (txt) return txt; }
    const tag = el.tagName.toLowerCase();
    if (/^(input|select|textarea)$/.test(tag)) {
      if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l?.textContent.trim()) return l.textContent.trim(); }
      if (el.closest('label')?.textContent.trim()) return el.closest('label').textContent.trim();
      if (el.getAttribute('title')?.trim()) return el.getAttribute('title').trim();
      if (el.getAttribute('placeholder')?.trim()) return ''; // a placeholder is not a name
      return '';
    }
    const img = el.querySelector?.('img[alt]'); if (img?.getAttribute('alt')?.trim()) return img.getAttribute('alt').trim();
    if (el.getAttribute('title')?.trim()) return el.getAttribute('title').trim();
    return (el.textContent || '').trim();
  }

  async function run(scan) {
    const color = Mochi.color;
    const ignore = scan.ignore;
    const inPage = el => el && !ignore?.contains(el);
    const visible = el => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

    // ——— document ———
    const html = document.documentElement;
    const doc = { lang: html.getAttribute('lang') || null, dir: html.getAttribute('dir') || getComputedStyle(html).direction || 'ltr', title: scan.opts.ownSite ? document.title : '(placeholder title)' };

    // ——— heading outline ———
    const outline = [];
    let prev = 0, skipped = false, h1 = 0;
    for (const el of document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')) {
      if (!inPage(el) || !visible(el)) continue;
      const m = el.tagName.match(/^H([1-6])$/);
      const level = m ? +m[1] : Math.min(6, Math.max(1, +(el.getAttribute('aria-level') || 2)));
      if (level === 1) h1++;
      if (prev && level > prev + 1) skipped = true;
      prev = level;
      if (outline.length < 60) outline.push({ level, text: scan.opts.ownSite ? clip(el.textContent) : `(${clip(el.textContent).length} chars)` });
    }

    // ——— landmarks ———
    const LM = { header: 'banner', nav: 'navigation', main: 'main', footer: 'contentinfo', aside: 'complementary', form: 'form', section: 'region' };
    const landmarks = [];
    for (const [tag, role] of Object.entries(LM)) for (const el of document.querySelectorAll(tag)) { if (inPage(el) && visible(el)) landmarks.push({ role, from: tag, label: el.getAttribute('aria-label') || null }); }
    for (const el of document.querySelectorAll('[role="banner"],[role="navigation"],[role="main"],[role="contentinfo"],[role="complementary"],[role="search"],[role="region"]')) { if (inPage(el) && visible(el)) landmarks.push({ role: el.getAttribute('role'), from: '[role]', label: el.getAttribute('aria-label') || null }); }
    const mainCount = landmarks.filter(l => l.role === 'main').length;

    // ——— images ———
    let imgTotal = 0, imgAlt = 0, imgDecorative = 0, imgMissing = 0; const missingAlt = [];
    for (const el of document.querySelectorAll('img')) {
      if (!inPage(el) || !visible(el)) continue;
      imgTotal++;
      const alt = el.getAttribute('alt');
      if (alt === null) { imgMissing++; if (missingAlt.length < 10) missingAlt.push(selOf(el)); }
      else if (alt.trim() === '') imgDecorative++;
      else imgAlt++;
      await scan.breathe?.();
    }

    // ——— controls without an accessible name ———
    const unnamed = []; let controls = 0;
    for (const el of document.querySelectorAll('a[href],button,input:not([type="hidden"]),select,textarea,[role="button"],[role="link"]')) {
      if (!inPage(el) || !visible(el)) continue;
      if (el.matches('input[type="submit"],input[type="button"],input[type="reset"]') && el.value?.trim()) { controls++; continue; }
      controls++;
      if (!accName(el)) unnamed.push({ selector: selOf(el), tag: el.tagName.toLowerCase(), type: el.getAttribute('type') || null });
    }

    // ——— focus order risks & skip link ———
    const positiveTabindex = [...document.querySelectorAll('[tabindex]')].filter(el => inPage(el) && +el.getAttribute('tabindex') > 0).map(selOf).slice(0, 10);
    const focusable = [...document.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]')].filter(el => inPage(el) && visible(el)).length;
    const skipLink = [...document.querySelectorAll('a[href^="#"]')].slice(0, 6).some(a => inPage(a) && /\b(skip|jump)\b/i.test(a.textContent || a.getAttribute('aria-label') || ''));

    // ——— contrast (WCAG 2.x) ———
    let checked = 0, failAA = 0; const worst = [];
    let k = 0;
    for (const n of scan.nodes || []) {
      if (n.hidden || !n.el.isConnected || !(n.text > 0)) continue;
      const cs = getComputedStyle(n.el);
      const fg = color.parseColor(cs.color);
      if (!fg) continue;
      const bg = bgBehind(n.el.parentElement || n.el);
      const ratio = color.contrast(over(fg, bg), bg);
      const size = parseFloat(cs.fontSize) || 16, bold = (parseInt(cs.fontWeight, 10) || 400) >= 700;
      const large = size >= 24 || (size >= 18.66 && bold);
      const need = large ? 3 : 4.5;
      checked++;
      if (ratio + 0.05 < need) {
        failAA++;
        worst.push({ selector: selOf(n.el), ratio: Math.round(ratio * 100) / 100, need, fg: color.hex(fg), bg: color.hex(bg), size: Math.round(size), large });
      }
      if (++k % 300 === 0) await scan.breathe?.();
    }
    worst.sort((a, b) => a.ratio - b.ratio);

    const issues = [];
    if (h1 === 0) issues.push('No `<h1>` on the page.');
    if (h1 > 1) issues.push(`${h1} \`<h1>\`s — a page should have one top heading.`);
    if (skipped) issues.push('The heading outline skips a level (e.g. h2 → h4).');
    if (mainCount === 0) issues.push('No `<main>` landmark.');
    if (mainCount > 1) issues.push(`${mainCount} \`<main>\` landmarks — there should be one.`);
    if (imgMissing) issues.push(`${imgMissing} image${imgMissing === 1 ? '' : 's'} with no \`alt\` attribute.`);
    if (unnamed.length) issues.push(`${unnamed.length} control${unnamed.length === 1 ? '' : 's'} with no accessible name (icon-only buttons/links need \`aria-label\`).`);
    if (positiveTabindex.length) issues.push(`${positiveTabindex.length} element${positiveTabindex.length === 1 ? '' : 's'} with a positive \`tabindex\` (breaks the natural focus order).`);
    if (!doc.lang) issues.push('No `lang` on `<html>`.');
    if (failAA) issues.push(`${failAA} of ${checked} text samples fail WCAG AA contrast.`);

    scan.spec.a11y = {
      document: doc,
      headingOutline: outline,
      headings: { h1Count: h1, skippedLevel: skipped },
      landmarks: { list: landmarks.slice(0, 20), mainCount, hasNav: landmarks.some(l => l.role === 'navigation'), hasHeader: landmarks.some(l => l.role === 'banner'), hasFooter: landmarks.some(l => l.role === 'contentinfo') },
      images: { total: imgTotal, withAlt: imgAlt, decorative: imgDecorative, missingAlt: imgMissing, missingSelectors: missingAlt },
      controls: { total: controls, unnamed: unnamed.slice(0, 15), focusable, positiveTabindex, skipLink },
      contrast: { checked, failAA, worst: worst.slice(0, 12), note: 'AA needs 4.5:1 for normal text, 3:1 for large (≥24px, or ≥18.66px bold). Measured against the composited background.' },
      issues,
    };
  }

  Mochi.deepA11y = { bgBehind, accName };
  D.addPhase({ id: 'a11y', order: 46, cdp: false, label: 'deep.step.a11y', budget: 12000, weight: 1, run });
})();

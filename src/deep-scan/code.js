/*
 * Mochi — Deep Scan output: component code. The scan already describes each
 * component (its real styles, the tokens it uses, its hover/focus/active states);
 * this turns that into code you can paste and run — the step from "here is the
 * design" to "here is the design, built".
 *
 * Writes two files into the rebuild kit:
 *   components.css   — one self-contained class per component (buttons and their
 *                      variants/sizes, inputs, cards…), wired to the var(--…)
 *                      tokens from tokens.css where the scan matched one, with
 *                      :hover / :focus / :active rules from the measured states.
 *   components.html  — a preview page that links tokens.css + components.css and
 *                      renders every component, so you see them immediately.
 *
 * Pure (Node-testable): classFor, componentCss, componentMarkup, componentsCss,
 * componentsHtml. No DOM, no CDP — it only reads the finished spec.
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;
  const kebab = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  /** A single, self-contained class name for one component (so there is no cascade to get wrong). */
  function classFor(c) {
    if (c.type === 'button') {
      const parts = ['btn', c.variant && c.variant !== 'primary' ? c.variant : c.variant === 'primary' ? 'primary' : null].filter(Boolean);
      let name = parts.join('-');
      if (c.size?.name && c.size.name !== 'medium') name += `-${c.size.name}`;
      return name || 'btn';
    }
    if (c.type === 'input') return 'field';
    if (c.type === 'repeated') return kebab(c.name) || 'card';
    return kebab(c.variant || c.type || 'component') || 'component';
  }

  const GENERIC_LABEL = c => {
    if (c.type === 'button') return ({ primary: 'Primary action', secondary: 'Secondary', ghost: 'Ghost button', link: 'Text link', outline: 'Outline' })[c.variant] || 'Button';
    if (c.type === 'input') return null;
    if (c.type === 'repeated') return c.name || 'Card';
    return c.name || c.type || 'Component';
  };
  const labelOf = (c, ownSite) => (ownSite && c.text && !/^\[/.test(c.text) ? c.text : GENERIC_LABEL(c));

  /** CSS for one component: its own rule (tokens substituted) + a rule per measured state. */
  function componentCss(c, stateEntry) {
    const cls = classFor(c);
    const decl = Object.entries(c.styles || {}).map(([k, v]) => `  ${k}: ${(c.tokens && c.tokens[k]) || v};`);
    const out = [`.${cls} {`, ...decl, '}'];
    const states = stateEntry?.states || {};
    for (const state of ['hover', 'focus', 'active']) {
      const ch = states[state]?.changes;
      if (!ch || !Object.keys(ch).length) continue;
      const sel = state === 'focus' ? `.${cls}:focus-visible` : `.${cls}:${state}`;
      out.push(`${sel} {`, ...Object.entries(ch).map(([k, v]) => `  ${k}: ${v.to};`), '}');
    }
    return out.join('\n');
  }

  /** Clean markup for one component (uses its single class). */
  function componentMarkup(c, ownSite) {
    const cls = classFor(c);
    if (c.type === 'button') return `<button class="${cls}" type="button">${esc(labelOf(c, ownSite))}</button>`;
    if (c.type === 'input') return `<input class="${cls}" type="text" placeholder="${esc(ownSite && c.text && !/^\[/.test(c.text) ? c.text : 'Text input')}">`;
    if (c.type === 'repeated') return `<div class="${cls}">\n  <h3>${esc(labelOf(c, ownSite))}</h3>\n  <p>Card content goes here.</p>\n</div>`;
    return `<div class="${cls}"></div>`;
  }

  const stateFor = (scan, c) => (scan.spec.states?.interactive || []).find(s => s.component === c.id);
  /** Components, de-duplicated by class name (several measurements of the same variant collapse). */
  function uniqueComponents(scan) {
    const seen = new Set(), out = [];
    for (const c of scan.spec.components || []) { const cls = classFor(c); if (seen.has(cls)) continue; seen.add(cls); out.push(c); }
    return out;
  }

  function componentsCss(scan) {
    const comps = uniqueComponents(scan);
    const out = ['/* Component classes from Mochi Deep Scan. One self-contained class each; colours and',
      '   sizes use the var(--…) tokens in tokens.css where the scan matched one. Import that first:',
      '   @import "tokens.css";  (or link it before this file). States are the measured hover/focus/active. */', ''];
    if (!comps.length) { out.push('/* No components were detected on this page. */'); return out.join('\n'); }
    for (const c of comps) out.push(componentCss(c, stateFor(scan, c)), '');
    return out.join('\n').trim() + '\n';
  }

  function componentsHtml(scan) {
    const own = scan.spec.source?.ownSite;
    const comps = uniqueComponents(scan);
    const cards = comps.map(c => `    <section class="preview-item">\n      <span class="preview-label">${esc(classFor(c))}${c.count > 1 ? ` ·×${c.count}` : ''}</span>\n      ${componentMarkup(c, own).replace(/\n/g, '\n      ')}\n    </section>`).join('\n');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Components — Mochi Deep Scan</title>
<link rel="stylesheet" href="tokens.css">
<link rel="stylesheet" href="components.css">
<style>
  body { margin: 0; padding: 32px; font-family: var(--font-body, system-ui, sans-serif); background: var(--surface-1, #fff); color: var(--color-text, #111); }
  h1 { font-size: 20px; margin: 0 0 4px; }
  p.sub { margin: 0 0 28px; opacity: .6; font-size: 14px; }
  .preview-grid { display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
  .preview-item { display: flex; flex-direction: column; gap: 10px; padding: 16px; border: 1px dashed color-mix(in srgb, currentColor 20%, transparent); border-radius: 10px; }
  .preview-label { font: 12px ui-monospace, monospace; opacity: .55; }
</style>
</head>
<body>
  <h1>Components</h1>
  <p class="sub">${comps.length} component${comps.length === 1 ? '' : 's'} from Mochi Deep Scan${own ? '' : ' — labels are placeholders; the structure, sizes and tokens are real'}.</p>
  <div class="preview-grid">
${cards || '    <p>No components were detected on this page.</p>'}
  </div>
</body>
</html>
`;
  }

  Mochi.deepCode = { classFor, componentCss, componentMarkup, componentsCss, componentsHtml, uniqueComponents };

  D.writers = D.writers || [];
  D.writers.push(scan => {
    if (!(scan.spec.components || []).length) return []; // nothing to build
    return [
      { name: 'components.css', data: componentsCss(scan) },
      { name: 'components.html', data: componentsHtml(scan) },
    ];
  });

  if (typeof module !== 'undefined') module.exports = Mochi.deepCode;
})();

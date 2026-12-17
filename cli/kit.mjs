/*
 * Mochi CLI — turn the gathered signals into a rebuild kit and a zip.
 *
 * Reuses the extension's own pure modules where they stand alone:
 *   - src/deep-scan/design-system.js  (detect() — the framework scoring)
 *   - src/deep-scan/zip.js            (build() — files → .zip bytes)
 * The token/a11y shaping below is the CLI's own lighter pass (the extension's
 * tokens.js is coupled to the full deep-scan harness, so it is not reused here).
 * Everything is pure/Node — no DOM, no Playwright. gather.mjs produces the input.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

// The extension modules are IIFEs that hang off globalThis.Mochi, exactly as the
// unit tests load them: seed the stub harness, then require.
globalThis.Mochi = globalThis.Mochi || { deepScan: { addPhase() {}, writers: [] } };
const { detect: detectDesignSystem } = require('../src/deep-scan/design-system.js');
const zip = require('../src/deep-scan/zip.js');
const { buildAudit, auditMd } = require('../src/deep-scan/audit.js');
// Component code: reuse the extension's own generators (code.js loads before jsx.js).
const { componentsCss, componentsHtml, classFor, uniqueComponents } = require('../src/deep-scan/code.js');
const { componentsJsx } = require('../src/deep-scan/jsx.js');

// ——— colour helpers (CLI side; the page hands us rgb()/rgba() strings) ———
export function rgbToHex(str) {
  if (!str) return null;
  const m = /^rgba?\(([^)]+)\)/.exec(str.trim());
  if (!m) return /^#[0-9a-f]{3,8}$/i.test(str.trim()) ? str.trim().toLowerCase() : null;
  const p = m[1].split(',').map(x => x.trim());
  const a = p[3] !== undefined ? parseFloat(p[3]) : 1;
  if (a === 0) return null; // fully transparent — not a real colour
  const h = p.slice(0, 3).map(n => Math.max(0, Math.min(255, Math.round(parseFloat(n)))).toString(16).padStart(2, '0')).join('');
  return `#${h}`;
}
const topEntries = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n);

// ——— shape the raw page tallies into spec.tokens ———
export function shapeTokens(raw) {
  const weigh = obj => { const out = {}; for (const [k, w] of Object.entries(obj)) { const hex = rgbToHex(k); if (hex) out[hex] = (out[hex] || 0) + w; } return out; };
  const bgs = topEntries(weigh(raw.bg), 8).map(([hex]) => hex);
  const texts = topEntries(weigh(raw.text), 6).map(([hex]) => hex);
  const borders = topEntries(weigh(raw.border), 6).map(([hex]) => hex);
  const roles = [];
  if (texts[0]) roles.push({ role: 'text', hex: texts[0] });
  if (bgs[0]) roles.push({ role: 'background', hex: bgs[0] });
  if (borders[0]) roles.push({ role: 'border', hex: borders[0] });
  // an accent: the most-used text/border colour that isn't near-black or near-white
  const dull = h => /^#(0{6}|f{6}|1{6}|e{6})$/i.test(h);
  const accent = [...texts, ...borders, ...bgs].find(h => h && !dull(h) && !roles.some(r => r.hex === h));
  if (accent) roles.push({ role: 'accent', hex: accent });

  const scale = topEntries(raw.type, 14)
    .map(([k]) => { const [size, lineHeight, weight] = k.split('/'); return { size, lineHeight, weight }; })
    .sort((a, b) => parseFloat(b.size) - parseFloat(a.size));
  const families = topEntries(raw.fam, 6).map(([family]) => family).filter(f => f && f !== 'inherit');
  const spaceVals = Object.keys(raw.space).map(Number).filter(n => n > 0).sort((a, b) => a - b);
  const base = [8, 4, 6, 5].find(b => spaceVals.length && spaceVals.filter(v => v % b === 0).length / spaceVals.length >= 0.7) || null;
  const radius = topEntries(raw.radius, 6).map(([value]) => value);
  const shadows = topEntries(raw.shadow, 4).map(([value]) => value);
  return {
    customProperties: raw.varMap || {},
    colors: { roles, backgrounds: bgs, text: texts, border: borders },
    typography: { families, scale: scale.slice(0, 10) },
    spacing: { base, scale: spaceVals.slice(0, 12) },
    radius, shadows,
  };
}

// ——— file generators (Markdown / CSS) ———
function tokensCss(t) {
  const lines = ['/* Design tokens — Mochi CLI quick scan. Measured from the live page. */', ':root {'];
  (t.colors.roles || []).forEach(r => lines.push(`  --color-${r.role}: ${r.hex};`));
  if (t.spacing.base) lines.push(`  --space-base: ${t.spacing.base}px;`);
  (t.radius || []).slice(0, 3).forEach((r, i) => lines.push(`  --radius-${i + 1}: ${r};`));
  (t.shadows || []).slice(0, 3).forEach((s, i) => lines.push(`  --shadow-${i + 1}: ${s};`));
  const vars = Object.entries(t.customProperties || {}).slice(0, 60);
  if (vars.length) { lines.push('', '  /* the page\'s own CSS variables */'); vars.forEach(([k, v]) => lines.push(`  ${k}: ${v};`)); }
  lines.push('}', '');
  if (t.typography.families.length) lines.push('/* Fonts: ' + t.typography.families.join(', ') + ' */');
  if (t.typography.scale.length) lines.push('/* Type scale: ' + t.typography.scale.map(s => `${s.size}/${s.lineHeight} ${s.weight}`).join(' · ') + ' */');
  return lines.join('\n') + '\n';
}

function designSystemMd(ds) {
  const out = ['# Design system', ''];
  if (ds.detected.length) { for (const d of ds.detected) out.push(`- **${d.name}** — ${d.confidence} confidence (${d.evidence.join('; ')})`); out.push('', ds.note); }
  else out.push(ds.note);
  return out.join('\n') + '\n';
}

function a11yMd(a) {
  const out = ['# Accessibility — quick pass', ''];
  out.push(`- \`lang\`: ${a.lang || '**missing**'}`);
  out.push(`- Headings: ${a.headings.h1Count} \`<h1>\`${a.headings.h1Count === 1 ? '' : ' (should be exactly 1)'}, ${a.headings.outline.length} total`);
  out.push(`- Images: ${a.images.total}, **${a.images.missingAlt} without \`alt\`**`);
  out.push(`- Controls: ${a.controls.total}, **${a.controls.unnamed} with no accessible name**`);
  if (a.contrast) {
    out.push(`- Contrast: **${a.contrast.failAA}** of ${a.contrast.checked} text samples fail WCAG AA${a.contrast.worst ? ` (worst ${a.contrast.worst.ratio}:1 — ${a.contrast.worst.fg} on ${a.contrast.worst.bg})` : ''}`);
  }
  out.push(`- Landmarks: \`<main>\` ${a.landmarks.main ? 'present' : '**missing**'}, ${a.landmarks.nav} \`<nav>\``);
  out.push('', '## Heading outline', '', ...a.headings.outline.map(h => `${'  '.repeat(Math.max(0, h.level - 1))}- h${h.level} ${h.text}`));
  return out.join('\n') + '\n';
}

function promptMd(spec) {
  const ds = spec.designSystem;
  const own = spec.source.ownSite;
  const out = [
    '# Rebuild this page — quick scan (Mochi CLI)', '',
    `**In one line:** rebuild \`${spec.source.url}\` as a faithful, responsive copy — exact colours, type and spacing from \`tokens.css\`, matching \`screenshots/\` at each width${own ? ', using the original content.' : ', with placeholder branding (no original logos, names, photos or copy).'}`, '',
    '> This is Mochi\'s **command-line quick scan**: design tokens, design-system detection, a11y and screenshots. The full deep scan — per-component styles, hover/click states, motion and scroll behaviour — is the browser extension. Treat the screenshots as the source of truth for layout.', '',
    '## Stack',
    ...(ds?.detected?.some(d => d.confidence === 'high') ? [`- **Design system detected: ${ds.primary}.** ${ds.note} Build with it.`] : ['- Semantic HTML + CSS (start from `tokens.css`). Add a framework only if you recognise one in the screenshots.']),
    '',
    '## Steps',
    '1. Start from `tokens.css` — the measured colours, fonts, spacing and radii.',
    '2. Reuse `components.css` / `components.jsx` where present — the detected buttons, inputs and cards as ready code (classes wired to the tokens).',
    '3. Lay the page out to match `screenshots/full-1440.png`, then check `full-1024/768/390.png` and make it responsive.',
    '4. Keep the semantics in `A11Y.md` (one `<main>`, a sensible heading outline, `alt` on images, names on icon controls, `lang` on `<html>`) and fix the issues it lists.',
    own ? '' : '5. Use **placeholder branding** — do not reproduce the original logos, names, photos or copy.',
    '',
    '## Files',
    '- `tokens.css` — design tokens. `components.css` / `components.html` / `components.jsx` — the detected components as code (when any were found). `DESIGN-SYSTEM.md` — the framework detection. `AUDIT.md` — a design-consistency + a11y grade with ranked things to tighten. `A11Y.md` — the accessibility pass. `spec.json` — everything, machine-readable. `screenshots/` — the page at 1440/1024/768/390 px.',
    '',
  ].filter(l => l !== '');
  return out.join('\n') + '\n';
}

function readmeMd(spec) {
  return [
    `# Rebuild kit — ${spec.source.host}`, '',
    `Made by **Mochi CLI** (quick scan) on ${spec.source.scannedAt}.`, '',
    'Start with **PROMPT.md**, then **tokens.css** and the **screenshots/**. `DESIGN-SYSTEM.md`, `AUDIT.md`, `A11Y.md` and `spec.json` have the details.', '',
    `Viewport: ${spec.source.viewport.width}×${spec.source.viewport.height}. Design system: ${spec.designSystem.primary || 'none detected (custom CSS)'}.`, '',
    'The full deep scan (components, states, motion, scroll) is the Mochi browser extension.', '',
  ].join('\n') + '\n';
}

// ——— design audit (reuses the extension's own audit.js) ———
// audit.js reads a deep-scan spec shape; reshape the CLI's lighter tokens/a11y
// into what its pure buildAudit()/auditMd() expect. a11y may be null (the
// site-level audit judges design consistency only; per-page a11y is in A11Y.md).
function auditSpec(tokens, a11y, ownSite) {
  return {
    source: { ownSite: !!ownSite },
    tokens: {
      colors: {
        backgrounds: (tokens.colors.backgrounds || []).map(v => ({ value: v })),
        text: (tokens.colors.text || []).map(v => ({ value: v })),
      },
      typography: tokens.typography,   // scale: [{ size }]
      spacing: tokens.spacing,         // { base, scale: [n] }
      radius: tokens.radius, shadows: tokens.shadows,
    },
    a11y: a11y ? {
      issues: [],
      images: { missingAlt: a11y.images.missingAlt },
      controls: { unnamed: Array(a11y.controls.unnamed || 0).fill(1), positiveTabindex: [] },
      headings: { h1Count: a11y.headings.h1Count },
      landmarks: { mainCount: a11y.landmarks.main ? 1 : 0 },
      document: { lang: a11y.lang },
      contrast: a11y.contrast ? { checked: a11y.contrast.checked, failAA: a11y.contrast.failAA } : undefined,
    } : null,
  };
}
export function auditFile(tokens, a11y, ownSite) {
  const spec = auditSpec(tokens, a11y, ownSite);
  const audit = buildAudit(spec);
  return { audit, md: auditMd(audit, spec) };
}

// ——— component code (reuses the extension's code.js / jsx.js) ———
// Map a component's measured style values onto var(--…) tokens where the kit
// has one, so the generated CSS reads from tokens.css instead of hard-coding.
function tokenizeComponent(c, tokens) {
  const val2var = {};
  for (const [name, v] of Object.entries(tokens.customProperties || {})) { const hex = rgbToHex(v); if (hex) val2var[hex] = `var(${name})`; }
  for (const r of tokens.colors.roles || []) if (!val2var[r.hex]) val2var[r.hex] = `var(--color-${r.role})`;
  const radiusVar = {}; (tokens.radius || []).slice(0, 3).forEach((r, i) => { radiusVar[r] = `var(--radius-${i + 1})`; });
  const tk = {};
  for (const [k, v] of Object.entries(c.styles || {})) {
    if (k === 'background-color' || k === 'color') { const hex = rgbToHex(v); if (hex && val2var[hex]) tk[k] = val2var[hex]; }
    else if (k === 'border-radius' && radiusVar[v]) tk[k] = radiusVar[v];
  }
  return { ...c, tokens: tk };
}
// Build components.css / .html / .jsx from a component list, or [] if none.
function componentFiles(components, source) {
  if (!components || !components.length) return [];
  const scan = { spec: { source, components, states: { interactive: [] } } };
  return [
    { name: 'components.css', data: componentsCss(scan) },
    { name: 'components.html', data: componentsHtml(scan) },
    { name: 'components.jsx', data: componentsJsx(scan) },
  ];
}

// ——— gather result → the spec (shared by the CLI and the MCP server) ———
export function assembleSpec(g) {
  const tokens = shapeTokens(g.rawTokens);
  return {
    tool: 'mochi-cli', title: g.title, source: g.source,
    designSystem: detectDesignSystem(g.dsSignals),
    tokens,
    a11y: g.a11y,
    components: (g.components || []).map(c => tokenizeComponent(c, tokens)),
    screenshots: g.screenshots.map(s => s.name),
  };
}

// ——— assemble every file, then the zip bytes ———
export function buildKit(spec, screenshots) {
  const { audit, md: auditText } = auditFile(spec.tokens, spec.a11y, spec.source.ownSite);
  spec.audit = audit; // carried into spec.json
  const files = [
    { name: 'PROMPT.md', data: promptMd(spec) },
    { name: 'README.md', data: readmeMd(spec) },
    { name: 'tokens.css', data: tokensCss(spec.tokens) },
    { name: 'DESIGN-SYSTEM.md', data: designSystemMd(spec.designSystem) },
    { name: 'AUDIT.md', data: auditText },
    { name: 'A11Y.md', data: a11yMd(spec.a11y) },
    ...componentFiles(spec.components, spec.source),
    { name: 'spec.json', data: JSON.stringify(spec, null, 2) },
    ...screenshots.map(s => ({ name: `screenshots/${s.name}`, data: s.data })),
  ];
  return { files, bytes: zip.build(files) };
}

// ——— whole-site crawl → one combined kit ———
const cleanSlug = s => String(s || '').toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
function pageSlug(url, taken) {
  let base;
  try { const u = new URL(url); base = cleanSlug(u.pathname.split('/').filter(Boolean).pop()) || 'home'; }
  catch { base = 'page'; }
  let s = base, i = 2;
  while (taken.has(s)) s = `${base}-${i++}`;
  taken.add(s); return s;
}

// Sum the per-page raw token tallies into one site-wide set (colours, type,
// spacing… are overwhelmingly consistent across a site, so this is the truth).
function mergeRawTokens(pages) {
  const acc = { varMap: {}, bg: {}, text: {}, border: {}, fam: {}, type: {}, space: {}, radius: {}, shadow: {} };
  for (const p of pages) {
    const r = p.rawTokens || {};
    for (const [k, v] of Object.entries(r.varMap || {})) if (!(k in acc.varMap)) acc.varMap[k] = v;
    for (const key of ['bg', 'text', 'border', 'fam', 'type', 'space', 'radius', 'shadow'])
      for (const [k, w] of Object.entries(r[key] || {})) acc[key][k] = (acc[key][k] || 0) + w;
  }
  return acc;
}

// The site's design system: detect per page, then take the primary that shows
// up on the most pages (a site uses one). Note says how consistent it was.
function siteDesignSystem(pages) {
  const perPage = pages.map(p => detectDesignSystem(p.dsSignals));
  const tally = {};
  for (const d of perPage) if (d.primary) tally[d.primary] = (tally[d.primary] || 0) + 1;
  const primary = Object.entries(tally).sort((a, b) => b[1] - a[1])[0] || null;
  const winner = perPage.find(d => d.primary === (primary && primary[0]));
  if (!primary) return { primary: null, detected: [], note: 'No known CSS framework detected on any page — looks like custom CSS.' };
  return {
    primary: primary[0],
    detected: winner.detected,
    note: `${primary[0]} detected on ${primary[1]} of ${pages.length} page(s). ${winner.note}`,
  };
}

function sitePromptMd(site) {
  const own = site.ownSite;
  const list = site.pages.map(p => `  - \`pages/${p.slug}/\` — ${p.title || p.url} (${p.url})`).join('\n');
  const ds = site.designSystem;
  const out = [
    `# Rebuild this site — whole-site quick scan (Mochi CLI)`, '',
    `**In one line:** rebuild the site at \`${site.host}\` — ${site.pages.length} page(s) — as a faithful, responsive copy. One shared layout, shared design tokens from \`tokens.css\`, and the per-page screenshots as the source of truth for each page's layout${own ? ', using the original content.' : ', with placeholder branding (no original logos, names, photos or copy).'}`, '',
    '> Mochi\'s **command-line quick scan**, across the whole site: shared design tokens, design-system detection, per-page a11y and screenshots. The full deep scan (per-component styles, states, motion) is the browser extension. It followed links only — it never clicked, typed or submitted.', '',
    '## Stack',
    ...(ds.detected.some(d => d.confidence === 'high') ? [`- **Design system detected: ${ds.primary}.** ${ds.note} Build the whole site with it.`] : ['- Semantic HTML + CSS, shared across pages (start from `tokens.css`). Add a framework only if you recognise one in the screenshots.']),
    '',
    '## Steps',
    '1. Set up one **shared layout** (header, nav, footer) and shared `tokens.css` — the measured, site-wide colours, fonts, spacing and radii. Reuse `components.css` / `components.jsx` where present (the site-wide buttons, inputs and cards as code).',
    '2. Build each page under `pages/<slug>/` to match its screenshot(s); make each responsive.',
    '3. Wire up routing between the pages (the folders below map to the site\'s URLs).',
    '4. Keep the semantics in each page\'s `A11Y.md` section and fix the issues listed.',
    own ? '' : '5. Use **placeholder branding** — do not reproduce the original logos, names, photos or copy.',
    '',
    '## Pages', list, '',
    '## Files',
    '- `tokens.css` — site-wide design tokens. `DESIGN-SYSTEM.md` — the framework detection. `AUDIT.md` — a site-wide design-consistency grade with ranked things to tighten. `A11Y.md` — the per-page accessibility pass. `spec.json` — everything, machine-readable. `pages/<slug>/` — each page\'s screenshots.',
    '',
  ].filter(l => l !== '');
  return out.join('\n') + '\n';
}

function siteA11yMd(site) {
  const out = ['# Accessibility — quick pass, per page', ''];
  for (const p of site.pages) {
    const a = p.a11y;
    out.push(`## ${p.title || p.slug} — \`${p.url}\``);
    out.push(`- \`lang\`: ${a.lang || '**missing**'} · \`<h1>\`: ${a.headings.h1Count}${a.headings.h1Count === 1 ? '' : ' (should be exactly 1)'} · images without \`alt\`: **${a.images.missingAlt}**/${a.images.total} · unnamed controls: **${a.controls.unnamed}**/${a.controls.total}${a.contrast ? ` · contrast fails: **${a.contrast.failAA}**/${a.contrast.checked}` : ''} · \`<main>\`: ${a.landmarks.main ? 'yes' : '**missing**'}`);
    out.push('');
  }
  return out.join('\n') + '\n';
}

function siteReadmeMd(site) {
  return [
    `# Rebuild kit — ${site.host} (whole site)`, '',
    `Made by **Mochi CLI** (whole-site crawl) on ${site.scannedAt}. ${site.pages.length} page(s) scanned of ${site.plan.found} found.`, '',
    'Start with **PROMPT.md**, then **tokens.css** and the per-page **pages/<slug>/** screenshots. `DESIGN-SYSTEM.md`, `AUDIT.md`, `A11Y.md` and `spec.json` have the details.', '',
    `Design system: ${site.designSystem.primary || 'none detected (custom CSS)'}.`, '',
    'It followed links only — it never clicked, typed or submitted. The full deep scan (components, states, motion, scroll) is the Mochi browser extension.', '',
  ].join('\n') + '\n';
}

export function buildCrawlKit(crawl) {
  const taken = new Set();
  const pages = crawl.pages.map(p => ({
    url: p.source.url,
    title: p.title,
    slug: pageSlug(p.source.url, taken),
    designSystem: detectDesignSystem(p.dsSignals),
    a11y: p.a11y,
    screenshots: p.screenshots.map(s => s.name),
    _screens: p.screenshots,
  }));
  const tokens = shapeTokens(mergeRawTokens(crawl.pages));
  const designSystem = siteDesignSystem(crawl.pages);
  // Site audit: design consistency over the merged, site-wide tokens (per-page
  // accessibility stays in A11Y.md, so a11y is left out of the site grade here).
  const { audit, md: auditText } = auditFile(tokens, null, crawl.ownSite);
  // Site-wide component library: every page's components, tokenised against the
  // merged tokens, deduplicated by class name (the code.js way) into one set.
  const source = { ownSite: crawl.ownSite };
  let ci = 0;
  const allComponents = crawl.pages.flatMap(p => (p.components || []).map(c => ({ ...tokenizeComponent(c, tokens), id: 'c' + (ci++) })));
  const siteComponents = uniqueComponents({ spec: { components: allComponents } });
  const comps = componentFiles(siteComponents, source);
  const site = {
    tool: 'mochi-cli-crawl', host: crawl.host, start: crawl.start,
    scannedAt: crawl.scannedAt, ms: crawl.ms, plan: crawl.plan, ownSite: crawl.ownSite,
    designSystem, tokens, audit,
    components: siteComponents.map(c => ({ class: classFor(c), type: c.type, variant: c.variant, count: c.count })),
    pages: pages.map(({ _screens, ...keep }) => keep),
  };
  const files = [
    { name: 'PROMPT.md', data: sitePromptMd({ ...site, pages }) },
    { name: 'README.md', data: siteReadmeMd(site) },
    { name: 'tokens.css', data: tokensCss(tokens) },
    { name: 'DESIGN-SYSTEM.md', data: designSystemMd(designSystem) },
    { name: 'AUDIT.md', data: auditText },
    { name: 'A11Y.md', data: siteA11yMd({ pages }) },
    ...comps,
    { name: 'spec.json', data: JSON.stringify(site, null, 2) },
    ...pages.flatMap(p => p._screens.map(s => ({ name: `pages/${p.slug}/${s.name}`, data: s.data }))),
  ];
  return { files, bytes: zip.build(files), site };
}

export { detectDesignSystem };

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
    '2. Lay the page out to match `screenshots/full-1440.png`, then check `full-1024/768/390.png` and make it responsive.',
    '3. Keep the semantics in `A11Y.md` (one `<main>`, a sensible heading outline, `alt` on images, names on icon controls, `lang` on `<html>`) and fix the issues it lists.',
    own ? '' : '4. Use **placeholder branding** — do not reproduce the original logos, names, photos or copy.',
    '',
    '## Files',
    '- `tokens.css` — design tokens. `DESIGN-SYSTEM.md` — the framework detection. `A11Y.md` — the accessibility pass. `spec.json` — everything, machine-readable. `screenshots/` — the page at 1440/1024/768/390 px.',
    '',
  ].filter(l => l !== '');
  return out.join('\n') + '\n';
}

function readmeMd(spec) {
  return [
    `# Rebuild kit — ${spec.source.host}`, '',
    `Made by **Mochi CLI** (quick scan) on ${spec.source.scannedAt}.`, '',
    'Start with **PROMPT.md**, then **tokens.css** and the **screenshots/**. `DESIGN-SYSTEM.md`, `A11Y.md` and `spec.json` have the details.', '',
    `Viewport: ${spec.source.viewport.width}×${spec.source.viewport.height}. Design system: ${spec.designSystem.primary || 'none detected (custom CSS)'}.`, '',
    'The full deep scan (components, states, motion, scroll) is the Mochi browser extension.', '',
  ].join('\n') + '\n';
}

// ——— gather result → the spec (shared by the CLI and the MCP server) ———
export function assembleSpec(g) {
  return {
    tool: 'mochi-cli', title: g.title, source: g.source,
    designSystem: detectDesignSystem(g.dsSignals),
    tokens: shapeTokens(g.rawTokens),
    a11y: g.a11y,
    screenshots: g.screenshots.map(s => s.name),
  };
}

// ——— assemble every file, then the zip bytes ———
export function buildKit(spec, screenshots) {
  const files = [
    { name: 'PROMPT.md', data: promptMd(spec) },
    { name: 'README.md', data: readmeMd(spec) },
    { name: 'tokens.css', data: tokensCss(spec.tokens) },
    { name: 'DESIGN-SYSTEM.md', data: designSystemMd(spec.designSystem) },
    { name: 'A11Y.md', data: a11yMd(spec.a11y) },
    { name: 'spec.json', data: JSON.stringify(spec, null, 2) },
    ...screenshots.map(s => ({ name: `screenshots/${s.name}`, data: s.data })),
  ];
  return { files, bytes: zip.build(files) };
}

export { detectDesignSystem };

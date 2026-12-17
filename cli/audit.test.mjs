/*
 * Mochi CLI design-audit test. Pure — no browser. Checks the adapter over the
 * extension's audit.js (grading + findings) and that AUDIT.md lands in the kit.
 *   node cli/audit.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { auditFile, buildKit } from './kit.mjs';

const require = createRequire(import.meta.url);
const zip = require('../src/deep-scan/zip.js');

// Tokens with problems the audit should catch: near-duplicate colours, a value
// off the spacing grid, and too many type sizes.
const tokens = {
  customProperties: { '--brand': '#5b4cf0' },
  colors: {
    roles: [{ role: 'text', hex: '#111111' }, { role: 'accent', hex: '#5b4cf0' }],
    backgrounds: ['#ffffff', '#fefefe'],          // #ffffff ≈ #fefefe → should fold
    text: ['#111111', '#121212'],                 // #111111 ≈ #121212 → should fold
    border: ['#e6e6ef'],
  },
  typography: { families: ['Inter'], scale: [11, 12, 13, 14, 16, 20, 24, 32, 40].map(n => ({ size: `${n}px`, lineHeight: 'normal', weight: '400' })) },
  spacing: { base: 8, scale: [8, 16, 24, 13] },   // 13 is off the 8px grid
  radius: ['12px'], shadows: ['0 8px 24px rgba(0,0,0,.1)'],
};
const a11y = {
  lang: 'en',
  headings: { h1Count: 1, outline: [{ level: 1, text: 'Hi' }] },
  images: { total: 2, missingAlt: 1 },
  controls: { total: 5, unnamed: 2 },
  landmarks: { main: true, nav: 1 },
  contrast: { checked: 10, failAA: 3, worst: { ratio: 1.8, text: 'faint', fg: 'rgb(170,170,170)', bg: 'rgb(255,255,255)' } },
};

// ——— pure: auditFile grades and finds ———
const { audit, md } = auditFile(tokens, a11y, false);
assert.ok(/^[A-F]$/.test(audit.grade), 'an overall letter grade');
assert.ok(audit.consistency.colors.redundant >= 2, `near-duplicate colours folded (got ${audit.consistency.colors.redundant})`);
assert.ok(audit.consistency.spacing.offGrid.includes(13), 'the off-grid 13px spacing value is caught');
assert.ok(audit.consistency.type.steps === 9, 'counts the distinct type sizes');
const areas = new Set(audit.findings.map(f => f.area));
assert.ok(areas.has('colours') && areas.has('spacing') && areas.has('type'), `findings cover colours/spacing/type (got ${[...areas].join(', ')})`);
assert.ok(audit.accessibility && audit.accessibility.missingAlt === 1, 'a11y audit sees the missing alt');
assert.ok(audit.accessibility.unnamedControls === 2, 'a11y audit sees the 2 unnamed controls');
assert.equal(audit.accessibility.contrastChecked, 10, 'contrast sample count flows into the audit');
assert.equal(audit.accessibility.contrastFails, 3, 'contrast AA failures flow into the audit');
assert.match(md, /# Design audit/);
assert.match(md, /Overall: [A-F]/);

// ——— AUDIT.md lands in the kit (buildKit is pure given a spec + screenshots) ———
const spec = {
  tool: 'mochi-cli',
  title: 'Test',
  source: { url: 'https://x.test/', host: 'x.test', viewport: { width: 1440, height: 900 }, ownSite: false, scannedAt: new Date().toISOString(), ms: 1 },
  designSystem: { primary: null, detected: [], note: 'custom CSS' },
  tokens, a11y, screenshots: [],
};
const { bytes } = buildKit(spec, []);
const entries = zip.read(bytes);
assert.ok(entries.some(e => e.name === 'AUDIT.md'), 'AUDIT.md is in the kit');
assert.ok(spec.audit && spec.audit.grade, 'the audit is attached to the spec (→ spec.json)');
assert.match(Buffer.from(entries.find(e => e.name === 'AUDIT.md').data).toString('utf8'), /What to tighten/);

console.log('ok   mochi audit: grading + findings over CLI tokens/a11y, AUDIT.md in the kit');

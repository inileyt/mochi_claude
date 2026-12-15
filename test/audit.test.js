/*
 * Design audit: the pure grading over a collected spec — near-duplicate colour
 * folding, type/spacing/radii/shadow sprawl, the accessibility grade, and the
 * AUDIT.md it writes. All arithmetic, no browser.
 *   node test/audit.test.js
 */
const assert = require('node:assert/strict');

global.Mochi = { deepScan: { addPhase() {}, writers: [] } };
require('../src/deep-scan/audit.js');
const A = global.Mochi.deepAudit;

// ——— colour distance + clustering: near-identical colours fold together ———
assert.ok(A.colorDist('#000000', '#000000') === 0, 'identical = 0');
assert.ok(A.colorDist('#ffffff', '#fefefe') < 16, 'off-white folds');
assert.ok(A.colorDist('#ff0000', '#0000ff') > 100, 'red vs blue far apart');
const cl = A.clusterColors(['#ffffff', '#fefefe', '#111111', '#121212', '#ff0000']);
// white≈offwhite fold, near-blacks fold, red alone → 3 groups from 5 colours.
assert.equal(cl.distinct, 3, `distinct: ${cl.distinct} (${JSON.stringify(cl.groups)})`);
assert.ok(cl.groups.some(g => g.length === 2 && g.includes('#ffffff')), 'white group has the off-white');

// ——— consistency: a deliberately sprawling token set should lose points ———
const sprawl = {
  colors: {
    backgrounds: [{ value: '#ffffff' }, { value: '#fefefe' }, { value: '#fdfdfd' }, { value: '#111111' }],
    text: [{ value: '#222222' }, { value: '#232323' }],
  },
  typography: { scale: [12, 13, 14, 16, 18, 20, 24, 32, 48, 64].map(n => ({ size: n + 'px' })) },
  spacing: { base: 8, scale: [8, 16, 24, 13, 15] },
  radius: [{ value: '2px' }, { value: '4px' }, { value: '6px' }, { value: '8px' }, { value: '12px' }, { value: '999px' }],
  shadows: Array.from({ length: 7 }, (_, i) => ({ value: `0 ${i}px ${i}px rgba(0,0,0,.1)` })),
};
const c = A.auditConsistency(sprawl);
assert.ok(c.score < 80, `sprawl should score below 80, got ${c.score}`);
assert.ok(c.colors.redundant >= 3, `near-dupes folded: redundant ${c.colors.redundant}`);
assert.equal(c.type.steps, 10, 'ten distinct sizes');
assert.deepEqual(c.spacing.offGrid, [13, 15], 'off-grid spacing flagged');
assert.ok(c.findings.some(f => f.area === 'type') && c.findings.some(f => f.area === 'spacing') && c.findings.some(f => f.area === 'colours'), 'findings cover the areas');

// A tidy token set scores high and flags nothing.
const tidy = {
  colors: { backgrounds: [{ value: '#ffffff' }, { value: '#f4f4f5' }], text: [{ value: '#18181b' }] },
  typography: { scale: [14, 16, 20, 28].map(n => ({ size: n + 'px' })) },
  spacing: { base: 8, scale: [8, 16, 24, 32] },
  radius: [{ value: '8px' }], shadows: [{ value: '0 1px 2px rgba(0,0,0,.1)' }],
};
const ct = A.auditConsistency(tidy);
assert.equal(ct.score, 100, `tidy = 100, got ${ct.score}`);
assert.equal(ct.findings.length, 0, 'tidy flags nothing');
assert.equal(ct.grade, 'A');

// ——— accessibility grade from the a11y block ———
const a11y = {
  images: { missingAlt: 2 }, controls: { unnamed: [{}, {}], positiveTabindex: [] },
  contrast: { checked: 100, failAA: 10 }, headings: { h1Count: 1, skippedLevel: false },
  landmarks: { mainCount: 1 }, document: { lang: 'en' },
  issues: ['2 images with no `alt` attribute.', '10 of 100 text samples fail WCAG AA contrast.'],
};
const ac = A.auditA11y(a11y);
// 100 − 8 (missingAlt) − 8 (unnamed) − 6 (10% fail → round(0.1*60)) = 78
assert.equal(ac.score, 78, `a11y score ${ac.score}`);
assert.equal(ac.grade, 'C');
assert.equal(ac.missingAlt, 2);
assert.equal(ac.findings.length, 2);
assert.equal(A.auditA11y(undefined), null, 'no a11y block → null');

// ——— buildAudit: overall blends consistency + a11y, findings ranked warn-first ———
const audit = A.buildAudit({ tokens: sprawl, a11y });
assert.equal(audit.overall, Math.round((c.score + ac.score) / 2), 'overall is the mean');
assert.ok(['A', 'B', 'C', 'D', 'F'].includes(audit.grade));
const sev = audit.findings.map(f => f.severity);
assert.ok(sev.indexOf('warn') <= (sev.lastIndexOf('nit') === -1 ? Infinity : sev.indexOf('nit')) || !sev.includes('nit'), 'warns come before nits');

// Defensive: empty spec must not throw, and overall stays a number.
const empty = A.buildAudit({});
assert.ok(Number.isFinite(empty.overall) && empty.accessibility === null, 'empty spec is safe');

// ——— AUDIT.md: readable, honest, no "undefined" ———
const md = A.auditMd(audit, { source: { ownSite: false } });
assert.match(md, /# Design audit/);
assert.match(md, /\*\*Overall: [A-F]\*\*/);
assert.match(md, /## Design consistency/);
assert.match(md, /## Accessibility/);
assert.match(md, /What to tighten/);
assert.doesNotMatch(md, /undefined|NaN/);
// tidy + no a11y → still valid, says accessibility not measured.
const mdTidy = A.auditMd(A.buildAudit({ tokens: tidy }), { source: { ownSite: true } });
assert.match(mdTidy, /accessibility not measured/);
assert.doesNotMatch(mdTidy, /undefined/);

console.log('ok   design audit: colour folding, consistency, a11y grade, AUDIT.md');

/*
 * Mochi CLI diff test. A pure part (diffSpecs over two synthetic specs) that
 * always runs, then an end-to-end diff of the landing fixture against itself
 * (headless) — which must report no differences.
 *   node cli/diff.test.mjs
 */
import assert from 'node:assert/strict';
import { diffSpecs, diffText, hasChanges } from './diff.mjs';

const specA = {
  source: { url: 'https://a.test/' },
  designSystem: { primary: 'Tailwind' },
  audit: { grade: 'B', overall: 84 },
  tokens: { colors: { roles: [{ role: 'text', hex: '#111' }, { role: 'accent', hex: '#5b4cf0' }] }, typography: { families: ['Inter'] }, spacing: { base: 8 }, radius: ['4px', '8px'] },
  a11y: { lang: 'en', headings: { h1Count: 1 }, images: { missingAlt: 0 }, contrast: { failAA: 0 } },
  components: [{ type: 'button', variant: 'primary' }, { type: 'input' }],
};
const specB = {
  source: { url: 'https://b.test/' },
  designSystem: { primary: 'Bootstrap' },
  audit: { grade: 'A', overall: 92 },
  tokens: { colors: { roles: [{ role: 'text', hex: '#111' }, { role: 'accent', hex: '#e23' }] }, typography: { families: ['Roboto'] }, spacing: { base: 4 }, radius: ['4px'] },
  a11y: { lang: 'en', headings: { h1Count: 2 }, images: { missingAlt: 3 }, contrast: { failAA: 5 } },
  components: [{ type: 'button', variant: 'primary' }, { type: 'card' }],
};

const d = diffSpecs(specA, specB);
assert.ok(d.designSystem.changed && d.designSystem.a === 'Tailwind' && d.designSystem.b === 'Bootstrap', 'design system change caught');
assert.equal(d.grade.delta, 8, 'grade score delta');
assert.deepEqual(d.colors.find(c => c.role === 'accent'), { role: 'accent', a: '#5b4cf0', b: '#e23' }, 'changed accent colour');
assert.ok(!d.colors.some(c => c.role === 'text'), 'unchanged colour role omitted');
assert.deepEqual(d.typography, { added: ['Roboto'], removed: ['Inter'] }, 'font swap');
assert.equal(d.spacing.baseA, 8); assert.equal(d.spacing.baseB, 4);
assert.ok(d.components.added.includes('card') && d.components.removed.includes('input'), 'component add/remove');
assert.ok(!d.components.added.includes('button/primary') && !d.components.removed.includes('button/primary'), 'shared component not in diff');
assert.equal(d.a11y.contrastFailA, 0); assert.equal(d.a11y.contrastFailB, 5);
assert.ok(hasChanges(d), 'hasChanges true when things differ');
assert.match(diffText(d), /Tailwind → Bootstrap/, 'text render shows the arrow');

// identical specs → no changes
const same = diffSpecs(specA, specA);
assert.ok(!hasChanges(same), 'identical specs → no changes');
assert.match(diffText(same), /No meaningful differences/, 'text says no differences');

// ——— end to end: diff the landing fixture against itself → no differences ———
const { scanUrl } = await import('./gather.mjs');
const { assembleSpec, auditFile } = await import('./kit.mjs');
const landing = new URL('../test/deep-scan/landing.html', import.meta.url).href;
const spec = async () => { const g = await scanUrl(landing, { widths: [1024] }); const s = assembleSpec(g); s.audit = auditFile(s.tokens, s.a11y, s.source.ownSite).audit; return s; };
const e2e = diffSpecs(await spec(), await spec());
assert.ok(!hasChanges(e2e), `the same page diffed against itself has no changes (got: ${JSON.stringify(e2e)})`);
assert.equal(e2e.grade.delta, 0, 'same page → zero grade delta');

console.log('ok   mochi diff: structured spec diff (design, grade, colours, fonts, components, a11y) + self-diff is empty end to end');

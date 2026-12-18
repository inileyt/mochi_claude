/*
 * Mochi CLI gate test — pure JSON report + CI gate judging. No browser.
 *   node cli/gate.test.mjs
 */
import assert from 'node:assert/strict';
import { scanReport, crawlReport, evaluateGate, gradeRank } from './gate.mjs';

// ——— grade ranking (worst → best) ———
assert.ok(gradeRank('A') > gradeRank('C') && gradeRank('C') > gradeRank('F'), 'A > C > F');
assert.equal(gradeRank('B+'), gradeRank('B'), 'only the letter matters');
assert.equal(gradeRank('?'), -1, 'unknown grade → -1');

// ——— scanReport: pull the compact shape out of an assembled spec ———
const spec = {
  source: { url: 'https://x.com/' },
  designSystem: { primary: 'Tailwind' },
  audit: { grade: 'B', overall: 84, consistency: { score: 88 }, accessibility: { score: 80 } },
  a11y: { contrast: { checked: 40, failAA: 3, worst: { ratio: 2.1 } } },
  tokens: { colors: { roles: [{}, {}, {}] } },
  components: [{}, {}],
  screenshots: ['full-1440.png'],
};
const r = scanReport(spec);
assert.equal(r.url, 'https://x.com/');
assert.equal(r.grade, 'B');
assert.equal(r.designSystem, 'Tailwind');
assert.equal(r.contrast.failAA, 3);
assert.equal(r.components, 2);
assert.equal(r.colorRoles, 3);

// ——— evaluateGate: min-grade ———
assert.ok(evaluateGate(r, { minGrade: 'C' }).ok, 'B passes min-grade C');
assert.ok(!evaluateGate(r, { minGrade: 'A' }).ok, 'B fails min-grade A');
assert.equal(evaluateGate(r, { minGrade: 'A' }).code, 2, 'gate failure is exit code 2');
assert.ok(evaluateGate(r, { minGrade: 'zzz' }).reasons[0].includes('not a grade'), 'bad grade letter is reported');

// ——— evaluateGate: max-contrast-fails ———
assert.ok(evaluateGate(r, { maxContrastFails: 3 }).ok, '3 fails is within a cap of 3');
assert.ok(!evaluateGate(r, { maxContrastFails: 2 }).ok, '3 fails exceeds a cap of 2');
assert.ok(evaluateGate(r, { maxContrastFails: 0 }).reasons[0].includes('contrast'), 'reason names contrast');

// a threshold with nothing to judge on is simply skipped (no false failure)
const noContrast = scanReport({ ...spec, a11y: {} });
assert.ok(evaluateGate(noContrast, { maxContrastFails: 0 }).ok, 'no contrast data → gate skips the check');

// both thresholds, both failing → both reasons
const both = evaluateGate(r, { minGrade: 'A', maxContrastFails: 0 });
assert.equal(both.reasons.length, 2, 'both failing thresholds are reported');

// ——— crawlReport: contrast summed across pages ———
const site = {
  host: 'x.com',
  plan: { found: 9 },
  designSystem: { primary: 'Bootstrap' },
  audit: { grade: 'A', overall: 92, consistency: { score: 92 } },
  tokens: { colors: { roles: [{}, {}] } },
  components: [{}],
  pages: [
    { url: 'https://x.com/', slug: 'home', a11y: { lang: 'en', images: { missingAlt: 0 }, controls: { unnamed: 1 }, contrast: { checked: 20, failAA: 1 } } },
    { url: 'https://x.com/about', slug: 'about', a11y: { lang: 'en', images: { missingAlt: 2 }, controls: { unnamed: 0 }, contrast: { checked: 15, failAA: 4 } } },
  ],
};
const cr = crawlReport(site);
assert.equal(cr.pages, 2);
assert.equal(cr.found, 9);
assert.equal(cr.contrast.checked, 35, 'contrast checked summed over pages');
assert.equal(cr.contrast.failAA, 5, 'contrast failures summed over pages');
assert.equal(cr.pageList.length, 2);
assert.equal(cr.pageList[1].missingAlt, 2);
assert.ok(!evaluateGate(cr, { maxContrastFails: 4 }).ok, 'site-wide 5 fails exceeds a cap of 4');
assert.ok(evaluateGate(cr, { minGrade: 'A' }).ok, 'site grade A passes min-grade A');

console.log('ok   mochi gate: scan/crawl JSON reports + CI gate thresholds (min-grade, max-contrast-fails)');

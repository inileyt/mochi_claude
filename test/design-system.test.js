/*
 * Design-system detection: the pure scoring over DOM signals — class-name
 * frameworks (Tailwind, Bootstrap, MUI…), runtime CSS-var prefixes, Radix
 * data-attributes, the shadcn/ui combination, and the honest "custom CSS"
 * fallback. No browser.
 *   node test/design-system.test.js
 */
const assert = require('node:assert/strict');

global.Mochi = { deepScan: { addPhase() {}, writers: [] } };
require('../src/deep-scan/design-system.js');
const DS = global.Mochi.deepDesignSystem;

const counts = (...pairs) => Object.fromEntries(pairs.map(p => [p[0], p[1] ?? 1]));

// ——— Tailwind: utilities + variants, high confidence with --tw- ———
const tw = DS.detect({
  classCounts: counts(['flex', 40], ['md:flex', 5], ['hover:bg-blue-500', 3], ['text-sm', 12], ['rounded-lg', 8], ['gap-4', 6], ['px-[13px]', 1]),
  varPrefix: { tw: 30 }, els: 200, utilityish: 120,
});
assert.equal(tw.primary, 'Tailwind CSS');
const twHit = tw.detected.find(d => d.id === 'tailwind');
assert.equal(twHit.confidence, 'high', JSON.stringify(twHit));
assert.ok(twHit.evidence.some(e => /--tw-/.test(e)), 'cites the --tw- variable');
assert.equal(tw.utilityFirst, true);

// Tailwind from the CDN URL alone is still high.
const twCdn = DS.detect({ classCounts: counts(['flex', 2]), urls: ['https://cdn.tailwindcss.com'] });
assert.ok(twCdn.detected.find(d => d.id === 'tailwind')?.confidence === 'high');

// ——— Bootstrap: grid + --bs- ———
const bs = DS.detect({
  classCounts: counts(['container', 3], ['row', 8], ['col-md-6', 10], ['navbar', 1], ['btn-primary', 4], ['d-flex', 7]),
  varPrefix: { bs: 20 },
});
assert.equal(bs.primary, 'Bootstrap');
assert.equal(bs.detected.find(d => d.id === 'bootstrap').confidence, 'high');

// ——— MUI: Mui* classes are decisive ———
const mui = DS.detect({ classCounts: counts(['MuiButton-root', 6], ['MuiBox-root', 10], ['css-1q2w3e', 20]) });
assert.equal(mui.primary, 'Material UI (MUI)');
assert.equal(mui.detected[0].confidence, 'high');

// ——— Chakra / Ant via var prefix or class prefix ———
assert.equal(DS.detect({ classCounts: counts(['chakra-button', 3]), varPrefix: { chakra: 9 } }).primary, 'Chakra UI');
assert.equal(DS.detect({ classCounts: counts(['ant-btn', 3], ['ant-row', 2]) }).primary, 'Ant Design');

// ——— Bulma: is-/has- modifiers + blocks, no runtime vars ———
const bulma = DS.detect({ classCounts: counts(['hero', 1], ['is-primary', 4], ['has-text-centered', 2], ['columns', 1]) });
assert.equal(bulma.primary, 'Bulma');
assert.equal(bulma.detected[0].confidence, 'medium');

// ——— shadcn/ui = Tailwind + Radix, surfaced first ———
const shad = DS.detect({
  classCounts: counts(['flex', 20], ['md:grid', 4], ['text-sm', 8], ['rounded-md', 5], ['gap-2', 6]),
  varPrefix: { tw: 10 }, radix: 5, stateAttr: 8,
});
assert.equal(shad.detected[0].id, 'shadcn', 'shadcn floats to the top');
assert.ok(shad.detected.some(d => d.id === 'tailwind') && shad.detected.some(d => d.id === 'radix'), 'both parts still listed');

// Radix alone (no Tailwind) → Radix, no shadcn claim.
const radixOnly = DS.detect({ classCounts: counts(['Dialog', 1]), radix: 4, stateAttr: 6 });
assert.ok(radixOnly.detected.some(d => d.id === 'radix') && !radixOnly.detected.some(d => d.id === 'shadcn'));

// ——— custom CSS: nothing matches → honest fallback, not a false positive ———
const custom = DS.detect({ classCounts: counts(['site-header', 3], ['hero-title', 1], ['product-card', 6], ['cta', 2]), varPrefix: { color: 4, space: 3 } });
assert.equal(custom.detected.length, 0, JSON.stringify(custom.detected));
assert.equal(custom.primary, null);
assert.equal(custom.evidence, 'unknown');
assert.match(custom.note, /custom\/hand-written|plain CSS/);

// Defensive: empty / partial signals must not throw.
assert.equal(DS.detect({}).primary, null);
assert.equal(DS.detect(undefined === undefined ? {} : {}).detected.length, 0);

// Every detected entry drops the internal score and keeps evidence.
for (const d of tw.detected) { assert.ok(!('score' in d) && Array.isArray(d.evidence) && d.name, JSON.stringify(d)); }

console.log('ok   design system: Tailwind/Bootstrap/MUI/Chakra/Ant/Bulma, shadcn combo, custom fallback');

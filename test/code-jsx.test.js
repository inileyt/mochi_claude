/*
 * React/JSX component generation: the pure step from a collected spec to
 * runnable React function components — buttons collapsed into one <Button
 * variant size>, inputs into <Field>, every other block its own component,
 * all on the same class names as components.css. String-building, no browser.
 *   node test/code-jsx.test.js
 */
const assert = require('node:assert/strict');

global.Mochi = { deepScan: { addPhase() {}, writers: [] } };
require('../src/deep-scan/code.js'); // provides Mochi.deepCode (classFor, uniqueComponents)
require('../src/deep-scan/jsx.js');
const J = global.Mochi.deepJsx;
const C = global.Mochi.deepCode;

// ——— pascal: a class name → a React component name ———
assert.equal(J.pascal('btn-primary'), 'BtnPrimary');
assert.equal(J.pascal('field'), 'Field');
assert.equal(J.pascal('pricing-card'), 'PricingCard');
assert.equal(J.pascal(''), 'Component');

// ——— jsxText: safe text stays plain, risky text becomes a quoted expression ———
assert.equal(J.jsxText('Primary action'), 'Primary action');
assert.equal(J.jsxText('<b>x</b>'), '{"<b>x</b>"}', 'tags are quoted, not rendered as JSX');
assert.equal(J.jsxText('a {b} c'), '{"a {b} c"}', 'braces are quoted');

// ——— the scan used across the assertions ———
const scan = {
  spec: {
    source: { ownSite: false },
    components: [
      { id: 'b1', type: 'button', variant: 'primary', styles: { color: '#fff' }, text: '[12 chars]' },
      { id: 'b2', type: 'button', variant: 'secondary', size: { name: 'large', h: 48 }, styles: { color: '#333' } },
      { id: 'b3', type: 'button', variant: 'primary', styles: { color: '#fff' } }, // dup class → folded by uniqueComponents
      { id: 'i1', type: 'input', styles: { border: '1px solid #ccc' } },
      { id: 'c1', type: 'repeated', name: 'Pricing Card', count: 3, styles: { border: '1px solid #eee' } },
    ],
    states: { interactive: [] },
  },
};

// ——— buttonComponent: one component, class built the code.js way, default variant primary ———
const buttons = C.uniqueComponents(scan).filter(c => c.type === 'button');
const btn = J.buttonComponent(buttons, false);
assert.match(btn, /export function Button\(\{ variant = "primary", size = 'medium'/, 'single Button, primary default');
assert.match(btn, /\['btn', variant, size && size !== 'medium' \? size : null\]\.filter\(Boolean\)\.join\('-'\)/, 'class is built the code.js way');
assert.match(btn, /Detected variants: primary, secondary · size: large/, 'comment lists what was detected');
assert.match(btn, /children \?\? "Primary action"/, 'non-own-site uses a generic label, not leaked copy');
assert.equal(J.buttonComponent([], false), null, 'no buttons → no component');

// The class the component builds must match code.js classFor for the same inputs.
assert.equal(C.classFor({ type: 'button', variant: 'primary' }), 'btn-primary');
assert.equal(C.classFor({ type: 'button', variant: 'secondary', size: { name: 'large' } }), 'btn-secondary-large');

// ——— fieldComponent ———
const fld = J.fieldComponent([{ type: 'input' }], false);
assert.match(fld, /export function Field\(\{ className = '', \.\.\.props \}\)/);
assert.match(fld, /className=\{\['field', className\]\.filter\(Boolean\)\.join\(' '\)\}/);
assert.equal(J.fieldComponent([], false), null);

// ——— simpleComponent: a repeated block → its own PascalCase component with a title + children ———
const card = J.simpleComponent({ type: 'repeated', name: 'Pricing Card' }, false);
assert.match(card, /export function PricingCard\(\{ title, className = '', children/);
assert.match(card, /"pricing-card"/);
assert.match(card, /title \?\? "Pricing Card"/);

// ——— componentsJsx: whole file, imports the css, defines each component, ends with <Preview> ———
const file = J.componentsJsx(scan);
assert.match(file, /import '\.\/components\.css';/, 'pairs with components.css');
assert.match(file, /export function Button\(/);
assert.match(file, /export function Field\(/);
assert.match(file, /export function PricingCard\(/);
assert.match(file, /export default function Preview\(\)/, 'renders a preview');
assert.match(file, /<Button variant="primary" \/>/, 'preview shows the primary button');
assert.match(file, /<Button variant="secondary" size="large" \/>/, 'preview shows the sized variant');
assert.match(file, /<Field \/>/);
assert.match(file, /<PricingCard \/>/);
assert.doesNotMatch(file, /undefined|NaN/);
// Empty page → a comment, not a crash.
assert.match(J.componentsJsx({ spec: { components: [] } }), /No components were detected/);

// Own-site label flows through to the button text.
const own = J.componentsJsx({ spec: { source: { ownSite: true }, components: [{ id: 'b', type: 'button', variant: 'primary', text: 'Buy now', styles: {} }], states: { interactive: [] } } });
assert.match(own, /children \?\? "Buy now"/, 'own site uses the real label');

// ——— the writer: emits components.jsx only when components exist ———
const writer = global.Mochi.deepScan.writers[global.Mochi.deepScan.writers.length - 1];
assert.deepEqual(writer({ spec: { components: [] } }), [], 'no components → writes nothing');
const files = writer(scan);
assert.deepEqual(files.map(f => f.name), ['components.jsx']);
assert.ok(files[0].data.includes('export function Button('));

console.log('ok   React/JSX: pascal, Button/Field/block components, same classes, preview, writer');

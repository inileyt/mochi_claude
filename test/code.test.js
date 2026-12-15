/*
 * Component code generation: the pure step from a collected spec to runnable
 * CSS + a preview page — class naming, token substitution, measured states,
 * de-duplication. All string-building, no browser.
 *   node test/code.test.js
 */
const assert = require('node:assert/strict');

global.Mochi = { deepScan: { addPhase() {}, writers: [] } };
require('../src/deep-scan/code.js');
const C = global.Mochi.deepCode;

// ——— classFor: one stable, self-contained class per component ———
assert.equal(C.classFor({ type: 'button', variant: 'primary' }), 'btn-primary');
assert.equal(C.classFor({ type: 'button', variant: 'secondary' }), 'btn-secondary');
assert.equal(C.classFor({ type: 'button', variant: 'ghost', size: { name: 'small' } }), 'btn-ghost-small');
assert.equal(C.classFor({ type: 'button', variant: 'primary', size: { name: 'medium' } }), 'btn-primary', 'medium size is not suffixed');
assert.equal(C.classFor({ type: 'input' }), 'field');
assert.equal(C.classFor({ type: 'repeated', name: 'Pricing Card' }), 'pricing-card');

// ——— componentCss: own rule uses tokens where matched, states from measurement ———
const btn = {
  id: 'b1', type: 'button', variant: 'primary',
  styles: { 'background-color': '#3b5bff', color: '#ffffff', padding: '8px 16px', 'border-radius': '8px' },
  tokens: { 'background-color': 'var(--color-accent)', color: 'var(--color-on-accent)' },
};
const stateEntry = {
  component: 'b1',
  states: {
    hover: { changes: { 'background-color': { from: '#3b5bff', to: '#2f49cc' } } },
    focus: { changes: { 'box-shadow': { from: 'none', to: '0 0 0 3px rgba(59,91,255,.4)' } } },
    active: { changes: {} }, // empty → no rule
  },
};
const css = C.componentCss(btn, stateEntry);
assert.match(css, /\.btn-primary \{/);
assert.match(css, /background-color: var\(--color-accent\);/, 'token substituted');
assert.match(css, /color: var\(--color-on-accent\);/);
assert.match(css, /padding: 8px 16px;/, 'untokened value kept literal');
assert.match(css, /\.btn-primary:hover \{[^}]*background-color: #2f49cc;/, 'hover from measurement');
assert.match(css, /\.btn-primary:focus-visible \{[^}]*box-shadow:/, 'focus uses :focus-visible');
assert.doesNotMatch(css, /:active/, 'empty active state writes no rule');

// No state entry → just the base rule, no throw.
const bare = C.componentCss({ type: 'input', styles: { border: '1px solid #ccc' } }, undefined);
assert.match(bare, /\.field \{[^}]*border: 1px solid #ccc;/);
assert.doesNotMatch(bare, /:hover|:focus|:active/);

// ——— componentMarkup: clean, single-class, escaped ———
assert.equal(C.componentMarkup({ type: 'button', variant: 'primary' }, false), '<button class="btn-primary" type="button">Primary action</button>');
assert.equal(C.componentMarkup({ type: 'button', variant: 'primary', text: 'Buy now' }, true), '<button class="btn-primary" type="button">Buy now</button>', 'own site uses real label');
assert.equal(C.componentMarkup({ type: 'button', variant: 'primary', text: '[icon]' }, true), '<button class="btn-primary" type="button">Primary action</button>', 'bracketed placeholder text is ignored');
assert.match(C.componentMarkup({ type: 'input' }, false), /^<input class="field" type="text" placeholder="Text input">$/);
assert.match(C.componentMarkup({ type: 'repeated', name: 'Card' }, false), /<div class="card">[\s\S]*<h3>Card<\/h3>/);
assert.match(C.componentMarkup({ type: 'button', variant: 'primary', text: '<b>x</b>' }, true), /&lt;b&gt;x&lt;\/b&gt;/, 'label is html-escaped');

// ——— uniqueComponents: duplicate measurements of one variant collapse ———
const scan = {
  spec: {
    source: { ownSite: false },
    components: [
      btn,
      { id: 'b2', type: 'button', variant: 'primary', styles: { color: '#fff' } }, // same class → folded
      { id: 'b3', type: 'button', variant: 'secondary', styles: { color: '#333' }, count: 4 },
      { id: 'i1', type: 'input', styles: { border: '1px solid #ccc' } },
    ],
    states: { interactive: [stateEntry] },
  },
};
const uniq = C.uniqueComponents(scan);
assert.equal(uniq.length, 3, `3 distinct classes from 4 components, got ${uniq.length}`);
assert.deepEqual(uniq.map(C.classFor), ['btn-primary', 'btn-secondary', 'field']);

// ——— componentsCss: whole stylesheet, states wired by component id ———
const sheet = C.componentsCss(scan);
assert.match(sheet, /@import "tokens.css"|tokens\.css/, 'points at tokens.css');
assert.match(sheet, /\.btn-primary \{/);
assert.match(sheet, /\.btn-primary:hover \{/, 'state joined to its component');
assert.match(sheet, /\.btn-secondary \{/);
assert.match(sheet, /\.field \{/);
assert.doesNotMatch(sheet, /undefined|NaN/);
// Empty components → a comment, not a crash.
assert.match(C.componentsCss({ spec: { components: [] } }), /No components were detected/);

// ——— componentsHtml: a real preview page linking both stylesheets ———
const html = C.componentsHtml(scan);
assert.match(html, /^<!doctype html>/);
assert.match(html, /<link rel="stylesheet" href="tokens.css">/);
assert.match(html, /<link rel="stylesheet" href="components.css">/);
assert.match(html, /<button class="btn-primary"/);
assert.match(html, /<input class="field"/);
assert.match(html, /·×4/, 'repeated count shown');
assert.match(html, /placeholders/, 'non-own-site preview says labels are placeholders');
assert.doesNotMatch(html, /undefined|NaN/);

// ——— the writer: emits both files only when components exist ———
const writer = global.Mochi.deepScan.writers[global.Mochi.deepScan.writers.length - 1];
assert.deepEqual(writer({ spec: { components: [] } }), [], 'no components → writes nothing');
const files = writer(scan);
assert.deepEqual(files.map(f => f.name), ['components.css', 'components.html']);
assert.ok(files[0].data.includes('.btn-primary {') && files[1].data.includes('<!doctype html>'));

console.log('ok   component code: classFor, css + tokens + states, markup, dedupe, preview page');

/* Deep Scan combine: pages of one site vs. different sites → one zip layout.   node test/deep-combine.test.js */
const assert = require('node:assert/strict');
globalThis.Mochi = { deepScan: {} };
require('../src/deep-scan/combine.js');
const { combine } = globalThis.Mochi.deepScan;

const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
function entry(host, path, title) {
  return {
    host, path, title, at: `2026-12-04T00:00:0${path.length}Z`,
    spec: { structure: { regions: [{ name: 'Header' }, { name: 'Hero' }, { name: 'Footer' }] } },
    files: [
      { name: 'SPEC.md', data: `# ${host}${path}` },
      { name: 'PROMPT.md', data: 'per-page prompt' },
      { name: 'tokens.css', data: ':root{--x:1}' },
      { name: 'spec.json', data: '{}' },
      { name: 'screenshots/full.png', data: png },
    ],
  };
}
const names = fs => fs.map(f => f.name);

// One site, several pages → shared tokens at root, a folder per page, shared layout detected.
{
  const files = combine([entry('shop.com', '/', 'Home'), entry('shop.com', '/about', 'About')]);
  const n = names(files);
  assert.ok(n.includes('tokens.css'), 'site tokens deduped to root');
  assert.ok(n.includes('SITE.md') && n.includes('PROMPT.md'), 'root SITE/PROMPT');
  assert.ok(n.includes('pages/home/SPEC.md') && n.includes('pages/about/SPEC.md'), 'a folder per page: ' + n.join(','));
  assert.ok(!n.includes('pages/home/tokens.css'), 'per-page tokens deduped away for one site');
  assert.ok(n.includes('pages/home/screenshots/full.png'), 'screenshots kept per page');
  const site = files.find(f => f.name === 'SITE.md').data;
  assert.ok(/whole-site rebuild/.test(site) && /Header, Hero, Footer/.test(site), 'shared layout named: ' + site.slice(0, 200));
}

// Different sites → no root tokens, each folder self-contained, slug carries the host.
{
  const files = combine([entry('shop.com', '/', 'Shop'), entry('blog.io', '/', 'Blog')]);
  const n = names(files);
  assert.ok(!n.includes('tokens.css'), 'no shared root tokens across different sites');
  assert.ok(n.some(x => /^pages\/shop-com-/.test(x)) && n.some(x => /^pages\/blog-io-/.test(x)), 'host in folder name: ' + n.join(','));
  assert.ok(n.includes('pages/shop-com-home/tokens.css'), 'each site keeps its own tokens');
  const site = files.find(f => f.name === 'SITE.md').data;
  assert.ok(/different sites/.test(site) && /2 sites/.test(site), 'SITE.md notes different sites: ' + site.slice(0, 120));
}

console.log('ok   deep-combine: one site (shared) and different sites (self-contained)');

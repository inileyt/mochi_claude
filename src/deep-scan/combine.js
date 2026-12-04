/*
 * Mochi — Deep Scan: combine several scanned pages of one site into a single rebuild. Shared site tokens go
 * to the root, each page gets its own folder (pages/<slug>/…), the header/footer that appear on every page
 * are called out as a shared layout, and a site-level SITE.md + PROMPT.md tell an AI how to assemble the
 * whole thing (routing, one shared layout, per-page content).
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;
  const DEDUPE = new Set(['tokens.css', 'tailwind.config.js']); // site-wide → kept once at the root

  const clean = s => String(s || '').toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  function slugFor(path, taken, hostPrefix) {
    const pathPart = clean(String(path || '/').split('?')[0].replace(/\/+$/, '').split('/').pop()) || 'home';
    let base = (hostPrefix ? `${clean(hostPrefix)}-${pathPart}` : pathPart) || 'home';
    let s = base, i = 2;
    while (taken.has(s)) s = `${base}-${i++}`;
    taken.add(s); return s;
  }

  /** entries → [{ name, data }] for one combined zip. */
  function combine(entries) {
    const taken = new Set();
    const hosts = [...new Set(entries.map(e => e.host))];
    const multiHost = hosts.length > 1; // different sites → fold the host into each folder name
    const pages = entries.map(e => ({ slug: slugFor(e.path, taken, multiHost ? e.host : null), e }));
    const files = [];
    for (const { slug, e } of pages) for (const f of e.files) {
      if (DEDUPE.has(f.name)) continue; // deduped to root
      files.push({ name: `pages/${slug}/${f.name}`, data: f.data });
    }
    // Site-wide tokens from the first page (they're normally the same across one site; with several sites
    // each page keeps its own tokens in its folder and nothing is deduped to the root).
    if (!multiHost) for (const n of DEDUPE) { const f = entries[0].files.find(x => x.name === n); if (f) files.push({ name: n, data: f.data }); }
    else for (const { slug, e } of pages) for (const n of DEDUPE) { const f = e.files.find(x => x.name === n); if (f) files.push({ name: `pages/${slug}/${n}`, data: f.data }); }
    // Regions that appear on every page = the shared layout — only meaningful within one site.
    const names = entries.map(e => new Set((e.spec?.structure?.regions || []).map(r => r.name)));
    const shared = (!multiHost && names.length) ? [...names[0]].filter(n => names.every(s => s.has(n))) : [];
    files.push({ name: 'SITE.md', data: siteMd(pages, shared, multiHost, hosts) });
    files.push({ name: 'PROMPT.md', data: sitePrompt(pages, shared, multiHost, hosts) });
    return files;
  }

  const host = pages => pages[0]?.e.host || 'site';
  function siteMd(pages, shared, multiHost, hosts) {
    const L = [];
    L.push(multiHost
      ? `# Combined rebuild spec — ${pages.length} pages across ${hosts.length} sites`
      : `# ${host(pages)} — whole-site rebuild spec (${pages.length} pages)`, '');
    L.push(multiHost
      ? 'Made by Mochi Deep Scan by combining deep scans of different sites. Each page/site has its own folder with its own tokens, SPEC.md and screenshots.'
      : 'Made by Mochi Deep Scan by combining several pages of one site. Shared site tokens are at the root; each page has its own folder.', '');
    L.push(multiHost ? '## Pages & sites' : '## Pages', '');
    for (const { slug, e } of pages) L.push(`- \`${e.host}${e.path}\`${e.title ? ` — ${e.title}` : ''} → \`pages/${slug}/\``);
    if (!multiHost) {
      L.push('', '## Shared layout', '');
      L.push(shared.length
        ? `These regions appear on **every** page — build them **once** as a shared layout/template and reuse them: **${shared.join(', ')}**.`
        : 'No region was common to every page; compare the per-page specs and factor out whatever repeats (usually the header and footer).');
      L.push('', '## Site tokens', '', 'Colours, type, spacing and radius are shared site-wide: `tokens.css` and `tailwind.config.js` at the root (taken from the first page). Each page folder keeps its own `SPEC.md`, `spec.json`, `PROMPT.md`, screenshots and (for your own site) `source.*`.', '');
    } else {
      L.push('', '## Note', '', 'These are **different sites**, so there is no shared layout or shared tokens — each folder is a self-contained page spec (its own `tokens.css`, `SPEC.md`, `PROMPT.md`, screenshots). Build each one from its folder.', '');
    }
    return L.join('\n');
  }
  function sitePrompt(pages, shared, multiHost, hosts) {
    const L = [];
    if (multiHost) {
      L.push(`# Rebuild ${pages.length} pages from ${hosts.length} different sites`, '');
      L.push('Each folder under `pages/` is a **self-contained page from a different site** — its own tokens, SPEC.md, PROMPT.md and screenshots. There is no shared layout or shared tokens across them.', '');
      L.push('## Build each one', '', 'For every folder, read its `PROMPT.md` and `SPEC.md` and rebuild that page exactly — layout, states, animation, scroll — matching its own screenshots. Keep each page\'s own tokens; do not mix styles between sites.', '');
      for (const { slug, e } of pages) L.push(`- \`pages/${slug}/\` — ${e.host}${e.path}${e.title ? ` (${e.title})` : ''}`);
      L.push('', '## Acceptance', '', `- All ${pages.length} pages are rebuilt, each faithful to its own folder and screenshots.`, '');
      return L.join('\n');
    }
    L.push(`# Rebuild ${host(pages)} — ${pages.length} pages, one site`, '');
    L.push('You are given several pages of one website, each fully specced in its own folder. Build them as **one project**, not ' + pages.length + ' separate pages.', '');
    L.push('## 1. One shared layout', '', shared.length
      ? `Build the shared layout first — **${shared.join(', ')}** appear on every page. Make it a single layout/template component and wrap every page in it. Take its exact spec from any page's \`pages/<slug>/SPEC.md\`.`
      : 'Factor out the header and footer (and anything else that repeats across pages) into one shared layout, then wrap every page in it.', '');
    L.push('## 2. Site tokens', '', 'Use the root `tokens.css` / `tailwind.config.js` for colours, type, spacing and radius everywhere — do not redefine them per page.', '');
    L.push('## 3. Routing', '', 'Set up a route for each page:', '');
    for (const { slug, e } of pages) L.push(`- \`${e.path}\` → \`pages/${slug}/\``);
    L.push('', '## 4. Each page', '', 'For every page, read its `pages/<slug>/PROMPT.md` and `SPEC.md` and build its **unique** content inside the shared layout — every section, state, animation and scroll effect listed there (nothing is optional). Match each page against its own `pages/<slug>/screenshots/`.', '');
    L.push('## 5. Branding & content', '', 'Follow each page\'s own PROMPT.md for placeholder vs. real content (own-site pages keep the real text/images; others use placeholders).', '');
    L.push('## Acceptance', '', `- All ${pages.length} routes exist and render inside the one shared layout.`, '- The shared header/nav/footer is defined once and identical on every page.', '- Each page matches its screenshots and its SPEC.md (layout, states, motion, scroll).', '');
    return L.join('\n');
  }

  D.combine = combine;
  D.combineName = entries => {
    const hosts = [...new Set((entries || []).map(e => e.host))];
    return hosts.length > 1 ? `rebuild-${hosts.length}-sites.zip` : `rebuild-site-${clean(entries?.[0]?.host) || 'site'}.zip`;
  };
  Mochi.deepCombine = { combine, slugFor };
})();

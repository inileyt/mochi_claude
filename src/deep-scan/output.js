/*
 * Mochi — Deep Scan output: the files of the rebuild spec and the results panel.
 * Mochi.deepScan.writers: functions scan → [{ name, data }] (spec.json, SPEC.md, PROMPT.md, tokens…),
 * added by src/deep-scan/spec-*.js. The zip is built here (src/deep-scan/zip.js) and downloaded.
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;
  D.writers = D.writers || [];
  D.views = D.views || []; // functions (scan, h, t) → element: sections of the results panel

  const slug = s => String(s || 'page').toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'page';
  const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  D.zipName = scan => `rebuild-spec-${slug(scan.host)}-${day()}.zip`;

  /** Every file of the spec, in zip order (screenshots get their placeholders painted on, unless own site). */
  D.files = async scan => {
    const files = [];
    for (const w of D.writers) { try { files.push(...(w(scan) || [])); } catch (err) { scan.spec.notes.push(`A part of the output failed: ${err.message}`); } }
    if (!files.some(f => f.name === 'spec.json')) files.push({ name: 'spec.json', data: JSON.stringify(scan.spec, null, 2) });
    for (const s of scan.shots) {
      if (!s.redacted) { s.data = scan.opts.ownSite || !D.redactShot ? s.data : await D.redactShot(s); s.redacted = true; }
      files.push({ name: `screenshots/${s.name}`, data: s.data });
    }
    return files;
  };

  // Save a Blob via a temporary object-URL link. The object URL must stay alive
  // until the browser has finished copying the blob to disk; revoking too early
  // truncates a large download. So the lifetime scales with the file size
  // (≥60s, ~1s per MB, capped at 10 min) instead of a fixed short timer — a big
  // rebuild zip (many full-page screenshots) can take a while to flush.
  function saveBlob(blob, name, ctx) {
    const url = URL.createObjectURL(blob);
    const a = Mochi.ui.h('a', { href: url, download: name, style: { display: 'none' } });
    ctx.companion.shadow.append(a);
    a.click();
    const ms = Math.min(600000, Math.max(60000, Math.round(blob.size / 1e6) * 1000));
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, ms);
    ctx.actions?.downloaded?.(name);
    return { name, bytes: blob.size };
  }

  D.download = async (scan, ctx) => saveBlob(Mochi.zip.blob(await D.files(scan)), D.zipName(scan), ctx);

  /** The pocket keeps the short version (the screenshots are too big for browser storage: the zip is the download). */
  async function toPocket(scan) {
    if (!Mochi.pocket || !D.pasteText) return null;
    const roles = scan.spec.tokens?.colors?.roles || [];
    return Mochi.pocket.add({
      v: 1, id: `deep_${Date.now().toString(36)}`, kind: 'deep', url: location.href.split('#')[0], host: scan.host, title: scan.opts.ownSite ? (document.title || scan.host).slice(0, 120) : D.zipName(scan),
      at: new Date().toISOString(), colors: roles.map(c => ({ hex: c.hex, role: c.role })), vibe: [{ id: 'deep', label: Mochi.t('deep.pocketChip') }],
      paste: D.pasteText(scan), zipName: D.zipName(scan),
    }, { offered: true });
  }
  /** Pocket → "Formats" on a deep scan: the short version to copy. */
  D.showPaste = (entry, ctx) => {
    const { h } = Mochi.ui;
    ctx.panel.open(Mochi.t('deep.title'), entry.zipName || entry.host, h('div', { class: 'deep deep-results' }, h('p', { class: 'note', text: Mochi.t('deep.pasteNote') }), h('pre', { text: entry.paste || '' })),
      h('div', { class: 'row' }, h('button', { class: 'px-btn primary', type: 'button', onclick: async () => { await Mochi.ui.copyText(entry.paste || '', ctx.companion.shadow); ctx.actions?.copied?.(Mochi.t('deep.summary')); } }, Mochi.t('deep.copySummary'))));
  };

  /** Build + download one zip that combines every page saved in this site's project. */
  D.combineDownload = async ctx => {
    const entries = await D.project.list();
    if (!entries.length) return null;
    const name = D.combineName(entries);
    saveBlob(Mochi.zip.blob(D.combine(entries)), name, ctx);
    return { name, pages: entries.length };
  };

  /** The "site project" controls in the results panel: add this page, combine, clear. Self-updating. */
  function projectSection(scan, ctx) {
    const { h } = Mochi.ui, t = Mochi.t;
    const row = h('div', { class: 'row deep-project' });
    async function refresh(sayAdded) {
      let n = 0; try { n = await D.project.count(); } catch (_) { /* no IndexedDB */ }
      const kids = [h('button', { class: 'px-btn', type: 'button', 'data-act': 'deep-add', onclick: async ev => { ev.currentTarget.disabled = true; try { await D.project.add(scan); } catch (_) { /* ignore */ } refresh(true); } }, t('deep.addPage'))];
      if (n >= 2) kids.push(h('button', { class: 'px-btn primary', type: 'button', 'data-act': 'deep-combine', onclick: () => D.combineDownload(ctx).catch(() => {}) }, t('deep.combine', { n })));
      if (n >= 1) kids.push(h('button', { class: 'px-btn', type: 'button', 'data-act': 'deep-clear', onclick: async () => { await D.project.clear().catch(() => {}); refresh(); } }, t('deep.clearProject')));
      row.replaceChildren(h('span', { class: 'note', text: n ? t('deep.projectCount', { n }) : t('deep.projectHint') }), ...kids);
      if (sayAdded) ctx.companion?.say?.(t('deep.pageAdded'), 2800);
    }
    refresh();
    return h('section', { class: 'deep-sec', 'data-sec': 'project' }, h('h4', { text: t('deep.h.project') }), row);
  }
  D.projectSection = projectSection;

  const WISHES_KEY = 'mochi.deepWishes';
  /** A box where you tell the AI what YOU want for the rebuild (stack, changes, brand) — it goes into PROMPT.md and is remembered for next time. */
  function wishesSection(scan, saved) {
    const { h } = Mochi.ui, t = Mochi.t;
    const area = h('textarea', { class: 'deep-wishes', rows: '3', placeholder: t('deep.wishesHint'), spellcheck: 'false', style: { width: '100%', boxSizing: 'border-box', resize: 'vertical', font: 'inherit' } });
    area.value = saved || '';
    area.oninput = () => { scan.userNotes = area.value; Mochi.store.set(WISHES_KEY, area.value).catch(() => {}); };
    return h('section', { class: 'deep-sec', 'data-sec': 'wishes' },
      h('h4', { text: t('deep.h.wishes') }),
      h('p', { class: 'note', text: t('deep.wishesNote') }),
      area);
  }
  D.WISHES_KEY = WISHES_KEY;

  D.finish = async (scan, ctx) => {
    const { h } = Mochi.ui;
    const t = Mochi.t;
    try { await toPocket(scan); } catch (_) { /* the pocket is a bonus */ }
    let saved = '';
    try { saved = (await Mochi.store.get(WISHES_KEY, '')) || ''; } catch (_) { /* no store, no profile */ }
    scan.userNotes = saved; // the remembered profile applies even if you don't touch the box
    const sections = D.views.map(v => { try { return v(scan, h, t); } catch (_) { return null; } }).filter(Boolean);
    const body = h('div', { class: 'deep deep-results' },
      h('p', { text: t('deep.doneText', { s: Math.round((scan.spec.source.ms || 0) / 1000), shots: scan.shots.length }) }),
      wishesSection(scan, saved),
      projectSection(scan, ctx),
      ...sections);
    const footer = h('div', { class: 'row' },
      h('button', { class: 'px-btn primary', type: 'button', 'data-act': 'deep-download', onclick: () => D.download(scan, ctx) }, `⤓ ${t('deep.download')}`),
      D.pasteText ? h('button', { class: 'px-btn', type: 'button', 'data-act': 'deep-copy', onclick: async () => { await Mochi.ui.copyText(D.pasteText(scan), ctx.companion.shadow); ctx.actions?.copied?.(t('deep.summary')); } }, t('deep.copySummary')) : null);
    ctx.panel.open(t('deep.title'), t('deep.doneSub'), body, footer);
    ctx.panel.view = 'deep-results';
  };

  const toB64 = bytes => { let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(bin); };

  Mochi.debugHooks = Mochi.debugHooks || {};
  // Test hook: the zip of the last deep scan, as base64 (local test pages only).
  Mochi.debugHooks.deepZip = async () => {
    const scan = D.last;
    if (!scan) return null;
    const bytes = Mochi.zip.build(await D.files(scan));
    return { name: D.zipName(scan), base64: toB64(bytes) };
  };
  // Test hook: one named file from the last deep scan's kit, as text (local test pages only).
  Mochi.debugHooks.deepFile = async name => {
    const scan = D.last;
    if (!scan) return null;
    const f = (await D.files(scan)).find(x => x.name === name);
    if (!f) return null;
    const data = typeof f.data === 'string' ? f.data : new TextDecoder().decode(f.data);
    return { name, data };
  };
  // Test hook: set the user's wishes on the last scan (so PROMPT.md includes them).
  Mochi.debugHooks.deepSetNotes = text => { if (D.last) D.last.userNotes = text; return !!D.last; };
  // Multi-page project test hooks.
  Mochi.debugHooks.deepProjectAdd = async () => (D.last ? D.project.add(D.last) : null);
  Mochi.debugHooks.deepProjectCount = async () => D.project.count();
  Mochi.debugHooks.deepProjectClear = async () => { await D.project.clear(); return true; };
  Mochi.debugHooks.deepCombine = async () => {
    const entries = await D.project.list();
    if (!entries.length) return null;
    const bytes = Mochi.zip.build(D.combine(entries));
    return { name: D.combineName(entries), base64: toB64(bytes), pages: entries.length };
  };
})();

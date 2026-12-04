/*
 * Mochi — Deep Scan "scan project": collect several deep scans — more pages of one site, or different
 * sites entirely — and combine them into a single zip (shared tokens at the root, a folder per page/site).
 * The scans are kept by the background worker in the extension's own storage, so the project spans different
 * origins (unlike page storage, which is per-site). It's opt-in; "Combine" or "Clear" empties it.
 *
 * Screenshots are bytes (Uint8Array); messages are JSON, so files cross to the worker as base64 and come
 * back decoded here.
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;

  function toB64(bytes) { let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(bin); }
  function fromB64(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  const encFiles = files => files.map(f => (f.data instanceof Uint8Array ? { name: f.name, b64: toB64(f.data) } : { name: f.name, data: f.data }));
  const decFiles = files => files.map(f => ('b64' in f ? { name: f.name, data: fromB64(f.b64) } : f));

  function call(op, payload = {}) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ type: 'mochi-deep-project', op, ...payload }, res => {
          if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
          if (res && res.ok) resolve(res.result); else reject(new Error(res?.error || 'project-failed'));
        });
      } catch (e) { reject(e); }
    });
  }

  async function count() { try { return await call('count'); } catch (_) { return 0; } }
  async function clear() { await call('clear'); }
  async function list() { const rows = await call('list'); return (rows || []).map(r => ({ ...r, files: decFiles(r.files || []) })); }

  /** One project entry from the current scan (files encoded for the worker). */
  async function entryOf(scan) {
    return {
      id: `${scan.host}${location.pathname}${location.search}`,
      path: location.pathname + location.search || '/',
      url: location.href.split('#')[0],
      host: scan.host,
      title: (scan.opts.ownSite && document.title) || scan.spec.structure?.regions?.[0]?.name || location.pathname,
      at: new Date().toISOString(),
      ownSite: !!scan.opts.ownSite,
      spec: scan.spec,
      files: encFiles(await D.files(scan)),
    };
  }
  /** Save the current scan into the project; → the new count. */
  async function add(scan) { await call('save', { entry: await entryOf(scan) }); return count(); }

  D.project = { list, count, clear, add, entryOf };
})();

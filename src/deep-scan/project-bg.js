/*
 * Mochi — Deep Scan "scan project" store, in the background worker. Keeps the collected scans in the
 * extension's own IndexedDB (not any one site's), so a project can span different origins. Content scripts
 * talk to it with { type: 'mochi-deep-project', op }. Files arrive already JSON-safe (text or base64) and
 * are stored as-is; the content script decodes base64 back to bytes when it builds the zip.
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const DB = 'mochi-deep-project', STORE = 'pages';

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function run(mode, fn) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode), s = t.objectStore(STORE);
      let result;
      Promise.resolve(fn(s)).then(r => { result = r; });
      t.oncomplete = () => { db.close(); resolve(result); };
      t.onerror = () => { db.close(); reject(t.error); };
      t.onabort = () => { db.close(); reject(t.error); };
    }));
  }
  const getAll = s => new Promise((res, rej) => { const r = s.getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); });

  const ops = {
    save: async msg => { await run('readwrite', s => s.put(msg.entry)); return true; },
    list: () => run('readonly', s => getAll(s)).then(rows => rows.sort((a, b) => (a.at < b.at ? -1 : 1))),
    count: () => run('readonly', s => getAll(s)).then(rows => rows.length),
    clear: async () => { await run('readwrite', s => s.clear()); return true; },
  };

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (!msg || msg.type !== 'mochi-deep-project') return false;
    const op = ops[msg.op];
    if (!op) { reply({ ok: false, error: 'unknown-op' }); return false; }
    Promise.resolve().then(() => op(msg)).then(result => reply({ ok: true, result }), err => reply({ ok: false, error: String(err && err.message || err) }));
    return true; // async reply
  });

  Mochi.deepProjectStore = ops; // for the local test harness
})();

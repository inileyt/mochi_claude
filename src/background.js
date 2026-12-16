/*
 * Mochi — the toolbar button.
 *
 * Clicking Mochi's icon shows or hides Mochi on the page you're on.
 * On a page where Mochi isn't there yet, it brings Mochi in. That uses
 * Chrome's "activeTab" permission: the extension may touch a page only
 * after you clicked its icon on that page, and only that tab. On claude.ai
 * Mochi is already there, so the click just hides it or brings it back.
 */
const FILES = [
  'src/config.js',
  'src/site.js',
  'src/sites/claude.js',
  'src/sites/chatgpt.js',
  'src/sites/gemini.js',
  'src/store.js',
  'src/i18n.js',
  'src/locales/en.js',
  'src/locales/de.js',
  'src/locales/es.js',
  'src/locales/fr.js',
  'src/locales/hy.js',
  'src/locales/it.js',
  'src/locales/ja.js',
  'src/locales/pt.js',
  'src/locales/ru.js',
  'src/locales/uk.js',
  'src/locales/zh.js',
  'src/sentiment.js',
  'src/art.js',
  'src/styles.js',
  'src/companion.js',
  'src/mood-engine.js',
  'src/chat-watcher.js',
  'src/vibes.js',
  'src/ui-scan.js',
  'src/scan-export.js',
  'src/panel.js',
  'src/menu.js',
  'src/outfits.js',
  'src/outfit-editor.js',
  'src/progress.js',
  'src/characters/mochi.js',
  'src/characters/bunny.js',
  'src/characters/cat.js',
  'src/characters/penguin.js',
  'src/characters/fox.js',
  'src/characters/robot.js',
  'src/characters/bear.js',
  'src/characters/ghost.js',
  'src/characters/cloud.js',
  'src/friends.js',
  'src/colors.js',
  'src/sound.js',
  'src/prompt-coach.js',
  'src/long-chat.js',
  'src/notify.js',
  'src/minigame.js',
  'src/library.js',
  'src/bookmarks.js',
  'src/chat-export.js',
  'src/focus.js',
  'src/explore.js',
  'src/easter-eggs.js',
  'src/changelog.js',
  'src/onboarding.js',
  'src/birthday.js',
  'src/birthday-party.js',
  'src/online.js',
  'src/picker.js',
  'src/pocket.js',
  'src/deep-scan/zip.js',
  'src/deep-scan/cdp.js',
  'src/deep-scan/deep-scan.js',
  'src/deep-scan/safety.js',
  'src/deep-scan/structure.js',
  'src/deep-scan/sheets.js',
  'src/deep-scan/shots.js',
  'src/deep-scan/geometry.js',
  'src/deep-scan/responsive.js',
  'src/deep-scan/scroll.js',
  'src/deep-scan/tokens.js',
  'src/deep-scan/components.js',
  'src/deep-scan/states.js',
  'src/deep-scan/clicks.js',
  'src/deep-scan/pointer.js',
  'src/deep-scan/motion.js',
  'src/deep-scan/jsmotion.js',
  'src/deep-scan/canvas-motion.js',
  'src/deep-scan/text-fx.js',
  'src/deep-scan/details.js',
  'src/deep-scan/media.js',
  'src/deep-scan/source.js',
  'src/deep-scan/libs.js',
  'src/deep-scan/design-system.js',
  'src/deep-scan/theme-variants.js',
  'src/deep-scan/a11y.js',
  'src/deep-scan/audit.js',
  'src/deep-scan/content.js',
  'src/deep-scan/project.js',
  'src/deep-scan/combine.js',
  'src/deep-scan/output.js',
  'src/deep-scan/spec-md.js',
  'src/deep-scan/output-files.js',
  'src/deep-scan/code.js',
  'src/deep-scan/jsx.js',
  'src/deep-scan/results-view.js',
  'src/deep-scan/crawl.js',
  'src/image-scan/colors.js',
  'src/image-scan/palette.js',
  'src/image-scan/target.js',
  'src/image-scan/prompt.js',
  'src/image-scan/scan.js',
  'src/image-scan/hover.js',
  'src/image-scan/langs.js',
  'src/image-scan/card.js',
  'src/image-scan/ask-claude.js',
  'src/tools/note-url.js',
  'src/tools/tools.js',
  'src/content.js',
];

async function toggleIn(tab) {
  if (!tab?.id) return 'no-tab';
  try {
    const [first] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => (globalThis.Mochi?.toggle ? globalThis.Mochi.toggle() : 'absent'),
    });
    if (first?.result !== 'absent') return first?.result;
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES });
    return 'added';
  } catch (_) {
    // Chrome keeps extensions out of its own pages (chrome://…, the Web Store, the new-tab page).
    await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#b45d27' });
    await chrome.action.setBadgeText({ tabId: tab.id, text: '×' });
    await chrome.action.setTitle({ tabId: tab.id, title: 'Mochi can’t visit this page (Chrome blocks extensions on its own pages)' });
    setTimeout(() => {
      chrome.action.setBadgeText({ tabId: tab.id, text: '' }).catch(() => {});
      chrome.action.setTitle({ tabId: tab.id, title: 'Show or hide Mochi on this page' }).catch(() => {});
    }, 3000);
    return 'blocked';
  }
}

chrome.action.onClicked.addListener(tab => { toggleIn(tab); });

// ——— first install: remember the day and say hello on the welcome page ———
importScripts('store.js');
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return; // updates: Mochi says what's new on the page (src/onboarding.js)
  try {
    await Mochi.store.ready; // sets installDate (today) on a fresh install
    const version = chrome.runtime.getManifest().version;
    await Mochi.store.update('mochi.meta', m => ({ ...(m || {}), installDate: m?.installDate || Mochi.store.today(), whatsNewSeen: version }), {});
    await Mochi.store.flush();
  } catch (_) { /* storage trouble never blocks the welcome */ }
  chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
});

// ——— ChatGPT and Gemini (optional: only after you allow them on Mochi's options page) ———
importScripts('site-access.js', 'debugger-proxy.js');
Mochi.siteAccess.install(FILES);

// ——— Deep Scan: the multi-page/-site "scan project" store (extension-origin IndexedDB) ———
importScripts('deep-scan/project-bg.js');

// ——— Image Scan: the right-click menu, screenshots, and the offscreen worker page ———
Mochi.imageScanFiles = FILES;
importScripts('image-scan/background.js');

// ——— the tools (notes, color picker, font inspector): lazy loading, Alt+F, note reminders ———
Mochi.toolsFiles = FILES;
importScripts('tools/background.js');
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'mochi-sites') return false;
  const fromPage = sender.url?.startsWith(chrome.runtime.getURL('')); // Mochi's own pages
  const run = {
    status: () => Mochi.siteAccess.status(),
    // After the page got Chrome's yes (permissions.request must run on the page, from a click).
    sync: () => Mochi.siteAccess.sync({ inject: true }).then(() => Mochi.siteAccess.status()),
    disable: () => (fromPage ? Mochi.siteAccess.disable(msg.id) : Promise.reject(new Error('not-allowed'))),
    // From Mochi's menu on a chat page: open the page where sites are turned on.
    open: () => chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${msg.section ? `#${msg.section}` : ''}`) }).then(() => true),
  }[msg.method];
  if (!run) { reply({ ok: false, error: { code: 'unknown-method' } }); return false; }
  run().then(result => reply({ ok: true, result }), err => reply({ ok: false, error: { code: String(err.message || err) } }));
  return true;
});

// Deep Scan: read animation/3D library versions from the page's MAIN world (content scripts can't see
// page globals, and the debugger must never run page code). This reads only known libraries' version
// properties — a fixed list, no page-supplied code runs.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'mochi-libprobe') return false;
  const tabId = sender.tab?.id;
  if (!tabId) { reply({ ok: false, error: { code: 'no-tab' } }); return false; }
  chrome.scripting.executeScript({
    target: { tabId }, world: 'MAIN',
    func: () => {
      const w = window, out = {}, s = v => String(v);
      try {
        const g = w.gsap || w.TweenMax || w.TweenLite; if (g && g.version) out.gsap = s(g.version);
        if (w.ScrollTrigger && w.ScrollTrigger.version) out.scrolltrigger = s(w.ScrollTrigger.version);
        if (w.THREE && w.THREE.REVISION) out.three = 'r' + w.THREE.REVISION;
        const lot = w.lottie || w.bodymovin; if (lot && lot.version) out.lottie = s(lot.version);
        if (w.Swiper && w.Swiper.version) out.swiper = s(w.Swiper.version);
        if (w.anime && w.anime.version) out.anime = s(w.anime.version);
        if (w.PIXI && w.PIXI.VERSION) out.pixi = s(w.PIXI.VERSION);
        if (w.Matter && w.Matter.version) out.matter = s(w.Matter.version);
        if (w.Vue && w.Vue.version) out.vue = s(w.Vue.version);
        if (w.React && w.React.version) out.react = s(w.React.version);
        if (w.Lenis) out.lenis = true;
        if (w.barba) out.barba = true;
        if (w.p5) out.p5 = true;
        if (w.AOS) out.aos = true;
        if (w.Motion || w.framerMotion) out.motion = true;
      } catch (_) { /* a locked-down page */ }
      return out;
    },
  }).then(res => reply({ ok: true, result: (res && res[0] && res[0].result) || {} }), err => reply({ ok: false, error: { code: String(err.message || err) } }));
  return true;
});

// ——— online friends (off unless the user turns them on in Mochi's settings) ———
// The page never talks to the network: it asks here, and only these operations.
importScripts('online-config.js', 'online-api.js');
const ONLINE_METHODS = new Set(['saveProfile', 'request', 'accept', 'decline', 'cancel', 'snapshot', 'messages', 'friendshipMeta', 'chatSince', 'send', 'checkIn', 'unfriend', 'block', 'deleteEverything', 'resetCode']);
const onlineStorage = {
  get: async key => (await chrome.storage.local.get(key))[key],
  set: async (key, value) => chrome.storage.local.set({ [key]: value }),
};
let online = null;
const ONLINE_DEBUG = false; // flip to true in a dev build to log Firestore reads per routed call
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'mochi-online') return false;
  if (msg.method === 'status') { reply({ ok: true, result: { configured: !!(Mochi.onlineConfig.apiKey && Mochi.onlineConfig.projectId) } }); return false; }
  if (!ONLINE_METHODS.has(msg.method)) { reply({ ok: false, error: { code: 'unknown-method' } }); return false; }
  online = online || new Mochi.OnlineApi(Mochi.onlineConfig, onlineStorage);
  Promise.resolve()
    .then(() => online[msg.method](...(Array.isArray(msg.args) ? msg.args : [])))
    .then(result => { if (ONLINE_DEBUG) console.debug(`[online] ${msg.method} → ${online.reads?.() ?? '?'} reads`); reply({ ok: true, result }); },
      err => reply({ ok: false, error: { status: err.status || 0, code: err.code || String(err.message || err) } }));
  return true; // answering later
});

// For the local test script only.
globalThis.toggleIn = toggleIn;

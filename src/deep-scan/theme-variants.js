/*
 * Mochi — Deep Scan: theme variants. Most of the scan runs in the page's default
 * theme; this phase emulates `prefers-color-scheme: dark` (Emulation.setEmulatedMedia,
 * already on the allow-list — no new permission), re-reads the palette and takes a
 * dark screenshot, so a rebuild gets the dark theme too. If the page doesn't react
 * to dark mode it says so, instead of pretending there is one. Writes
 * scan.spec.themeVariants and adds screenshots/theme/dark.png.
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;
  const color = () => Mochi.color;

  function tally(map, key, w) { if (!key) return; const v = map.get(key) || { value: key, w: 0 }; v.w += w; map.set(key, v); }
  const top = (map, n = 8) => [...map.values()].sort((a, b) => b.w - a.w).slice(0, n).map(v => v.value);

  /** The page's palette right now (as currently emulated): dominant backgrounds and text colours. */
  function palette(scan) {
    const c = color();
    const bgs = new Map(), texts = new Map();
    for (const n of scan.nodes || []) {
      if (n.hidden || !n.el.isConnected) continue;
      const cs = getComputedStyle(n.el);
      const bg = c.parseColor(cs.backgroundColor);
      if (bg && bg.a > 0.5) tally(bgs, c.hex(bg), n.rect.w * n.rect.h);
      if (n.text > 0) { const t = c.parseColor(cs.color); if (t) tally(texts, c.hex(t), n.text); }
    }
    const rootBg = c.parseColor(getComputedStyle(document.body).backgroundColor) || c.parseColor(getComputedStyle(document.documentElement).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    const text = [...texts.values()].sort((a, b) => b.w - a.w)[0]?.value || null;
    return { background: c.hex(rootBg), backgroundLum: c.luminance(rootBg), text, backgrounds: top(bgs), texts: top(texts) };
  }

  async function run(scan) {
    if (!scan.nodes?.length) return; // structure didn't run (only:[…] without it)
    const c = color();
    const light = palette(scan);

    // Does the site's own CSS even have a dark theme?
    const mediaDark = (scan.sheets || []).some(s => /prefers-color-scheme\s*:\s*dark/i.test(s.text || ''));

    let dark = null, responds = false, shot = null;
    try {
      await scan.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await scan.sleep(450);
      await Mochi.deepShots.frames(2);
      scan.check();
      dark = palette(scan);
      // It responds if the CSS declares a dark theme, or the background actually changed tone.
      const lumShift = Math.abs(light.backgroundLum - dark.backgroundLum);
      responds = mediaDark || lumShift > 0.1 || light.background !== dark.background && lumShift > 0.04;
      if (responds) {
        // A dark-theme *reference*, not a full mirror: cap the height so a very tall page can't blow up memory (the zip was crashing the tab).
        try {
          scrollTo({ top: 0, behavior: 'instant' });
          await scan.sleep(150);
          const CAP = 3000;
          const w = Math.min(document.documentElement.scrollWidth || innerWidth, 2000);
          const hgt = Math.min(document.documentElement.scrollHeight || innerHeight, CAP);
          shot = (await Mochi.deepShots.capture(scan, { name: 'theme/dark.png', clip: { x: 0, y: 0, width: w, height: hgt }, meta: { theme: 'dark', capped: hgt === CAP } }))?.name || null;
        } catch (_) { /* screenshot is best-effort */ }
      }
    } finally {
      // Back to the page's real theme for every later phase (responsive, screenshots…).
      await scan.cdp.send('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
      await scan.sleep(300);
      await Mochi.deepShots.frames(2);
    }

    scan.spec.themeVariants = {
      default: light.backgroundLum < 0.4 ? 'dark' : 'light',
      dark: {
        responds,
        via: [...(mediaDark ? ['prefers-color-scheme media query in the CSS'] : []), ...(responds && !mediaDark ? ['measured — the palette changed under dark emulation'] : [])],
        background: responds ? dark.background : null,
        text: responds ? dark.text : null,
        backgrounds: responds ? dark.backgrounds : [],
        texts: responds ? dark.texts : [],
        screenshot: shot ? `screenshots/${shot}` : null,
        note: responds
          ? 'The page has a dark theme — recreate it under `@media (prefers-color-scheme: dark)` with these colours (see the screenshot).'
          : 'No separate dark theme detected. If the rebuild needs one, derive it from the tokens (don\'t invent brand colours).',
      },
      light: { background: light.background, text: light.text },
    };
  }

  Mochi.deepTheme = { palette };
  // After tokens (40), before responsive/clicks/screenshots — so dark emulation is cleared well before the real screenshots.
  D.addPhase({ id: 'theme', order: 44, cdp: true, label: 'deep.step.theme', budget: 15000, weight: 1, run });
})();

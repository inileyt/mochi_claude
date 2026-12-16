/*
 * Mochi — Deep Scan: which design system / CSS framework the page is built on.
 * Knowing it's Tailwind, Bootstrap, MUI or shadcn/ui lets the rebuild use the
 * same system instead of reconstructing its look by hand — the single biggest
 * lever on a faithful, maintainable rebuild.
 *
 * It reads signals from the live DOM (class-name frequency, CSS custom-property
 * prefixes in same-origin stylesheets, Radix data-attributes, CDN URLs) and
 * scores each known system with the evidence behind it. Detection is heuristic,
 * so every hit carries a confidence and the classes/vars it was seen from.
 *
 * Pure (Node-testable): detect(signals) does all the scoring. gather() is the
 * only part that touches the DOM.
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const D = Mochi.deepScan;

  // ——— the signals gather() produces (and detect() consumes) ———
  // { classCounts:{name:count}, distinctClasses, els, utilityish, varPrefix:{p:count},
  //   radix, stateAttr, urls:[string] }

  const countClasses = (cc, pred) => {
    let n = 0; const ex = [];
    for (const c in cc) if (pred(c)) { n += cc[c]; if (ex.length < 5) ex.push(c); }
    return { n, ex, distinct: ex.length };
  };
  const anyUrl = (urls, re) => urls.find(u => re.test(u));

  // Each detector: given signals, return null or { confidence, evidence:[...] , score }.
  // confidence: 'high' (a namespaced class or runtime var — near-certain),
  // 'medium' (several signature classes), 'low' (a weak or ambiguous hint).
  const DETECTORS = {
    tailwind: (s) => {
      // Only genuinely Tailwind-shaped tokens — never generic words like `flex` or
      // `container`, which hand-written CSS uses just as often.
      const ev = []; let conf = null;
      if (s.varPrefix.tw) { ev.push('`--tw-*` runtime variables'); conf = 'high'; }
      const colon = countClasses(s.classCounts, c => /^(?:sm|md|lg|xl|2xl|hover|focus|focus-visible|active|group-hover|dark):[a-z[-]/.test(c));
      const util = countClasses(s.classCounts, c =>
        /^(?:text-(?:xs|sm|base|lg|xl|\dxl)|leading-(?:none|tight|snug|normal|relaxed|loose)|tracking-(?:tighter|tight|normal|wide|wider|widest)|rounded-(?:sm|md|lg|xl|2xl|3xl|full|none)|shadow-(?:sm|md|lg|xl|2xl|inner|none)|gap-\d|space-[xy]-\d|-?(?:m|p)[trblxse]?-(?:\d|px|auto)|w-(?:\d|px|full|screen|auto)|h-(?:\d|px|full|screen|auto)|max-w-(?:xs|sm|md|lg|xl|\dxl|screen-\w+|full|prose)|min-h-(?:\d|screen|full))$/.test(c) ||
        /^(?:bg|text|border|ring|fill|stroke)-(?:white|black|transparent|current|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})$/.test(c));
      const arb = countClasses(s.classCounts, c => /^[a-z][\w-]*-\[[^\]]+\]$/.test(c)); // arbitrary values: px-[13px]
      if (colon.n >= 3) { ev.push(`${colon.n} responsive/variant classes (${colon.ex.slice(0, 3).join(', ')})`); conf = conf || 'high'; }
      if (util.n >= 6) { ev.push(`${util.n} utility classes (${util.ex.slice(0, 3).join(', ')})`); conf = conf || 'medium'; }
      if (arb.n) { ev.push(`arbitrary-value classes (${arb.ex[0]})`); conf = conf || 'medium'; }
      if (anyUrl(s.urls, /cdn\.tailwindcss\.com/)) { ev.push('loads cdn.tailwindcss.com'); conf = 'high'; }
      return conf ? { confidence: conf, evidence: ev, score: (s.varPrefix.tw ? 100 : 0) + colon.n * 2 + util.n } : null;
    },
    bootstrap: (s) => {
      // Trigger only on signals hand-CSS does not share: the --bs- runtime vars, the
      // responsive column grid, or a bootstrap stylesheet. Generic names like
      // `card`, `modal`, `btn-primary` only corroborate once one of those is present.
      const ev = []; let conf = null; let score = 0;
      if (s.varPrefix.bs) { ev.push('`--bs-*` runtime variables'); conf = 'high'; score += 100; }
      const col = countClasses(s.classCounts, c => /^col-(sm|md|lg|xl|xxl)(-(auto|\d{1,2}))?$/.test(c));
      if (col.n >= 1) { ev.push(`responsive grid classes (${col.ex.slice(0, 3).join(', ')})`); conf = conf || 'high'; score += col.n * 3; }
      if (anyUrl(s.urls, /bootstrap(?:\.min)?\.css|bootstrap@\d|bootstrap\/\d/)) { ev.push('loads a bootstrap stylesheet'); conf = 'high'; score += 50; }
      if (conf) {
        const sig = countClasses(s.classCounts, c => /^(navbar|btn-(primary|secondary|success|danger|warning|info|light|dark)|d-(flex|none|block|inline)|g-\d|gx-\d|gy-\d|form-control)$/.test(c));
        if (sig.n) { ev.push(`+ ${sig.ex.slice(0, 3).join(', ')}`); score += sig.n; }
      }
      return conf ? { confidence: conf, evidence: ev, score } : null;
    },
    mui: (s) => {
      const mui = countClasses(s.classCounts, c => /^Mui[A-Z]/.test(c));
      if (!mui.n) return anyUrl(s.urls, /@mui|material-ui/) ? { confidence: 'medium', evidence: ['loads a @mui bundle'], score: 10 } : null;
      const ev = [`${mui.n} \`Mui*\` component classes (${mui.ex.slice(0, 3).join(', ')})`];
      if (countClasses(s.classCounts, c => /^css-[a-z0-9]{6,9}$/.test(c)).n) ev.push('Emotion `css-*` classes');
      return { confidence: 'high', evidence: ev, score: 100 + mui.n };
    },
    chakra: (s) => {
      const ev = []; let conf = null;
      if (s.varPrefix.chakra) { ev.push('`--chakra-*` variables'); conf = 'high'; }
      const ch = countClasses(s.classCounts, c => /^chakra-/.test(c));
      if (ch.n) { ev.push(`\`chakra-*\` classes (${ch.ex.slice(0, 3).join(', ')})`); conf = conf || 'high'; }
      return conf ? { confidence: conf, evidence: ev, score: 100 + ch.n } : null;
    },
    antd: (s) => {
      const ev = []; let conf = null;
      if (s.varPrefix.ant) { ev.push('`--ant-*` variables'); conf = 'high'; }
      const a = countClasses(s.classCounts, c => /^ant-/.test(c));
      if (a.n >= 2) { ev.push(`\`ant-*\` classes (${a.ex.slice(0, 3).join(', ')})`); conf = conf || 'high'; }
      return conf ? { confidence: conf, evidence: ev, score: 100 + a.n } : null;
    },
    bulma: (s) => {
      const mods = countClasses(s.classCounts, c => /^(is|has)-[a-z]/.test(c));
      const blocks = countClasses(s.classCounts, c => /^(hero|columns|column|navbar|tag|notification|box|title|subtitle)$/.test(c));
      if (mods.n >= 2 && blocks.n >= 1) return { confidence: 'medium', evidence: [`\`is-/has-\` modifiers (${mods.ex.slice(0, 3).join(', ')}) with Bulma blocks (${blocks.ex.slice(0, 2).join(', ')})`], score: mods.n + blocks.n * 2 };
      return null;
    },
    foundation: (s) => {
      // Foundation-specific only — `reveal`, `button` etc. are too generic to count.
      const f = countClasses(s.classCounts, c => /^(grid-x|grid-y|cell|callout|top-bar|orbit|button-group|menu-text)$/.test(c));
      return f.n >= 2 ? { confidence: 'medium', evidence: [`Foundation classes (${f.ex.slice(0, 3).join(', ')})`], score: f.n * 2 } : null;
    },
    mdc: (s) => {
      const m = countClasses(s.classCounts, c => /^mdc-/.test(c));
      return m.n >= 2 ? { confidence: 'high', evidence: [`\`mdc-*\` classes (${m.ex.slice(0, 3).join(', ')})`], score: 100 + m.n } : null;
    },
    radix: (s) => {
      const ev = []; let score = 0;
      if (s.radix) { ev.push(`${s.radix} Radix \`data-radix-*\` elements`); score += 100; }
      if (s.stateAttr >= 3) { ev.push(`${s.stateAttr} \`data-state\`/\`data-orientation\` elements`); score += s.stateAttr; }
      return ev.length ? { confidence: s.radix ? 'high' : 'low', evidence: ev, score } : null;
    },
  };

  const NAMES = {
    tailwind: 'Tailwind CSS', bootstrap: 'Bootstrap', mui: 'Material UI (MUI)', chakra: 'Chakra UI',
    antd: 'Ant Design', bulma: 'Bulma', foundation: 'Foundation', mdc: 'Material Components', radix: 'Radix UI',
  };

  function detect(signals) {
    const s = { classCounts: {}, distinctClasses: 0, els: 0, utilityish: 0, varPrefix: {}, radix: 0, stateAttr: 0, urls: [], ...signals };
    const detected = [];
    for (const id in DETECTORS) {
      const r = DETECTORS[id](s);
      if (r) detected.push({ id, name: NAMES[id], confidence: r.confidence, evidence: r.evidence, score: r.score });
    }
    const rank = { high: 3, medium: 2, low: 1 };
    detected.sort((a, b) => (rank[b.confidence] - rank[a.confidence]) || (b.score - a.score));

    // shadcn/ui = Tailwind + Radix primitives together.
    const hasTw = detected.some(d => d.id === 'tailwind');
    const hasRadix = detected.some(d => d.id === 'radix');
    if (hasTw && hasRadix) {
      detected.unshift({ id: 'shadcn', name: 'shadcn/ui (Radix + Tailwind)', confidence: 'medium', evidence: ['Tailwind utilities on Radix primitives — the shadcn/ui signature'], score: 90 });
    }

    const utilityFirst = hasTw;
    const primary = detected.length ? detected[0] : null;
    let note;
    if (!detected.length) {
      note = 'No known CSS framework or component library was detected — the page looks like custom/hand-written CSS. Rebuild with plain CSS (start from `tokens.css`).';
    } else {
      const strong = detected.filter(d => d.confidence !== 'low').map(d => d.name);
      note = `Detected: ${detected.map(d => `${d.name} (${d.confidence})`).join(', ')}. ` +
        (primary.confidence === 'high'
          ? `Rebuild with **${primary.name}** — use its own classes/components, not a hand-CSS lookalike.`
          : `Likely **${primary.name}**; confirm before committing to it.`) +
        (strong.length > 1 ? ` Others present: ${strong.slice(1).join(', ')}.` : '');
    }
    const cleaned = detected.map(({ score, ...rest }) => rest); // drop internal score
    return { detected: cleaned, primary: primary ? primary.name : null, utilityFirst, evidence: detected.length ? 'measured' : 'unknown', note };
  }

  // ——— live-DOM gather (content-script world; no page eval) ———
  function gather() {
    const classCounts = {};
    let els = 0, utilityish = 0;
    const all = document.querySelectorAll('*');
    const cap = Math.min(all.length, 6000);
    for (let i = 0; i < cap; i++) {
      const cl = all[i].classList;
      if (!cl.length) continue;
      els++;
      if (cl.length >= 4) utilityish++;
      for (let j = 0; j < cl.length; j++) { const c = cl[j]; classCounts[c] = (classCounts[c] || 0) + 1; }
    }
    const varPrefix = {};
    const addVar = name => { const m = /^--([a-z0-9]+)-/i.exec(name); if (m) { const p = m[1].toLowerCase(); varPrefix[p] = (varPrefix[p] || 0) + 1; } };
    try {
      for (const sheet of document.styleSheets) {
        let rules; try { rules = sheet.cssRules; } catch (_) { continue; } // cross-origin: skip
        if (!rules) continue;
        for (let r = 0; r < Math.min(rules.length, 4000); r++) {
          const st = rules[r] && rules[r].style;
          if (!st) continue;
          for (let k = 0; k < st.length; k++) { const p = st[k]; if (p.charCodeAt(0) === 45 && p.charCodeAt(1) === 45) addVar(p); }
        }
      }
    } catch (_) { /* ignore */ }
    const radix = document.querySelectorAll('[data-radix-collection-item],[data-radix-scroll-area-viewport],[data-radix-popper-content-wrapper],[data-radix-menu-content]').length;
    const stateAttr = document.querySelectorAll('[data-state],[data-orientation],[data-side]').length;
    const urls = [];
    document.querySelectorAll('link[rel="stylesheet"][href],script[src]').forEach(n => { const u = n.href || n.src; if (u) urls.push(u); });
    // keep only the top classes so the signals object stays small
    const top = Object.entries(classCounts).sort((a, b) => b[1] - a[1]).slice(0, 800);
    return { classCounts: Object.fromEntries(top), distinctClasses: Object.keys(classCounts).length, els, utilityish, varPrefix, radix, stateAttr, urls };
  }

  async function run(scan) {
    let signals;
    try { signals = gather(); } catch (_) { signals = null; }
    scan.spec.designSystem = signals ? detect(signals) : { detected: [], primary: null, utilityFirst: false, evidence: 'unknown', note: 'Could not read the page to detect a design system.' };
  }

  Mochi.deepDesignSystem = { detect, gather, DETECTORS, NAMES };
  D.addPhase({ id: 'designsystem', order: 79, cdp: false, label: 'deep.step.designsystem', budget: 6000, weight: 0.4, run });

  if (typeof module !== 'undefined') module.exports = Mochi.deepDesignSystem;
})();

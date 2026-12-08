/*
 * Mochi — WebGL / canvas probe (Menu → Tools). The honest answer to "read the WebGL":
 * a WebGL scene is drawn on the GPU from shaders and buffers, so there is no HTML
 * layout to scan — Deep scan can only mark it "approximate". This tool reads what
 * CAN be read from a live <canvas>, so an AI at least knows what it's looking at:
 *
 *   - type (WebGL2 / WebGL / 2D), the drawing-buffer and CSS size,
 *   - the GPU vendor & renderer, context attributes (antialias, alpha, depth,
 *     preserveDrawingBuffer, power preference), max texture size, the list of
 *     GL extensions in use, and the shaders of the currently-bound program if one is,
 *   - the 3D engine when the page exposes it (three.js, PixiJS, Babylon, p5, regl,
 *     PlayCanvas, Phaser, Spline) — read by a tiny script in the page's own world,
 *   - a still frame when the canvas allows read-back (2D, or preserveDrawingBuffer).
 *
 * The <canvas> element is shared between Mochi's world and the page, so getContext()
 * returns the page's live context — no eval, no debugger, no new permission. Reading
 * the engine global needs one injected <script> in the page world; a strict CSP can
 * block it, and then the tool just reports "engine not detected" and carries on.
 *
 *   Mochi.webglProbe.reportText(info) / .prompt(info)   (pure, Node-testable)
 *   Mochi.webglProbe.readCanvas(el)                      live read of one canvas
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const T = (k, v) => Mochi.t(k, v);
  const round = n => Math.round(n);

  function selectorFor(el) {
    if (el.id) return `#${el.id}`;
    const cls = (typeof el.className === 'string' ? el.className.trim().split(/\s+/) : []).filter(Boolean).slice(0, 2).map(c => `.${c}`).join('');
    return `${el.tagName.toLowerCase()}${cls}`;
  }

  // ——— pure: turn the collected facts into text for a person / an AI ———
  function describeCanvas(c) {
    const L = [];
    const label = c.type === 'webgl2' ? 'WebGL2' : c.type === 'webgl' ? 'WebGL' : c.type === '2d' ? '2D canvas' : 'canvas (no readable context)';
    L.push(`${c.sel} — ${label}, ${c.cssW}×${c.cssH} css (${c.bufW}×${c.bufH} buffer)`);
    if (c.renderer) L.push(`  GPU: ${c.vendor ? c.vendor + ' / ' : ''}${c.renderer}`);
    if (c.glVersion) L.push(`  ${c.glVersion}${c.glsl ? `; ${c.glsl}` : ''}`);
    if (c.attrs) {
      const a = c.attrs, on = [];
      if (a.antialias) on.push('antialias');
      if (a.alpha) on.push('alpha');
      if (a.depth) on.push('depth');
      if (a.stencil) on.push('stencil');
      if (a.preserveDrawingBuffer) on.push('preserveDrawingBuffer');
      L.push(`  context: ${on.join(', ') || 'defaults'}${a.powerPreference ? `; power: ${a.powerPreference}` : ''}`);
    }
    if (c.maxTexture) L.push(`  max texture ${c.maxTexture}px, ${c.maxTexUnits || '?'} texture units`);
    if (c.extensions && c.extensions.length) L.push(`  ${c.extensions.length} GL extensions (e.g. ${c.extensions.slice(0, 6).join(', ')})`);
    if (c.shaders && c.shaders.length) L.push(`  ${c.shaders.length} shader(s) on the bound program (GLSL included below)`);
    if (c.frame) L.push('  a still frame was captured (see the panel).');
    else if (c.type === 'webgl' || c.type === 'webgl2') L.push('  no still frame (no preserveDrawingBuffer) — use the Deep scan screenshots for the visible frame.');
    return L.join('\n');
  }

  function reportText(info) {
    const L = [`WebGL / canvas probe — ${info.url || ''}`.trim(), ''];
    if (info.libs && Object.keys(info.libs).length) L.push(`Engine detected: ${Object.entries(info.libs).map(([k, v]) => `${k}${v && v !== true ? ' ' + v : ''}`).join(', ')}`, '');
    else L.push('Engine: not detected (custom/minified bundle, or the page blocks inspection).', '');
    if (!info.canvases || !info.canvases.length) { L.push('No <canvas> found on the page.'); return L.join('\n'); }
    L.push(`${info.canvases.length} canvas${info.canvases.length > 1 ? 'es' : ''}:`, '');
    for (const c of info.canvases) L.push(describeCanvas(c), '');
    const shaders = (info.canvases || []).flatMap(c => c.shaders || []);
    if (shaders.length) { L.push('— Shaders (GLSL) —', ''); for (const s of shaders) L.push(`[${s.type}]`, s.src, ''); }
    L.push('Note: a WebGL scene is rendered on the GPU, so there is no DOM/CSS structure to extract. The visuals live in the Deep scan screenshots; the facts above describe the renderer, not the content.');
    return L.join('\n').trim();
  }
  const prompt = info => `${reportText(info)}\n\nThis page's main visuals are a WebGL/canvas scene (no HTML to copy). Using the facts above and the screenshots, describe how you'd recreate a similar look with web tech (e.g. three.js or a 2D canvas), matching the colours, motion and composition.`;

  // ——— live read of one canvas (isolated world; the context is the page's own) ———
  function readCanvas(el) {
    const r = el.getBoundingClientRect();
    const out = { sel: selectorFor(el), cssW: round(r.width), cssH: round(r.height), bufW: el.width, bufH: el.height, type: 'canvas' };
    let gl = null;
    try { gl = el.getContext('webgl2'); if (gl) out.type = 'webgl2'; } catch (_) { /* wrong type */ }
    if (!gl) { try { gl = el.getContext('webgl') || el.getContext('experimental-webgl'); if (gl) out.type = 'webgl'; } catch (_) { /* wrong type */ } }
    if (!gl) { try { if (el.getContext('2d')) out.type = '2d'; } catch (_) { /* tainted */ } }
    if (gl) {
      try {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        out.vendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
        out.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        out.glVersion = gl.getParameter(gl.VERSION);
        out.glsl = gl.getParameter(gl.SHADING_LANGUAGE_VERSION);
        out.bufW = gl.drawingBufferWidth; out.bufH = gl.drawingBufferHeight;
        const a = gl.getContextAttributes() || {};
        out.attrs = { alpha: a.alpha, antialias: a.antialias, depth: a.depth, stencil: a.stencil, preserveDrawingBuffer: a.preserveDrawingBuffer, powerPreference: a.powerPreference };
        out.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        out.maxTexUnits = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS);
        out.extensions = gl.getSupportedExtensions() || [];
        const prog = gl.getParameter(gl.CURRENT_PROGRAM);
        if (prog) {
          const shaders = gl.getAttachedShaders(prog) || [];
          out.shaders = shaders.map(s => ({ type: gl.getShaderParameter(s, gl.SHADER_TYPE) === gl.VERTEX_SHADER ? 'vertex' : 'fragment', src: (gl.getShaderSource(s) || '').slice(0, 4000) })).filter(s => s.src);
        }
      } catch (_) { /* some reads can throw on a lost context */ }
    }
    // A still frame, only when it can be read back without guessing (2D, or preserveDrawingBuffer WebGL).
    try { if (out.type === '2d' || out.attrs?.preserveDrawingBuffer) { const u = el.toDataURL('image/png'); if (u && u.length > 128) out.frame = u; } } catch (_) { /* cross-origin tainted */ }
    return out;
  }

  // ——— read the page's 3D engine global (a tiny script in the PAGE world; CSP may block it) ———
  function detectEngine(timeoutMs = 1200) {
    return new Promise(resolve => {
      let done = false;
      const token = 'mwgl' + Math.random().toString(36).slice(2);
      const finish = v => { if (done) return; done = true; try { window.removeEventListener('message', onMsg); } catch (_) { /* ignore */ } resolve(v); };
      const onMsg = ev => { if (ev.source === window && ev.data && ev.data.__mwgl === token) finish(ev.data.libs || {}); };
      try { window.addEventListener('message', onMsg); } catch (_) { return resolve(null); }
      const code = `(function(){try{var w=window,L={};
        if(w.THREE)L.three=(w.THREE.REVISION!=null?('r'+w.THREE.REVISION):true);
        if(w.PIXI)L.pixi=(w.PIXI.VERSION||true);
        if(w.BABYLON)L.babylon=((w.BABYLON.Engine&&w.BABYLON.Engine.Version)||true);
        if(w.p5)L.p5=true; if(w.regl)L.regl=true; if(w.pc||w.PlayCanvas)L.playcanvas=true;
        if(w.Phaser)L.phaser=(w.Phaser.VERSION||true); if(w.Spline||w.SplineRuntime)L.spline=true;
        if(w.OGL)L.ogl=true; if(w.CurtainsBundle||w.Curtains)L.curtains=true;
        w.postMessage({__mwgl:'${token}',libs:L},'*');}catch(e){}})();`;
      try { const s = document.createElement('script'); s.textContent = code; (document.head || document.documentElement).appendChild(s); s.remove(); } catch (_) { /* injection blocked */ }
      setTimeout(() => finish(null), timeoutMs);
    });
  }

  async function collect() {
    const canvases = [...document.querySelectorAll('canvas')]
      .filter(el => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; })
      .sort((a, b) => (b.getBoundingClientRect().width * b.getBoundingClientRect().height) - (a.getBoundingClientRect().width * a.getBoundingClientRect().height))
      .slice(0, 6)
      .map(readCanvas);
    const libs = await detectEngine().catch(() => null);
    return { url: location.href.split('#')[0], canvases, libs };
  }

  // ——— UI ———
  async function open(ctx, opts = {}) {
    const { companion, panel } = ctx;
    const { h, copyText } = Mochi.ui;
    Mochi.menuInstance?.close();
    if (panel.isOpen) panel.close();
    companion.setMood?.('curious');
    const info = await collect();
    Mochi.webglProbe.last = info;

    const body = h('div', { class: 'brk webgl-probe' });
    if (info.libs && Object.keys(info.libs).length) body.append(h('p', { class: 'note', text: `${T('webgl.engine')}: ${Object.entries(info.libs).map(([k, v]) => `${k}${v && v !== true ? ' ' + v : ''}`).join(', ')}` }));

    if (!info.canvases.length) {
      body.append(h('p', { class: 'brk-ok', text: T('webgl.none') }));
    } else {
      for (const c of info.canvases) {
        const sec = h('section', { class: 'blk' });
        const typeLabel = c.type === 'webgl2' ? 'WebGL2' : c.type === 'webgl' ? 'WebGL' : c.type === '2d' ? '2D' : 'canvas';
        sec.append(h('h4', { text: `${c.sel} · ${typeLabel} · ${c.cssW}×${c.cssH}` }));
        const lines = [];
        if (c.renderer) lines.push(`${c.vendor ? c.vendor + ' / ' : ''}${c.renderer}`);
        if (c.attrs) lines.push(['antialias', 'alpha', 'depth', 'stencil', 'preserveDrawingBuffer'].filter(k => c.attrs[k]).join(', ') || 'defaults');
        if (c.extensions?.length) lines.push(`${c.extensions.length} GL extensions`);
        if (c.shaders?.length) lines.push(`${c.shaders.length} shader(s) on the bound program`);
        for (const t of lines) sec.append(h('p', { class: 'note', text: t }));
        if (c.frame) sec.append(h('img', { src: c.frame, alt: 'canvas frame', style: { maxWidth: '100%', borderRadius: '6px', marginTop: '4px', imageRendering: 'auto' } }));
        else if (c.type === 'webgl' || c.type === 'webgl2') sec.append(h('p', { class: 'note', text: T('webgl.frameNote') }));
        body.append(sec);
      }
    }
    body.append(h('p', { class: 'note deep-responsible', text: T('webgl.note') }));

    const footer = h('div', { class: 'row' });
    if (info.canvases.length) {
      footer.append(
        h('button', { class: 'px-btn primary', type: 'button', 'data-act': 'webgl-copy', onclick: async () => { await copyText(reportText(info), companion.shadow); ctx.actions.copied(T('webgl.report')); } }, `⧉ ${T('webgl.copy')}`),
        ctx.isClaude
          ? h('button', { class: 'px-btn', type: 'button', 'data-act': 'webgl-paste', onclick: async () => { panel.close(); ctx.engine.pasted(await Mochi.insertIntoComposer(prompt(info))); } }, `✎ ${T('panel.pasteToClaude')}`)
          : h('button', { class: 'px-btn', type: 'button', 'data-act': 'webgl-ai', onclick: async () => { await copyText(prompt(info), companion.shadow); ctx.actions.copied(T('webgl.forClaude')); } }, `⧉ ${T('webgl.forClaude')}`));
    }
    footer.append(h('button', { class: 'px-btn', type: 'button', 'data-act': 'webgl-rescan', onclick: () => open(ctx) }, `⟳ ${T('webgl.rescan')}`));

    panel.open(T('webgl.title'), T('webgl.sub', { n: info.canvases.length }), body, footer);
    panel.view = 'webgl';
    companion.play(info.canvases.length ? 'wiggle' : 'hop');
    companion.say(info.canvases.length ? T('webgl.found', { n: info.canvases.length }) : T('webgl.clean'), 2800);
    return info;
  }

  Mochi.webglProbe = Object.assign(Mochi.webglProbe || {}, { reportText, prompt, readCanvas, describeCanvas, detectEngine, collect, open });
  (Mochi.toolImpl = Mochi.toolImpl || {}).webgl = { open, close: () => {}, get isOpen() { return false; } };
  if (typeof module !== 'undefined') module.exports = Mochi.webglProbe;
})();

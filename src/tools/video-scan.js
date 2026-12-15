/*
 * Mochi — Scan a video (loaded the first time it's used; Menu → Tools → Scanners). Pick a <video>
 * (or a YouTube / Vimeo embed) and Mochi reads it without changing anything: real and displayed
 * size, aspect ratio, duration, sources and how they stream (progressive / HLS / DASH / MSE-blob),
 * caption <track>s, the player library in use, the live playback state, poster, and the attributes
 * that decide how it plays. For a same-origin video it grabs a few still frames along the timeline
 * (a contact sheet) — only while the video is paused, and it puts the playhead back exactly where it
 * was. It writes clean HTML to recreate the player and a prompt for Claude. Nothing is downloaded or
 * changed; a cross-origin video's pixels can't be read, so its poster is used instead.
 *
 *   Mochi.videoScan.html(info) / .prompt(info) / .streamInfo(info) / .reduceRatio(w,h)
 *   Mochi.videoScan.embedHtml(embed) / .embedPrompt(embed)        — all pure, Node-testable
 */
(() => {
  const Mochi = (globalThis.Mochi = globalThis.Mochi || {});
  const T = (k, v) => Mochi.t(k, v);

  function selectorFor(el) {
    if (el.id) return `#${CSS.escape(el.id)}`;
    const cls = [...el.classList].filter(c => !/^(is-|has-|active|open|show|playing)/.test(c)).slice(0, 2).map(c => `.${CSS.escape(c)}`).join('');
    return `${el.tagName.toLowerCase()}${cls}`;
  }
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const secs = s => (s == null ? null : s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.round(s * 10) / 10}s`);

  // ——— pure helpers ———
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  function reduceRatio(w, h) {
    if (!w || !h) return null;
    const g = gcd(w, h) || 1; let rw = w / g, rh = h / g;
    if (rw > 40 || rh > 40) { const dec = Math.round((w / h) * 100) / 100; return `${dec}:1`; } // odd ratio: give a decimal
    return `${rw}:${rh}`;
  }
  const extOf = url => { try { return (String(url).split('#')[0].split('?')[0].match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || ''; } catch (_) { return ''; } };
  /** How the video actually streams, from its source URLs + the one the browser chose. */
  function streamInfo(info) {
    const all = [...(info.sources || []).map(s => s.src), info.currentSrc].filter(Boolean);
    const cur = info.currentSrc || '';
    if (cur.startsWith('blob:')) return { kind: 'mse-blob', note: 'Streamed through Media Source Extensions (usually HLS.js or dash.js). The `blob:` URL is an in-memory handle — it is NOT reusable; find the real `.m3u8`/`.mpd` manifest in the network panel.' };
    if (all.some(u => extOf(u) === 'm3u8')) return { kind: 'hls', note: 'HLS stream — the source is an `.m3u8` manifest. Safari plays it natively; elsewhere use hls.js.' };
    if (all.some(u => extOf(u) === 'mpd')) return { kind: 'dash', note: 'MPEG-DASH stream — the source is an `.mpd` manifest. Play it with dash.js or Shaka Player.' };
    if (all.some(u => /^https?:/i.test(u) && ['mp4', 'webm', 'ogv', 'ogg', 'mov'].includes(extOf(u)))) return { kind: 'progressive', note: 'Progressive file(s) — a plain <video> with these sources recreates it.' };
    return { kind: 'unknown', note: 'No readable source URL (dynamically attached or protected).' };
  }

  /** Clean <video> HTML that recreates the player. */
  function html(info) {
    const a = info.attrs || {};
    const flags = [a.controls && 'controls', a.autoplay && 'autoplay', a.loop && 'loop', a.muted && 'muted', a.playsinline && 'playsinline'].filter(Boolean).join(' ');
    const style = [info.objectFit && info.objectFit !== 'fill' ? `object-fit: ${info.objectFit}` : '', info.radius ? `border-radius: ${info.radius}` : '', 'max-width: 100%'].filter(Boolean).join('; ');
    const src = (info.sources || []).filter(s => s.src);
    const lines = [`<video ${flags}${info.poster ? ` poster="${esc(info.poster)}"` : ''}${style ? ` style="${esc(style)}"` : ''}${a.preload && a.preload !== 'auto' ? ` preload="${esc(a.preload)}"` : ''}>`];
    for (const s of src) lines.push(`  <source src="${esc(s.src)}"${s.type ? ` type="${esc(s.type)}"` : ''}${s.media ? ` media="${esc(s.media)}"` : ''}>`);
    for (const t of info.tracks || []) lines.push(`  <track kind="${esc(t.kind || 'subtitles')}"${t.label ? ` label="${esc(t.label)}"` : ''}${t.srclang ? ` srclang="${esc(t.srclang)}"` : ''}${t.src ? ` src="…"` : ''}${t.default ? ' default' : ''}>`);
    lines.push('</video>');
    return lines.join('\n');
  }

  function prompt(info) {
    const a = info.attrs || {};
    const stream = info.stream || streamInfo(info);
    const lines = [
      `Recreate this HTML5 video player from ${info.host || 'a web page'} (\`${info.selector}\`).`,
      '',
      `Native size ${info.videoW || '?'}×${info.videoH || '?'}${info.aspectRatio ? ` (${info.aspectRatio})` : ''}, shown at ${info.boxW}×${info.boxH}px. ${info.duration ? `Duration ${secs(info.duration)}.` : info.live ? 'Live / streaming (no fixed duration).' : ''}`,
      `Plays: ${[a.autoplay && 'autoplay', a.loop && 'loops', a.muted && 'muted', a.controls && 'with controls', a.playsinline && 'inline'].filter(Boolean).join(', ') || 'default'}. object-fit: ${info.objectFit}.${info.background ? ' This is a decorative background video.' : ''}`,
      `Streaming: ${stream.kind} — ${stream.note}`,
      info.player ? `Player library: ${info.player}.` : '',
      info.tracks?.length ? `Captions/tracks: ${info.tracks.map(t => `${t.kind}${t.srclang ? ` (${t.srclang})` : ''}${t.label ? ` “${t.label}”` : ''}`).join(', ')} — keep these for accessibility.` : '',
      info.sources?.length ? `Sources:\n${info.sources.map(s => `- ${s.src}${s.type ? ` (${s.type})` : ''}`).join('\n')}` : 'No readable source URLs.',
      '',
      '```html',
      html(info),
      '```',
      '',
      'Keep the same sizing, object-fit, captions and play behaviour. If a source is cross-origin or a stream, note it may need CORS, hls.js/dash.js, or its own hosting.',
    ];
    return lines.filter(l => l !== '').join('\n');
  }

  // ——— embeds (YouTube / Vimeo <iframe>) ———
  const EMBED = [
    { provider: 'youtube', re: /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?(?:.*&)?v=)|youtu\.be\/)([\w-]{6,})/i },
    { provider: 'vimeo', re: /(?:player\.vimeo\.com\/video\/|vimeo\.com\/)(\d{6,})/i },
  ];
  const embedOf = url => { for (const e of EMBED) { const m = e.re.exec(url || ''); if (m) return { provider: e.provider, id: m[1] }; } return null; };
  function embedHtml(embed) {
    const e = embed || {};
    const w = e.boxW || 560, h = e.boxH || Math.round((e.boxW || 560) * 9 / 16);
    const q = Object.entries(e.params || {}).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const base = e.provider === 'vimeo' ? `https://player.vimeo.com/video/${e.id}` : `https://www.youtube-nocookie.com/embed/${e.id}`;
    const allow = e.provider === 'vimeo' ? 'autoplay; fullscreen; picture-in-picture' : 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    return `<iframe width="${w}" height="${h}" src="${esc(base)}${q ? `?${esc(q)}` : ''}" title="${esc(e.provider)} video" frameborder="0" allow="${allow}" allowfullscreen loading="lazy"></iframe>`;
  }
  const embedPrompt = embed => [
    `Recreate this ${embed.provider === 'vimeo' ? 'Vimeo' : 'YouTube'} embed (video id \`${embed.id}\`), shown at ${embed.boxW}×${embed.boxH}px${embed.aspectRatio ? ` (${embed.aspectRatio})` : ''}.`,
    Object.keys(embed.params || {}).length ? `Player params: ${Object.entries(embed.params).map(([k, v]) => `${k}=${v}`).join(', ')}.` : '',
    '', '```html', embedHtml(embed), '```', '',
    'Wrap it in a responsive 16:9 container (padding-top: 56.25%) so it scales. Do not scrape or re-host the video; use the official embed.',
  ].filter(l => l !== '').join('\n');

  // ——— live reads ———
  function detectPlayer(v) {
    if (v.closest('.video-js, [data-vjs-player]')) return 'video.js';
    if (v.closest('.plyr, [data-plyr]')) return 'Plyr';
    if (v.closest('[data-shaka-player], .shaka-video-container')) return 'Shaka Player';
    if (v.closest('.jw-video, .jwplayer')) return 'JW Player';
    if (v.closest('.flowplayer')) return 'Flowplayer';
    return null;
  }

  /** Read a <video> into a plain, serialisable info object (no pixels here). */
  function gather(v) {
    const cs = getComputedStyle(v);
    const r = v.getBoundingClientRect();
    const sources = [];
    const add = (src, type, media) => { if (src && !sources.some(s => s.src === src)) sources.push({ src, type: type || '', media: media || '' }); };
    add(v.getAttribute('src') ? v.src : '', '');
    for (const s of v.querySelectorAll('source')) add(s.src || s.getAttribute('src'), s.type, s.media);
    if (v.currentSrc) add(v.currentSrc, '');
    const dur = isFinite(v.duration) ? v.duration : null;
    const a = { autoplay: v.autoplay, loop: v.loop, muted: v.muted, controls: v.controls, playsinline: v.playsInline || v.hasAttribute('playsinline'), preload: v.preload || null };
    const tracks = [...v.querySelectorAll('track')].map(t => ({ kind: t.getAttribute('kind') || 'subtitles', label: t.getAttribute('label') || null, srclang: t.getAttribute('srclang') || null, src: !!(t.src || t.getAttribute('src')), default: t.default || t.hasAttribute('default') }));
    const info = {
      selector: selectorFor(v), host: location.hostname || 'local',
      videoW: v.videoWidth || null, videoH: v.videoHeight || null,
      aspectRatio: reduceRatio(v.videoWidth, v.videoHeight),
      cssAspect: cs.aspectRatio && cs.aspectRatio !== 'auto' ? cs.aspectRatio : null,
      boxW: Math.round(r.width), boxH: Math.round(r.height),
      duration: dur, live: v.duration === Infinity || (!dur && !!v.currentSrc),
      poster: v.getAttribute('poster') || null,
      attrs: a,
      objectFit: cs.objectFit, radius: cs.borderRadius !== '0px' ? cs.borderRadius : null,
      sources, currentSrc: v.currentSrc || null, crossOrigin: v.crossOrigin || null,
      tracks,
      background: !!(a.autoplay && a.muted && a.loop && !a.controls),
      player: detectPlayer(v),
      playback: { paused: v.paused, ended: v.ended, currentTime: Math.round((v.currentTime || 0) * 10) / 10, playbackRate: v.playbackRate, volume: Math.round((v.volume ?? 1) * 100) / 100, readyState: v.readyState },
    };
    info.stream = streamInfo(info);
    return info;
  }

  /** A grabbed still frame as a data URL, or null if the pixels can't be read (cross-origin taint). */
  function frameOf(v) {
    try {
      if (!v.videoWidth) return null;
      const c = document.createElement('canvas');
      const scale = Math.min(1, 640 / v.videoWidth);
      c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    } catch (_) { return null; } // tainted: a cross-origin video
  }

  const seekTo = (v, t) => new Promise(res => {
    const done = () => { v.removeEventListener('seeked', done); res(); };
    v.addEventListener('seeked', done, { once: true });
    try { v.currentTime = t; } catch (_) { v.removeEventListener('seeked', done); res(); }
    setTimeout(done, 1500); // never hang if 'seeked' doesn't fire
  });

  /**
   * A contact sheet: a few frames along the timeline. Only for a readable, paused video — we never
   * interrupt playback — and the playhead is put back exactly where it was. Returns [{t, src}].
   */
  async function framesOf(v, count = 4) {
    if (!v.videoWidth || !isFinite(v.duration) || v.duration <= 0 || !v.paused) return [];
    if (!frameOf(v)) return []; // cross-origin: can't read pixels at all
    const was = v.currentTime;
    const shots = [];
    for (let i = 0; i < count; i++) {
      const t = ((i + 0.5) / count) * v.duration;
      await seekTo(v, t);
      const f = frameOf(v);
      if (f) shots.push({ t: Math.round(t * 10) / 10, src: f });
    }
    await seekTo(v, was); // put the playhead back where the person left it
    return shots;
  }

  function gatherEmbed(iframe) {
    const r = iframe.getBoundingClientRect();
    const found = embedOf(iframe.src || iframe.getAttribute('src') || '');
    const params = {};
    try { const u = new URL(iframe.src, location.href); for (const [k, val] of u.searchParams) if (['autoplay', 'muted', 'loop', 'controls', 'start', 'playlist', 'mute', 'background'].includes(k)) params[k] = val; } catch (_) { /* opaque src */ }
    return { ...found, selector: selectorFor(iframe), boxW: Math.round(r.width), boxH: Math.round(r.height), aspectRatio: reduceRatio(Math.round(r.width), Math.round(r.height)), params, host: location.hostname || 'local' };
  }

  // ——— UI ———
  async function openEmbed(ctx, iframe) {
    const { companion, panel } = ctx;
    const { h, copyText } = Mochi.ui;
    const info = gatherEmbed(iframe);
    Mochi.videoScan.last = info;
    const body = h('div', { class: 'vid' });
    const kv = (k, v) => h('div', { class: 'srow' }, h('span', { class: 'k', text: k }), h('span', { class: 'v', text: v }));
    body.append(h('section', { class: 'blk' },
      kv(T('video.embed'), `${info.provider} · ${info.id}`),
      kv(T('video.size'), `${info.boxW}×${info.boxH}px${info.aspectRatio ? ` (${info.aspectRatio})` : ''}`),
      Object.keys(info.params).length ? kv(T('video.plays'), Object.entries(info.params).map(([k, v]) => `${k}=${v}`).join(' · ')) : null));
    const box = h('textarea', { class: 'export', readonly: true, spellcheck: 'false', 'aria-label': 'HTML' });
    box.value = embedHtml(info);
    body.append(h('section', { class: 'blk' }, h('h4', { text: 'HTML' }), box));
    const forClaude = ctx.isClaude
      ? h('button', { class: 'px-btn', type: 'button', 'data-act': 'video-paste', onclick: async () => { panel.close(); ctx.engine.pasted(await Mochi.insertIntoComposer(embedPrompt(info))); } }, `✎ ${T('panel.pasteToClaude')}`)
      : h('button', { class: 'px-btn', type: 'button', 'data-act': 'video-ai', onclick: async () => { await copyText(embedPrompt(info), companion.shadow); ctx.actions.copied(T('video.forClaude')); } }, `⧉ ${T('video.forClaude')}`);
    panel.open(T('video.title'), info.selector, body, h('div', { class: 'row' },
      h('button', { class: 'px-btn primary', type: 'button', 'data-act': 'video-copy', onclick: async () => { await copyText(embedHtml(info), companion.shadow); ctx.actions.copied('HTML'); } }, `⧉ ${T('panel.copy')}`),
      forClaude,
      h('button', { class: 'px-btn', type: 'button', 'data-act': 'video-again', onclick: () => open(ctx) }, `⌖ ${T('panel.pickAnother')}`)));
    panel.view = 'video';
    companion.play('hop'); companion.say(T('video.done'), 2600);
    return info;
  }

  async function open(ctx, opts = {}) {
    const { companion, panel } = ctx;
    const { h, copyText } = Mochi.ui;
    Mochi.menuInstance?.close();
    if (panel.isOpen) panel.close();
    let el = opts.el || null;
    if (!el) {
      const picker = new Mochi.Picker(companion);
      if (picker.hint?.firstChild) picker.hint.firstChild.textContent = T('video.title');
      companion.say(T('video.pickHint'), 2400);
      el = await picker.pick();
      if (!el) { ctx.engine.pickCancel?.(); return null; }
    }
    // An embed? (YouTube / Vimeo iframe) — the biggest slice of web video the old scan missed.
    const iframe = el.tagName === 'IFRAME' ? el : el.closest?.('iframe') || el.querySelector?.('iframe');
    if (iframe && embedOf(iframe.src || iframe.getAttribute('src') || '')) return openEmbed(ctx, iframe);

    if (el.tagName !== 'VIDEO') { el = el.closest?.('video') || el.querySelector?.('video') || el; }
    if (!el || el.tagName !== 'VIDEO') { companion.say(T('video.notVideo'), 2600); return null; }
    const info = gather(el);
    const single = frameOf(el);
    const frames = await framesOf(el).catch(() => []);
    info.frame = !!single;
    info.frames = frames.length;
    Mochi.videoScan.last = info;

    const body = h('div', { class: 'vid' });
    if (frames.length) {
      const sheet = h('div', { class: 'svg-preview', style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } });
      for (const f of frames) sheet.append(h('img', { class: 'anim-shot', alt: '', src: f.src, title: `${f.t}s`, style: { width: 'calc(50% - 2px)', borderRadius: '4px' } }));
      body.append(sheet);
      body.append(h('p', { class: 'note', text: T('video.frames', { n: frames.length }) }));
    } else {
      const shot = single || info.poster;
      if (shot) body.append(h('div', { class: 'svg-preview' }, h('img', { class: 'anim-shot', alt: '', src: shot })));
      body.append(h('p', { class: 'note', text: T(single ? 'video.gotFrame' : info.poster ? 'video.posterOnly' : 'video.noFrame') }));
    }
    const kv = (k, v) => h('div', { class: 'srow' }, h('span', { class: 'k', text: k }), h('span', { class: 'v', text: v }));
    const a = info.attrs;
    body.append(h('section', { class: 'blk' },
      kv(T('video.size'), `${info.videoW || '?'}×${info.videoH || '?'}${info.aspectRatio ? ` (${info.aspectRatio})` : ''} → ${info.boxW}×${info.boxH}px`),
      info.duration ? kv(T('video.duration'), secs(info.duration)) : (info.live ? kv(T('video.duration'), T('video.live')) : null),
      kv(T('video.plays'), [a.autoplay && 'autoplay', a.loop && 'loop', a.muted && 'muted', a.controls && 'controls', a.playsinline && 'inline'].filter(Boolean).join(' · ') || '—'),
      kv(T('video.stream'), info.stream.kind),
      info.player ? kv(T('video.player'), info.player) : null,
      info.tracks.length ? kv(T('video.tracks'), info.tracks.map(t => t.srclang || t.kind).join(', ')) : null,
      kv('object-fit', info.objectFit),
      kv(T('video.sources'), String(info.sources.length))));
    const box = h('textarea', { class: 'export', readonly: true, spellcheck: 'false', 'aria-label': 'HTML' });
    box.value = html(info);
    body.append(h('section', { class: 'blk' }, h('h4', { text: 'HTML' }), box));

    const forClaude = ctx.isClaude
      ? h('button', { class: 'px-btn', type: 'button', 'data-act': 'video-paste', onclick: async () => { panel.close(); ctx.engine.pasted(await Mochi.insertIntoComposer(prompt(info))); } }, `✎ ${T('panel.pasteToClaude')}`)
      : h('button', { class: 'px-btn', type: 'button', 'data-act': 'video-ai', onclick: async () => { await copyText(prompt(info), companion.shadow); ctx.actions.copied(T('video.forClaude')); } }, `⧉ ${T('video.forClaude')}`);
    const footer = h('div', { class: 'row' },
      h('button', { class: 'px-btn primary', type: 'button', 'data-act': 'video-copy', onclick: async () => { await copyText(html(info), companion.shadow); ctx.actions.copied('HTML'); } }, `⧉ ${T('panel.copy')}`),
      forClaude,
      h('button', { class: 'px-btn', type: 'button', 'data-act': 'video-again', onclick: () => open(ctx) }, `⌖ ${T('panel.pickAnother')}`));
    panel.open(T('video.title'), info.selector, body, footer);
    panel.view = 'video';
    companion.play('hop');
    companion.say(T('video.done'), 2600);
    return info;
  }

  Mochi.videoScan = Object.assign(Mochi.videoScan || {}, { gather, frameOf, framesOf, gatherEmbed, html, prompt, streamInfo, reduceRatio, embedOf, embedHtml, embedPrompt, detectPlayer, open });
  (Mochi.toolImpl = Mochi.toolImpl || {}).video = { open, close: () => {}, get isOpen() { return false; } };
  if (typeof module !== 'undefined') module.exports = Mochi.videoScan;
})();

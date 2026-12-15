/*
 * Mochi — Scan a video: the pure HTML/prompt builders (no DOM).
 *   node test/video-scan.test.js
 */
const assert = require('node:assert/strict');
const V = require('../src/tools/video-scan.js');

const info = {
  selector: 'video.hero-bg', host: 'example.com', videoW: 1920, videoH: 1080, boxW: 1200, boxH: 675,
  duration: 12.4, live: false, poster: 'https://example.com/p.jpg',
  attrs: { autoplay: true, loop: true, muted: true, controls: false, playsinline: true, preload: 'auto' },
  objectFit: 'cover', radius: '12px',
  sources: [{ src: 'https://example.com/v.mp4', type: 'video/mp4', media: '' }, { src: 'https://example.com/v.webm', type: 'video/webm', media: '' }],
};

const html = V.html(info);
// a background hero video: autoplay/loop/muted/inline, NO controls
assert(/^<video autoplay loop muted playsinline/.test(html), html);
assert(!/controls/.test(html), 'hero bg video should not add controls');
assert(html.includes('poster="https://example.com/p.jpg"'), 'poster');
assert(html.includes('object-fit: cover') && html.includes('border-radius: 12px'), 'style');
assert(html.includes('<source src="https://example.com/v.mp4" type="video/mp4">'), 'mp4 source');
assert(html.includes('<source src="https://example.com/v.webm" type="video/webm">'), 'webm source');

const p = V.prompt(info);
assert(/Recreate this HTML5 video player/.test(p) && /1920×1080/.test(p) && /object-fit: cover/.test(p), p.slice(0, 120));
assert(p.includes('v.mp4') && p.includes('```html'), 'prompt lists sources + html');

// a normal player WITH controls
const player = V.html({ ...info, attrs: { ...info.attrs, controls: true, autoplay: false }, poster: null, radius: null });
assert(/^<video controls loop muted playsinline/.test(player), player);
assert(!/poster=/.test(player), 'no poster');

// ——— aspect ratio ———
assert.equal(V.reduceRatio(1920, 1080), '16:9');
assert.equal(V.reduceRatio(1280, 1024), '5:4');
assert.equal(V.reduceRatio(0, 0), null);
assert.match(V.reduceRatio(1001, 500), /:1$/, 'an odd ratio falls back to a decimal');

// ——— stream detection ———
assert.equal(V.streamInfo({ currentSrc: 'blob:https://x/abc' }).kind, 'mse-blob');
assert.match(V.streamInfo({ currentSrc: 'blob:https://x/abc' }).note, /not reusable/i);
assert.equal(V.streamInfo({ sources: [{ src: 'https://x/stream/play.m3u8' }] }).kind, 'hls');
assert.equal(V.streamInfo({ sources: [{ src: 'https://x/v.mpd' }] }).kind, 'dash');
assert.equal(V.streamInfo({ sources: [{ src: 'https://x/v.mp4?token=1' }] }).kind, 'progressive');
assert.equal(V.streamInfo({ sources: [] }).kind, 'unknown');

// ——— caption tracks ride into the HTML and the prompt ———
const withTracks = { ...info, tracks: [{ kind: 'captions', srclang: 'en', label: 'English', src: true, default: true }, { kind: 'subtitles', srclang: 'fr', label: 'Français', src: true }] };
const ht = V.html(withTracks);
assert(ht.includes('<track kind="captions"') && ht.includes('srclang="en"') && ht.includes('label="English"') && / default>/.test(ht), ht);
assert(ht.includes('<track kind="subtitles"') && ht.includes('srclang="fr"'), 'second track');
const pt = V.prompt({ ...withTracks, stream: V.streamInfo(withTracks), player: 'video.js' });
assert(/Captions\/tracks:/.test(pt) && /captions \(en\)/.test(pt), 'prompt names the captions');
assert(/Streaming: progressive/.test(pt) && /Player library: video\.js/.test(pt), 'prompt names stream + player');

// ——— embeds: YouTube / Vimeo ———
assert.deepEqual(V.embedOf('https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1'), { provider: 'youtube', id: 'dQw4w9WgXcQ' });
assert.deepEqual(V.embedOf('https://youtu.be/dQw4w9WgXcQ'), { provider: 'youtube', id: 'dQw4w9WgXcQ' });
assert.deepEqual(V.embedOf('https://player.vimeo.com/video/76979871'), { provider: 'vimeo', id: '76979871' });
assert.equal(V.embedOf('https://example.com/not-a-video'), null);
const yt = V.embedHtml({ provider: 'youtube', id: 'dQw4w9WgXcQ', boxW: 560, boxH: 315, params: { autoplay: '1', mute: '1' } });
assert(/<iframe /.test(yt) && yt.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ') && /allowfullscreen/.test(yt) && yt.includes('autoplay=1') && yt.includes('mute=1'), yt);
const vi = V.embedHtml({ provider: 'vimeo', id: '76979871', boxW: 640, boxH: 360, params: {} });
assert(vi.includes('player.vimeo.com/video/76979871') && /width="640"/.test(vi), vi);
const ep = V.embedPrompt({ provider: 'youtube', id: 'dQw4w9WgXcQ', boxW: 560, boxH: 315, aspectRatio: '16:9', params: { autoplay: '1' } });
assert(/YouTube embed/.test(ep) && /56\.25%/.test(ep) && /```html/.test(ep), ep.slice(0, 160));

console.log('ok   video-scan: html + prompt, aspect ratio, stream kind, caption tracks, YouTube/Vimeo embeds');

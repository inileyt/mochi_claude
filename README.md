# Mochi – a tiny companion for claude.ai

Mochi is a tiny square, orange pixel-art companion (a retro 8-bit game character) that sits beside your claude.ai chat and reacts to the conversation. Click it to open a little pixel app full of tools: scan the UI of any page into a ready-to-paste AI prompt, run a **Deep scan** that turns a page into a full rebuild spec for an AI coding agent, scan an image, let Claude change a page live, take notes, pick colours and inspect fonts — and more. It's a Chrome extension that does all its work **inside your browser** and sends nothing anywhere, except the optional [online friends](#what-mochi-has) when you turn them on.

See **[What Mochi has](#what-mochi-has)** for the full list, and **[What Mochi doesn't do](#what-mochi-doesnt-do)** for the limits.

![Mochi](icons/icon-128.png)

## ⬇️ Download

### **[Download Mochi (mochi-extension.zip)](https://github.com/inileyt/mochi_claude/releases/latest/download/mochi-extension.zip)**

Always the newest version. **All versions and what changed each time: [Releases](https://github.com/inileyt/mochi_claude/releases).**
Step-by-step install guide in English, Հայերեն and Русский: **[INSTALL.md](INSTALL.md)**.

## Install in Chrome (about 2 minutes)

1. **Download** the zip above and **unzip it** (double-click on Mac; right-click → *Extract All…* on Windows). You get a folder called **`mochi-extension`** with `manifest.json` inside. Keep it somewhere permanent (e.g. Documents): Chrome loads Mochi from it every time it starts.
2. Open **`chrome://extensions`** (type it in the address bar).
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** (top-left) and select the **`mochi-extension`** folder.
5. Mochi appears as **"Mochi – a tiny companion for Claude"**. Optional: pin it from the toolbar's puzzle-piece icon.
6. A **welcome page** opens: say hi, pick Mochi's colour and an optional name, choose which chat sites it lives on, then open claude.ai. Mochi pops in at the bottom right and shows you around.

Works the same in Edge (`edge://extensions`), Brave and other Chromium browsers.

**Update:** download the new zip, unzip it over the old `mochi-extension` folder, click the circular arrow on Mochi's card at `chrome://extensions`, and reload claude.ai. Your level, outfits and settings stay. **Turn off / remove:** the switch or "Remove" on Mochi's card.

## The menu

Click Mochi to open its pixel app, with tabs (or ← →): **☻ Mochi** (scan, pick, pocket, play), **♛ Wardrobe**, **♥ Friends**, **✦ Tools**, **⚙ Settings** (language, antics, and an on/off switch for every feature). Double-click sends Mochi back to its spot; Esc or a click elsewhere closes the menu.

## What's new

**Dark theme & accessibility in Deep scan (v1.44).** A Deep scan now also emulates `prefers-color-scheme: dark`, reads the dark palette and takes a dark screenshot, and runs an **accessibility pass** — heading outline, landmarks, alt text, unnamed controls and WCAG contrast. A box in the results also lets you **tell the AI what you want** for the rebuild (stack, changes, brand colour); it goes to the top of `PROMPT.md` as a priority and is remembered for next time.

For the full history, see **[Releases](https://github.com/inileyt/mochi_claude/releases)**.

## What Mochi has

**A living companion**
- Reacts to your claude.ai chat: curious when you send, thinking/focused while Claude writes, then happy, excited, surprised or empathetic when it finishes — a face chosen from a small local word list, never storing or sending your messages.
- Idle life (blinks, breathes, looks around, hums) after ~2 minutes; sleeps after ~5; wakes when you type.
- **Play:** click for a reaction (hop, spin, wave…), drag to move it, double-click to send it home, hover to tuck it away. Its eyes follow your pointer.
- Matches claude.ai's light/dark theme, stays calm while you read, and respects your system's Reduce-motion setting.

**Grows with you** — XP for chatting, scanning and visiting; levels, a daily streak and unlocks (outfits, friends, new idle antics); a stat card and a shareable PNG. All counted only in your browser, and switch-off-able.

**Dress up & friends**
- **Wardrobe:** hats, glasses, neck items and clothes (including a cape that hangs behind); a seasonal winter outfit with pixel snow; make your own in the **outfit editor**.
- **9 characters** — Mochi, cat, robot, ghost, bunny, penguin, fox, bear cub, cloud — as yourself or as a friend beside you, each with its own look, lines and habits.
- **7 colour themes** for Mochi and each friend.

**Helpers in the chat (claude.ai)**
- **Prompt coach:** one gentle tip when a draft looks thin (never blocks sending, never edits your text).
- **Long-chat warning:** Mochi tires as a chat grows and offers a *"copy summary prompt"* to continue in a fresh chat.
- **"Claude answered" badge:** a ✓ on the tab title and icon while you're away, put back when you return.
- **Prompt library** (save, tag, insert — never sends), **answer bookmarks**, **export a chat to Markdown**, **Focus (Pomodoro)**, and a **"catch the stars"** mini-game for while Claude thinks.

**Scan & build tools** (work on any page — bring Mochi to other sites with the toolbar button)
- **Scan this UI** → palette, type scale, spacing, components and "vibe" → an AI prompt, `DESIGN.md`, CSS variables, a Tailwind theme or JSON tokens.
- **Pick an element** → one component's exact style, HTML, CSS or Tailwind.
- **Deep scan (rebuild spec)** → a zip for an AI coding agent: structure, design tokens, components and their hover/focus states, responsive layouts, dark theme, an accessibility pass, motion, a scroll timeline and screenshots, as `PROMPT.md` / `SPEC.md` / `spec.json` / `tokens.css` / `tailwind.config.js`. Brand, text and images become **placeholders by default**; a *"this is my own site"* box keeps the originals, and you can tell the agent what you want for the rebuild.
- **Image scan** (right-click a picture) → its palette, the text in it (on-device OCR), the font style, what it shows (Chrome's on-device AI) and ready AI image prompts.
- **Live Edit** (ask Claude to restyle a page, CSS applied live), **Guides** (play Claude's steps on the real website — Mochi points, never clicks for you), **Bug Reporter** (a report that writes itself), **Copy for Figma** (a page part as editable SVG layers), **Responsive preview**, **Scan a video / the hero**, **Broken links & images**, **Notes** per page/site, **Colour picker**, **Font inspector** (Alt+F), and **"My design taste"** (turn what you scan into a design brief for Claude).

**Optional extras**
- **Online friends** (off by default; needs your own small Firebase project): a Mochi code, chat, visits from friends' Mochis, and a shared friendship level. Nothing from your Claude chats is ever shared.
- **ChatGPT & Gemini** (off by default; you grant the site in Settings): Mochi keeps you company there too.
- **11 languages**, and your settings, level and unlocks follow you through Chrome sync.

## What Mochi doesn't do

- **It never acts for you.** It never clicks, sends or edits your messages. The only time it puts anything in the message box is when you press **Paste** (pocket), **Insert** (library) or **Paste the image and question** — and then *you* press Enter. During a Deep scan or a Guide it never submits forms, follows links or presses buy/pay/delete/subscribe-type buttons; it restores the page afterwards.
- **No network**, with one opt-in exception: Mochi makes no network requests at all, except **online friends** when you turn them on (then only to the Firebase project set up for your copy).
- **A scan sees the front end only** — what's on screen and the page's own styles. No backend logic or data, nothing behind a login, only the A/B variant you see. Canvas/WebGL, video, iframes and third-party widgets can't be read (they're marked *approximate*); JavaScript motion is described from samples; very large pages are analysed up to a cap. Every spec lists this in its own "Not captured" section.
- **Use it responsibly.** A Deep scan is for learning, prototyping and your own projects. Respect other sites' trademarks, content and font licences — the placeholders are there so a rebuild doesn't copy someone else's brand, and copying a *distinctive* design 1:1 can be a trademark / trade-dress problem even without the name or images. Full guidance: **[Acceptable Use & Legal](docs/acceptable-use.md)**.

## Privacy

Mochi does its work in your browser and keeps what it saves in `chrome.storage.local`, only on your computer.

- **Your messages:** read once, in memory, to pick a face (a small built-in word list). Never stored, logged or sent. The prompt coach and long-chat counter are the same — in memory, nothing kept but, for long chats, which conversations were already warned about.
- **Scans and tools** (notes, bookmarks, library, picked colours, design-taste notes, kept Live Edits, bug reports) stay in `chrome.storage.local`; they're copied or downloaded only when you press a button.
- **Permissions:** `storage`; `activeTab` + `scripting` for the toolbar button (one tab, only after you click it); `contextMenus` + `offscreen` for Image scan; `debugger` for Deep scan and the Bug Reporter (one tab, only while it runs, a short command allowlist — Chrome shows its "started debugging" bar). ChatGPT/Gemini and "Mochi on every site" are **optional** permissions, asked only when you turn them on and handed back when you turn them off.
- **Sync:** with Chrome sync on, your settings, level and unlocked items are copied by Chrome itself to your other computers — no network request from Mochi. The pocket, library, bookmarks and online-friends data stay on each computer.
- **Online friends** (only when on) send an anonymous id, your Mochi code, chosen name, Mochi's look and level, friend requests, friendship XP and the messages you write to friends — never anything from your Claude chats. *Delete my online data* removes it all.

## If Mochi stops reacting

claude.ai (and ChatGPT, Gemini) change their pages from time to time. Mochi recognises the chat by a few markers listed per site in `src/sites/*.js`; if it still appears but stops reacting, that's the only file that needs updating. If nothing matches, Mochi stays as a plain companion and the chat is never affected either way.

## From the terminal (CLI & MCP)

Mochi also has a **command-line companion** in [`cli/`](cli/README.md) — a
scriptable subset of the extension's Deep scan that runs in headless Chromium
(Playwright). The extension itself still runs in Chrome; the CLI is a separate
tool that reuses the extension's own scan logic.

```bash
node cli/mochi.mjs scan https://example.com     # one page  → a rebuild kit (.zip)
node cli/mochi.mjs crawl https://example.com     # whole site → one combined kit
```

Each kit holds `tokens.css`, `components.css`/`.html`/`.jsx` (the detected
buttons, inputs and cards as code), `DESIGN-SYSTEM.md`, `AUDIT.md` (a design +
accessibility grade), `A11Y.md`, `spec.json` and screenshots. `crawl` follows
same-origin links and the sitemap only, respects `robots.txt`, skips
login/cart/checkout/account and file links, and caps the page count.

There is also an **MCP server** (`node cli/mcp.mjs`) exposing `mochi_scan` and
`mochi_crawl`, so an MCP-aware assistant can ask Mochi to scan a page or a site.

Like the extension, the CLI is read-only: it loads and reads pages; it **never
clicks, types or submits**, and a fresh headless browser sees only logged-out
content. Full details and options are in **[cli/README.md](cli/README.md)**.

## For developers

Source layout, the data formats for outfits/characters/vibes, the test suite and how to contribute (including new languages and outfits) are documented in **[CONTRIBUTING.md](CONTRIBUTING.md)** and **[dev/README.md](dev/README.md)**. The `spec.json` schema is in [docs/rebuild-spec.schema.md](docs/rebuild-spec.schema.md).

**For maintainers:** bump `version` in `manifest.json` and push to `main`; GitHub Actions runs the tests, builds the zip and publishes the release. Add `release-notes/<version>.md` to describe a release in your own words.

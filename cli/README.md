# Mochi CLI

Run a Mochi scan from the terminal. `mochi scan <url>` opens the page in a
**headless browser** (Playwright) and writes a **rebuild kit** (a `.zip`) you can
hand to an AI coding agent or a teammate.

This is the **command-line quick scan** — the scriptable subset of the browser
extension's deep scan. It gives you:

- **Screenshots** at four widths (1440 / 1024 / 768 / 390 px)
- **`tokens.css`** — measured colours, fonts, spacing and radii, plus the page's own CSS variables
- **`components.css` / `components.html` / `components.jsx`** — the detected components (buttons and their variants/sizes, inputs, repeated cards) as ready code: one self-contained CSS class each (wired to the `tokens.css` variables), a preview page, and React components — reusing the extension's own generators. Written when any components are found.
- **`DESIGN-SYSTEM.md`** — which CSS framework the page uses (Tailwind, Bootstrap, MUI, shadcn/ui…), reusing the extension's own detector
- **`AUDIT.md`** — a design-consistency + accessibility grade with ranked, concrete things to tighten (near-duplicate colours, off-grid spacing, unnamed controls…), reusing the extension's own audit
- **`A11Y.md`** — a quick accessibility pass (lang, heading outline, missing `alt`, unnamed controls, landmarks, and text-contrast against WCAG AA)
- **`PROMPT.md`** — instructions for an AI agent, and **`spec.json`** with everything machine-readable

The full deep scan — per-component styles, hover/click states, motion and
scroll behaviour — is the **browser extension**, which needs a real browser
session (and your logins). The CLI is read-only: it loads and reads the page;
it **never clicks, types or submits**.

## Install (optional)

Run it in place with `node cli/mochi.mjs …`, or install it so `mochi` is on your
`PATH` anywhere:

```bash
cd cli && npm install -g .
mochi scan https://example.com
```

The install bundles the extension's pure deep-scan modules into `cli/vendor/` (an
automatic `prepare`/`prepack` step), so the global `mochi` works outside the repo.
Playwright and its Chromium must be available on the machine.

## Use

```bash
node cli/mochi.mjs scan https://example.com
```

Options:

| Flag | Meaning |
| --- | --- |
| `-o, --out <file>` | where to write the `.zip` (default: `rebuild-<host>-<date>.zip`) |
| `--own` | your own site — skip the placeholder-branding note |
| `--widths <list>` | screenshot widths, comma-separated (scan default: `1440,1024,768,390`; crawl default: `1440`) |
| `--cap <n>` | **crawl only** — how many pages to scan (default: 10, max: 25) |
| `--include <globs>` | **crawl only** — only follow paths matching these globs (comma-separated, e.g. `/blog/*`) |
| `--exclude <globs>` | **crawl only** — skip paths matching these globs (comma-separated, e.g. `*/tag/*`) |
| `-j, --concurrency <n>` | **crawl only** — pages to scan at once (default: 1, max: 4) |
| `--timeout <seconds>` | page-load timeout (default: 45) |
| `--headful` | show the browser (default: headless) |
| `--json` | print a machine-readable report to **stdout** (pipe-friendly) |
| `--no-zip` | skip writing the `.zip` (just report / gate) |
| `--min-grade <A–F>` | **gate** — exit non-zero if the audit grade is below this letter |
| `--max-contrast-fails <n>` | **gate** — exit non-zero if more than `n` WCAG-AA contrast failures |

Example:

```bash
node cli/mochi.mjs scan https://example.com -o kit.zip --own --widths 1440,768
```

## Use it as a CI gate

`scan` and `crawl` can double as a **CI (continuous-integration) check** — fail
the build when a design or accessibility bar isn't met. The human summary goes to
`stderr`, so `stdout` stays clean JSON for `jq`:

```bash
# Fail the job if the page drops below a B, or has any failing-contrast text.
node cli/mochi.mjs scan https://example.com --no-zip --min-grade B --max-contrast-fails 0

# Capture the report for a dashboard.
node cli/mochi.mjs scan https://example.com --no-zip --json > report.json
```

Exit codes: **0** ok · **1** usage/runtime error · **2** a gate threshold was not met.
For `crawl`, the contrast gate sums failures across every scanned page.

## Whole-site crawl

```bash
node cli/mochi.mjs crawl https://example.com --cap 12
node cli/mochi.mjs crawl https://example.com --include '/blog/*' --exclude '*/tag/*' -j 3
```

`crawl` scans a whole site in one go and writes **one combined kit**: a shared
`tokens.css` and `DESIGN-SYSTEM.md`, a per-page `A11Y.md`, and `pages/<slug>/`
with each page's screenshot(s). `PROMPT.md` tells an agent to rebuild the site
with one shared layout and per-page content.

It discovers pages the same careful way the browser extension does, and
**follows links only — it never clicks, types or submits**:

- same-origin links on the start page, plus the site's own `sitemap.xml`;
- `robots.txt` is respected;
- login / logout / cart / checkout / account / admin pages and file links are skipped;
- the page count is capped (`--cap`, default 10, hard max 25);
- you can narrow what's followed with `--include` / `--exclude` glob filters (matched
  against the URL path; the start page is always scanned), and scan a few pages at
  once with `-j` / `--concurrency` (default 1, max 4 — a polite ceiling).

## Compare two pages

```bash
node cli/mochi.mjs diff https://old.example.com https://new.example.com
node cli/mochi.mjs diff https://a.example.com https://b.example.com --json
```

`diff` scans both pages and prints **what changed** between them — the design
system, the audit grade (with the score delta), colour roles, fonts, spacing
base, the component set (added / removed), and the accessibility headline
(contrast failures, missing `alt`, `<h1>` count, `lang`). Good for a
before/after on a redesign, or checking one page against another. `--json` emits
the structured diff instead of the text summary. Read-only, like the rest.

The same quick scan is exposed over the **Model Context Protocol (MCP)** — the
open standard MCP-aware assistants (Claude Desktop, some editors) use to call
external tools — so an assistant can ask Mochi to scan a page itself.

```bash
node cli/mcp.mjs
```

It speaks JSON-RPC 2.0 over stdio (the MCP stdio transport) and exposes two
tools, each writing the `.zip` and returning a summary with `PROMPT.md` and
`tokens.css` inlined:

- **`mochi_scan`** (`{ url, out?, own?, widths? }`) — one page.
- **`mochi_crawl`** (`{ url, out?, own?, widths?, cap?, include?, exclude?, concurrency? }`) —
  the whole site (same link-following, robots and page-cap rules as the `crawl`
  command; `include`/`exclude` are glob arrays, `concurrency` defaults to 1, max 4).

No new dependency — it is hand-rolled on top of the same scan core, so
Playwright stays the only one.

Register it with an MCP client by pointing at `cli/mcp.mjs`, e.g.:

```json
{
  "mcpServers": {
    "mochi": { "command": "node", "args": ["/absolute/path/to/mochi_claude/cli/mcp.mjs"] }
  }
}
```

(After `npm install -g` / `npm link` in `cli/`, the `mochi-mcp` command is on
your `PATH` and can be used in place of `node .../cli/mcp.mjs`.)

## Notes

- **Logged-in pages:** a fresh headless browser is not signed in anywhere, so it
  sees only what a logged-out visitor sees. For pages behind a login, use the
  browser extension in your own session.
- **Playwright** is the only dependency, and it drives the Chromium that is
  already present in this environment. It reuses the extension's own
  `src/deep-scan/design-system.js` and `src/deep-scan/zip.js` directly, so the
  framework detection and zip format stay identical to the extension.

## Test

```bash
node cli/mochi.test.mjs       # CLI: colour/token shaping + end-to-end scan of the fixture
node cli/crawl.test.mjs       # crawl: planning + filters + end-to-end crawl of the fixture site
node cli/audit.test.mjs       # audit: grading + findings + AUDIT.md in the kit (pure)
node cli/component.test.mjs   # components: components.css/.html/.jsx in the kit (pure)
node cli/gate.test.mjs        # gate: JSON report + CI thresholds (pure)
node cli/diff.test.mjs        # diff: structured spec diff + self-diff is empty end to end
node cli/install.test.mjs     # install: vendoring + the deep-scan resolver's global-install fallback
node cli/mcp.test.mjs         # MCP: handshake + tools/list + tools/call scanning the fixture
```

They scan the repo's own `test/deep-scan/` fixtures and assert the produced
kit. `npm test` (in `cli/`) runs all eight.

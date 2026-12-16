# Working with the owner of this repo

## Communication preferences (apply in EVERY conversation)

- **Reply in Armenian.** All responses to the user are in Armenian.
- **Use professional/technical terms when talking to the user, and translate each one inline the moment it appears.** The user knows the field but does not keep every abbreviation memorized, and wants to build the professional vocabulary. So:
  - Expand every abbreviation the first time it is used in a message, e.g. "CLI (Command-Line Interface)", "MCP (Model Context Protocol)", "CDP (Chrome DevTools Protocol)".
  - Put the short meaning right next to the term (a word or clause in parentheses), not in a separate paragraph.
  - Prefer the real professional term over a watered-down phrasing — then gloss it — so the user learns to speak professionally.
  - **Repeat the terms often** across the conversation so they stick; a brief re-gloss on reuse is welcome, not noise.
- Keep explanations honest about limits and trade-offs; don't oversell.

## Project guardrails (Mochi — MV3 Chrome extension)

- Do not rewrite Mochi. Do not remove working features. Do not replace Firebase.
- No new servers, paid services, or the creator's API keys.
- Ask before: deploying Firestore rules, migrating/deleting Firebase data, adding any new network dependency, or adding new permissions.
- The crawl/scan follows links only — it never clicks buttons or submits forms ("never acts for you").
- Release flow: feature branch → PR (via `gh api ... /pulls`) → merge (via `gh api -X PUT ... /merge`); version bump reaching main triggers the Release workflow. Never `git reset --hard origin/main` (the local ref is stale) — use `git fetch origin main` then `git reset --hard FETCH_HEAD`.
- Keep file parity: every deep-scan content script appears, in the same order, in manifest.json, src/background.js FILES, and the three test HTML pages; all 11 locales keep identical keys. Run `bash dev/verify.sh` + the relevant `node tests/smoke.mjs <group>` before committing.

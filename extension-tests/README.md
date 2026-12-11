# Extension tests

jsdom tests for the browser extension in `../extension`. No browser needed.

    cd extension-tests
    npm ci
    npm test

Uses Node's built-in runner (`node --test`), so the only dependency is jsdom. Runs in a few seconds.

## Why this folder is not inside `extension/`

`extension/` is what you "Load unpacked" and what the release zip is built from. A `node_modules` folder inside it would break unpacked loading (Chrome refuses directory names that start with an underscore, and many packages contain `__tests__`) and would end up in the zip. A manifest test fails if `node_modules` or `package.json` ever appear in `extension/`.

## What is covered

| File | Covers |
|---|---|
| `adapters.test.mjs` | LinkedIn, Indeed and Glassdoor extraction, through the same `GET_CURRENT_JOB` message the toolbar popup uses |
| `card.test.mjs` | The floating card (states, timers, offset) and the watcher in `shared.js` (once per job, seen list, prompt mode, SPA navigation, orphaned context) |
| `background.test.mjs` | Offline queue (lock, dedupe, per-item persistence), local `dateApplied`, duplicate detection, error handling, token refresh, badge |
| `manifest.test.mjs` | Script load order, exact permissions, extension ID derived from the pinned key, version matches the README, no dev files in `extension/` |

## Fixtures are synthetic

The HTML files in `fixtures/` were written by hand from the page structure recorded in Issues 49-53 and the adapter header comments. They are **not** captures of live pages, so they prove the adapters handle the documented structure, not that LinkedIn/Indeed/Glassdoor still look that way. Each file says so in a comment.

When a site redesign breaks an adapter:

1. Open the real job page, DevTools, Elements.
2. Right-click `<html>`, Copy, Copy outerHTML.
3. Paste into `fixtures/<site>-<case>.html`, then delete scripts, styles, images and everything unrelated to the title, company and job panel. Keep the `<title>`.
4. Add a test next to the existing ones, watch it fail, fix the adapter.

Remove personal data from a capture before committing it.

## Notes for writing tests

- Content-script tests call `openPage()` / `openFixture()` from `harness.mjs`. Call `page.close()` in a `finally`; the watcher polls every 1.5s and would keep Node alive.
- Card timers (8s collapse, 2.5s done-hide) are controllable: `page.timers.fire(8000)`.
- Objects that come out of the jsdom window belong to another realm; compare them as plain data (`JSON.parse(JSON.stringify(x))`) with `assert.deepEqual`.
- `loadBackground()` imports a fresh copy of `background.js` per test, so module state (the queue lock, the application cache) never leaks between tests.

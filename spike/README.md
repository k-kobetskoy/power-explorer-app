# PER-230 spike: tabs as separate app instances

Throwaway code. Not product code, not for merging. Results and the recommendation are in the note
`docs/research/2026-12-22-PER-230-tabs-spike.md` of the notes repository; raw numbers are in `spike/results/`.

Needs `npm ci`, `npm run build:dev`, `npm run build:electron`, and `npm run build:extension` for the extension checks.
The desktop harness refuses to start without `SPIKE_USERDATA` (a temporary folder with "spike" in its name), so it never uses
the real profile. All https requests of the app are answered inside the main process by `fake-dataverse.js`.

| File | Check |
|---|---|
| `desktop/main.js`, `shell.*`, `strip.*`, `bridge-shim.js` | The harness: iframe shell (C), `WebContentsView` per tab (C'), sub-frame preload, real `AuthHandler` |
| `desktop/check-bridge-nav.mjs`, `check-modes.mjs`, `check-focus.mjs` | Items 1 to 3 |
| `desktop/freeze.mjs <iframe or views> [rows]` | Items 4 and 7 (freeze) |
| `desktop/check-hide.mjs <visibility, offscreen or display>` | Item 5 |
| `desktop/check-memory.mjs <iframe or views>` | Items 6 and 7 (memory) |
| `desktop/check-views.mjs`, `check-hotkeys.mjs` | Item 7 (IPC per tab, zoom, hotkeys, menus over the tab) |
| `extension-check.mjs` | Items 8 to 11 |

The only change outside `spike/` is `AppComponent.isIframe = false` (item 1).

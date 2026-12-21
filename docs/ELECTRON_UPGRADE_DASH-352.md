# PLAN: Upgrade dash-electron's Electron (DASH-352)

**Status:** Approved by John 2026-12-20 (target Electron 45.8.2; dropping macOS 12 accepted). Changes found while implementing are listed at the end.
**Ticket:** DASH-352 · **Repos:** dash-electron (the bump, CI, packaging), dash-core (the clipboard fix). dash-react is not affected.

## Task in one sentence

Move Dash from Electron 39.8.9 (Node 22.22.1) to a supported Electron that ships Node 24, fix what that breaks, and prove it in CI and in a test copy of Dash before John decides whether to merge.

## Which version

| Electron                 | Node    | Notes                                                                                                    |
| ------------------------ | ------- | -------------------------------------------------------------------------------------------------------- |
| 39.8.9 (today)           | 22.22.1 | No release since May 2026; out of support                                                                |
| 43.10.1                  | 24.24.0 | Oldest supported major                                                                                   |
| 44.13.3                  | 24.24.0 | Removes the clipboard from preload scripts, drops macOS 12                                               |
| **45.8.2 (recommended)** | 24.24.0 | Newest; longest support. Deprecates the synchronous `safeStorage` calls (they still work; removed in 46) |

All three meet OpenConnector's Node minimum (DASH-351). **Correction:** I said earlier that the support window was 41–43. It is **43–45**.

## What I checked in Dash's code (2026-12-20)

| Area                  | Finding                                                                                                                                                                                                 | Breaks?                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Native modules        | None in dash-electron or dash-core dependencies                                                                                                                                                         | ✅ no rebuild problems                                                                                          |
| Preload sandbox       | Every Dash window sets `sandbox: false`; the scan window has no preload                                                                                                                                 | ✅ Electron 45's sandboxed-preload removals (Buffer, events, timers) don't apply                                |
| **Clipboard**         | `dash-core/electron/api/mainApi.js` uses `clipboard` from the preload (Copy buttons, DASH-183). Removed from renderers in **44** (deprecated in 41). Its guard means Copy would **silently do nothing** | ❌ **fix**: copy through a main-process IPC call                                                                |
| **Electron download** | From **42**, `npm install` no longer downloads Electron (supply-chain change). `npx electron` downloads on first run, but Playwright's `_electron.launch`, Forge and CI may hit "no binary"             | ❌ **fix**: run `npx install-electron --no` after `npm ci` in CI workflows, `ci.sh`, Dash Test setup            |
| **safeStorage**       | 16 synchronous calls in 8 dash-core files (providers, secure store, bots, profiles, goals, issues, publisher key)                                                                                       | ⚠️ on 45: deprecated with warnings, still works. **Follow-up ticket**: move to the async API before Electron 46 |
| macOS notifications   | **42** switches to `UNNotification`; `notificationController.js` uses `new Notification`                                                                                                                | ⚠️ check in the test build (unsigned dev builds may not show them)                                              |
| Dialogs               | **43**: dialogs with no `defaultPath` open in Downloads                                                                                                                                                 | ⚠️ check file pickers still start where expected                                                                |
| macOS 12              | **44** drops macOS 12                                                                                                                                                                                   | ⚠️ users on macOS 12 stop getting Dash updates. John to accept                                                  |
| Electron-as-Node      | MCP servers and checks run with `ELECTRON_RUN_AS_NODE` (`mcpController.js`, `checks/`), so they move from Node 22 to 24                                                                                 | ⚠️ run the MCP and checks tests, and a real stdio MCP server in the test build                                  |
| Tooling               | Forge 7.11, @electron/rebuild 3.6, Playwright 1.58                                                                                                                                                      | ⚠️ update only if they fail with the new Electron                                                               |
| Universal build       | esbuild x64 + arm64 binaries stitched in `release-app.yml`                                                                                                                                              | ⚠️ prove in a CI signed build (no release)                                                                      |

## Steps

1. **dash-core first** (cross-repo order): branch `feat/DASH-352-electron-upgrade` (worktree). Copy through IPC: `mainApi.clipboard.writeText` → `ipcRenderer.invoke("clipboard:write-text")`, plus a unit test. `npm run ci`.
2. **dash-electron**: worktree branch `feat/DASH-352-electron-upgrade`. Pin `electron` to the chosen version exactly. Register `clipboard:write-text` in the main process (the `clipboard` module still exists there). Add `npx install-electron --no` after `npm ci` in `pr-ci.yml`, `e2e-flows.yml`, `release-app.yml` and `ci.sh` where Electron is launched. Link the dash-core branch. `npm run ci`.
3. **CI proof, no release:** push both branches with `ci:push` (no PR). Run the e2e flow suite in GitHub Actions, never on John's Mac, plus a signed and notarized arm64 + universal build kept as an artifact (the same pattern as the DASH-351 spike workflow). Any failure gets fixed or listed.
4. **Hands-on check** in a test copy: a dev Dash on the new Electron with **a copy of Dash Test's data** (own data folder, MCP port 3143, debugging port 9335). It never touches Dash Test (which stays on Electron 39 for John) or John's real Dash. Check: app starts; dashboards and widgets render; Copy buttons; a stdio MCP server provider; a bot run with keychain-protected keys (safeStorage); a notification; file pickers; profile save/load. Launched in the background, and only with John's OK, because it opens a window.
5. **Report**: what broke and how each was fixed, CI results, open items. John decides on the PRs (`ci:pr`) and the release. **No merge, no release without John's words.**
6. **Follow-ups (own tickets, with John's OK):** async `safeStorage` before Electron 46; let DASH-351 drop the Bun helper and run OpenConnector on Electron's Node.

## Files

| Repo          | File                                                                                        | Change                                     |
| ------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------ |
| dash-core     | `electron/api/mainApi.js` (+ test)                                                          | clipboard via IPC                          |
| dash-core     | `electron/controller/clipboardController.js` (+ test) or a handler beside `app:get-version` | main-process `clipboard.writeText`         |
| dash-electron | `package.json`, `package-lock.json`                                                         | `electron` pinned to the chosen version    |
| dash-electron | `public/electron.js`                                                                        | register `clipboard:write-text`            |
| dash-electron | `.github/workflows/pr-ci.yml`, `e2e-flows.yml`, `release-app.yml`, `scripts/ci.sh`          | `npx install-electron --no` after `npm ci` |
| dash-electron | Forge / Playwright versions                                                                 | only if they fail                          |
| ~/DashTest    | none                                                                                        | a separate test copy is used instead       |

## Risks

-   The previous attempt's failure is unknown. The Electron download change (42) is a likely candidate. If something else shows up, it's recorded on DASH-352 this time.
-   The e2e flow suite may have Electron-version-sensitive timing; failures get triaged (real bug vs. flaky).
-   macOS 12 users lose updates (44+).
-   safeStorage deprecation warnings in logs until the follow-up.

## Found while implementing

-   **Node 20 in CI was a second blocker.** Electron 45's npm package needs Node ≥ 22.12 to install and launch. `scripts/ci.sh` and `pr-ci.yml`, `e2e-flows.yml` and `bump-deps.yml` ran Node 20 (the repo's `.nvmrc` already said 22). Everything is now on **Node 24**, the same major as Electron 45's own Node 24.24: `ci.sh`, every workflow and `.nvmrc`.
-   **Electron download:** confirmed. After `npm install electron@45.8.2`, `node_modules/electron/dist` was empty. Instead of adding a step to every workflow, `package.json` has one `postinstall: install-electron` (Electron's own installer, the code its old postinstall ran). Every `npm ci` / `npm install` — CI, Dash Test, a fresh clone — downloads the binary.
-   **Copy:** the main-process handler `clipboard:write-text` uses a plain `ipcMain.handle` (not `loggedHandle`), so copied text (people copy keys) never reaches the debug broadcast.
-   **Hands-on check (packaged "Dash Electron 45 Check", a copy of Dash Test's data with every bot paused):** Electron 45.8.2 reported by the app; dashboards, Code Factory and Jobs render; Copy puts the text on the system clipboard; saving a provider key and reading it back works (keychain); a stdio MCP server started with `command: "node"` runs on Electron's own Node 24.24.0 (`ELECTRON_RUN_AS_NODE`) and answers a tool call; a notification sends; no console errors. Pop out opens the dashboard in its own window.
-   **First launch of a new, unsigned app identity:** macOS showed a keychain prompt and the main process waited on it (the synchronous `safeStorage` call at startup); the window loaded an empty page until reloaded. Every later launch was normal. Signed builds with a known identity don't prompt. The async `safeStorage` follow-up would also remove the wait.
-   **e2e (CI):** the first run failed DV3/DV16 (Pop out) and MT3.
    -   **DV3/DV16 — the tests read too early.** On Electron 45 a new window's url is empty at the "window" event, and its first blank page already counts as loaded. The test now waits until the window has a url (checked by hand: Pop out works).
    -   **MT3 — a real bug (DASH-347), which Electron 45's timing exposed.** A bot on two teams that failed its checks ran its retries for its _first_ team, not the team the run was for: the checks job was created on the bot's first team, and `flowBotHooks.runBot` dropped the team on the way to the run. So Probe's retries were recorded as Code Factory runs, and Code Factory's own run was skipped because Coder was busy. Fixed in dash-core (`checkJobs.js`, `flowRunner.js`, `flowBotHooks.js`, with tests); MT3 now also waits until each team's checks job is done.
    -   **Result:** with both branches, every screen passes (multiteam 3 of 3). D8c (workflow) failed once with a menu covering the sidebar and passed on 2 re-runs: flaky, unrelated.
-   **Signed universal build:** `electron-45-check.yml` built, signed and notarized the x64 + arm64 app (artifact only, no release).

# Dash-Electron — Electron App Template

> ⚠️ **THIS FILE IS A PROTOCOL, NOT DOCUMENTATION.**
> Every section marked MANDATORY must be followed in order, without exception.
> If anything is unclear — requirements, file locations, which repo to change —
> **ASK before proceeding. Do not infer. Do not improvise.**

---

## ⚠️ MANDATORY: Before Any Code Changes

These steps are NON-NEGOTIABLE and must happen in this exact order before writing any code:

1. Sync dash-electron (this repo):

    ```bash
    git checkout master && git pull origin master
    ```

    **If this checkout is already in use** (on another branch, with changes, or a
    bot or another Claude session is working in it), don't switch it. Work in a new
    git worktree instead, and skip step 4 (the worktree already has its branch):

    ```bash
    git fetch origin master
    git worktree add -b feat/<TICKET-KEY>-<slug> ../$(basename "$PWD")-<TICKET-KEY> origin/master
    cd ../$(basename "$PWD")-<TICKET-KEY> && npm ci
    ```

    `ci.sh` works the same in a worktree (it never checks out `master`).

2. Locate and sync dependency repos:

    ```bash
    REPO_ROOT="$(git rev-parse --show-toplevel)"
    DASH_CORE="$(find "$(dirname "$REPO_ROOT")" -maxdepth 3 -name "package.json" | xargs grep -l '"name": "@trops/dash-core"' 2>/dev/null | head -1 | xargs dirname)"
    DASH_REACT="$(find "$(dirname "$REPO_ROOT")" -maxdepth 3 -name "package.json" | xargs grep -l '"name": "@trops/dash-react"' 2>/dev/null | head -1 | xargs dirname)"
    echo "dash-core:  $DASH_CORE"
    echo "dash-react: $DASH_REACT"
    ```

    If either is not found, **STOP and ask the user where the repo is cloned.** Do not assume a path.
    If it finds a worktree copy (a folder like `dash-core-DASH-48`), use the plain sibling
    folder (`dash-core`, `dash-react`) instead.

3. Pull latest in each found repo:

    ```bash
    cd "$DASH_CORE" && git pull origin master
    cd "$DASH_REACT" && git pull origin main
    ```

4. Return to this repo and create a feature branch:
    ```bash
    cd "$REPO_ROOT"
    git checkout -b feat/<TICKET-KEY>-<slug>
    ```

**If any pull fails: STOP. Report the exact error. Do not proceed.**

---

## ⚠️ MANDATORY: PRD Gate

Before writing any code for a feature:

1. Check for local PRDs:
    ```bash
    ls docs/requirements/prd/
    ```
2. Check for framework PRDs in dash-core (discovered via step 2 above):
    ```bash
    ls "$DASH_CORE/docs/requirements/prd/"
    ```
3. If a relevant PRD exists, read it fully before proceeding.
4. Confirm to the user: "Read PRD: `<filename>`" or "No relevant PRD found."
5. Do not start implementation until this confirmation is given.

---

## ⚠️ MANDATORY: PRD Management

When implementing a new feature or significant enhancement:

1. **Check for existing PRD:** Check `docs/requirements/prd/` in this repo and in dash-core
   (discovered via the repo discovery protocol above).
2. **If a PRD exists:** Read it fully. Update its status, acceptance criteria, and implementation
   notes to reflect the current work. Do not create a duplicate.
3. **If no PRD exists:** Create one using `node scripts/prdize.js "Feature Name"` (or manually
   from the template at `docs/requirements/PRD-TEMPLATE.md`). At minimum, fill in: Executive Summary,
   Problem Statement, and User Stories with acceptance criteria.
4. **After implementation:** Update the PRD with implementation notes, lessons learned,
   and correct status (Draft → In Progress → Implemented).

Bug fixes and single-file changes do not require a PRD.
Template-specific features: PRD goes in this repo. Framework features: PRD goes in dash-core.

---

## ⚠️ MANDATORY: Development Phases

These four phases are sequential and cannot be skipped, combined, or reordered.

### Phase 1 — PLAN

1. State the task in one sentence.
2. List every file that will be created or modified.
3. List any dependencies that will be added.
4. Identify risks, ambiguities, or cross-repo implications.
5. **Wait for explicit user approval before writing a single line of code.**
   Acceptable approvals: "proceed", "looks good", "go ahead", 👍.
   Silence is NOT approval.

### Phase 2 — IMPLEMENT

1. Make only the changes listed in the approved plan.
2. Do not refactor, rename, or "improve" anything outside the plan.
3. Do not add dependencies not listed in the plan.
4. Run Prettier when done:
    ```bash
    npm run prettify
    ```
5. Fix any Prettier errors before proceeding.

### Phase 3 — VALIDATE

1. Run the full CI validation:
    ```bash
    npm run ci
    ```
2. If it fails, fix the errors and re-run. Do not proceed with a failing build.
3. Do not mark this phase complete until `npm run ci` exits cleanly.
4. **If you cannot make CI pass: STOP. Report the exact output. Do not proceed.**

### Phase 4 — RELEASE

1. Use the CI script — **this is the only approved release path**:
    ```bash
    npm run ci:release -- -m "type(scope): description"
    ```
2. Do not manually construct `git commit`, `git push`, `git tag`, or `gh pr` commands.
   Manual git commands outside of `ci.sh` are not permitted.
3. It ends with `Release complete: v<version> (<commit>)`. Confirm that line to the user.
4. **If it stops partway** (a failed push, a merge conflict, a closed laptop): fix the cause
   and run the **same command again** on the same branch. It resumes from where it stopped.
   Never finish a release with hand-made git commands.

---

## ⚠️ MANDATORY: UI Component Rule — Use @trops/dash-react for All UX

`@trops/dash-react` is the UX library for the entire Dash ecosystem. **Every new UI
element across dash-electron, dash-core, and widgets must come from
`@trops/dash-react`** so that user theme switches propagate through the app
without per-component overrides. This is the same rule the AI Widget Builder
enforces on AI-generated widgets — it applies to hand-written code too.

**The design guide is the reference:** dash-react `docs/design-guide.html` (rules, Aurora color roles, spacing, patterns, the review checklist) and `docs/component-gallery.html` (every component, live, with known issues). Tailwind palette classes render in Dash colors here (dash-react `aurora-palette.cjs`), but app code should still use theme roles and dash-react components.

**Before writing any new component or markup:**

1. Check whether `@trops/dash-react` already provides the primitive (Button,
   ButtonIcon, Card, Panel, Heading, SubHeading, Paragraph, Tag, Modal,
   InputText, TextArea, Switch, Toggle, Checkbox, RadioGroup, Slider, Alert,
   Tabs, Accordion, DataList, EmptyState, Skeleton, Toast, ProgressBar, Table,
   Menu, MenuItem, DropdownPanel, FontAwesomeIcon, ThemeContext, …).
2. If yes, use it. Do not duplicate.
3. If no, the correct fix is to **add the missing primitive to dash-react first**
   (cross-repo task), then consume it from dash-electron / dash-core. Do not
   build a local Tailwind-styled `<div>` that bypasses the theme.
4. For the rare case where you need raw HTML, read theme tokens from
   `ThemeContext` (e.g. `currentTheme["bg-primary-medium"]`,
   `currentTheme["text-primary-light"]`). Hardcoded Tailwind classes
   (`bg-gray-800`, `border-white/10`, `hover:bg-gray-700`) won't follow theme
   switches and create a visual rift between themed and non-themed surfaces —
   use them only when both ThemeContext AND a dash-react primitive are
   genuinely unavailable, and document why.

**Do not invent new Tailwind classes outside the safelist.** dash-electron
ships a prebuilt CSS bundle; opacity-modifier classes (`bg-white/5`,
`text-gray-200/40`) and arbitrary values (`text-[10px]`, `w-[440px]`) silently
fail to render. The right answer is almost always "use a dash-react component"
or "read a theme token" — not "add a class to the safelist."

The dash-core repo enforces this with `npm run lint:safelist`. Run it locally
before committing UI changes to dash-core.

---

## ⚠️ MANDATORY: Cross-Repo Changes

When a task touches dash-core or dash-react AND dash-electron:

1. Sync ALL repos first (see Mandatory Pre-Work above).
2. Make and validate changes in the dependency repo **first** (dash-core or dash-react).
3. Run that repo's `npm run ci` to confirm it passes before touching dash-electron.
4. Only then update dash-electron.
5. Never modify dash-electron to work around a missing dash-core change — fix it at the source.
6. Read `.claude/skills/cross-repo-dev/SKILL.md` before starting any cross-repo task.

---

## ⚠️ NON-NEGOTIABLE RULES

-   **Never skip a phase.** Even if the task "seems simple."
-   **Never combine phases.** Do not implement and validate in the same step.
-   **Never push directly to master.** Always use feature branches and PRs via `ci:release`.
-   **Never use `git push --force` or `git reset --hard`.**
-   **Never use `git add .` or `git add -A`.** Stage only the files changed in Phase 2.
-   **When in doubt, ask.** Do not infer requirements. Do not improvise solutions.
-   **If a command fails, stop.** Report the exact error output. Do not attempt workarounds.
-   **CSS is built on demand, not watched.** `npm run dev` no longer runs a Tailwind
    watcher — it uses the already-built `public/tailwind.css`. The generated CSS only
    changes when you touch the **safelist**, the **design tokens** (`src/design.css` /
    `src/index.css`), `tailwind.config.js`, or introduce a **brand-new utility class**.
    In those cases only, run `npm run css` once to rebuild (the broad safelist already
    pre-generates every color/shade/layout combo, so genuinely-new classes are rare).
    For a session where you're actively churning classes, `npm run dev:css` runs dev
    with an unminified watcher. `ci.sh` still rebuilds the CSS when `src/index.css` or
    `tailwind.config.js` has changed, so releases always ship a fresh, minified bundle.
    Do not add a CSS watcher back into the default `dev` or any pre-commit sequence.

---

## ci.sh — The Only Approved Release Path

The `scripts/ci.sh` script handles the full pipeline: Node 20 via nvm, Prettier, Tailwind CSS,
CI build with ESLint errors, widget tests, commit, version bump, push, PR, merge, tag, and cleanup.

```bash
# Validate only
npm run ci

# Validate + commit + version bump
npm run ci:commit -- -m "Your commit message"

# Above + push branch
npm run ci:push -- -m "Your commit message"

# Above + create PR
npm run ci:pr -- -m "Your commit message"

# Above + merge PR + tag + cleanup
npm run ci:release -- -m "Your commit message"
```

Each flag is cumulative. `--release` runs all prior steps automatically.

### Resuming and rerunning (DASH-48)

The git half of `ci.sh` is `scripts/release.js` (tested by `scripts/release.test.js`).
It is resumable and safe to run again:

-   `npm run ci:pr -- -m "..."` now, `npm run ci:release -- -m "..."` later on the same
    branch: the second run finds nothing new to commit, keeps the version already bumped,
    and merges, tags and cleans up. Use the same message.
-   The version is bumped **once per branch** (past `master`'s), not on every run.
-   The tag goes on the PR's **merge commit**. A tag that already exists there counts as done;
    one on another commit stops the release.
-   A PR that is already merged (say, on GitHub) skips straight to tagging.
-   It never checks out `master` if another worktree has it; it ends detached on the merge
    commit instead. A second run after success changes nothing.
-   No changes and no PR on the branch → it stops with "Nothing to release".

**PR CI:** every pull request runs `.github/workflows/pr-ci.yml` (the validation part of
`ci.sh` on GitHub; `ci.sh` skips nvm when `GITHUB_ACTIONS` is set). `ci:release` **waits
for it** before merging (up to 30 minutes) and stops, with nothing merged, if a check fails
or the PR has no checks. Fix, push, and run the same command again.

**Changing `.github/workflows/`** needs the `workflow` scope on the `gh` login, or the push
is refused. The user adds it once with `gh auth refresh -h github.com -s workflow`
(a browser sign-in: it's theirs to do).

**Validate changes no files (DASH-154).** `npm run ci` (and `.dash/checks/validate.sh`)
uses the versions in `package-lock.json`, runs `prettier --check` (fix with
`npm run prettify`), lints `src/` against the Tailwind safelist
(`scripts/check-tailwind-safelist.js`; baseline `scripts/tailwind-safelist-baseline.json`,
refresh only after a cleanup with `--update-baseline`), and fails if any step left a
changed or new file in the working tree.

**What the release commits (DASH-163).** The commit step commits exactly the tracked files
changed (or staged) before validation ran, plus the @trops install a release makes; never
`git add -u`. A brand-new file must be `git add`ed first (`check:untracked` stops the
release otherwise). If anything else changed, it stops, commits nothing, and names the
file: undo it with `git checkout HEAD -- <file>`. `package-lock.json` is committed only
when a dependency in package.json changed on the branch (or only its version moved);
`RELEASE_ALLOW_LOCKFILE=1` overrides that (a person's call, not a bot's).

**Tests (DASH-158).** `npm test` (and `ci.sh`) runs every `*.test.{js,cjs,mjs}` in
`src/`, `public/` and `scripts/`: files that use `node:test` under `node --test`
(`npm run test:node`), the rest under jest (`npm run test:jest`).
`scripts/list-tests.js` finds them, so a new test file runs in CI without being listed
anywhere. Components that render need `@jest-environment jsdom` at the top.

**New dash-core / dash-react versions.** A release (`ci:commit` and up) or
`./scripts/ci.sh --update-deps` (what bump-deps runs) installs the latest published
`@trops/dash-core` and `@trops/dash-react` into package.json and the lockfile. First it waits (`scripts/wait-for-npm.js`, up
to 20 minutes; npm has taken 15) until npm has the version their default branches say was released, so
"waiting for npm to show …" right after a dash-core/dash-react release is normal. A
timeout means their Publish Package workflow didn't publish: report it and stop.

The **`bump-deps`** workflow (`.github/workflows/bump-deps.yml`) checks npm every 15
minutes (or at once, on a dispatch from dash-core/dash-react) and opens a PR
`chore(deps): take @trops/dash-core X, @trops/dash-react Y` on a `deps/…` branch. To ship
it: `git fetch origin && git switch <that deps/… branch>`, then
`npm run ci:release -- -m "<the PR title>"`, which also bumps the app version.
**A bump PR made any other way (by hand, or with app changes for a new dash-core
feature) must bump the app version too** (`npm version <next> --no-git-tag-version`,
committed as "Bump version to <next>"), or `ci:release` stops with "Tag v0.0.N already
exists". Start a check now with
`gh workflow run bump-deps.yml`. It needs "Allow GitHub Actions to create and approve
pull requests" (Settings › Actions › General; on). The app is built by the `v*` tag
(Release App, about 20 minutes).

### ⚠️ After `ci:release` succeeds — HANDS OFF

The npm publish is handled by the **GitHub Actions workflow** (`release-package.yml`)
on push to master. Claude's job ends at `ci:release` completing locally.

After `ci:release` reports success:

-   ✅ Verify the publish landed with `npm view <package> version`. That's it.
-   ❌ **Do NOT** `gh run rerun` a failed publish workflow. The workflow runs once on
    push; re-running is the user's call, not Claude's.
-   ❌ **Do NOT** attempt or suggest a manual `npm publish` from the local checkout.
    Manual publishes are outside the protocol — they bypass the signed-provenance
    flow and the org's secret management.
-   ❌ **Do NOT** offer "debugging steps" like `NODE_AUTH_TOKEN=... npm publish`.
    If the GitHub Action fails, surface the exact error and stop. The npm
    registry / GitHub secrets are the user's domain, not Claude's.

If the publish workflow fails, report:

1. The workflow run URL (from `gh run list`)
2. The exact error from `gh run view <id> --log-failed`
3. Then stop. Wait for the user to fix the workflow / secret / npm state.

---

## Bots, checks and jobs (from dash-core)

The bots, checks and jobs code lives in dash-core (`electron/bots/`, `electron/jobs/`,
`electron/checks/`, `src/Components/Jobs/`); this app hosts it. Read dash-core's
[Bots and Jobs: Developer Guide](https://github.com/trops/dash-core/blob/master/docs/BOTS_DEVELOPER.md)
and [User Guide](https://github.com/trops/dash-core/blob/master/docs/BOTS_AND_JOBS.md). What is
here: the right rail (`src/AssistantDock/AssistantDock.js`), which mounts dash-core's Bots panel
and, under it, `JobsRailPanel` (DASH-175) with its "needs you" badge, and the IPC/preload wiring
for dash-core's handlers.

**Rules:**

-   **Repo CI lives in repo scripts** (`npm run ci`, `.dash/checks/validate.sh`), never in a bot's
    command: a bot or check runs the script.
-   **New deterministic checks go into @trops/dash-check** as a helper (then dash-core's
    `FACTORY_HELPERS`), not as shell typed into a bot.
-   **Reuse dash-core's Build log** (LeadWorkspace `BuildLogRows`, Jobs `JobLog`) for any job or
    activity UI; don't build another one here.
-   **Theme tokens only**: Aurora roles, `currentTheme[...]` tokens or dash-react components, never
    palette shades or a theme key written as a class (dash-core lints this with
    `dash/no-theme-key-classes`; here `check-tailwind-safelist` guards `src/`).
-   A feature that needs both repos lands in dash-core first, then here in a bump PR.

---

## Important Patterns

### Import Rules

**ThemeContext** must come from `@trops/dash-react`:

```javascript
// CORRECT
import { ThemeContext } from "@trops/dash-react";

// WRONG - creates dual context instance
import { ThemeContext } from "./Context/ThemeContext";
```

**FontAwesomeIcon** must come from `@trops/dash-react`:

```javascript
// CORRECT
import { FontAwesomeIcon } from "@trops/dash-react";

// WRONG - duplicates the dependency
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
```

### Provider System

**Critical:** Providers are read from `AppContext.providers`, NOT `DashboardContext.providers`.
DashboardContext.providers is structurally empty due to component tree ordering.

---

### Visual Inspection

After `npm run ci` passes, capture a screenshot of the feature for UI review. Requires the React dev server to be running (`npm start` or `npm run dev`).

**Usage:**

```bash
npm run screenshot                                    # full window → /tmp/dash-review.png
npm run screenshot -- --click "Home"                  # click sidebar item, then capture
npm run screenshot -- --click-selector "css" --click "Text"  # CSS click, then text click
npm run screenshot -- --steps scripts/steps/nav.js    # run JS navigation file
npm run screenshot -- --selector ".sidebar" /tmp/s.png       # element screenshot
```

**Navigation map** — use this to determine the `--click` / `--click-selector` flags for each feature area:

| Feature Area             | Screenshot Command                                                                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Home / default view      | `npm run screenshot`                                                                                                                            |
| Settings > General       | `npm run screenshot -- --click-selector 'button:has([data-icon="circle-user"], [data-icon="user"])' --click "Settings"`                         |
| Settings > Notifications | `npm run screenshot -- --click-selector 'button:has([data-icon="circle-user"], [data-icon="user"])' --click "Settings" --click "Notifications"` |
| Settings > Account       | `npm run screenshot -- --click-selector 'button:has([data-icon="circle-user"], [data-icon="user"])' --click "Settings" --click "Account"`       |
| Settings > MCP Server    | `npm run screenshot -- --click-selector 'button:has([data-icon="circle-user"], [data-icon="user"])' --click "Settings" --click "MCP Server"`    |
| Settings > AI            | `npm run screenshot -- --click-selector 'button:has([data-icon="circle-user"], [data-icon="user"])' --click "Settings" --click "AI"`            |
| Dashboards (left nav)    | `npm run screenshot -- --click "Dashboards"`                                                                                                    |
| Bots (left nav)          | `npm run screenshot -- --click "Bots"`                                                                                                          |
| Providers (left nav)     | `npm run screenshot -- --click "Providers"`                                                                                                     |
| Widgets (left nav)       | `npm run screenshot -- --click "Widgets"`                                                                                                       |
| Themes (left nav)        | `npm run screenshot -- --click "Themes"`                                                                                                        |
| Specific workspace       | `npm run screenshot -- --click "<workspace name>"`                                                                                              |
| Sidebar only             | `npm run screenshot -- --selector "aside"`                                                                                                      |

**Planning requirement:** When planning a task that affects the UI, the plan's verification section MUST include the `npm run screenshot` command with the appropriate flags from the navigation map above. Claude determines the correct navigation by mapping the changed files to the feature area they affect.

---

## Code Style

-   **React components:** PascalCase (`MyWidget.js`)
-   **Widget configs:** `{ComponentName}.dash.js`
-   **Utilities:** camelCase (`layout.js`)
-   **Formatting:** Prettier (`.prettierrc`), 4-space indentation
-   Run `npm run prettify` before every commit — enforced by `ci.sh`

---

## Reference

For architecture, directory structure, development commands, environment setup, widget system,
build/deploy, and troubleshooting, see [README.md](README.md) and [docs/INDEX.md](docs/INDEX.md).

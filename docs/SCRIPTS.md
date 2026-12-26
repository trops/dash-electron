# Script Reference

Complete reference for all npm scripts in dash-electron. Scripts are organized by category.

**Quick link:** [Developer Guide](./DEVELOPER_GUIDE.md)

---

## Development

### `npm run setup`

One-time project setup. Checks your Node version (22.12 or later; use the one in `.nvmrc`), installs the npm dependencies, and rebuilds native modules.

```bash
npm run setup
```

**What it does:** `./scripts/setup.sh && npm install && npm run rebuild`

---

### `npm run dev`

Start the full development environment with hot reload.

```bash
npm run dev
```

**What it does:** Runs two processes concurrently:

1. React dev server at `http://localhost:3000` (`BROWSER=none npm start`)
2. Electron app (waits for dev server, then launches with `--preserve-symlinks`)

**Notes:** It doesn't rebuild the Tailwind CSS: run `npm run css` once after using a new utility class, or use `npm run dev:css`. Use this instead of `npm start` -- it includes symlink preservation needed for linked packages.

---

### `npm run dev:css`

Like `npm run dev`, and also rebuilds the Tailwind CSS as you work.

```bash
npm run dev:css
```

---

### `npm start`

Start the React dev server only (no Electron, no Tailwind watcher).

```bash
npm start
```

**What it does:** `GENERATE_SOURCEMAP=false craco start`

**Notes:** Typically used internally by other scripts. For development, prefer `npm run dev`.

---

### `npm run electron`

Start the Electron shell only (expects React dev server already running on port 3000).

```bash
npm run electron
```

**What it does:** `NODE_OPTIONS=--preserve-symlinks electron .`

---

### `npm run build`

Everything from a fresh clone in one command: setup, format, CSS, then the dev server and Electron. It doesn't make an installer; that's [`npm run make`](#npm-run-make).

```bash
npm run build
```

**What it does:** `npm run setup && npm run prettify && npm run build:css && concurrently -k "BROWSER=none npm start" "npm:electron"`

---

### `npm run dry`

Format, bump the version, then start the dev server and Electron.

```bash
npm run dry
```

**What it does:** `npm run prettify && npm run bump && concurrently -k "BROWSER=none npm start" "npm:electron"`

---

### `npm run build:css`

Compile Tailwind CSS from `src/index.css` to `public/tailwind.css` (minified).

```bash
npm run build:css
```

**When to use:** After a fresh clone (`public/tailwind.css` isn't in git), and after using a new utility class or changing the design tokens. `npm run css` does the same.

---

### `npm run build:css:watch`

Watch mode for Tailwind CSS compilation. Rebuilds on file changes.

```bash
npm run build:css:watch
```

**Notes:** `npm run dev:css` runs this together with the app.

---

### `npm run prettify`

Format all project files with Prettier.

```bash
npm run prettify
```

**What it does:** `npx prettier --write .`

**Notes:** Run before every commit. `ci.sh` checks the formatting and stops if a file isn't formatted.

---

### `npm run rebuild`

Rebuild native Node modules for the current Electron version.

```bash
npm run rebuild
```

**What it does:** `electron-rebuild -f -w node-expat`

**When to use:** After `npm install`, after switching Node versions, or when native modules fail to load.

---

## Widget Development

### `npm run widgetize <WidgetName>`

Scaffold a new widget in `src/Widgets/`.

```bash
npm run widgetize MyWidget
```

**What it does:**

1. Copies the template from `scripts/template/`
2. Replaces "Template" with `<WidgetName>` in file names and code
3. Creates `src/Widgets/<WidgetName>/` with the component, its `.dash.js` config, a context and a story
4. Appends an export to `src/Widgets/index.js`, for `package-widgets`. The app itself finds the `.dash.js` file without it

**Output:**

```
src/Widgets/MyWidget/
├── widgets/
│   ├── MyWidgetWidget.js
│   ├── MyWidgetWidget.dash.js
│   ├── MyWidgetWidget.stories.js
│   └── index.js
├── contexts/
│   ├── MyWidgetContext.js
│   └── index.js
├── README.md
└── index.js
```

The template adds "Widget" to the name you give, so `npm run widgetize Weather` makes `WeatherWidget`.

---

### `npm run package-widgets`

Bundle widgets from `src/Widgets/` using Rollup. Produces CJS and ES module outputs in `dist/`.

```bash
npm run package-widgets
```

**What it does:** `NODE_ENV=prod rollup -c`

**Environment variables:**

-   `ROLLUP_WIDGET=<Name>` -- bundle a single widget directory
-   `ROLLUP_WIDGETS_DIR=<path>` -- custom source directory

**Output:** `dist/index.cjs.js`, `dist/index.esm.js`

**Externals:** `react`, `react-dom`, `@trops/dash-core`, `@trops/dash-react` are not bundled.

---

### `npm run package-zip`

Bundle widgets and create a distributable ZIP with metadata.

```bash
# Package all widgets
npm run package-zip

# Package a single widget
npm run package-zip -- --widget MyWidget

# Custom source directory
npm run package-zip -- --dir src/SampleWidgets
```

**What it does:** Runs `package-widgets` then `scripts/packageZip.js`

**Flags:**
| Flag | Description |
| ----------------- | ----------------------------------------- |
| `--widget <Name>` | Package a single widget directory |
| `--dir <path>` | Custom widget source directory |

**Output:** `widgets-{name}-v{version}.zip` with the bundles, `configs/`, the source files and `dash.json`

**On GitHub:** pushing a `v*` tag runs `.github/workflows/release-widgets.yml`, which adds this ZIP to the tag's draft release when `src/Widgets/` has widgets. `release-app.yml` publishes the release once the tests pass and the installers are built.

---

### `npm run publish-to-registry`

Publish widget packages to the Dash Registry via the API.

```bash
# Publish all widgets
npm run publish-to-registry -- --all

# Publish a single widget
npm run publish-to-registry -- --widget Slack

# Preview manifest without publishing
npm run publish-to-registry -- --dry-run

# Custom source directory
npm run publish-to-registry -- --all --dir src/SampleWidgets

# Override registry name
npm run publish-to-registry -- --widget MyWidget --name custom-name

# Overwrite existing version
npm run publish-to-registry -- --widget MyWidget --republish
```

**What it does:**

1. Scans for `.dash.js` config files
2. Builds manifest with metadata (name, author, description, icon, version, providers)
3. Validates manifest against registry schema
4. Authenticates via OAuth device flow (opens browser)
5. Builds widget bundle via Rollup
6. Creates ZIP via `packageZip.js`
7. POSTs ZIP + manifest to registry API

**Flags:**
| Flag | Description |
| ----------------- | ----------------------------------------- |
| `--widget <Name>` | Publish a single widget directory |
| `--all` | Publish all widget directories |
| `--dir <path>` | Custom widget source directory |
| `--dry-run` | Preview manifest without publishing |
| `--name <name>` | Override registry package name |
| `--republish` | Delete existing version before publishing |

---

### `npm run validate:manifest`

Validate widget manifest against the registry schema.

```bash
npm run validate:manifest -- path/to/manifest.json
npm run validate:manifest -- path/to/manifest.json --full   # the ZIP too
```

**What it does:** `node scripts/validateWidget.cjs`

---

## Theme Development

### `npm run themeize`

Create a theme definition from color names, color harmony, or randomly.

```bash
# Create from explicit colors
npm run themeize "My Theme" --primary blue --secondary rose --tertiary amber

# Auto-generate secondary/tertiary via color harmony
npm run themeize "Ocean" --primary cyan --harmony triadic

# Generate a random theme
npm run themeize "Surprise" --random

# List valid Tailwind color names
npm run themeize -- --list-colors
```

**What it does:** Creates a `.theme.json` file in the `themes/` directory.

**Flags:**
| Flag | Description |
| --------------------------------- | ----------------------------------------------------------- |
| `--primary <color>` | Primary color (required unless `--random`) |
| `--secondary <color>` | Secondary color |
| `--tertiary <color>` | Tertiary color |
| `--harmony <strategy>` | Auto-generate secondary/tertiary from primary |
| `--random` | Generate a random theme |
| `--list-colors` | Show valid Tailwind color names |

**Harmony strategies:** `complementary`, `triadic`, `analogous`, `split-complementary`

**Output:** `themes/{name}.theme.json`

**Next steps:** Publish it with `npm run publish-themes -- --from-file themes/{name}.theme.json`

---

### `npm run publish-themes`

Publish themes to the Dash Registry (curated themes or custom `.theme.json` files).

```bash
# Publish all 10 curated themes
npm run publish-themes

# Publish a single curated theme
npm run publish-themes -- --theme nordic-frost

# Publish from a .theme.json file (created by themeize)
npm run publish-themes -- --from-file themes/my-theme.theme.json

# Publish all .theme.json files in a directory
npm run publish-themes -- --from-file themes/

# Preview without publishing
npm run publish-themes -- --dry-run

# Save themes as local ZIPs (skip registry)
npm run publish-themes -- --local

# Overwrite existing versions
npm run publish-themes -- --republish
```

**What it does:**

1. Loads themes from curated list (`registryThemes.js`) or `--from-file` path
2. Builds manifest for each theme (type: "theme" with colors)
3. Authenticates via OAuth device flow (unless `--local`)
4. Creates minimal ZIP for each theme (manifest.json + .theme.json)
5. POSTs each ZIP + manifest to registry API (or saves locally with `--local`)

**Flags:**
| Flag | Description |
| ----------------------- | ------------------------------------------------------- |
| `--theme <name>` | Publish a single curated theme by name |
| `--from-file <path>` | Publish from .theme.json file or directory of files |
| `--dry-run` | Preview manifests without publishing |
| `--local` | Save ZIPs to `themes/` directory (skip registry) |
| `--republish` | Delete existing versions before publishing |

**Output (--local):** `themes/theme-{name}-v{version}.zip`

**Available themes:** `nordic-frost`, `monokai-ember`, `dracula-night`, `tokyo-neon`, `forest-canopy`, `oceanic-deep`, `volcanic-ash`, `desert-dusk`, `arctic-aurora`, `midnight-luxe`

---

## CI/CD

### `npm run ci`

Validate the project: unit tests, formatting, Tailwind, the build with ESLint warnings as errors, and the Electron security checks. Changes no files; doesn't commit or push. Needs nvm.

```bash
npm run ci
```

**What it does:** Runs `scripts/ci.sh` with no flags (validate-only mode)

**Exit code:** 0 if all checks pass, non-zero on failure.

---

### `npm run ci:commit`

Validate + commit + version bump.

```bash
npm run ci:commit -- -m "feat(widgets): add Slack integration"
```

**What it does:** All of `ci` plus: stage changes, commit with message, bump patch version.

---

### `npm run ci:push`

Validate + commit + version bump + push to remote.

```bash
npm run ci:push -- -m "feat(widgets): add Slack integration"
```

---

### `npm run ci:pr`

Validate + commit + version bump + push + create PR.

```bash
npm run ci:pr -- -m "feat(widgets): add Slack integration"
```

---

### `npm run ci:release`

Full release pipeline: validate + commit + version bump + push + PR + merge + tag + cleanup.

```bash
npm run ci:release -- -m "feat(widgets): add Slack integration"
```

**What it does:**

1. Switch to Node 24 with nvm
2. Install the latest `@trops/dash-core` and `@trops/dash-react`
3. Run everything `npm run ci` runs
4. Commit, and bump the patch version once per branch
5. Push the branch and create the PR
6. Wait for the PR's checks, and stop if one fails
7. Merge the PR and tag the merge commit, which starts the app build on GitHub
8. Clean up the branch

If it stops partway, fix the cause and run the same command again: it carries on from there.

**Important:** This is the **only approved release path**. Do not use manual `git commit`, `git push`, `git tag`, or `gh pr` commands.

---

## Testing

### `npm run test:e2e`

Run Playwright end-to-end tests (headless).

```bash
npm run test:e2e
```

**What it does:** `npx playwright test --config=e2e/playwright.config.js`

---

### `npm run test:e2e:headed`

Run Playwright tests with visible browser.

```bash
npm run test:e2e:headed
```

---

### `npm run test:all`

Run all tests (E2E; the widget integration suite runs in @trops/dash-core's CI).

```bash
npm run test:all
```

**What it does:** `npm run test:e2e`

---

### `npm run validate:full`

Full validation suite (shell validation + E2E).

```bash
npm run validate:full
```

**What it does:** `./scripts/validate.sh && npm run test:e2e`

---

### `npm run screenshot`

Capture a screenshot of the running Dash app. Requires the dev server to be running (`npm run dev`).

```bash
# Full window screenshot
npm run screenshot

# Click a sidebar item, then capture
npm run screenshot -- --click "Home"

# CSS selector click, then text click
npm run screenshot -- --click-selector "css" --click "Text"

# Run navigation steps from a JS file
npm run screenshot -- --steps scripts/steps/nav.js

# Element-only screenshot
npm run screenshot -- --selector ".sidebar" /tmp/sidebar.png
```

**Flags:**
| Flag | Description |
| ------------------------ | ---------------------------------------------- |
| `--click "Text"` | Click an element by visible text |
| `--click-selector "css"` | Click an element by CSS selector |
| `--selector "css"` | Screenshot a specific element only |
| `--steps <file>` | Run navigation steps from a JS file |

**Output:** `/tmp/dash-review.png` (default) or specified path

**Navigation map for feature areas:**

| Feature Area         | Command                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Home / default view  | `npm run screenshot`                                                                                                                        |
| Settings > General   | `npm run screenshot -- --click-selector 'button:has([data-icon="circle-user"], [data-icon="user"])' --click "Settings"`                     |
| Settings > Themes    | `npm run screenshot -- --click-selector 'button:has([data-icon="circle-user"], [data-icon="user"])' --click "Settings" --click "Themes"`    |
| Settings > Providers | `npm run screenshot -- --click-selector 'button:has([data-icon="circle-user"], [data-icon="user"])' --click "Settings" --click "Providers"` |
| Settings > Widgets   | `npm run screenshot -- --click-selector 'button:has([data-icon="circle-user"], [data-icon="user"])' --click "Settings" --click "Widgets"`   |
| Sidebar only         | `npm run screenshot -- --selector "aside"`                                                                                                  |

---

## Cross-Repo Development

### `npm run link-core`

Link a local dash-core build into this project (replaces the npm-published version).

```bash
npm run link-core -- ~/Development/dash-core/dash-core
```

**What it does:** Builds dash-core, creates a direct symlink in `node_modules/@trops/dash-core`.

**Notes:** The path argument is required. Uses direct symlinks (not `npm link`).

---

### `npm run unlink-core`

Remove the local dash-core symlink and restore the published version.

```bash
npm run unlink-core
```

**What it does:** Removes symlink, runs `npm install` to restore the published package.

---

### `npm run link-react`

Link a local dash-react build into this project.

```bash
npm run link-react -- ~/Development/dash-react/dash-react
```

---

### `npm run unlink-react`

Remove the local dash-react symlink and restore the published version.

```bash
npm run unlink-react
```

---

## PRD Management

### `npm run prdize`

Create a new PRD from the template.

```bash
npm run prdize "Feature Name"
```

**What it does:** Creates `docs/requirements/prd/{feature-name}.md` from `docs/requirements/PRD-TEMPLATE.md`.

---

### `npm run test:prd`

Validate PRD documents against the template schema.

```bash
npm run test:prd
```

---

### `npm run prd:coverage`

Analyze PRD coverage across the project.

```bash
npm run prd:coverage
```

---

## Packaging & Distribution

### `npm run package`

Build the app into `out/`, without an installer.

```bash
npm run package
```

**What it does:** `craco build && electron-forge package`

**Prerequisites:** None for an unsigned build. Signing needs an Apple Developer account, a certificate and Xcode.

---

### `npm run package:universal`

Package as a universal (ARM + Intel) Mac app.

```bash
npm run package:universal
```

---

### `npm run make`

Build the installers: a `.dmg` and a `.zip` on Mac, an `.exe` on Windows.

```bash
npm run make
```

**What it does:** `craco build && electron-forge make`

**Output:** `out/make/`

---

### `npm run make:universal`

Build a universal Mac installer.

```bash
npm run make:universal
```

---

### `npm run apple-notarize`

Submit the packaged app to Apple for notarization.

```bash
npm run apple-notarize
```

**Prerequisites:** `out/make/Dash.dmg`, and Apple Developer credentials in `.env`.

---

### `npm run apple-staple`

Staple the notarization ticket to the packaged app.

```bash
npm run apple-staple
```

---

### `npm run apple-history`

Check Apple notarization history.

```bash
npm run apple-history
```

---

### `npm run apple-log`

View Apple notarization log.

```bash
npm run apple-log
```

---

## Utility

### `npm run bump`

Bump the patch version in `package.json` (no git tag).

```bash
npm run bump
```

**What it does:** `npm version --no-git-tag-version patch`

**Notes:** Handled automatically by `ci.sh`. Rarely needed standalone.

---

### `npm run publish-forge`

Publish via Electron Forge (from dry run output).

```bash
npm run publish-forge
```

**What it does:** `electron-forge publish -- --from-dry-run`

---
name: dash-widget-builder
description: >
    Build widgets for this Dash Electron dashboard project.
    Use this skill whenever the user wants to create a new widget, build a dashboard
    integration (Algolia, Slack, Google Drive, Gmail, Contentful, etc.), connect a
    widget to an MCP server, choose dash-react UI components for a widget layout,
    package widgets for npm distribution, or submit a widget to the Dash Registry.
    Also trigger when the user mentions "widget", "dash widget", "provider",
    "@ai-built", ".dash.js", "dash-react", "dash-core", "MCP", or asks to build a
    dashboard panel/tile/card that integrates with an external service.
    Even if the user just says "I want to build a widget for [service]" — use this skill.
---

# Dash Widget Builder

Build, test, and distribute widgets for this
[Dash Electron](https://github.com/trops/dash-electron) dashboard project.

> This skill lives inside the project. It knows the project structure and can
> reference existing widgets, sample code, and scaffold templates directly.

## Rule one: controls come from @trops/dash-react

A raw HTML control ignores the theme, and **fails the build** (the code
checks name the line and the component to use). Use:

| Raw element                                     | dash-react component                                          |
| ----------------------------------------------- | ------------------------------------------------------------- |
| `<button>`                                      | `Button` / `Button2` / `Button3` (`ButtonIcon` for icon-only) |
| `<input>` (text)                                | `InputText` (`SearchInput` for search)                        |
| `<input type="checkbox">`                       | `Checkbox`, or `Switch` / `Toggle` for on-off                 |
| `<input type="radio">` / `<input type="range">` | `RadioGroup` / `Slider`                                       |
| `<select>`                                      | `SelectInput`                                                 |
| `<textarea>`                                    | `TextArea`                                                    |

A whole-panel button (a toggle tile) is a dash-react button with `block`
and children — show on/off with the tier (primary when on):

```jsx
const Tile = on ? Button : Button2;
<Tile
    block
    className="h-full"
    onClick={toggle}
    ariaLabel={`Turn ${name} ${on ? "off" : "on"}`}
>
    <div className="flex flex-col items-center gap-2">
        <FontAwesomeIcon icon="lightbulb" />
        <span>{name}</span>
    </div>
</Tile>;
```

Bracket classes (`text-[10px]`, `[&>*]:m-0`) and Tailwind color shades fail
the build too — see "Design rules" below.

## Ecosystem Overview

Dash is a **four-repo ecosystem**:

| Repo                                                    | Purpose                                             | Key Exports                                                                                 |
| ------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [dash-electron](https://github.com/trops/dash-electron) | Electron app template — this project                | Scaffold, dev server, packaging                                                             |
| [dash-core](https://github.com/trops/dash-core)         | Framework internals — widget system, MCP, providers | `useMcpProvider`, `useWidgetProviders`, `useDashboard`, `ComponentManager`, `mcpController` |
| [dash-react](https://github.com/trops/dash-react)       | UI component library                                | `Widget`, `Panel`, `Heading`, `Button`, `Menu`, `ThemeContext`, `FontAwesomeIcon`, etc.     |
| [dash-registry](https://github.com/trops/dash-registry) | Widget marketplace & project scaffolding            | Manifest validation, registry index                                                         |

## How Widgets Work — The Big Picture

A Dash widget is a **React component that acts as a UI shell** for data from external
services. The architecture is:

```
┌─────────────────────────────────────────────────┐
│  Electron App (Providers Settings)              │
│  ┌──────────────────────────────────────────┐   │
│  │ "Slack" provider: MCP URL, auth token    │   │
│  │ "Algolia" provider: MCP URL, API key     │   │
│  │  (configured once, shared to all widgets)│   │
│  └──────────────────┬───────────────────────┘   │
│                     │                            │
│  Electron Main Process                          │
│  ┌─────────────┐   │   ┌────────────────────┐  │
│  │ mcpController│───┘   │ MCP Server Catalog │  │
│  │ (IPC broker) │───────│ (Slack, etc.)      │  │
│  └──────┬──────┘       └────────────────────┘  │
│         │ IPC                                    │
├─────────┼───────────────────────────────────────┤
│  Renderer Process                                │
│         │                                        │
│  ┌──────▼──────┐                                 │
│  │useMcpProvider│  ← Hook from dash-core         │
│  └──────┬──────┘                                 │
│     ┌───┴───────────────┐                        │
│  ┌──▼─────────┐  ┌──────▼──────┐                 │
│  │ Widget A    │  │ Widget B    │  ← All widgets  │
│  │ (channels)  │  │ (messages)  │    sharing same  │
│  └─────────────┘  └─────────────┘    provider      │
└─────────────────────────────────────────────────┘
```

**Key insights**:

-   Widgets are loaded at runtime without recompiling Electron
-   **Providers are app-level** — the user configures MCP connections (URL, auth tokens)
    once in the Electron app's Providers settings. Any widget that specifies it needs
    that provider gets the shared connection automatically.
-   **Every widget declares its own `providers` array** in its `.dash.js` file. The
    Electron app handles deduplication and credential sharing at runtime.
-   **Widgets just call `mcp.callTool()`** — no wrapper components or context setup needed.

---

## Before You Start — Read the Context You're Given First

**Skip discovery if the user already gave you context.** If the user (or the
calling environment) already specified what to build and which provider to use,
go straight to Phase 3 (Build). Don't `ls` or `cat` user files first — that's
a common cause of "AI gives me a project tour instead of widget code."

You'll know you have enough context when you can answer all three:

1. **What does the widget do?** (e.g., "list Algolia query rules with inline edit")
2. **Which provider does it use, and which class?** (e.g., `algolia` / `credential`)
   See [provider-classes](#provider-classes-credential-vs-mcp) below.
3. **Single task or multi-widget?** Widgets are single-purpose by design — see
   [Single-Purpose Widget Rule](#single-purpose-widget-rule). If the request
   spans multiple jobs, split it.

If any of those is unclear, ask **one** short clarifying question before scanning.

### When discovery IS appropriate

If you genuinely have no context (e.g., the user said only "I want a widget"),
then a brief look at existing patterns helps:

```bash
# What AI-built widgets already exist? (platform-specific path)
# macOS:   ~/Library/Application Support/Dash/widgets/@ai-built/
# Windows: %APPDATA%/Dash/widgets/@ai-built/
# Linux:   ~/.config/Dash/widgets/@ai-built/
ls "$HOME/Library/Application Support/Dash/widgets/@ai-built/" 2>/dev/null

# Study sample patterns
ls src/SampleWidgets/
cat src/SampleWidgets/*/widgets/*.dash.js
```

The `src/SampleWidgets/` directory contains reference widget implementations.
Use them ONLY to confirm structural conventions — do **not** copy entire widgets
or describe them back to the user. The user wants a new widget, not a tour.

---

## Single-Purpose Widget Rule

A Dash widget is a **small, single-purpose UI unit** that shares dashboard
real-estate with other widgets. The user assembles workflows by dropping multiple
widgets on a dashboard and wiring them together via cross-widget events — the
"assembly line" pattern.

### HARD RULES — enforced by the validator at compile time

-   **NO `<Modal>`, `<Dialog>`, or `<Drawer>` inside a widget.** Those are
    app-level chrome. Popping them from inside a widget hijacks dashboard
    real-estate, fights z-index against actual app modals, and produces the
    runtime "open prop must be boolean" error. **Compile fails** if these tags
    appear in widget JSX.

-   **Multi-step UX renders INLINE.** A "click button to reveal a form" pattern
    uses a collapsible `<Card>` in the widget's flat surface, NOT a Modal:

    ```jsx
    {
        showForm && (
            <Card>
                {/* the form, inline — scrolls with the rest of the widget */}
            </Card>
        );
    }
    ```

-   **One widget = one job.** "Manage Algolia rules" is one job (list + inline
    create/edit form). "Manage rules + index settings + analytics + records" is
    four jobs — emit four widgets, one per job, and tell the user which events
    flow between them.

-   **Cross-widget coordination uses `useWidgetEvents`.** When two genuinely-
    separate widgets need to talk, widget A publishes an event on user action,
    widget B listens and renders. Example: a "Rule List" widget publishes
    `ruleSelected` on row-click; a sibling "Rule Editor" widget listens for
    `ruleSelected` and shows the form for that id. The user wires the two
    together via Settings → Configure → Event Handlers.

-   **A picture from a service shows only from a full address —
    `https://`, `http://` or `data:image/` — and it never retries.** A
    relative address like Home Assistant's `entity_picture`
    (`/api/media_player_proxy/…`) becomes `file:///api/…` and fails: put
    the user's server address in front of it (a URL setting in the
    widget's `userConfig`, e.g. `http://10.0.0.107`), or show an icon.
    Give every `<img>` an `onError` that hides it once and never retries,
    and never put a changing value (a token, `Date.now()`) in the address
    on each refresh:

    ```jsx
    const [coverFailed, setCoverFailed] = useState(false);
    const showCover =
        !coverFailed && /^(https?:\/\/|data:image\/)/.test(cover || "");
    // in the JSX:
    // {showCover ? <img src={cover} alt="Cover art" onError={() => setCoverFailed(true)} />
    //            : <FontAwesomeIcon icon="music" />}
    ```

When emitting multiple widgets (multi-file output via `File:` markers), name
the events explicitly in your chat response — one line per event, naming the
publisher widget, the listener widget, and what data flows.

---

## Primitive Palette — what dash-react gives you, when to reach for each

The Dash chrome (sidebar, modals, settings, popovers) looks cohesive because
every UI element comes from a `@trops/dash-react` primitive whose color is
delivered via `ThemeContext`. Widgets must follow the same rule, or theme
switches stop propagating and the widget visibly drifts from the chrome.

This table is the lookup. **If a use case has a primitive listed, use it. Do
not hand-roll the equivalent with raw Tailwind.**

| Use case                                                | Primitive                                       | Notes                                                                         |
| ------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------- |
| Section title inside a widget                           | `SubHeading2`                                   | Never raw `Heading` — that's H1, only for full pages.                         |
| Sub-section label                                       | `SubHeading3`                                   |                                                                               |
| Big number for a stat widget                            | `Heading2` or `StatCard`                        | `StatCard` for label + value + change/trend in one.                           |
| Body text                                               | `Paragraph` / `Paragraph2` / `Paragraph3`       |                                                                               |
| Small inline label / meta text                          | `Caption` / `Caption2` / `Caption3`             | Replaces hand-rolled `<span className="text-gray-500">`.                      |
| Action button (primary CTA)                             | `Button`                                        | Centered text, primary color.                                                 |
| Action button (secondary, default)                      | `Button2`                                       | Chrome-default. Use this when in doubt.                                       |
| Action button (tertiary, dismissive)                    | `Button3`                                       | Light/ghost styling.                                                          |
| Status pill (open/closed/pending/success/error/warning) | `StatusBadge`                                   | `state` prop drives the color. `compact` mode for the connection-dot pattern. |
| Categorical label                                       | `Tag` / `Tag2` / `Tag3`                         |                                                                               |
| Error / warning / success / info message                | `AlertBanner`                                   | `variant` + `size="compact"` in widgets. Light/dark-aware status colors.      |
| Neutral themed callout                                  | `Alert` / `Alert2`                              | Uses theme primary colors — not for errors.                                   |
| Status-colored text or dot outside a primitive          | `useStatusTokens()`                             | `status.error.icon`, `status.success.solidBg`, … — light/dark-aware.          |
| Empty list / no-results state                           | `EmptyState`                                    | `title` + `description` + optional `children` (e.g. a Button).                |
| In-flight loading list                                  | `Skeleton.Text`                                 | `lines={N}` for repeated rows.                                                |
| In-flight loading card                                  | `Skeleton.Card`                                 |                                                                               |
| Single stat tile                                        | `StatCard`                                      | `label` + `value` + `helpText`.                                               |
| Text input                                              | `InputText`                                     | `value` + `onChange` + `placeholder` + optional `label`.                      |
| Search input                                            | `SearchInput`                                   |                                                                               |
| Checkbox / switch / radio                               | `Checkbox` / `Switch` / `RadioGroup`            |                                                                               |
| List with clickable rows                                | `Menu` + `MenuItem`                             | MenuItem takes `selected` + `onClick`.                                        |
| Tabular data                                            | `Table` (with `data` + `columns`) or `DataList` |                                                                               |
| Container with header/footer                            | `Panel` / `Panel2` / `Panel3`                   | Auto-sizes to fill height.                                                    |
| Card surface                                            | `Card` / `Card2` / `Card3`                      |                                                                               |

For the canonical _shape_ of each pattern, the codebase ships four exemplar
widgets that pass the post-cohesion acceptance bar — read these before
authoring a similar widget:

-   `src/SampleWidgets/Slack/widgets/SlackListChannels.js` — list with status indicator + events
-   `src/SampleWidgets/GitHub/widgets/GitHubPRList.js` — list with per-row state badges
-   `src/SampleWidgets/Gmail/widgets/GmailUnreadCount.js` — single-stat tile
-   `src/SampleWidgets/Algolia/widgets/AlgoliaRulesList.js` — search + paginated list

---

## Design rules — from the Dash design guide, enforced by the code checks

The Dash design guide (dash-react `docs/design-guide.html`) is the rule
every widget is checked against. The short version:

1. **dash-react or nothing.** Every control, card, badge and message is a
   `@trops/dash-react` component (see the Primitive Palette above). A raw
   `<button>`, `<input>`, `<select>` or `<textarea>` fails the build —
   see "Rule one" at the top for the component to use.
2. **Tokens, never shades.** Color comes from dash-react components, from
   `useDashTokens()` — roles `text`, `muted`, `faint`, `surface`, `well`,
   `hairline`, `accent`, `accentSoft` as class strings — and status colors
   from `useStatusTokens()`. Muted text is the `muted` or `faint` role,
   **never `opacity-N`** (faded text fails contrast in light mode).
3. **One spacing scale.** Gaps and padding from 4 / 8 / 12 / 16 / 24 / 32 px
   (`gap-1` … `p-8`); radii from the components themselves.
4. **Left-aligned and scannable.** Title first (`SubHeading2`), then the
   thing the widget is for; one primary `Button` at most.
5. **Both themes, every time.** The widget must read right in dark and
   light mode — which it does when rules 1–3 hold.
6. **Less is more; keep me on screen** (the guide's section of that name).
   A label and its control, with no hint that repeats the label or what's
   on screen, no taglines or counts, and no label that changes with state.
   One list with the chosen items on top. Never a scroll area inside the
   widget (its root already scrolls, and the scorecard fails a second
   `overflow-auto` / `overflow-y-auto`): show the first few items and
   "Show N more". Things to pick (`SelectMenu`, `Switch`, `Tag` chips),
   not text to interpret; a setting the user changes often is changed
   right in the widget.

```jsx
const t = useDashTokens();
<p className={`text-xs ${t.muted}`}>Updated 2 minutes ago</p>
<div className={`rounded-lg border p-3 ${t.surface} ${t.hairline}`}>…</div>
```

**These fail the build** (the code checks report each with its line):
Tailwind color classes (`bg-{color}-{shade}`, `text-…`, `border-…`,
`ring-…`, any `hover:` / `focus:` variant), bracket values and variants
(`text-[10px]`, `w-[440px]`, `[&>*]:m-0` — not in the prebuilt CSS, so they
don't render), raw HTML controls (`<button>`, `<input>`, `<select>`,
`<textarea>`), hex colors (`#ff0000`) and `rgb()` / `hsl()` values. Theme-neutral
utilities (spacing, sizing, flex/grid, transitions, `bg-white`,
`bg-transparent`) are fine. For SVG shapes and charts, draw with
`fill="currentColor"` / `stroke="currentColor"` and set the color with a role
class on the element (`className={t.muted}`). Common violations and their fixes:

| Violation                                                                      | Fix                                                               |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `<button className="bg-purple-600 hover:bg-purple-500 ...">Refresh</button>`   | `<Button2 title="Refresh" onClick={...} size="sm" />`             |
| `<span className="bg-green-900/50 text-green-400 ...">open</span>`             | `<StatusBadge state="open" label="open" />`                       |
| `<div className="bg-red-900/30 border-red-700 text-red-300 ...">{error}</div>` | `<AlertBanner variant="error" size="compact" message={error} />`  |
| `<p className="text-gray-600 italic">No results</p>`                           | `<EmptyState title="No results" description="..." />`             |
| `<span className="text-xs opacity-60">{updated}</span>`                        | `<span className={"text-xs " + t.muted}>{updated}</span>`         |
| `<input className="bg-gray-800 border-gray-600 text-gray-200 ...">`            | `<InputText value={x} onChange={fn} placeholder="..." />`         |
| `<div className="text-gray-500 font-mono">{status}</div>` (status dot pattern) | `<StatusBadge state={mapStatus(state)} label={status} compact />` |

If you need a color the existing primitives don't offer, that's a
dash-react gap — flag it in your chat response, don't paper over it with
hardcoded Tailwind. The user can add the primitive to dash-react in a
follow-up; mid-pour widgets stay clean.

---

## Workflow — Building a Widget

When the user asks to build a widget, follow these phases in order. Each phase has a
dedicated reference document — read it before starting that phase.

### Phase 1: Scaffold

**Read:** `references/widget-development.md` (Sections 1-2)

Run the scaffold generator with `--output-dir` to target the `@ai-built/` directory:

```bash
# Resolve the @ai-built/ target path
AI_BUILT_DIR="$HOME/Library/Application Support/Dash/widgets/@ai-built"

node ./scripts/widgetize <WidgetName> --output-dir "$AI_BUILT_DIR"
```

This creates:

```
~/Library/Application Support/Dash/widgets/@ai-built/<WidgetName>/
├── contexts/
│   ├── <WidgetName>Context.js
│   └── index.js
├── widgets/
│   ├── <WidgetName>.js
│   └── <WidgetName>.dash.js
├── index.js
└── dash.json                    # Auto-generated package manifest
```

The `--output-dir` flag also auto-generates `dash.json` and sets `workspace: "ai-built"`
in the `.dash.js` config. Without the flag, `widgetize` defaults to `src/Widgets/`.

For **multiple widgets in the same integration** (e.g., SlackChannels + SlackMessages),
scaffold once, then manually add additional widget files in the same `widgets/`
directory. Give them the same `workspace` key in their `.dash.js` files.

### Phase 2: Provider Research (MCP OR Credential)

**Read:** `references/mcp-integration.md`

**This is the most important phase.** Before writing widget code, decide which
**provider class** the widget uses. Two equal paths:

#### Provider classes: credential vs MCP

| Class        | When to use                                                                                                                                                                 | Hook                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `credential` | Service has a custom MCP server in dash-electron's main process exposing direct IPC methods (Algolia, OpenAI, etc.). Widget calls `window.mainApi.<service>.<method>(...)`. | `useWidgetProviders` + `useProviderClient` |
| `mcp`        | Service is reached via a generic MCP server (Slack, Google Drive, GitHub, etc.). Widget calls `mcp.callTool(name, args)`.                                                   | `useConnection`                            |

If the user has already pre-selected a provider (e.g., "build with algolia
(credential)"), use that class directly. Otherwise, decide based on what's
available:

1. **If the user names a service** — check the project's `providerApiRegistry`
   first (see [Available IPC Methods](#available-ipc-methods-on-windowmainapi)
   below). If the service is registered there, it's `credential`-class with
   direct IPC.
2. **Otherwise** — research available MCP servers (npmjs.com, MCP Registry,
   GitHub). It's `mcp`-class.
3. **Map provider capabilities → widget features** (e.g., `search` method →
   search bar + results list).
4. **Name each connection in `.dash.js`** by its own ID (`list_providers`, the
   guide or its card in Settings › Connections shows it), and read it with
   `useConnection(id)`:

    ```js
    connections: [
        { id: "slack-mcp-server", required: true },
        { id: "@cocal/google-calendar-mcp", required: false },
    ],
    // const slack = useConnection("slack-mcp-server");
    // const calendar = useConnection("@cocal/google-calendar-mcp");
    ```

    - Never the user's own name for it, a type or a version.
    - Each entry is one row the user sets in the widget's settings. Two
      accounts of one connection: list it twice with a `name`
      (`{ id, name: "Work" }`) and read `useConnection(id, "Work")`.
    - A server the user runs: `{ id: "own/home-assistant" }`.

    Only a `credential`-class service (an API key) uses `providers`, with the
    matching `providerClass`:

    ```js
    providers: [
        { type: "algolia", providerClass: "credential", required: true },
    ];
    //                                              ^^^^^^^^^^ — must match the hook
    ```

**Do not skip this phase.** Choosing the wrong class locks the widget out of
the right hook and produces silent runtime errors.

### Phase 3: Build the Widget

**Read:** `references/widget-development.md` (Sections 4-10)

Write the widget code using the scaffold from Phase 1 and the MCP mapping from Phase 2:

1. Configure the `.dash.js` file — `workspace` grouping key, `userConfig`, `connections` array
2. Write the widget component — use `@trops/dash-react` components to present MCP data,
   wire up `useConnection` to call their tools
3. Set up the widget's context if needed — for sharing state with sub-components
4. Implement widget communication (pub/sub) if multiple widgets coordinate
5. Save the widget's own data with `api.saveState` / `api.loadState` (below)

#### What the user chose is checked in your code

When the user built the widget step by step, Dash checks every draft you
save against what they chose: the provider's connection declared, only the
tools they ticked that change things called (none when they chose "only
reads"), each setting there with its chosen start, each event listed and
sent, each listener's handler declared, the empty words, the look's
dash-react parts, a timer when it reads again on a schedule. build_widget
lists any mismatch as "Doesn't match what the user chose: …" — change
exactly that and keep the rest. If a choice can't be done with their
provider's tools, don't fake it: finish with
`CAN'T: <what and why> | CLOSEST: <the closest that works>`.

#### Values the user can change are settings — never in the code

Every concrete value a widget works with — a file path, a record or list
id (`orders-2024`), a URL, a channel, an index, a folder — is a
`userConfig` setting with that value as its default, read from the
widget's props. Never write it into the code. The build request lists the
plan's values under "Settings": declare exactly those keys and defaults.
The Checker fails a call with a file path or web address written into it.

```javascript
// NotesList.dash.js
userConfig: {
    filePath: { type: "text", defaultValue: "/Users/me/notes/list.md", displayName: "Notes file", instructions: "The file to show", required: true },
},
// NotesList.js — the setting arrives as a prop
export default function NotesList({ filePath }) {
    const { callTool, isConnected } = useConnection("@modelcontextprotocol/server-filesystem");
    // …callTool("read_text_file", { path: filePath })
}
```

#### Call tools exactly as the provider defines them

`widget_guide` lists the user's live tools with what each takes —
`name(input: type, optional?: type)`. Use only those tool names and those
inputs, and give every required one. A file provider also says which
folders it can use: every path must be inside one. The Checker holds each
`callTool` to these and fails a tool that isn't there, a required input
left out, or an input the tool doesn't take.

#### Saving the widget's own data

`api` is the widget's own api (the `api` prop). For state the widget keeps
itself — a list the user adds to, checked items, a last result — use:

```javascript
const [items, setItems] = useState([]);
useEffect(() => {
    api.loadState([]) // what was saved, or [] the first time
        .then(setItems)
        .catch((e) => setError(e.message));
}, []);
const add = (name) => {
    const next = [...items, { name, done: false }];
    setItems(next);
    api.saveState(next).catch((e) => setError(e.message)); // replaces what was saved
};
```

It goes in the widget's own file and never asks the user. Don't pass a
filename, and don't use `api.storeData` / `api.readData` for this (they
add timestamped entries rather than replacing). To read a file the user
has (a document, a list on disk), use the user's file provider's tools —
with the path as a setting.

### Phase 4: Test

**Read:** `references/widget-development.md` (Section 11)

`@ai-built/` widgets are loaded at runtime by the widget registry — testing
is what happens AFTER the user installs the widget. Your job during the
build conversation is to **finish the code**; the user does the testing.

> ⚠️ **Do NOT run `npm run dev`, `npm run start`, or any other shell command
> to "test the widget."** The Dash app is already running — that's where the
> widget builder modal you're talking to lives. Spawning another dev server
> would conflict with the running one and cause duplicate-port errors. There
> is nothing for you to spin up. Output the widget code; the user clicks
> **Install**; the widget shows in the picker. That's the entire test loop.

How widget loading actually works (no restart, no rebuild):

-   **Modal flow** (the user is building inside the Dash app's Widget Builder
    modal): clicking **Install** registers the widget and broadcasts
    `widget:installed` to every open window. The widget picker refreshes in
    place; the modal stays open so the user can iterate.
-   **Terminal flow** (the user ran `widgetize --output-dir` writing to
    `@ai-built/`): the user opens the Dash app's widget picker. The registry
    scans `@ai-built/` on picker-open and the new widget appears. If it
    doesn't, the user clicks the picker's refresh affordance.

The user, NOT you, will then verify these things in the dashboard:

-   Widget appears in the widget picker and renders
-   Provider connection (MCP or credential IPC) establishes correctly
-   Data flows from the provider into the widget UI
-   User interactions trigger the right provider calls
-   Widget state persists across reloads via `api.saveState` / `api.loadState`
-   Error states render visibly (no silent `setData([])` after a `catch`)
-   Themed components inherit the user's chosen theme

If the user reports a problem in any of those, treat that as the signal to
edit the widget — don't pre-emptively run the app yourself.

### Phase 5: Package & Distribute

**Read:** `references/packaging.md`

1. Run `npm run package-widgets` to bundle
2. Create a `manifest.json` for the dash-registry
3. Submit to the registry or publish as an npm package

---

## Quick Reference — Common Patterns

> **Component prop names are exact.** dash-react components silently ignore
> unknown props and render with empty defaults. See
> [`references/dash-react-components.md`](references/dash-react-components.md)
> for the full prop reference (generated from dash-react's code; inside
> Dash, `widget_guide` returns the props of the components you name, and
> the build rejects any other prop). Common gotchas: `<Heading title="..." />`
> and `<Button title="..." />`, but `<Tag text="..." />` and
> `<Caption text="..." />`; `<StatusBadge state label />`; `<EmptyState
title="..." description="..." />` not `message=`.

### Minimal Widget

```javascript
import React from "react";
import { Panel, SubHeading2, Paragraph } from "@trops/dash-react";

export default function MyWidget({
    title = "Hello",
    subtitle = "I'm a widget",
}) {
    return (
        <Panel>
            <SubHeading2 title={title} />
            <Paragraph text={subtitle} />
        </Panel>
    );
}
```

> **Heading variant rule:** `Heading` is H1 — only for full pages, never
> inside a widget cell. Use `SubHeading2` for the widget's title and
> `SubHeading3` for sub-section labels. `Heading2` / `Heading3` are
> allowed only for numeric display in stat widgets.

> **Hooks come from `react`**, NEVER from `@trops/dash-react`:
>
> ```js
> import React, { useState, useEffect } from "react"; // CORRECT
> ```

### Widget with MCP Data (`mcp` provider class)

```javascript
import React, { useState, useEffect } from "react";
import {
    Panel,
    SubHeading2,
    Menu,
    MenuItem,
    Alert2,
    EmptyState,
    Skeleton,
} from "@trops/dash-react";
import { useConnection } from "@trops/dash-core";

export default function SearchWidget({ query = "" }) {
    const { callTool, tools, isConnected, error } = useConnection(
        "@oomol-lab/open-connector/algolia"
    );
    const [results, setResults] = useState(null);

    useEffect(() => {
        // Gate on BOTH isConnected AND tools.length — connection becomes
        // ready before the server's tools list is loaded.
        if (!isConnected || tools.length === 0) return;
        let cancelled = false;
        callTool("search", { query })
            .then((r) => {
                if (cancelled) return;
                // Defensive: tool responses are external — never assume shape.
                setResults(Array.isArray(r?.results) ? r.results : []);
            })
            .catch(() => {
                if (!cancelled) setResults([]);
            });
        return () => {
            cancelled = true;
        };
    }, [isConnected, tools, query, callTool]);

    return (
        <Panel>
            <SubHeading2 title="Search results" />
            {error && (
                <Alert2
                    title="Search failed"
                    message={error.message || String(error)}
                />
            )}
            {!error && results === null && <Skeleton.Text lines={4} />}
            {!error && results && results.length === 0 && (
                <EmptyState
                    title="No results"
                    description={`No matches for "${query}".`}
                />
            )}
            {!error && results && results.length > 0 && (
                <Menu>
                    {results.map((item) => (
                        <MenuItem key={item.id}>{item.title}</MenuItem>
                    ))}
                </Menu>
            )}
        </Panel>
    );
}
```

### Pictures from a service (album art, camera stills, avatars)

A picture address a service hands you is often **relative to that service** or needs its login. Home Assistant's `entity_picture` is `/api/media_player_proxy/media_player.living_room?token=…`. Inside Dash a relative address resolves to `file:///api/…` and fails to load. A service's own address may also need the user's login, which Dash doesn't have.

-   Show a picture only from a full address: `https://`, `http://` (a home server on the user's network is fine) or `data:image/`. For a relative one, put the server address the user set in the widget's settings in front of it (`baseUrl + path`). With no address set, show a plain icon and say which setting to fill in.
-   Give every `<img>` an `onError` that hides it **once**. Never retry, re-render or swap the address in a loop. A picture that can't load is not an error to keep trying.
-   **When a picture fails, say what it tried.** In its place, show "Couldn't load the cover" with the address it tried (small, selectable text) and the setting to check, e.g. "Check Home Assistant URL in this widget's settings". Never just "No cover art". (Dash's side panel lists it too, with why.)
-   The server address setting is `type: "url"` (see userConfig below), never `"text"`.
-   Don't put a changing value (a token, `Date.now()`) in an image address on every refresh. Each change makes the picture load again.

```jsx
import React, { useState } from "react";
import { FontAwesomeIcon, Panel } from "@trops/dash-react";

export function NowPlaying({ attrs = {} }) {
    const [coverFailed, setCoverFailed] = useState(false);
    const cover = attrs.entity_picture;
    const showCover =
        !coverFailed && /^(https?:\/\/|data:image\/)/.test(cover || "");
    return (
        <Panel>
            {showCover ? (
                <img
                    src={cover}
                    alt="Cover art"
                    onError={() => setCoverFailed(true)}
                />
            ) : (
                <FontAwesomeIcon icon="music" />
            )}
        </Panel>
    );
}
```

### Widget with Credentialed IPC (`credential` provider class)

```javascript
import React, { useState, useEffect } from "react";
import {
    Panel,
    SubHeading2,
    Menu,
    MenuItem,
    EmptyState,
    Skeleton,
    Alert2,
} from "@trops/dash-react";
import { useWidgetProviders, useProviderClient } from "@trops/dash-core";

export default function AlgoliaIndexList({ title = "Algolia indices" }) {
    // Hooks first — Rules of Hooks. getProvider returns null when the
    // provider isn't configured yet, and useProviderClient(null) is safe
    // (returns a null-shaped handle).
    const { hasProvider, getProvider } = useWidgetProviders();
    const provider = getProvider("algolia");
    const pc = useProviderClient(provider);
    // pc is { providerHash, providerName, dashboardAppId } — pass these
    // three to every IPC method (see Available IPC Methods section).

    const [indices, setIndices] = useState(null);
    const [error, setError] = useState(null);

    useEffect(() => {
        if (!pc?.providerHash) return; // bail INSIDE the effect, not above
        let cancelled = false;
        window.mainApi.algolia
            .listIndices({
                providerHash: pc.providerHash,
                dashboardAppId: pc.dashboardAppId,
                providerName: pc.providerName,
            })
            .then((rows) => {
                if (cancelled) return;
                setIndices(Array.isArray(rows) ? rows : []);
            })
            .catch((err) => {
                if (cancelled) return;
                setError(err);
            });
        return () => {
            cancelled = true;
        };
    }, [pc?.providerHash]);

    // Conditional render goes AFTER all hooks have run.
    if (!hasProvider("algolia")) {
        return (
            <Panel>
                <EmptyState
                    title="No Algolia provider"
                    description="Configure one in Settings → Providers"
                />
            </Panel>
        );
    }
    if (error)
        return (
            <Panel>
                <Alert2
                    title="Failed to load indices"
                    message={error.message || String(error)}
                />
            </Panel>
        );
    if (indices === null)
        return (
            <Panel>
                <Skeleton.Text lines={4} />
            </Panel>
        );
    return (
        <Panel>
            <SubHeading2 title={title} />
            <Menu>
                {indices.map((idx) => (
                    <MenuItem key={idx.name}>{idx.name}</MenuItem>
                ))}
            </Menu>
        </Panel>
    );
}
```

### Widget .dash.js Configuration

Import the component the way its file exports it: `export default function MyWidget` (as in Minimal Widget above) → `import MyWidget from "./MyWidget";`. A named export (`export const MyWidget`) → `import { MyWidget } from "./MyWidget";`. A mismatch fails the build ("No matching export").

```javascript
import MyWidget from "./MyWidget";

export default {
    component: MyWidget,
    canHaveChildren: false,
    workspace: "ai-built",
    type: "widget",
    userConfig: {
        title: {
            type: "text",
            defaultValue: "My Widget",
            displayName: "Title",
            instructions: "The title shown at the top of the widget",
            required: true,
        },
    },
    // A setting's type says what it holds — Dash checks it as the user
    // sets it and holds Save until it's right:
    //   "text" | "secret" (hidden) | "number" | "select" (with options)
    //   "url"    a web address — ALWAYS for a server/base URL. "http//x"
    //            gets "Not a web address. Did you mean http://x?"
    //   "email"  an email address
    // Plain-value checks any setting can add: required: true,
    // pattern: "^[A-Z]{3}$" + patternMessage: "Three capital letters.",
    // minLength / maxLength, and for numbers min / max. Never code.
    // The team's build refuses an address or email setting typed "text".
    // e.g. haBaseUrl: { type: "url", displayName: "Home Assistant URL",
    //        instructions: "The address you open Home Assistant at, e.g. http://10.0.0.107",
    //        defaultValue: "" },
    // ⚠️ When EDITING an existing widget: preserve every userConfig field
    // exactly as written — including its `defaultValue`, `displayName`,
    // `instructions`, and `required` — unless the user explicitly asks to
    // change that field. Never drop a `defaultValue` the user authored; doing
    // so silently resets their configured default to empty.
    providers: [
        {
            type: "my-service",
            providerClass: "credential",
            required: true,
            credentialSchema: {
                apiKey: {
                    type: "password",
                    required: true,
                    displayName: "API Key",
                },
            },
        },
    ],
};
```

### dash.json Package Manifest

Auto-generated by `widgetize --output-dir`, or create manually:

```json
{
    "name": "@ai-built/mywidget",
    "displayName": "My Widget",
    "version": "1.0.0",
    "description": "Widget: MyWidget",
    "author": "AI Assistant",
    "widgets": [
        {
            "name": "MyWidget",
            "displayName": "My Widget",
            "description": ""
        }
    ],
    "createdAt": "2024-01-01T00:00:00.000Z"
}
```

---

---

## Available IPC Methods on `window.mainApi`

For `credential`-class providers, the renderer calls into the Electron main
process via `window.mainApi.<service>.<method>(...)`. **You may only call
methods that exist** — the project ships a `providerApiRegistry.js` that the
post-compile validator checks. Hallucinated method names (`getRules`,
`createRule`, `updateRule`) are rejected at compile time.

### Looking up the methods for a service

The registry lives at:

```
src/AiAssistant/providerApiRegistry.js
```

Each entry lists the method name, the args object shape, and a one-line
description. Example for Algolia (current as of v0.0.700):

| Method                              | Args                                             | Description                                                         |
| ----------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------- |
| `listIndices`                       | `{ providerHash, dashboardAppId, providerName }` | List every index in the configured Algolia application.             |
| `search`                            | `{ ..., indexName, query, options }`             | Run a search against an index.                                      |
| `browseObjectsToFile`               | `{ ..., indexName, toFilename, query }`          | Stream every record matching `query` into a JSON file (for export). |
| `partialUpdateObjectsFromDirectory` | `{ ..., indexName, dir, createIfNotExists }`     | Bulk-update records from JSON files in `dir`.                       |
| `getSettings` / `setSettings`       | `{ ..., indexName, settings? }`                  | Read or replace index settings.                                     |
| `getAnalyticsForQuery`              | `{ ..., indexName, query }`                      | Fetch analytics for a single query.                                 |
| `searchRules`                       | `{ ..., indexName, query, hitsPerPage, page }`   | List/search query rules on an index.                                |
| `saveRule`                          | `{ ..., indexName, rule }`                       | Create or update (upsert) a single query rule.                      |
| `deleteRule`                        | `{ ..., indexName, objectID }`                   | Delete a query rule by `objectID`.                                  |

(`...` = the credentials triplet `providerHash, dashboardAppId, providerName`.)

If you need a method that's not in the registry, **ask the user** — adding new
IPC methods is a separate change to dash-electron's main process. Don't
hallucinate; the validator will reject the build and you'll have to redo it.

---

## Cross-Widget Events — `useWidgetEvents`

If the widget has a meaningful interaction worth sharing across the dashboard
— a row clicked, a query changed, a file opened, a value submitted — publish
an event so other widgets can react. Skip for read-only / static widgets where
there's nothing to broadcast.

### API

```jsx
import { useWidgetEvents } from "@trops/dash-core";
import { Panel } from "@trops/dash-react";

export default function MyWidget() {
    const { publishEvent } = useWidgetEvents();
    return (
        <Panel>
            <ul>
                {items.map((item) => (
                    <li
                        key={item.id}
                        onClick={() =>
                            publishEvent("itemSelected", {
                                id: item.id,
                                name: item.name,
                            })
                        }
                    >
                        {item.name}
                    </li>
                ))}
            </ul>
        </Panel>
    );
}
```

The hook auto-scopes the event to `<component>[<id>].<eventName>` on the wire
— you only supply the suffix. `useWidgetEvents` is a hook, so it MUST be
called at the top of the component above any conditional return (Rules of
Hooks).

### Listening

The same hook returns `listen` + `listeners`. Register handlers in a
`useEffect` keyed on those values. **CRITICAL**: the platform's
`DashboardPublisher` wraps every published payload in an envelope of
shape `{ message, event, uuid }` before delivering it to listeners.
You MUST unwrap `envelope.message` before reading fields — otherwise
every access (`payload.id`, `payload.channelName`, etc.) silently
returns `undefined` and the widget never updates.

```jsx
import { useEffect, useRef } from "react";
import { useWidgetEvents } from "@trops/dash-core";

export default function MyDownstreamWidget() {
    const { listen, listeners } = useWidgetEvents();
    const itemSelectedRef = useRef(null);
    // Mirror the latest setters into a ref so the listener closure
    // doesn't go stale across re-renders.
    itemSelectedRef.current = (envelope) => {
        const payload = envelope?.message || envelope;
        // Now safe: payload.id, payload.name, payload.* are real.
        setSelectedId(payload.id);
        setSelectedName(payload.name);
    };

    useEffect(() => {
        listen(listeners, {
            itemSelected: (payload) => itemSelectedRef.current(payload),
        });
    }, [listen, listeners]);

    // ...
}
```

The `|| envelope` fallback keeps the unwrap resilient if `DashboardPublisher`
ever switches to passing the payload directly. **Never** read fields off
the raw listener argument — even when one test seems to work, the next
re-render with a real publisher path will return `undefined`.

Also declare every event the widget consumes in the `.dash.js` config's
`eventHandlers: [...]` array:

```js
eventHandlers: ["itemSelected", "channelSelected"],
```

The framework wires up `listeners` from this list — if the array is
missing the event name, `listen()` will never fire its handler.

### Naming convention

Plain **camelCase** verbs/states: `itemSelected`, `queryChanged`,
`templateChanged`, `indexSelected`, `valueSubmitted`, `searchQuerySelected`.

-   NOT kebab-case (`item-selected`)
-   NOT colon-prefixed (`filebrowser:itemSelected`)

The component scope is added automatically by the hook.

### Declaration

ALSO list each event in the `.dash.js` config's `events: [...]` array — a
plain array of **strings**, not objects:

```js
events: ["itemSelected", "queryChanged"],
```

The framework reads bare names; the object form (`{ name, description }`) is
wrong and breaks downstream tooling.

### Listening to bots

A dashboard's bots publish on the same bus, so a widget can react when a bot
finishes — show its latest answer, refresh after it writes data, flag a
failure. The widget needs nothing bot-specific: declare a handler in
`eventHandlers` and the user wires it to a bot in the widget's
**Configure › Listeners** (or Dashboard Config › Listeners), under
"Bots on this dashboard". Never hardcode a bot's id or event name.

Bot events are named `bot:<ref>[<botId>].<event>`:

| Event                        | When                  | Payload fields (after unwrapping)                                               |
| ---------------------------- | --------------------- | ------------------------------------------------------------------------------- |
| `completed`                  | a run finished        | `botId`, `ref`, `botName`, `trigger`, `output`                                  |
| `failed`                     | a run failed          | `botId`, `ref`, `botName`, `trigger`, `error`                                   |
| `tool.<providerType>.<tool>` | a tool call succeeded | `botId`, `ref`, `botName`, `provider`, `providerType`, `tool`, `args`, `result` |
| `result.<name>`              | the bot sent a result | `botId`, `ref`, `botName`, `name`, `label`, `items`, `summary`, `sentAt`        |

-   `output` is the bot's final answer as text (Markdown possible); `error`
    is a readable message. Both, and a tool's `result`, are capped at 8 KB.
-   `trigger` is how the run started: `"manual"`, `"schedule"` or `"event"`.
-   Team leads never publish — only regular bots appear as sources.
-   `result.<name>` is structured data the bot chose to send (see
    "Showing a bot's results" below) — prefer it over parsing `output`.

Same envelope rule as widget events — unwrap first:

```jsx
const { listen, listeners } = useWidgetEvents();
const onBotRef = useRef(null);
onBotRef.current = (envelope) => {
    const payload = envelope?.message || envelope;
    if (payload.error) {
        setStatus(`${payload.botName} failed: ${payload.error}`);
    } else {
        setLatest({ from: payload.botName, text: payload.output || "" });
    }
};
useEffect(() => {
    listen(listeners, {
        onBotUpdate: (envelope) => onBotRef.current(envelope),
    });
}, [listen, listeners]);
```

```js
eventHandlers: ["onBotUpdate"],
```

### Showing a bot's answer

When a widget shows what a bot sends (the user drew a line from a bot to the
widget on the Bots diagram), the request names the bot, its event and the
listener to add — e.g. `showShoppingHelperAnswer`. Follow it exactly:

1. **Read what the bot really sends first** — `bot_answers` with the bot's
   id gives its last answers, whole. Bots differ and nothing about the
   format is promised: build for the shapes you find there, and never
   assume a field the answers don't have.
2. **Add the listener with exactly that name** — in `eventHandlers` in the
   `.dash.js`, and in `listen(listeners, { <name>: … })`. Dash connects the
   bot to it after the user saves; don't add anything to the dashboard
   yourself.
3. **Read the answer with `readBotAnswer`** from `@trops/dash-core`, instead
   of writing your own parser. It recognizes Markdown lists (bullets,
   numbers, task lists), pipe tables, JSON (a fenced block or the whole
   answer), headings, images, links and bare URLs, and only keeps http(s)
   links:

    ```js
    const read = readBotAnswer(payload.output);
    // read.kind: "list" | "table" | "json" | "text"
    // read.items: [{ text, title, detail, image, link, links, checked }]
    // read.table: { headers, rows } | null   read.json: parsed | null
    // read.sections: [{ heading, level, kind, items, table, text }]
    // read.links, read.images, read.text (the whole answer, trimmed)
    ```

4. **Always show something.** When `read.kind` is `"text"` or what the
   user asked for isn't there (no pictures, no links), show the answer as
   text — never an empty widget. Items without a picture get a plain tile. An answer over 8 KB arrives as its last 8 KB, starting
   `…[truncated]` — it may not read as a whole list or table; show it as text.
   A bot's **result** (`result.<name>`) is already a list: read
   `payload.items` (look at the latest one with `bot_results`) instead of
   `readBotAnswer`.
5. **Keep the last message in state** and treat `envelope.replay === true`
   like a new message: it's the bot's last one, handed over when the
   dashboard opens (and in the preview), so the widget isn't blank until
   the bot runs again.
6. Open links with `target="_blank"` and `rel="noreferrer"`.

```jsx
import { useEffect, useRef, useState } from "react";
import { readBotAnswer, useWidgetEvents } from "@trops/dash-core";

const { listen, listeners } = useWidgetEvents();
const [answer, setAnswer] = useState(null);
const onAnswerRef = useRef(null);
onAnswerRef.current = (envelope) => {
    const payload = envelope?.message || envelope;
    setAnswer({ at: payload.at || null, read: readBotAnswer(payload.output) });
};
useEffect(() => {
    listen(listeners, {
        showShoppingHelperAnswer: (envelope) => onAnswerRef.current(envelope),
    });
}, [listen, listeners]);
```

### Action widgets — a button that starts a bot

When the user asks for a button (or any control) that runs, starts or
triggers one of their bots, build an **action widget** like this — never
simulate a run with a timer, and don't ask whether to: this is the only way.
It needs **no provider** — it only publishes an event — so build it the same
way when the user picked "No external provider".

A widget never starts a bot itself. It **sends an event**; the user wires a
bot to run on that event (the bot's **Run on events**). That keeps the user
in charge of what can start their bots — and Dash refuses to install a
widget whose code reaches `mainApi.bots` (run, ask or anything else), and
the builder's checks reject it.

1. Declare the event in the config's `events` (bare names).
2. On click, publish it, and show that the request went out — there's no
   "started" event, so keep a local status.
3. To show when the run finished, declare a handler in `eventHandlers` and
   listen for that bot's `completed` / `failed` (see "Listening to bots").
4. Tell the user, in the widget's empty state and your reply, to wire the
   bot: **open the bot › Run on events › pick this widget's event**, and the
   widget's **Configure › Listeners** for the finished status.

```jsx
const { publishEvent, listen, listeners } = useWidgetEvents();
const [status, setStatus] = useState(null); // null | "sent" | "done" | "failed"
const onBotRef = useRef(null);
onBotRef.current = (envelope) => {
    const payload = envelope?.message || envelope;
    setStatus(payload.error ? "failed" : "done");
};
useEffect(() => {
    listen(listeners, { onBotFinished: (e) => onBotRef.current(e) });
}, [listen, listeners]);

return (
    <Panel>
        <Button
            title={status === "sent" ? "Checking…" : "Check email"}
            onClick={() => {
                publishEvent("checkEmail", { requestedAt: Date.now() });
                setStatus("sent");
            }}
        />
        {status === "done" ? <Paragraph text="Done." /> : null}
        {status === "failed" ? (
            <Paragraph text="The bot couldn't finish." />
        ) : null}
    </Panel>
);
```

```js
events: ["checkEmail"],
eventHandlers: ["onBotFinished"],
```

Never write `window.mainApi.bots` (or `mainApi?.bots`, `mainApi["bots"]`,
or `const { bots } = window.mainApi`) in a widget.

Publish **only** with `publishEvent` from `useWidgetEvents()`. Never call `api.publishEvent(...)` (the `api` prop): it sends the bare event name, so no bot or widget ever hears it, and the Widget Builder rejects it.

### Showing a bot's results

When a widget's job is to show what a bot found — important emails, open
PRs, leads to call — build it on the bot's **result** event, not its
`completed` text. A bot declares named results in its settings
(**Results**, e.g. "Important emails") and reports each one to its dashboard
as a list of items. The widget just declares a handler; the user wires it to
"<bot> › <result> (result)" in **Configure › Listeners**. Never hardcode a bot id, ref or
result name.

The payload (after unwrapping the envelope):

-   `items` — the list, newest state each time (it replaces the previous
    one; an empty list means "nothing right now"). Each item has a `title`
    and usually some of `subtitle`, `detail`, `link` (http/https),
    `time` (ISO 8601). Bots may add other fields (`from`, `priority`,
    `count`…) — use them when present, never require them.
-   `summary` — optional one-liner ("3 emails need a reply"), or `null`.
-   `label`, `botName`, `sentAt` — for a header or "updated 5 min ago".

The latest result is saved, so a widget that opens later gets it straight
away — delivered to the same handler with `envelope.replay === true`. Treat
it exactly like a live one.

Items hold text from outside (email subjects, web pages): render them as
plain text only — never `dangerouslySetInnerHTML`. Show `link` only when the
user asks for links to open; opening one needs
`window.mainApi.shell.openExternal(item.link)` (http/https only), which adds
a permission the user must grant at install, so don't add it by default.

```jsx
import { useEffect, useRef, useState } from "react";
import { useWidgetEvents } from "@trops/dash-core";
import { Panel, SubHeading2, Paragraph, EmptyState } from "@trops/dash-react";

export default function ImportantEmails() {
    const { listen, listeners } = useWidgetEvents();
    const [result, setResult] = useState(null);
    const onResultRef = useRef(null);
    onResultRef.current = (envelope) => {
        const payload = envelope?.message || envelope;
        if (!payload || !Array.isArray(payload.items)) return;
        setResult(payload);
    };
    useEffect(() => {
        listen(listeners, {
            onEmails: (envelope) => onResultRef.current(envelope),
        });
    }, [listen, listeners]);

    if (!result) {
        return (
            <Panel>
                <EmptyState
                    title="No emails yet"
                    description="Connect this widget to your bot in Configure › Listeners."
                />
            </Panel>
        );
    }
    return (
        <Panel>
            <SubHeading2 title={result.label} />
            {result.summary ? <Paragraph text={result.summary} /> : null}
            {result.items.map((item, i) => (
                <div key={item.link || i}>
                    <Paragraph text={item.title} />
                    {item.subtitle ? <Paragraph text={item.subtitle} /> : null}
                    {item.detail ? <Paragraph text={item.detail} /> : null}
                </div>
            ))}
        </Panel>
    );
}
```

```js
eventHandlers: ["onEmails"],
```

If the bot doesn't send the result yet, tell the user to open the bot,
add it under **Results**, and ask the bot (in its instructions) to
send it.

### Tell the user

When you add events, list them at the end of your chat response — one line
per event, name + trigger:

> Emits `itemSelected` when a row is clicked. Connect another widget to it
> by adding an event handler in Settings → Configure → Event Handlers.

DO NOT publish events the user can't see in your response.

---

## Scheduled Tasks — `useScheduler`

If the widget benefits from running on a schedule — refreshing data
periodically, polling an external source, generating a recurring report —
expose a scheduled task. The user configures WHEN it runs via Settings →
Schedule (cron / interval); the widget just exposes a named handler the
framework calls on the configured cadence.

### API

```jsx
import { useScheduler } from "@trops/dash-core";
import { Panel } from "@trops/dash-react";

export default function MyWidget() {
    const { tasks } = useScheduler({
        refreshData: () => {
            // Fetch fresh data from a provider, update state, etc.
        },
        generateReport: () => {
            // Build + emit a periodic snapshot.
        },
    });
    return <Panel>{/* render */}</Panel>;
}
```

`useScheduler` is a hook — call it at the top of the component above any
conditional return.

### Naming convention

Plain camelCase verbs/nouns: `refreshData`, `generateReport`, `pollStatus`,
`syncCache`. Same rules as event names — the task key IS the JS identifier.

### Declaration

ALSO list each task in `.dash.js` `scheduledTasks: [...]`:

```js
scheduledTasks: [
  { key: "refreshData", handler: "refreshData", displayName: "Refresh Data", description: "Fetch the latest data from the source" },
  { key: "generateReport", handler: "generateReport", displayName: "Generate Report", description: "Build a periodic snapshot" },
],
```

`key` must match a key in the `useScheduler({...})` call; `handler` is
usually identical to `key`; `displayName` is the human label for Settings →
Schedule; `description` explains what the task does.

### Tell the user

When you add scheduled tasks, list them at the end of your chat response:

> Added scheduled task `refreshData` (refreshes the data). Open Settings →
> Schedule to set a cadence (cron or interval) and enable it.

DO NOT add scheduled tasks the user can't see in your response — the user
has to know to configure the cadence.

---

## Defensive Coding Rules

Widget code runs in the browser (renderer process). Rules:

-   **No Node-only APIs.** No `process.cwd()`, `process.env` (except
    `process.env.NODE_ENV`), `__dirname`, `__filename`, `require()`, no imports
    of `fs` / `path` / `os` / `child_process` / `crypto` / `stream` /
    `child_process`. Values the user works with (paths, ids, URLs) come
    from props / userConfig — never written into the code.
-   **Defensive on every external response.** MCP tool responses, IPC
    responses, props, fetched values — never assume a field exists. Guard
    before calling string/array methods (`typeof x === "string"`,
    `Array.isArray(y)`, optional chaining). Errors like "Cannot read properties
    of undefined" on first render are NOT acceptable.
-   **Never silently swallow errors.** A `catch` block MUST render the error
    to the user via `<AlertBanner variant="error" size="compact" message={readableError(err, "Search failed")} />`
    — NOT just `setData([])` followed by a blank state. An empty array as the
    _result of a caught exception_ is a silent failure.
-   **Readable error text.** Pass every failure — a thrown `err`, an
    `{ error: true, status, message }` result, an MCP tool error — through
    `readableError(value, "fallback")` from `@trops/dash-react`. APIs often put
    a raw JSON body in `message`; `readableError` pulls out the sentence and
    explains the status ("… — this key doesn't have permission (403)"). Never
    render `err.message` or `JSON.stringify(err)` directly.
-   **Hooks first, conditional render after.** Call all hooks at the top of
    the component, then any early-return for "not configured" / "loading"
    states. Putting an early-return ABOVE a hook crashes the app the moment
    the condition flips.
-   **`userConfig` values are LIVE props, not initial state.** When the user
    edits a userConfig field — via the dashboard's Settings → Configure
    dialog on an installed widget, or via the widget builder's "Apply to
    preview" in Test Inputs — the widget receives a new prop value and
    re-renders. **Don't freeze the prop in `useState(propName)` like this:**

    ```jsx
    // ❌ Broken: captures the value at FIRST RENDER only.
    // Future userConfig saves and Test Input applies are ignored.
    export default function MyWidget({ selectedIndex = "" }) {
        const [currentIndex, setCurrentIndex] = useState(selectedIndex);
        // ...
    }
    ```

    Two correct patterns:

    ```jsx
    // ✅ Pattern A: read the prop directly. Simplest when the prop
    //    drives an effect.
    export default function MyWidget({ selectedIndex = "" }) {
        const [data, setData] = useState(null);
        useEffect(() => {
            if (!selectedIndex) return;
            // fetch / load using selectedIndex directly
        }, [selectedIndex]);
        // render against `selectedIndex` directly, no local mirror needed
    }

    // ✅ Pattern B: sync prop → state when the prop changes. Use this
    //    when you also need a setter for in-widget overrides (e.g.,
    //    a dropdown that lets the user change index without leaving
    //    the widget).
    export default function MyWidget({ selectedIndex = "" }) {
        const [currentIndex, setCurrentIndex] = useState(selectedIndex);
        useEffect(() => {
            setCurrentIndex(selectedIndex);
        }, [selectedIndex]);
    }
    ```

    The frozen-prop bug is invisible in production because users typically
    save once and don't re-edit. The widget builder's live preview makes it
    visible immediately because every "Apply to preview" click is a prop
    update.

---

## Install-Time Permission Gate

When a user installs an `@ai-built/*` widget, the modal scans the widget's
code for `window.mainApi.<service>.<method>(` calls and shows an install-time
permission modal listing every method with grant/deny checkboxes. **Denied
methods throw at runtime** — the widget runs, but those specific calls fail.

Implications for widget design:

-   **Make method use deliberate.** A widget that calls `algolia.deleteRule`
    on mount is a worse UX than one that calls it only on a button click —
    the user is more likely to grant the permission they understand.
-   **Mention destructive methods in your chat response.** When you write a
    widget that calls `saveRule` / `deleteRule` / `partialUpdateObjects` /
    etc., say so in plain language so the user isn't surprised by the consent
    modal.
-   **Don't assume permissions.** A widget that fails because the user denied
    `deleteRule` should render a clear "permission denied" state, not crash.

---

## Reference Documents

Read these as needed during each phase:

| File                                                                         | When to Read                                                                 |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [`references/dash-react-components.md`](references/dash-react-components.md) | Before writing JSX — exact prop names + Tailwind safelist                    |
| [`references/mcp-integration.md`](references/mcp-integration.md)             | Phase 2 — MCP research, `useMcpProvider`, credential providers, IPC patterns |
| [`references/widget-development.md`](references/widget-development.md)       | Phases 1 & 3 — file structure, `.dash.js`, widget API, contexts, debugging   |
| [`references/packaging.md`](references/packaging.md)                         | Phase 5 — `package-widgets`, npm publishing, registry manifest               |

**Always read `references/dash-react-components.md` before writing widget
JSX.** The wrong prop name renders an empty component with no error — the #1
cause of "preview is black" bugs. Its table is generated from dash-react
(`node scripts/build-widget-guide-data.js`), and a test holds every snippet
in this skill to it.

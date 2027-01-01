# MCP Dash Server — Complete Reference

The MCP Dash Server is a built-in Model Context Protocol server that lets external LLM clients — Claude Desktop, Cursor, or any MCP-compatible agent — connect to your running Dash instance and control dashboards, widgets, themes, and providers programmatically.

**Quick links:** [Setup](#setup) | [Tools](#tools) | [Prompts](#prompts-3) | [Resources](#resources-5) | [Workflows](#common-workflows) | [Security](#security) | [Troubleshooting](#troubleshooting)

---

## Setup

### 1. Enable the Server

1. Open Dash (or run `npm run dev` if you build it from this repo)
2. Open **Settings › MCP Server**
3. Choose **Start server**

### 2. Configure Your MCP Client

**Connect an app**, in the same place, has the setup below ready to paste, with your token and the path to your certificate filled in. Copy it from there; the examples here show what it looks like.

The server uses a certificate Dash made itself, so the client has to be told to trust it: that's `NODE_EXTRA_CA_CERTS`. Don't use `NODE_TLS_REJECT_UNAUTHORIZED=0`, which older versions of this page showed: it turns certificate checking off for everything that process connects to.

#### Claude Desktop

Claude Desktop uses **stdio-based** MCP connections. The `mcp-remote` bridge translates between Claude Desktop's stdio transport and the Dash HTTPS server.

Edit `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
    "mcpServers": {
        "dash": {
            "command": "npx",
            "args": [
                "-y",
                "mcp-remote",
                "https://127.0.0.1:3141/mcp",
                "--header",
                "Authorization: Bearer YOUR_TOKEN_HERE"
            ],
            "env": {
                "NODE_EXTRA_CA_CERTS": "/path/to/Dash/certs/cert.pem"
            }
        }
    }
}
```

Replace `YOUR_TOKEN_HERE` with the token from Settings and the path with your certificate's. Restart Claude Desktop.

**How it works:** Claude Desktop spawns `mcp-remote` as a local process. `mcp-remote` connects to the Dash HTTPS server and proxies MCP messages over stdio. `NODE_EXTRA_CA_CERTS` makes it trust Dash's own certificate.

**Note:** `mcp-remote` is downloaded automatically by `npx` on first use. No manual installation required.

#### Claude Code

Add the MCP server in Claude Code settings or via the CLI:

```bash
claude mcp add dash --env NODE_EXTRA_CA_CERTS="/path/to/Dash/certs/cert.pem" -- npx -y mcp-remote https://127.0.0.1:3141/mcp --header "Authorization: Bearer YOUR_TOKEN_HERE"
```

#### Cursor

Add an MCP server in Cursor settings with:

-   **Type:** Command
-   **Command:** `npx -y mcp-remote https://127.0.0.1:3141/mcp --header "Authorization: Bearer YOUR_TOKEN_HERE"`
-   **Env:** `NODE_EXTRA_CA_CERTS=/path/to/Dash/certs/cert.pem`

#### Direct HTTPS (for MCP clients that support HTTP transport)

The server uses HTTPS with an auto-generated self-signed certificate:

-   **Endpoint:** `https://127.0.0.1:{port}/mcp`
-   **Default port:** `3141` (configurable in Settings)
-   **Auth:** Bearer token in the `Authorization` header
-   **TLS:** Self-signed cert for `127.0.0.1` and `localhost`, auto-generated on first start
-   **Health check:** `curl --cacert /path/to/Dash/certs/cert.pem https://127.0.0.1:3141/health`

### From another computer at home

An app on another computer, such as a voice assistant, can ask a team's lead too. It's off by default.

1. Settings › MCP Server › **Other computers**: turn on **Let other computers connect**.
2. **+ Add a computer**: its name and its IP address. Use an address that doesn't change.
3. In the app on that computer, use the **Address** shown (`https://<this computer's address>:3143/mcp`) and that computer's own key (**Copy key**), sent as `Authorization: Bearer <key>`.
4. If the app can check a certificate, give it the one from **Certificate › Copy**.

What it can use: `list_teams`, `ask_team_lead`, `list_tasks` and `get_task_status`. It can't give a task or change anything. The switches under Tools apply here too.

-   Requests are `POST /mcp` with one JSON-RPC message of up to 64 KB; the answer is plain JSON.
-   Each key works only from its own computer's address. The main token doesn't work here, and these keys don't work on `127.0.0.1`.
-   **New key** stops the old one at once. **Remove** and the switch cut access at once.
-   Dash has to be open with its MCP server running.

### 3. Verify Connection

Once connected, your MCP client should show the Dash server with its tools, 3 prompts, and 5 resources. In Claude Desktop, look for the hammer icon showing "dash" in the MCP server list.

---

## Tools

**Which tools a client sees** is set in Dash: Settings › MCP Server › Tools has a checkbox for every tool (**Safe only** keeps the ones that only read or change how Dash looks). A tool that's off isn't offered at all.

### Bot Tools (off by default)

`list_bots`, `check_team_setup`, `test_team`, `create_bot`, `update_bot`, `set_team_settings` and `confirm_bot` let a client see a team's bots and make or change them. They work only on teams that allow it: each team's own **MCP clients can manage this team's bots** (Dashboard settings › Team), or every team with Settings › MCP Server › **All teams, including new ones** on, except one turned off in its own settings. Never on the Dash team. With **Ask me before an app creates or changes a bot** on (the default), `create_bot` and `update_bot` return a summary of everything the bot will get: show it to the user, ask for their task passphrase, then call `confirm_bot(requestId, passphrase)`. New bots start on unless `startPaused` is set.

-   `check_team_setup`: the team's Check setup (providers, AI sign-in, settings with no value, repos the GitHub token can't use, missing repo checks), each problem with its fix.
-   `test_team`: a self-test. The chain runs on the team's test item (`testItem` sets it) with outward actions off: provider tools that could change something are skipped and logged, `git push` / `gh pr` / `gh issue` are blocked. Returns the job's id.
-   `set_team_settings`: declare team settings (and tables such as Repos, one row per repo) and set their values.

### Team and Task Tools

`list_teams`, `ask_team_lead`, `give_task`, `confirm_task`, `get_task_status`, `list_tasks` and `answer_approval` (that one off by default) give work to a team through its lead (only when the lead's "Takes tasks via MCP" is on) and follow it. A task's status is `waiting` (for the passphrase), `queued` (with `position`; its team does one job at a time), `running`, `needs` (a bot waits on the user; `approvals` lists each), `done` (with `summary` and `handOns`), `failed` or `expired`. **`jobNumber`** is the task's job number in its team, shown as `#N` in Dash, so the user may name a job that way.

The full how-to for an AI building a team is `get_setup_guide({ topic: "bots" })`; for checks, `get_setup_guide({ topic: "checks" })`. The user guide is dash-core's [Bots, Checks and Jobs](https://github.com/trops/dash-core/blob/master/docs/BOTS_AND_JOBS.md).

### Dashboard Tools

#### `list_dashboards`

List all dashboards with their IDs, names, and widget counts.

| Parameter | Type | Required | Description |
| --------- | ---- | -------- | ----------- |
| _(none)_  |      |          |             |

**Example response:**

```json
{
    "dashboards": [
        {
            "id": 1,
            "name": "DevOps",
            "widgetCount": 4,
            "active": true
        },
        {
            "id": 2,
            "name": "Analytics",
            "widgetCount": 2,
            "active": false
        }
    ]
}
```

---

#### `get_dashboard`

Get full details of a dashboard including layout, widgets, and theme.

| Parameter     | Type   | Required | Description                                    |
| ------------- | ------ | -------- | ---------------------------------------------- |
| `dashboardId` | string | No       | Dashboard ID. Omit to get the active dashboard |

**Example response:**

```json
{
    "dashboard": {
        "id": 1,
        "name": "DevOps",
        "layout": [
            {
                "id": 1,
                "component": "LayoutGridContainer",
                "parent": 0,
                "grid": {
                    "rows": 1,
                    "cols": 2,
                    "gap": "gap-2",
                    "1.1": { "component": 2 },
                    "1.2": null
                }
            },
            {
                "id": 2,
                "component": "SlackWidget",
                "parent": 1,
                "config": { "title": "Slack Feed" }
            }
        ],
        "theme": "Nordic Frost",
        "widgetCount": 1
    }
}
```

---

#### `create_dashboard`

Create a new dashboard. Optionally provide a grid layout.

| Parameter         | Type   | Required | Description                                                                           |
| ----------------- | ------ | -------- | ------------------------------------------------------------------------------------- |
| `name`            | string | **Yes**  | Display name for the dashboard                                                        |
| `layout`          | object | No       | Grid layout configuration. When provided, creates a grid dashboard                    |
| `layout.rows`     | number | Yes\*    | Number of rows (1-10). \*Required when `layout` is provided                           |
| `layout.cols`     | number | Yes\*    | Number of columns (1-10). \*Required when `layout` is provided                        |
| `layout.gap`      | string | No       | Tailwind gap class (e.g., `"gap-2"`, `"gap-4"`). Defaults to `"gap-2"`                |
| `layout.colModes` | object | No       | Per-row column sizing. Keys = row numbers, values = `"equal"`, `"1/4"`, `"1/3"`, etc. |

**Returns:** The new dashboard ID (and layout dimensions if a grid was created). Use `add_widget` to populate it.

**Example (grid dashboard):**

```json
{
    "name": "Gong Playground",
    "layout": {
        "rows": 1,
        "cols": 2,
        "gap": "gap-2",
        "colModes": { "1": "equal" }
    }
}
```

---

#### `delete_dashboard`

Delete a dashboard by ID. Cannot delete the last remaining dashboard.

| Parameter     | Type   | Required | Description                   |
| ------------- | ------ | -------- | ----------------------------- |
| `dashboardId` | string | **Yes**  | ID of the dashboard to delete |

---

#### `get_app_stats`

Get counts of dashboards, widgets, themes, and providers.

| Parameter | Type | Required | Description |
| --------- | ---- | -------- | ----------- |
| _(none)_  |      |          |             |

**Example response:**

```json
{
    "dashboards": 3,
    "widgets": 12,
    "themes": 5,
    "providers": 2
}
```

---

### Widget Tools

#### `add_widget`

Add a widget to a dashboard by its scoped component name. Call `list_widgets` or `search_widgets` first to get the exact name. Widget names use the scoped format `scope.package.WidgetName`. If the dashboard has a grid layout, you can specify `row`/`col` for explicit placement.

| Parameter     | Type   | Required | Description                                                                            |
| ------------- | ------ | -------- | -------------------------------------------------------------------------------------- |
| `widgetName`  | string | **Yes**  | Scoped name from `list_widgets`/`search_widgets` (e.g., `"trops.gong.GongCallSearch"`) |
| `dashboardId` | string | No       | Dashboard ID. Omit to use the active dashboard                                         |
| `row`         | number | No       | Grid row (1-indexed). Must be used with `col`. Requires a grid layout on the dashboard |
| `col`         | number | No       | Grid column (1-indexed). Must be used with `row`                                       |

**Returns:** The widget instance ID and cell position (if grid-placed). Use with `configure_widget` or `remove_widget`.

**Grid placement behavior:**

-   `row` + `col` provided → places in that specific cell (errors if occupied or out of bounds)
-   `row`/`col` omitted, grid exists → auto-places in the next empty cell (left-to-right, top-to-bottom)
-   No grid layout → appends to the dashboard (original behavior)

**Tip:** Call this multiple times to add multiple widgets.

---

#### `remove_widget`

Remove a widget instance from a dashboard.

| Parameter     | Type   | Required | Description                                      |
| ------------- | ------ | -------- | ------------------------------------------------ |
| `widgetId`    | string | **Yes**  | ID of the widget instance (from `get_dashboard`) |
| `dashboardId` | string | No       | Dashboard ID. Omit to use the active dashboard   |

---

#### `configure_widget`

Update a widget's configuration. The config object is merged into the existing config (partial update).

| Parameter     | Type   | Required | Description                                    |
| ------------- | ------ | -------- | ---------------------------------------------- |
| `widgetId`    | string | **Yes**  | ID of the widget instance                      |
| `config`      | object | **Yes**  | Configuration to merge into existing config    |
| `dashboardId` | string | No       | Dashboard ID. Omit to use the active dashboard |

**Tip:** Use `get_dashboard` to see current widget configs and discover valid config keys.

**Example:**

```json
{
    "widgetId": "2",
    "config": {
        "title": "PR Activity",
        "showClosed": false
    }
}
```

---

#### `list_widgets`

List all available widgets from the registry. Returns scoped component names that can be passed directly to `add_widget`.

| Parameter | Type | Required | Description |
| --------- | ---- | -------- | ----------- |
| _(none)_  |      |          |             |

**Returns:** Scoped widget name (e.g., `"trops.gong.GongCallSearch"`), display name, description, icon, package, scope, and provider requirements for each available widget.

---

#### `search_widgets`

Search the widget registry by keyword.

| Parameter | Type   | Required | Description                                        |
| --------- | ------ | -------- | -------------------------------------------------- |
| `query`   | string | **Yes**  | Keyword to match against names, descriptions, tags |

**Example:**

```json
{ "query": "slack" }
```

**Returns:** Matching widgets with scoped name (e.g., `"trops.slack.SlackChannelFeed"`), description, and provider info. Use the `name` field directly with `add_widget`.

---

#### `install_widget`

Install a widget package from the Dash registry. Requires the user to be signed in in Settings › Account & app (OAuth device code flow). Use `search_widgets` first to find available packages, then install by package name.

| Parameter     | Type   | Required | Description                                                                                                             |
| ------------- | ------ | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `packageName` | string | **Yes**  | Package name from registry (e.g., `"slack"`, `"gong"`, `"chat"`). Use the `package` field from `search_widgets` results |

**Example:**

```json
{ "packageName": "slack" }
```

**Returns:** Package name, scope, version, and a list of installed widget names with their scoped IDs (use with `add_widget`). Returns `authRequired: true` if the user is not authenticated.

**Workflow:** `search_widgets` → `install_widget` → `add_widget`

---

### Theme Tools

#### `list_themes`

List all saved themes with their names and active state.

| Parameter | Type | Required | Description |
| --------- | ---- | -------- | ----------- |
| _(none)_  |      |          |             |

---

#### `get_theme`

Get full details of a theme including all color values and shade mappings.

| Parameter | Type   | Required | Description              |
| --------- | ------ | -------- | ------------------------ |
| `name`    | string | **Yes**  | Name of the theme to get |

---

#### `create_theme`

Create a new theme from a colors object.

| Parameter | Type   | Required | Description                          |
| --------- | ------ | -------- | ------------------------------------ |
| `name`    | string | **Yes**  | Display name for the theme           |
| `colors`  | object | **Yes**  | Color role keys mapped to hex values |

**Color roles:**

| Role        | Maps to                                    | Example     |
| ----------- | ------------------------------------------ | ----------- |
| `primary`   | Buttons, links, active states, focus rings | `"#3b82f6"` |
| `secondary` | Backgrounds, cards, panels, containers     | `"#10b981"` |
| `tertiary`  | Accents, badges, highlights, notifications | `"#f59e0b"` |

**Example:**

```json
{
    "name": "Corporate Blue",
    "colors": {
        "primary": "#3b82f6",
        "secondary": "#10b981",
        "tertiary": "#f59e0b"
    }
}
```

**Tip:** After creating, use `apply_theme` to activate it.

---

#### `create_theme_from_url`

Extract brand colors from a website URL and generate a matching theme. Loads the page in a hidden browser, extracts colors from meta tags, CSS variables, computed styles, and favicons.

| Parameter | Type   | Required | Description                                           |
| --------- | ------ | -------- | ----------------------------------------------------- |
| `url`     | string | **Yes**  | Website URL (must start with `http://` or `https://`) |
| `name`    | string | No       | Theme name. If omitted, derived from the URL hostname |

**Example:**

```json
{ "url": "https://stripe.com" }
```

**Note:** Takes a few seconds to process. Works best with pages that have visible brand colors. After creation, use `apply_theme` to activate.

---

#### `apply_theme`

Apply a saved theme to the active dashboard.

| Parameter | Type   | Required | Description                |
| --------- | ------ | -------- | -------------------------- |
| `name`    | string | **Yes**  | Name of the theme to apply |

**Tip:** Use `list_themes` to see available themes, or create one first with `create_theme` or `create_theme_from_url`.

---

### Provider Tools

#### `list_providers`

List all configured providers with their names, types, and classes. Credential secrets are never returned.

| Parameter | Type | Required | Description |
| --------- | ---- | -------- | ----------- |
| _(none)_  |      |          |             |

---

#### `add_provider`

Add a new provider configuration. Supports credential providers (API keys) and MCP providers (server connections).

| Parameter       | Type     | Required | Description                                                               |
| --------------- | -------- | -------- | ------------------------------------------------------------------------- |
| `name`          | string   | **Yes**  | Unique display name (e.g., `"My GitHub"`)                                 |
| `type`          | string   | **Yes**  | Provider type (e.g., `"github"`, `"slack"`, `"algolia"`)                  |
| `credentials`   | object   | **Yes**  | Credentials object. Encrypted at rest, never returned                     |
| `providerClass` | string   | No       | `"credential"` (default) or `"mcp"`                                       |
| `mcpConfig`     | object   | No       | MCP server config (transport, command, args, envMapping). For `mcp` class |
| `allowedTools`  | string[] | No       | Restrict which MCP tools are available. For `mcp` class                   |

**Common provider credentials:**

| Service | Type      | Credentials                                |
| ------- | --------- | ------------------------------------------ |
| GitHub  | `github`  | `{ token: "ghp_..." }`                     |
| Slack   | `slack`   | `{ botToken: "xoxb-...", teamId: "T..." }` |
| Algolia | `algolia` | `{ appId: "...", apiKey: "..." }`          |
| Notion  | `notion`  | `{ apiKey: "ntn_..." }`                    |
| OpenAI  | `openai`  | `{ apiKey: "sk-..." }`                     |

**Example (credential provider):**

```json
{
    "name": "My GitHub",
    "type": "github",
    "credentials": { "token": "ghp_abc123" },
    "providerClass": "mcp"
}
```

**Example (MCP provider with tool scoping):**

```json
{
    "name": "Slack Read-Only",
    "type": "slack",
    "credentials": { "botToken": "xoxb-...", "teamId": "T..." },
    "providerClass": "mcp",
    "allowedTools": ["list_channels", "read_channel"]
}
```

---

#### `remove_provider`

Remove a provider and its stored credentials permanently.

| Parameter | Type   | Required | Description                    |
| --------- | ------ | -------- | ------------------------------ |
| `name`    | string | **Yes**  | Name of the provider to remove |

---

### Layout Tools

#### `set_layout`

Set or replace the grid layout on a dashboard. Creates a `LayoutGridContainer` with the specified dimensions. Existing widget cell assignments that fit the new grid are preserved; widgets outside the new bounds are orphaned (kept but unassigned from cells).

| Parameter     | Type   | Required | Description                                                      |
| ------------- | ------ | -------- | ---------------------------------------------------------------- |
| `rows`        | number | **Yes**  | Number of rows (1-10)                                            |
| `cols`        | number | **Yes**  | Number of columns (1-10)                                         |
| `dashboardId` | string | No       | Dashboard ID. Omit to use the active dashboard                   |
| `gap`         | string | No       | Tailwind gap class (e.g., `"gap-2"`). Defaults to `"gap-2"`      |
| `colModes`    | object | No       | Per-row column sizing. Keys = row numbers, values = sizing modes |

**Returns:** Dashboard ID, grid dimensions, and any orphaned widget IDs.

**Example:**

```json
{ "dashboardId": "123", "rows": 2, "cols": 3 }
```

---

#### `update_layout`

Partially update grid layout properties. Only specified properties change — omitted properties keep their current values. `colModes` is merged (not replaced). Dashboard must already have a grid layout.

| Parameter     | Type   | Required | Description                                              |
| ------------- | ------ | -------- | -------------------------------------------------------- |
| `dashboardId` | string | No       | Dashboard ID. Omit to use the active dashboard           |
| `rows`        | number | No       | New number of rows (1-10). Omit to keep current          |
| `cols`        | number | No       | New number of columns (1-10). Omit to keep current       |
| `gap`         | string | No       | Tailwind gap class. Omit to keep current                 |
| `colModes`    | object | No       | Column sizing modes to merge. Set a key to null to reset |

**Returns:** Dashboard ID, updated grid dimensions, and any orphaned widget IDs.

**Example:**

```json
{ "dashboardId": "123", "cols": 3, "colModes": { "1": "1/4" } }
```

---

#### `move_widget`

Move a widget to a different grid cell. If the target cell is occupied, the two widgets are swapped.

| Parameter     | Type   | Required | Description                                    |
| ------------- | ------ | -------- | ---------------------------------------------- |
| `widgetId`    | string | **Yes**  | ID of the widget to move                       |
| `row`         | number | **Yes**  | Target row (1-indexed)                         |
| `col`         | number | **Yes**  | Target column (1-indexed)                      |
| `dashboardId` | string | No       | Dashboard ID. Omit to use the active dashboard |

**Returns:** Widget ID, new cell position, whether a swap occurred, and swapped widget ID if applicable.

**Example:**

```json
{ "widgetId": "7", "row": 1, "col": 3 }
```

---

### Guide Tools

#### `get_setup_guide`

Get a contextual setup guide with step-by-step instructions.

| Parameter | Type   | Required | Description                                                                                    |
| --------- | ------ | -------- | ---------------------------------------------------------------------------------------------- |
| `topic`   | string | No       | One of: `"dashboard"`, `"theme"`, `"provider"`, `"widget"`, `"bots"`, `"checks"`, `"overview"` |

Omit `topic` or use `"overview"` for a general capabilities guide.

#### `list_check_helpers`

The building blocks a check is made of (@trops/dash-check): every helper and matcher with its params and defaults. With `workspace` (a repo's folder), the repo's own helpers too, from its base branch. Read only.

---

## Prompts (3)

Prompts are guided entry points that appear as suggested actions in MCP clients like Claude Desktop. They return structured messages that guide the LLM through multi-step workflows using the tools above.

### `build-dashboard`

Build a new dashboard step by step. Guides through widget discovery, dashboard creation, widget addition, and configuration.

| Argument      | Required | Description                                                                                     |
| ------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `description` | **Yes**  | Describe the dashboard you want (e.g., "a DevOps dashboard with Slack and GitHub")              |
| `style`       | No       | `"minimal"` (few key widgets), `"detailed"` (comprehensive), or `"monitoring"` (status-focused) |

**How it works:** Returns a plan that the LLM executes by calling `search_widgets`, `list_providers`, `create_dashboard`, `add_widget`, and `configure_widget` in sequence.

**Example usage in Claude Desktop:**

> Use the `build-dashboard` prompt with: "a customer support dashboard with Slack messages and GitHub issues"

---

### `design-theme`

Create a custom color theme. Supports brand colors, website URL extraction, or manual color selection.

| Argument       | Required | Description                                              |
| -------------- | -------- | -------------------------------------------------------- |
| `brandName`    | No       | Brand or company name (e.g., "Stripe")                   |
| `primaryColor` | No       | Primary color as hex or name (e.g., "#3b82f6" or "blue") |
| `url`          | No       | Website URL to extract brand colors from                 |

**How it works:** Based on the provided arguments, returns instructions for using `create_theme` (from colors) or `create_theme_from_url` (from URL), followed by `apply_theme`.

**Example usage:**

> Use the `design-theme` prompt with url: "https://stripe.com"

---

### `setup-provider`

Connect an external service to Dash. Guides through getting credentials and configuring the provider.

| Argument  | Required | Description                                                                 |
| --------- | -------- | --------------------------------------------------------------------------- |
| `service` | No       | Service to connect (e.g., "slack", "github", "algolia", "notion", "openai") |

**How it works:** If a specific service is provided, returns step-by-step instructions for obtaining credentials and the exact `add_provider` call to make. If no service is specified, lists all available services.

**Supported services:** GitHub, Slack, Algolia, Notion, OpenAI, Google Drive, Gmail, Google Calendar, Brave Search, Gong, Filesystem

**Example usage:**

> Use the `setup-provider` prompt with service: "slack"

---

## Resources (5)

Resources provide read-only snapshots of application state. MCP clients can read these to understand the current context.

| Resource         | URI                        | Description                                                         |
| ---------------- | -------------------------- | ------------------------------------------------------------------- |
| Active Dashboard | `dash://dashboards/active` | Current active dashboard — layout, widgets, theme, and widget count |
| All Dashboards   | `dash://dashboards`        | Summary of all dashboards — IDs, names, widget counts, active state |
| All Themes       | `dash://themes`            | All saved themes — names, active state, and color definitions       |
| All Providers    | `dash://providers`         | All configured providers — names, types, classes (no secrets)       |
| App Info         | `dash://app/info`          | Application info — version, appId, and aggregate counts             |

---

## Common Workflows

### Build a Dashboard from Scratch

```
1. search_widgets("slack")                              → find Slack widgets
2. install_widget("slack")                              → install from registry (if not installed)
3. search_widgets("github")                             → find GitHub widgets
4. install_widget("github")                             → install from registry (if not installed)
5. list_providers()                                      → check existing connections
6. create_dashboard("DevOps", layout: { rows: 1, cols: 2 })
                                                         → create dashboard with 1×2 grid
7. add_widget("trops.slack.SlackChannelFeed", row: 1, col: 1)
                                                         → placed in left column
8. add_widget("trops.github.GitHubPRList", row: 1, col: 2)
                                                         → placed in right column
9. configure_widget(id, config)                          → set titles and options
10. create_theme_from_url("https://...")                  → create a matching theme
11. apply_theme("theme-name")                             → apply the theme
```

### Multi-Page Dashboards

Dashboards support multiple pages, each with its own grid layout. Pages are navigated via tabs in the UI. Currently, pages are managed through the layout builder UI (edit mode):

-   **Add Page**: Click "+" in the page tab bar (edit mode)
-   **Switch Page**: Click a tab
-   **Rename Page**: Double-click a tab
-   **Reorder Pages**: Drag tabs
-   **Delete Page**: Click "x" on a tab (minimum 1 page)

When adding a page to a single-page dashboard, the existing layout becomes Page 1 and a new empty Page 2 is created. All widgets across pages stay mounted, so event pub/sub works across pages (e.g., IndexSelector on Page 1 drives widgets on Page 2).

**Data model:**

```json
{
    "pages": [
        { "id": "page-1", "name": "Overview", "order": 0, "layout": [...] },
        { "id": "page-2", "name": "Config", "order": 1, "layout": [...] }
    ],
    "activePageId": "page-1"
}
```

> MCP tool support for `create_dashboard` with `pages` parameter and `add_widget` with `page` parameter is planned for a future release.

### Layout Management

```
# Add a grid to an existing dashboard
set_layout({ dashboardId: "123", rows: 2, cols: 3 })

# Move a widget to a new position
move_widget({ widgetId: "7", row: 1, col: 3 })

# Expand the grid and adjust column sizing
update_layout({ dashboardId: "123", cols: 4, colModes: { "1": "1/4" } })
```

### Create and Apply a Theme

```
1. create_theme("Ocean", { primary: "#0ea5e9", secondary: "#0f172a", tertiary: "#f59e0b" })
2. apply_theme("Ocean")
```

Or from a website:

```
1. create_theme_from_url("https://stripe.com")
2. list_themes()                     → find the generated theme name
3. apply_theme("stripe.com")
```

### Connect a Service

```
1. add_provider({
     name: "GitHub",
     type: "github",
     credentials: { token: "ghp_..." },
     providerClass: "mcp"
   })
2. list_providers()                  → verify it's connected
```

### Inspect Current State

```
1. get_app_stats()                   → overview of everything
2. get_dashboard()                   → active dashboard details
3. list_widgets()                    → what's available to add
4. list_themes()                     → what themes exist
5. list_providers()                  → what services are connected
```

---

## Security

-   **HTTPS with self-signed cert** — TLS encryption on all connections. Certificate auto-generated on first start, stored in the `certs/` folder of Dash's data folder (on a Mac, `~/Library/Application Support/Dash/certs/`)
-   **Localhost only** — the server binds to `127.0.0.1`. With **Other computers** on and at least one computer listed, a second listener (port `3143`) opens on this computer's home network address; a connection from an address that isn't listed is closed before anything is sent. Only addresses on your own network can be added. Don't forward that port on your router
-   **Bearer token** — every request must include the `Authorization` header with the correct token
-   **No secrets in responses** — credential values are never returned by any tool or resource
-   **Encrypted storage** — all provider credentials are encrypted at rest
-   **Rate limiting** — 60 requests per minute per IP to prevent abuse
-   **Token regeneration** — generate a new token at any time from Settings › MCP Server

---

## Configuration

| Setting         | Default             | Location                                |
| --------------- | ------------------- | --------------------------------------- |
| Port            | `3141`              | Settings › MCP Server                   |
| Token           | Auto-generated UUID | Settings › MCP Server                   |
| Enabled         | Off                 | Settings › MCP Server                   |
| Other computers | Off, port `3143`    | Settings › MCP Server › Other computers |

The server auto-starts when enabled and the app launches. It shuts down gracefully when the app closes, and starts again when a closed Dash is reopened (on a Mac, from the Dock).

---

## Troubleshooting

| Problem                                     | Cause                                | Solution                                                                                                                |
| ------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| "not valid MCP server configurations: dash" | Wrong config format                  | Use the `command`/`args`/`env` format with `mcp-remote`, not `url`/`headers`. See setup above                           |
| Claude Desktop doesn't show Dash tools      | Config not loaded or bridge failed   | Restart Claude Desktop. Check JSON syntax. Check that Dash is open and its MCP server is started                        |
| "Unauthorized" errors                       | Token mismatch                       | Copy the token from Settings › MCP Server. Ensure no extra spaces in the `--header` arg                                 |
| "Connection refused"                        | Server not running                   | Open Dash and start the MCP server in Settings                                                                          |
| TLS / certificate errors                    | Self-signed cert rejected            | Set `NODE_EXTRA_CA_CERTS` to the path of Dash's `cert.pem`. **Connect an app** shows the right path. Restart the client |
| `mcp-remote` not found                      | npx hasn't cached it yet             | Run `npx mcp-remote --help` once manually to download it, then restart Claude Desktop                                   |
| Tools return empty results                  | No data in the app                   | Create dashboards, install widgets, or add themes first                                                                 |
| `create_theme_from_url` fails               | URL unreachable or no visible colors | Try a different URL. Works best with pages that have visible brand colors                                               |
| Rate limit errors                           | Too many requests                    | Wait 1 minute. Limit is 60 requests/minute                                                                              |
| Port conflict                               | Another service on 3141              | Change the port in Settings › MCP Server                                                                                |

---

**Related Documentation:**

-   [Developer Guide](./DEVELOPER_GUIDE.md) — Section 8 covers MCP Dash Server overview
-   [README](../README.md#mcp-dash-server) — Quick setup guide
-   [Provider Architecture](https://github.com/trops/dash-core/blob/master/docs/PROVIDER_ARCHITECTURE.md) — How providers work under the hood

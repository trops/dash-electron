# Dash - Electron Dashboard Framework

Dash is an Electron desktop app for building dashboards of **widgets**, each with its own team of AI **bots**. This repo is the app and the template you build your own from. The framework is [@trops/dash-core](https://github.com/trops/dash-core); the UI components are [@trops/dash-react](https://github.com/trops/dash-react).

## About Dash

Dash enables you to:

-   Build dashboards from widgets, with folders, pages and themes
-   Give a dashboard a team of bots: a lead you talk to, and a workflow of steps with checks and stops
-   Connect outside services once (API keys, MCP servers, WebSockets) and share them with widgets and bots, with credentials encrypted at rest
-   Build your own widgets, by describing them or in code, with hot reload during development
-   Share widgets, themes and dashboards through the Dash Registry, or widgets and dashboards as ZIP files
-   Let outside AI clients control Dash through its built-in MCP server

**Example dashboards you can build:**

-   Algolia Search Interface
-   Google Drive Explorer
-   Slack Integration Dashboard
-   A development team that takes tickets to pull requests

To just use Dash, download it from [Releases](https://github.com/trops/dash-electron/releases) (macOS and Windows). The rest of this README is for building it.

## Requirements

-   **Node.js 24**: the version in `.nvmrc`, CI and the release builds. Electron 45 needs at least 22.12 to install.
    -   Recommendation: Use [nvm](https://github.com/nvm-sh/nvm) for version management
-   **npm**: For installing dependencies and running scripts
-   **Xcode**: Only for signing and notarizing Mac builds

## Installation

### Step 1: Node.js Setup

With nvm installed, in the project folder:

```bash
nvm install   # reads .nvmrc
nvm use
node -v       # v24.x
```

### Step 2: Environment Configuration

Create a `.env` file in the project root:

```bash
cp .env.default .env
```

The defaults are enough for development. Fill in the signing credentials only if you package signed builds. `.env` is ignored by git; never commit it.

### Step 3: Install Dependencies

```bash
npm run setup
npm run build:css
```

`setup` checks your Node version and installs everything. `build:css` generates `public/tailwind.css`, which isn't in git.

## Quick Start

### Development Mode

```bash
npm run dev
```

This starts the React dev server at http://localhost:3000 and opens the Electron app connected to it. Changes under `src/` reload on their own; changes to the main process (`public/`) need a restart.

The first `npm run dev` also builds OpenConnector (about a second), which connects apps by their API. Every packaged app has it.

`npm run dev` doesn't watch Tailwind. If you use a brand-new utility class or change the design tokens, run `npm run css` once, or use `npm run dev:css`.

### Production Build

```bash
npm run make
```

This builds the React app and the installers into `out/make/`. See [Packaging for Distribution](#packaging-for-distribution).

## Using Dash

### Create

**Create** makes a dashboard, bot, widget, theme, skill or check. For each, describe it and let the built-in Dash team plan and build it with you, or start another way the window offers, such as from the registry, a copy, a blank one or a file.

### Bots, workflow and jobs

-   Every dashboard's team has a **lead**, the bot you talk to. The lead gives work to the other bots.
-   The dashboard's **Workflow** shows the team's steps in order, with the **checks** a step's work must pass and the **stops** where it waits for you.
-   Each run through the workflow is a **job**, with a number, a log of every step, and anything that needs you.
-   **Skills** are instructions a bot loads only when it needs them. **Workflow checks** are reusable checks, many of them from [@trops/dash-check](https://github.com/trops/dash-check).

The full guide is [Bots, Checks and Jobs](https://github.com/trops/dash-core/blob/master/docs/BOTS_AND_JOBS.md).

### Settings

| Group                 | What's there                                               |
| --------------------- | ---------------------------------------------------------- |
| _(first, no heading)_ | Account & app, Profiles                                    |
| **Capabilities**      | AI models, Connections, MCP Server, Skills                 |
| **What you build**    | Dashboards, Bots & teams, Widgets, Themes, Workflow checks |
| **What's happening**  | Jobs, Issues, Spending, Activity log                       |
| **How Dash behaves**  | Permissions & approvals, Notifications                     |

A **connection** is a service Dash can use. In code and in the MCP tools it's called a **provider**.

### Do I need an account?

No. Without signing in you can make and run everything, connect apps and AI models, install and update public items from the Dash Registry, and save a profile file or a full backup.

A free registry account (**Settings › Account & app**) is for:

-   **Sharing:** publishing a widget, theme, dashboard, bot or team, and managing what you published
-   **Private items:** seeing, installing and updating your own and those shared with you
-   **Your setup on another computer:** saving a profile to your account and loading it there
-   **Changing a widget you published** in place, without making a copy
-   **Exporting** a dashboard or a team to a file, so what leaves Dash carries its maker's name

Dash asks you to sign in when something needs it. This account is separate from your sign-ins to AI models and connections.

## Documentation

For comprehensive guides, see [docs/INDEX.md](./docs/INDEX.md):

**Developer Guide:**

-   [Developer Guide](./docs/DEVELOPER_GUIDE.md) - Building widgets, dashboards, and themes
-   [Script Reference](./docs/SCRIPTS.md) - npm scripts with usage examples
-   [Quick Start](./docs/QUICK_START.md) - Commands, workflows, and troubleshooting
-   [Development Workflow](./docs/DEVELOPMENT_WORKFLOW.md) - Development workflow and best practices

**Testing a Release:**

-   [Manual QA Test Plan](./docs/QA/MANUAL-TEST-PLAN.md) - End-to-end checklist for testing a build
-   [QA Report Template](./docs/QA/REPORT-TEMPLATE.md) - Copy-paste shape for filing findings
-   [Automation Coverage Matrix](./docs/QA/AUTOMATION-COVERAGE.md) - Map of each manual item to a Playwright spec

**Core Framework ([@trops/dash-core](https://github.com/trops/dash-core)):**

-   [Widget System](https://github.com/trops/dash-core/blob/master/docs/WIDGET_SYSTEM.md) - Architecture and how Dash works
-   [Widget Development](https://github.com/trops/dash-core/blob/master/docs/WIDGET_DEVELOPMENT.md) - Create and test widgets
-   [Widget Registry](https://github.com/trops/dash-core/blob/master/docs/WIDGET_REGISTRY.md) - Packaging and distribution
-   [Provider Architecture](https://github.com/trops/dash-core/blob/master/docs/PROVIDER_ARCHITECTURE.md) - How connections are stored and used
-   [Bots, Checks and Jobs](https://github.com/trops/dash-core/blob/master/docs/BOTS_AND_JOBS.md) - User guide
-   [Bots and Jobs: Developer Guide](https://github.com/trops/dash-core/blob/master/docs/BOTS_DEVELOPER.md) - How they're built

**UI Library:**

-   [dash-react README](https://github.com/trops/dash-react#readme) - Component library documentation

## Package Scripts

The commands you'll use most; [docs/SCRIPTS.md](./docs/SCRIPTS.md) covers more.

| Command                       | Description                                                        |
| ----------------------------- | ------------------------------------------------------------------ |
| `npm run dev`                 | Start the dev server and Electron                                  |
| `npm run css`                 | Rebuild the Tailwind CSS once                                      |
| `npm run widgetize <Name>`    | Generate a widget scaffold in `src/Widgets`                        |
| `npm run package-widgets`     | Bundle the widgets in `src/Widgets` into `dist/`                   |
| `npm run package-zip`         | Bundle the widgets and make an installable ZIP                     |
| `npm run publish-to-registry` | Publish widgets to the Dash Registry                               |
| `npm run package`             | Build the app into `out/`, without an installer                    |
| `npm run make`                | Build the installers (`.dmg` and `.zip` on Mac, `.exe` on Windows) |
| `npm test`                    | Run the unit tests                                                 |
| `npm run test:e2e`            | Run the Playwright tests                                           |
| `npm run prettify`            | Format the code                                                    |
| `npm run ci`                  | Run the full validation                                            |

## Widget Development

Widgets are the core building blocks of Dash dashboards. Each widget consists of:

1. **Widget Component** - React component that renders the widget UI
2. **Widget Configuration** - `.dash.js` file describing the widget metadata
3. **Contexts** (optional) - Shared state and functionality for sub-components

### Creating a New Widget

#### Using the Scaffold Generator

```bash
npm run widgetize Weather
```

This creates:

```
src/Widgets/Weather/
├── widgets/
│   ├── WeatherWidget.js          # Widget component
│   ├── WeatherWidget.dash.js     # Widget configuration
│   ├── WeatherWidget.stories.js  # Storybook story
│   └── index.js
├── contexts/                     # Optional context for DI
│   ├── WeatherContext.js
│   └── index.js
├── README.md
└── index.js                      # Exports
```

The app finds every `.dash.js` file under `src/Widgets/` by itself, so a new widget needs no registration. `src/SampleWidgets/` has working examples.

### Building Widgets with Claude Code

This project includes a skill for [Claude Code](https://claude.ai/claude-code) that guides you through building a widget.

1. **Create a new repo** — On GitHub, click **Use this template → Create a new repository** from [trops/dash-electron](https://github.com/trops/dash-electron)
2. **Clone it and install** — see [Installation](#installation)
3. **Open Claude Code** in your project directory and describe what you want to build:

```
> I want to build a widget for Slack
> Build me an Algolia search widget
> Create a widget that shows Google Drive files
```

The skill walks through five phases: scaffold, provider research, build, test, and package & distribute. It's in `.claude/skills/dash-widget-builder/`, with reference docs. A second skill, `dashboard-builder`, assembles widgets into a dashboard.

### Widget Configuration (.dash.js)

Define widget metadata and user-configurable options:

```javascript
// WeatherWidget.dash.js
import { WeatherWidget } from "./WeatherWidget";

const widgetDefinition = {
    name: "WeatherWidget",
    displayName: "Weather",
    component: WeatherWidget,
    canHaveChildren: false,
    workspace: "Weather-workspace",
    type: "widget",
    events: ["citySelected"], // Events this widget publishes
    eventHandlers: ["cityChanged"], // Events it can handle
    userConfig: {
        title: {
            type: "text",
            defaultValue: "Weather",
            instructions: "Widget title displayed to user",
            displayName: "Title",
            required: true,
        },
    },
};

export default widgetDefinition;
```

A widget that needs a connection also names it under `connections`, by its ID, and reads it with `useConnection`. See [Widget Provider Configuration](https://github.com/trops/dash-core/blob/master/docs/WIDGET_PROVIDER_CONFIGURATION.md).

### Widget Example

Each `userConfig` key arrives as a prop, along with the widget's own `api`. `Widget` comes from dash-core; the UI components come from dash-react.

```javascript
// WeatherWidget.js
import { Widget } from "@trops/dash-core";
import { Panel, SubHeading2, Button } from "@trops/dash-react";

export const WeatherWidget = ({ title = "Weather", api, ...props }) => {
    const save = () => api.saveState({ savedAt: Date.now() });

    return (
        <Widget {...props}>
            <Panel>
                <SubHeading2 title={title} />
                <Button title="Save" onClick={save} />
            </Panel>
        </Widget>
    );
};
```

### Widget Communication

Widgets publish and listen for events with the `useWidgetEvents` hook, used in a component inside `<Widget>`:

```javascript
import { useEffect } from "react";
import { useWidgetEvents } from "@trops/dash-core";

const { publishEvent, listen, listeners } = useWidgetEvents();

// Publish an event listed in the config's `events`
publishEvent("citySelected", { city: "Boston" });

// Handle an event listed in the config's `eventHandlers`
useEffect(() => {
    listen(listeners, {
        cityChanged: ({ message }) => console.log(message.city),
    });
}, [listen, listeners]);
```

Which widget's event reaches which handler is set on the dashboard. A handler gets an envelope; what was published is in its `message`.

### Widget Data Storage

Each widget has its own saved state, in a file on this computer:

```javascript
// Save any JSON value (replaces what was saved)
await api.saveState({ searchHistory: ["query1", "query2"] });

// Load it, with a fallback for the first time
const state = await api.loadState({ searchHistory: [] });
```

For named files or appending, use `api.storeData` and `api.readData`.

### Using Contexts for Dependency Injection

Use React Context inside a widget to share functionality between its sub-components:

```javascript
// MyWidgetContext.js
import { createContext } from "react";
export const MyWidgetContext = createContext({});

// MyWidget.js — Context wraps sub-components inside the widget
import { Widget } from "@trops/dash-core";
import { Panel } from "@trops/dash-react";
import { MyWidgetContext } from "./MyWidgetContext";
import { useGoogleMaps } from "./hooks/useGoogleMaps";
import { MapView } from "./components/MapView";
import { SearchPanel } from "./components/SearchPanel";

export const MyWidget = ({ ...props }) => {
    const googleMaps = useGoogleMaps();

    return (
        <MyWidgetContext.Provider value={{ googleMaps }}>
            <Widget {...props}>
                <Panel>
                    <SearchPanel />
                    <MapView />
                </Panel>
            </Widget>
        </MyWidgetContext.Provider>
    );
};

// components/MapView.js — Sub-component consumes context
import { useContext } from "react";
import { MyWidgetContext } from "../MyWidgetContext";

export const MapView = () => {
    const { googleMaps } = useContext(MyWidgetContext);
    return <div>{/* Use googleMaps client */}</div>;
};
```

## Available Components

[dash-react](https://github.com/trops/dash-react) provides the themed UI components. Use them instead of raw HTML controls, so your widget follows the user's theme. Some of the most used:

-   **Layout:** `Panel`, `Card`, `Container`, `Tabs`, `Accordion`
-   **Text:** `SubHeading2`, `SubHeading3`, `Paragraph`, `SectionLabel`
-   **Actions:** `Button`, `ButtonIcon`, `Menu`, `MenuItem`, `Modal`
-   **Form & input:** `InputText`, `TextArea`, `SelectInput`, `SearchInput`, `Checkbox`, `Switch`
-   **Data & status:** `Table`, `DataList`, `Tag`, `AlertBanner`, `EmptyState`, `ProgressBar`, `Toast`

See the [dash-react README](https://github.com/trops/dash-react#readme) for the rest.

## Distributing Widgets

### To the Dash Registry

```bash
npm run publish-to-registry -- --widget Weather --dry-run   # Preview the manifest
npm run publish-to-registry -- --widget Weather             # Publish one widget folder
npm run publish-to-registry -- --all                        # Publish every widget folder
```

Publishing opens your browser to sign in to the registry.

### As a ZIP

```bash
npm run package-zip -- --widget Weather
```

This writes `widgets-weather-v<version>.zip` to the project root.

### Installing Widgets

In Dash, open **Settings › Widgets** to browse the registry or install from a ZIP file or a folder. Dash shows the permissions a package asks for before installing it.

## Packaging for Distribution

`npm run make` builds for the computer it runs on: a `.dmg` and a `.zip` on Mac, a Squirrel `.exe` installer on Windows. `npm run make:universal` makes a Mac build for both Intel and Apple silicon. Without signing credentials the build is unsigned.

### Signing a Mac build

1. Set up an Apple Developer account with a code signing certificate
2. Create an app-specific password for your Apple ID
3. In `.env`, set the `REACT_APP_APPLE_*` variables, and set `REACT_APP_APP_NAME` and `REACT_APP_PACKAGE_NAME` to `Dash`
4. Run `npm run make`. The app is signed, and notarized, during the build
5. Notarize and staple the `.dmg` itself:

    ```bash
    npm run apple-notarize
    npm run apple-staple
    ```

    Both scripts expect `out/make/Dash.dmg`.

### Releases

Pushing a `v*` tag runs `.github/workflows/release-app.yml`: it runs the end-to-end tests, builds the Mac (universal, signed and notarized) and Windows installers, and publishes them as a GitHub Release. The installed app updates itself from there.

## Updating from Template Repository

To merge updates from the official [dash-electron](https://github.com/trops/dash-electron) template:

```bash
# Add remote if not exists
git remote add template https://github.com/trops/dash-electron

# Fetch and verify
git remote -v
git fetch template

# Merge changes
git checkout master
git merge template/master
```

A repo made with **Use this template** shares no history with it, so the first merge needs `--allow-unrelated-histories`.

## MCP Dash Server

Dash includes a built-in MCP (Model Context Protocol) server that lets external LLM clients, such as Claude Desktop, Claude Code or Cursor, connect to your running Dash and work with its dashboards, widgets, themes, connections and bot teams.

**Full reference:** [docs/MCP_DASH_SERVER.md](./docs/MCP_DASH_SERVER.md)

### Overview

-   **Localhost only** — binds to `127.0.0.1`. Computers you choose at home can ask team leads questions if you turn on **Other computers** (off by default)
-   **Endpoint:** `https://127.0.0.1:3141/mcp` (the port can be changed)
-   **Certificate:** self-signed, made by Dash on first start
-   **Authentication:** Bearer token (auto-generated)
-   **Lifecycle:** Off until you start it; after that it starts with the app

### Connecting a Client

Open **Settings › MCP Server** and choose **Start server**. **Connect an app** there has ready-to-paste setup for most apps and for Claude Code, with your token and certificate path filled in. It looks like this:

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

`NODE_EXTRA_CA_CERTS` makes the client trust Dash's own certificate, so there's no need to turn certificate checking off.

### Tools

Each tool has a switch under **MCP Server › Tools**; a tool that's off isn't offered to clients.

| Group              | What a client can do                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------ |
| Bots               | List, test, create and change bots (**off by default**)                                    |
| Teams and tasks    | Ask a team's lead, give it a task and follow it. Answering approvals is **off by default** |
| Dashboards         | List, read, create and delete dashboards; search the registry                              |
| Widgets and layout | Find, install, add, configure, move and remove widgets                                     |
| Connections        | List, add and remove connections (the `*_provider` tools)                                  |
| Themes and guides  | List, create and apply themes; read Dash's setup guides                                    |

There are also prompts (`build-dashboard`, `design-theme`, `setup-provider`) and read-only resources (`dash://dashboards`, `dash://dashboards/active`, `dash://themes`, `dash://providers`, `dash://app/info`).

### Security

-   **Bearer token required** — every request must include the `Authorization` header
-   **No secrets in responses** — credential values are never returned by any tool or resource
-   **Rate limiting** — 60 requests per minute

## Troubleshooting

-   **`npm run setup` says Node is too old:** run `nvm install`, then `nvm use`.
-   **The app opens without styles:** run `npm run build:css`.
-   **Anything else:** see [QUICK_START.md](./docs/QUICK_START.md).

## Contributing

Pull requests go against `master` and run `.github/workflows/pr-ci.yml`. Run `npm run ci` first; it needs nvm. [CLAUDE.md](./CLAUDE.md) describes the full development and release process. Framework changes belong in [dash-core](https://github.com/trops/dash-core), and shared UI components in [dash-react](https://github.com/trops/dash-react).

## Contact & Support

For questions or support, please [open an issue](https://github.com/trops/dash/issues) on GitHub.

## License

ISC. See [LICENSE](./LICENSE).

---

**Learn more:** [Full Documentation Index](./docs/INDEX.md) | [dash-core](https://github.com/trops/dash-core) | [dash-react](https://github.com/trops/dash-react)

# Quick Start: widget development commands

## Install and start

You need Node.js 24, the version in `.nvmrc` (`nvm install`, then `nvm use`).

```bash
cp .env.default .env     # one time
npm run setup            # one time: checks Node, installs everything
npm run build:css        # one time: makes public/tailwind.css, which isn't in git
npm run dev              # start the app
```

`npm run dev` starts the React dev server at http://localhost:3000 and opens Dash.

## Make a widget

```bash
npm run widgetize Weather
```

This creates `src/Widgets/Weather/`:

```
widgets/
├── WeatherWidget.js           # the React component
├── WeatherWidget.dash.js      # its settings: name, options, events, connections
├── WeatherWidget.stories.js   # a Storybook story
└── index.js
contexts/                      # an optional React context
index.js
README.md
```

Dash finds the `.dash.js` file by itself. Edit the files and the running app reloads. To see the widget, open a dashboard, choose to edit its layout and add the widget to a cell.

`src/SampleWidgets/` has working examples.

## The `.dash.js` file

```javascript
import { WeatherWidget } from "./WeatherWidget";

const widgetDefinition = {
    name: "WeatherWidget", // must match the component's name
    displayName: "Weather",
    component: WeatherWidget,
    type: "widget",
    canHaveChildren: false,
    workspace: "Weather-workspace",
    events: ["citySelected"], // events it sends
    eventHandlers: ["cityChanged"], // events it can receive
    userConfig: {
        // options the user can set; each arrives as a prop
        title: {
            type: "text",
            defaultValue: "Weather",
            displayName: "Title",
            instructions: "The widget's title",
            required: false,
        },
    },
};

export default widgetDefinition;
```

## Share a widget

```bash
npm run package-zip -- --widget Weather           # make an installable ZIP
npm run publish-to-registry -- --widget Weather   # publish to the Dash Registry
```

To install a ZIP or a folder, open **Settings › Widgets** in Dash and choose **Install**.

## Other commands

```bash
npm run css        # rebuild the Tailwind CSS once
npm run dev:css    # like dev, and rebuilds the CSS as you work
npm test           # unit tests
npm run prettify   # format the code
npm run ci         # the full check, as before a pull request (needs nvm)
```

See [SCRIPTS.md](./SCRIPTS.md) for the rest.

## Problems

| Problem                              | What to do                                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `npm run setup` says Node is too old | `nvm install`, then `nvm use`                                                                                       |
| The app opens without styles         | `npm run build:css`                                                                                                 |
| A new utility class does nothing     | `npm run css`, or work with `npm run dev:css`                                                                       |
| The widget isn't in the list         | Look in the console for `[Dash.js] Registered …` or `[Dash.js] Skipping …`, which says why. Restart `npm run dev`   |
| Changes don't show                   | Changes under `public/` need a restart. For `src/`, restart `npm run dev`                                           |
| Something else                       | Open the developer tools: Option+Cmd+I on Mac, Ctrl+Shift+I on Windows. `DASH_DEVTOOLS=true npm run dev` opens them |

More: [Developer Guide](./DEVELOPER_GUIDE.md) · [all docs](./INDEX.md)

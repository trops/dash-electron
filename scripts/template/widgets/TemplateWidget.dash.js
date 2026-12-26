import { TemplateWidget } from "./TemplateWidget";

/**
 * Widget & Workspace Configuration options
 *
 * For detailed provider configuration documentation, see:
 * https://github.com/trops/dash-core/blob/master/docs/WIDGET_PROVIDER_CONFIGURATION.md
 *
 * @example
 * {
 * "component": AnalyticsReportsWidget,
 *  "type":"widget",
 *  "workspace":"algolia-analytics",
 *  "author":"Your Name or Organization",
 * "canHaveChildren": false,
 *  "connections": [
 *      { id: "@oomol-lab/open-connector/algolia", required: true }
 *  ],
 *  "userConfig": {
 *      "report": { type: 'select', displayName: "Report Type", instructions: "Select the report from the list", options: [
            {
                value: '',
                displayName: 'User Select'
            },
        ], required: false },
        "indexName": { type: "text", defaultValue: "dev_find_accelerator", instructions: "Type the name of the index you wish to search", options: [], displayName: "Index Name", required: true },
    },
    "styles": {
        "backgroundColor": "bg-blue-900",
        "borderColor": "border-blue-900"
    },
    "events": ["fetchAnalyticsComplete"],
    "eventHandlers":['handleSearchChange','handleRefinementChange']
    },
 */
const widgetDefinition = {
    name: "TemplateWidget",
    displayName: "TemplateWidget",
    component: TemplateWidget,
    canHaveChildren: false,
    workspace: "TemplateWorkspace-workspace",
    author: "Your Name or Organization", // Used for filtering in widget dropdown
    type: "widget",
    events: [],
    eventHandlers: [],
    // The connections your widget uses (optional): the ID of each, as shown
    // on its card in Settings › Connections. Dash asks the user to set up
    // the ones they don't have. Read one with useConnection("<the ID>").
    // connections: [
    //     { id: "slack-mcp-server", required: true },
    //     // The same one twice, for two accounts:
    //     // { id: "slack-mcp-server", name: "Work" },
    //     // { id: "slack-mcp-server", name: "Personal" },
    //     // A server you run yourself:
    //     // { id: "own/home-assistant", required: true },
    // ],
    styles: {
        backgroundColor: "bg-blue-900",
        borderColor: "border-blue-900",
    },
    userConfig: {
        title: {
            type: "text",
            defaultValue: "Hi.",
            instructions: "Type in the title for your widget.",
            options: [],
            displayName: "Title",
            required: false,
        },
        subtitle: {
            type: "text",
            defaultValue: "I am a widget :-)",
            instructions: "Type in the sub title for your widget.",
            options: [],
            displayName: "SubTitle",
            required: false,
        },
    },
};

export default widgetDefinition;

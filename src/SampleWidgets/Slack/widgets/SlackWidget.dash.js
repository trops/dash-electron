import { SlackWidget } from "./SlackWidget";

const widgetDefinition = {
    packageName: "slack",
    scope: "trops",
    id: "trops.slack.SlackWidget",
    name: "SlackWidget",
    displayName: "SlackWidget",
    component: SlackWidget,
    canHaveChildren: false,
    workspace: "Slack-workspace",
    package: "Slack",
    author: "Dash Team",
    icon: "slack",
    description: "List channels and send messages via the Slack connection.",
    type: "widget",
    events: [],
    eventHandlers: [],
    connections: [{ id: "@oomol-lab/open-connector/slack", required: true }],
    styles: {
        backgroundColor: "bg-purple-900",
        borderColor: "border-purple-700",
    },
    notifications: [
        {
            key: "newMessage",
            displayName: "New Message",
            description: "New message in a monitored channel",
            defaultEnabled: true,
        },
        {
            key: "mention",
            displayName: "Mentioned",
            description: "You were @mentioned",
            defaultEnabled: true,
        },
        {
            key: "directMessage",
            displayName: "Direct Message",
            description: "New direct message received",
            defaultEnabled: true,
        },
    ],
    userConfig: {
        title: {
            type: "text",
            defaultValue: "Slack",
            displayName: "Title",
            required: false,
        },
    },
};
export default widgetDefinition;

import { GmailWidget } from "./GmailWidget";

const widgetDefinition = {
    packageName: "gmail",
    scope: "trops",
    id: "trops.gmail.GmailWidget",
    name: "GmailWidget",
    displayName: "GmailWidget",
    component: GmailWidget,
    canHaveChildren: false,
    workspace: "Gmail-workspace",
    package: "Gmail",
    author: "Dash Team",
    icon: "envelope",
    description: "Search and read emails via the Gmail connection.",
    type: "widget",
    events: [],
    eventHandlers: [],
    connections: [
        { id: "@gongrzhe/server-gmail-autoauth-mcp", required: true },
    ],
    styles: {
        backgroundColor: "bg-red-900",
        borderColor: "border-red-700",
    },
    notifications: [
        {
            key: "newEmail",
            displayName: "New Email",
            description: "New email received",
            defaultEnabled: true,
        },
        {
            key: "importantEmail",
            displayName: "Important Email",
            description: "Email marked as important",
            defaultEnabled: true,
        },
    ],
    userConfig: {
        title: {
            type: "text",
            defaultValue: "Gmail",
            displayName: "Title",
            required: false,
        },
        defaultQuery: {
            type: "text",
            defaultValue: "is:unread",
            displayName: "Default Search Query",
            required: false,
        },
    },
};
export default widgetDefinition;

import { SlackChannelMessages } from "./SlackChannelMessages";

const widgetDefinition = {
    packageName: "slack",
    scope: "trops",
    id: "trops.slack.SlackChannelMessages",
    name: "SlackChannelMessages",
    displayName: "Slack Channel Messages",
    component: SlackChannelMessages,
    canHaveChildren: false,
    workspace: "Slack-workspace",
    package: "Slack",
    author: "Dash Team",
    icon: "slack",
    description:
        "Displays message history for a Slack channel. Auto-refreshes on channel selection.",
    type: "widget",
    events: ["messageSelected"],
    eventHandlers: ["channelSelected"],
    connections: [{ id: "@oomol-lab/open-connector/slack", required: true }],
    styles: {
        backgroundColor: "bg-purple-900",
        borderColor: "border-purple-700",
    },
    userConfig: {
        title: {
            type: "text",
            defaultValue: "Channel Messages",
            displayName: "Title",
            instructions:
                "Header shown above the message list. Defaults to 'Channel Messages'. The displayed channel name updates automatically when SlackListChannels publishes a channelSelected event.",
            required: false,
        },
    },
};
export default widgetDefinition;

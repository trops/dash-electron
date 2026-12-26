import { GitHubRepoList } from "./GitHubRepoList";

const widgetDefinition = {
    packageName: "git-hub",
    scope: "trops",
    id: "trops.git-hub.GitHubRepoList",
    name: "GitHubRepoList",
    displayName: "GitHub Repo List",
    component: GitHubRepoList,
    canHaveChildren: false,
    workspace: "GitHub-workspace",
    package: "GitHub",
    author: "Dash Team",
    icon: "github",
    description:
        "Search and browse GitHub repositories. Publishes repoSelected events.",
    type: "widget",
    events: ["repoSelected"],
    eventHandlers: [],
    connections: [{ id: "@oomol-lab/open-connector/github", required: true }],
    styles: {
        backgroundColor: "bg-gray-800",
        borderColor: "border-gray-600",
    },
    userConfig: {
        title: {
            type: "text",
            defaultValue: "GitHub Repos",
            displayName: "Title",
            required: false,
        },
    },
};
export default widgetDefinition;

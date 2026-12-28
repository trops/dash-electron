/**
 * The screens there are pictures of: every one the "nothing removed" check
 * opens (../inventory/screens.js), plus a few that need something on them
 * first.
 */
const F = require("../flows/_flows");
const { SCREENS, dashSettings } = require("../inventory/screens");

// Code Factory with the installed Jira package's Open tickets on it.
async function withJiraWidget(page) {
    await F.seedCodeFactoryWidgets(page);
    const ws = JSON.parse(
        JSON.stringify(await F.workspace(page, F.FX.cf)).replace(
            /fixture\.jira\.OpenTickets/g,
            "trops.jira.OpenTickets"
        )
    );
    await F.api(page, "workspace.saveWorkspaceForApplication", F.APP_ID, ws);
    await F.reload(page);
}

module.exports = {
    SCREENS: [
        ...SCREENS,
        {
            // A widget that says nothing about the tools it uses.
            name: "dashsettings/Permissions/widget",
            go: async (page) => {
                await withJiraWidget(page);
                await dashSettings(page, "Permissions", "Code Factory");
            },
        },
    ],
};

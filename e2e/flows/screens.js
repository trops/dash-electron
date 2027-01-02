/**
 * The action-flow screens (one e2e/flows/<screen>.spec.js each) and how CI
 * splits them into shards (.github/workflows/e2e-flows.yml).
 *
 * A shard runs its screens, or a part of one screen (`part: "1/2"`, by
 * Playwright's --shard). Add a new spec's screen to SCREENS and to a shard;
 * ci-plan.js fails when one is missing.
 */
const SCREENS = [
    "workflow",
    "dashboard",
    "layout",
    "botsettings",
    "settings",
    "widgets",
    "dashsettings",
    "addbot",
    "commandbar",
    "rail",
    "jobs",
    "teamsetup",
    "create",
    "aimodels",
    // DASH-350: the workflow checks library.
    "checks",
    "multiteam",
    // DASH-340: Settings › Bots & teams.
    "bots-and-teams",
    // DASH-344: Settings › Skills.
    "skills",
    // A step that opens in the Workflow, and where messages go.
    "stepflow",
    // Profiles that are separate setups (off unless DASH_PROFILE_FOLDERS=1).
    "profiles",
    // DASH-374: what Dash opens on, the first screen and the home screen.
    "start",
];

const SHARDS = [
    { name: "workflow-1", screens: ["workflow"], part: "1/2" },
    { name: "workflow-2", screens: ["workflow"], part: "2/2" },
    { name: "dashboard", screens: ["dashboard"] },
    { name: "layout", screens: ["layout"] },
    { name: "botsettings", screens: ["botsettings"] },
    {
        name: "settings",
        screens: [
            "settings",
            "dashsettings",
            "addbot",
            "bots-and-teams",
            "profiles",
        ],
    },
    { name: "widgets", screens: ["widgets"] },
    { name: "create", screens: ["create"] },
    { name: "aimodels", screens: ["aimodels"] },
    { name: "checks", screens: ["checks"] },
    { name: "multiteam", screens: ["multiteam"] },
    { name: "skills", screens: ["skills", "stepflow"] },
    {
        name: "bar-rail-jobs-team",
        screens: ["commandbar", "rail", "jobs", "teamsetup", "start"],
    },
];

module.exports = { SCREENS, SHARDS };

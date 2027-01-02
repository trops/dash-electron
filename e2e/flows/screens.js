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
];

const SHARDS = [
    { name: "workflow-1", screens: ["workflow"], part: "1/2" },
    { name: "workflow-2", screens: ["workflow"], part: "2/2" },
    { name: "dashboard", screens: ["dashboard"] },
    { name: "layout", screens: ["layout"] },
    { name: "botsettings", screens: ["botsettings"] },
    { name: "settings", screens: ["settings"] },
    {
        name: "dashsettings-bots",
        screens: ["dashsettings", "addbot", "bots-and-teams"],
    },
    { name: "widgets", screens: ["widgets"] },
    { name: "create", screens: ["create"] },
    { name: "aimodels", screens: ["aimodels"] },
    { name: "checks", screens: ["checks"] },
    { name: "multiteam", screens: ["multiteam"] },
    { name: "skills", screens: ["skills", "stepflow"] },
    {
        name: "bar-rail-jobs-team",
        screens: ["commandbar", "rail", "jobs", "teamsetup"],
    },
];

// The story check's parts, about 8 minutes each: DASH-350 and DASH-337 take
// 4 to 6 minutes on their own. The last part runs every ticket the others don't name, so a new one is never left out.
const LONG = [
    ["DASH-350", "DASH-338", "DASH-333"],
    ["DASH-337", "DASH-334", "DASH-335", "DASH-342"],
];
const STORY_SHARDS = [
    ...LONG.map((t, i) => ({
        name: String(i + 1),
        only: t.join(","),
        skip: "",
    })),
    { name: "rest", only: "", skip: LONG.flat().join(",") },
];

module.exports = { SCREENS, SHARDS, STORY_SHARDS };

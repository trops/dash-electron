/**
 * Every DASH-326 screen map story (dash-react, "Screens/Screen map") and the
 * app state it's compared with, on the seed fixture.
 *
 *   { story, screen, go, note, dataRegions, ticket }
 *
 * - `story`: the story's export name in ScreenMap.stories.js.
 * - `screen`: the build ticket that redesigns it (DASH-329..345); its
 *   stories turn blocking when that ticket starts (BLOCKING in
 *   stories.spec.js).
 * - `fullFrame` (optional): a window centred on the whole screen; with
 *   the shell left out (stories.screen-only.json) the app still keeps its
 *   full width, so the window sits where the board draws it.
 * - `go(page)`: opens the closest app state from a freshly reloaded window.
 *   It only opens things: never Run, Test, Start, Send, Save or a lead
 *   suggestion (a story that shows one maps to the screen it's on, and
 *   `note` says so). `opt(...)` steps may fail on today's app (the control
 *   isn't built yet); the report lists them.
 * - A story whose screen the app doesn't have yet uses the closest entry
 *   point: the differences are the work, which is the correct result.
 *
 * A/B stories ("Call 1 A", "Call 1 B", …) are John's open calls: both are
 * compared, and the build ticket follows the one he picks.
 */
const F = require("../flows/_flows");
const {
    saveProviderNow,
    deleteProviderNow,
} = require("../helpers/seed-fixture");
const S = require("../inventory/screens");

const INBOX = "Inbox summary";
// The widget window (DASH-332 board): 720 × 600, centred, 48px down; a
// little room around it.
const WIDGET_WINDOW = [344, 44, 752, 620];
const CF = "Code Factory";
const screen = (name) => {
    const s = S.SCREENS.find((x) => x.name === name);
    if (!s) throw new Error(`no inventory screen "${name}"`);
    return s.go;
};
// A step that may not exist on today's app: tried, and recorded if it
// fails (opts is the per-state list the report prints).
const opt = (what, fn) => async (page, skipped) => {
    try {
        await fn(page);
    } catch (e) {
        skipped.push(`${what}: ${String(e.message).split("\n")[0]}`);
    }
};
const seq =
    (...steps) =>
    async (page, skipped) => {
        for (const s of steps) await s(page, skipped);
    };
const clickText = (text) => (page) =>
    S.click(page.getByText(text, { exact: true }));
const clickButton = (name) => (page) =>
    S.click(page.getByRole("button", { name }));

// Words that come from real data or a model run: compared for presence only.
// The AI models boards (DASH-343): an Anthropic API key saved (the boards'
// "Key saved · sk-ant-…3f2a"; a made-up test value, never a real key),
// and for SettingsAiModelsApiKey the main LLM on it. Put back after.
const AI_KEY = "Anthropic (AI Assistant)";
const aiKeySaved = {
    prep: async (page) => {
        await saveProviderNow(page, {
            name: AI_KEY,
            type: "anthropic",
            providerClass: "credential",
            credentials: { apiKey: "sk-ant-e2e-not-a-real-key-3f2a" },
        });
        await F.reload(page);
    },
    undo: async (page) => {
        await deleteProviderNow(page, AI_KEY);
    },
};
const aiOnApiKey = {
    prep: async (page, ctx) => {
        await aiKeySaved.prep(page, ctx);
        await F.api(page, "bots.setSettings", { ai: { backend: "api" } });
    },
    undo: async (page, ctx) => {
        await F.api(page, "bots.setSettings", {
            ai: { backend: "subscription" },
        });
        await aiKeySaved.undo(page, ctx);
    },
};

const DATA = {
    jobs: {
        name: "jobs",
        mock: [/^#\d+/, /^Job #\d+/],
        app: [/^#\d+/, /^Job #\d+/],
    },
    ai: {
        name: "AI: lead and bot writing",
        mock: [/^Planner suggests/, /^Suggested/],
        app: [/^Planner suggests/, /^Suggested/],
    },
};

// Settings › Providers & tools as the boards draw it (DASH-342): every
// set-up account Connected. The main process answers "is it running?"
// with connected for every MCP server, and the Claude account lists the
// fixture's two connectors (Gmail, Atlassian) connected, with the boards'
// tools. Each ticket's stories get their own app, so nothing is put back.
const ro = (names) => names.map((name) => ({ name, readOnly: true }));
const rw = (names) => names.map((name) => ({ name, readOnly: false }));
const del = (names) =>
    names.map((name) => ({ name, readOnly: false, destructive: true }));
const CONNECTORS = {
    state: "ready",
    checkedAt: Date.now(),
    givenUp: [],
    connectors: [
        {
            server: "claude.ai Atlassian",
            name: "Atlassian",
            status: "connected",
            error: null,
            tools: [
                ...ro(["search", "getJiraIssue", "getConfluencePage"]),
                ...rw([
                    "createJiraIssue",
                    "editJiraIssue",
                    "transitionJiraIssue",
                    "addCommentToJiraIssue",
                ]),
            ],
        },
        {
            server: "claude.ai Gmail",
            name: "Gmail",
            status: "connected",
            error: null,
            tools: [
                ...ro([
                    "search_threads",
                    "get_thread",
                    "get_message",
                    "list_labels",
                    "list_drafts",
                ]),
                ...rw(["create_draft", "label_thread", "unlabel_thread"]),
                ...del(["trash_thread"]),
            ],
        },
    ],
};
const providersConnected = {
    prep: async (page, { electronApp }) => {
        await electronApp.evaluate(({ ipcMain }, connectors) => {
            const answer = {
                "mcp-server-status": () => ({ status: "connected", tools: [] }),
                "bots-list-claude-connectors": () => connectors,
            };
            for (const [channel, fn] of Object.entries(answer)) {
                ipcMain.removeHandler(channel);
                ipcMain.handle(channel, async () => fn());
            }
        }, CONNECTORS);
    },
};
// The GitHub board's Used by (mark 39): Code Factory's Planner, Coder and
// Reviewer and a bot on Probe use trops (the default), as Docs helper does
// off every dashboard. Put back after.
let probeBot = null;
let tropsWas = null;
const tropsUsedBy = {
    prep: async (page) => {
        tropsWas = {};
        for (const id of [F.FX.planner, F.FX.coder, F.FX.reviewer]) {
            const b = await F.api(page, "bots.get", id);
            tropsWas[id] = { mcpServers: (b && b.mcpServers) || [] };
            await F.api(page, "bots.save", { id, mcpServers: ["trops"] });
        }
        const t = await F.api(page, "bots.get", F.FX.tester);
        // eslint-disable-next-line no-unused-vars
        const { id, ...rest } = t || {};
        const saved = await F.api(page, "bots.save", {
            ...rest,
            name: "Probe helper",
            workspaceId: F.FX.probe,
            mcpServers: ["trops"],
        });
        probeBot = (saved && (saved.id || (saved.bot && saved.bot.id))) || null;
    },
    undo: async (page) => {
        if (probeBot)
            await F.api(page, "bots.delete", probeBot).catch(() => {});
        probeBot = null;
        for (const [id, was] of Object.entries(tropsWas || {}))
            await F.api(page, "bots.save", { id, ...was });
        tropsWas = null;
    },
};

const STATES = [
    // ---- 1. Dashboard
    { story: "Dashboard", ticket: "DASH-329", go: screen("dashboard") },
    {
        story: "LeadOpen",
        ticket: "DASH-330",
        go: screen("rail/lead"),
        dataRegions: [DATA.ai],
    },
    {
        story: "NewDashboardLeadRunning",
        ticket: "DASH-330",
        go: (p) => S.railTab(p, "Running", INBOX),
    },
    {
        story: "WidgetSettingsCall3A",
        ticket: "DASH-332",
        go: (p) => S.widgetSettings(p, INBOX, "Unread email summary"),
        // The board draws the window over a dimmed dashboard (DASH-329's
        // screen): only the window, 720 × 600 from 48px down, is compared.
        scope: { mock: WIDGET_WINDOW, app: WIDGET_WINDOW },
        note: "Call 3 decided A (John 2026-12-16). Inbox summary's Unread email summary widget, ⋯ › Settings; Shows reads its showResult listener (the fixture's botId moved to it on launch). Only the window is compared.",
    },
    {
        // Call 3 B wasn't chosen: reported only, never blocking (its own
        // ticket key), on A's state.
        story: "WidgetSettingsCall3B",
        ticket: "DASH-332-call3B",
        go: (p) => S.widgetSettings(p, INBOX, "Unread email summary"),
        scope: { mock: WIDGET_WINDOW, app: WIDGET_WINDOW },
        note: "Call 3 B, not chosen (John picked A): same app state as 3 A, report only.",
    },
    {
        story: "NewDashboard",
        ticket: "DASH-329",
        go: (p) => F.home(p, INBOX),
    },
    // ---- 2. Layout editor
    { story: "LayoutEditor", ticket: "DASH-331", go: screen("layout/edit") },
    // ---- 3. Dashboard settings
    {
        story: "DashboardSettingsGeneral",
        ticket: "DASH-333",
        go: async (p) => {
            // The story's Code Factory has Pinned sidebar on.
            const ws = await F.workspace(p, F.FX.cf);
            await F.api(p, "workspace.saveWorkspaceForApplication", F.APP_ID, {
                ...ws,
                sidebarEnabled: true,
            });
            await F.reload(p);
            await S.dashSettings(p, null, CF);
        },
        note: "The ⚙ opens on General (DASH-333); before it, the app's first page.",
    },
    {
        story: "DashboardSettingsTeamCall1A",
        ticket: "DASH-334",
        go: (p) => S.dashSettings(p, "Bots", CF),
        note: "Open call 1 (A).",
    },
    {
        story: "DashboardSettingsTeamCall1B",
        ticket: "DASH-334",
        go: (p) => S.dashSettings(p, "Bots", CF),
        note: "Open call 1 (B).",
    },
    {
        story: "TeamAddToTeam",
        ticket: "DASH-334",
        go: seq(
            (p) => S.dashSettings(p, "Bots", CF),
            opt("+ Add bot", clickButton(/Add bot/))
        ),
    },
    {
        story: "DashboardSettingsConnections",
        ticket: "DASH-335",
        go: (p) => S.dashSettings(p, "Providers", CF),
        note: "The app's Providers page is what Connections replaces.",
    },
    {
        story: "ConnectionsLlmConnector",
        ticket: "DASH-335",
        go: (p) => S.dashSettings(p, "Providers", INBOX),
    },
    {
        story: "ConnectionsLlmOnApiKey",
        ticket: "DASH-335",
        go: (p) => S.dashSettings(p, "Providers", INBOX),
        note: "The story's AI models are on an API key; the fixture's aren't, so the app shows its default.",
    },
    {
        story: "DashboardSettingsWiring",
        ticket: "DASH-333",
        go: async (p) => {
            await F.seedCodeFactoryWidgets(p, { trigger: true });
            await S.dashSettings(p, "Listeners", CF);
        },
        note: "Code Factory gets the story's three widgets first (F.seedCodeFactoryWidgets). Wiring (DASH-333; dashSettings clicks Wiring on a dash-core that has it, else Listeners).",
    },
    // ---- 4. Workflow
    { story: "Workflow", ticket: "DASH-336", go: screen("workflow") },
    {
        story: "WorkflowCall1B",
        ticket: "DASH-336",
        go: screen("workflow"),
        note: "Open call 1 (B).",
    },
    {
        story: "WorkflowBotStep",
        ticket: "DASH-336",
        go: (p) => S.botPage(p, null),
    },
    { story: "BotWindow", ticket: "DASH-338", go: (p) => S.botPage(p, null) },
    {
        story: "TestCall5",
        ticket: "DASH-337",
        go: screen("workflow"),
        note: "Open call 5. Test is never pressed (it runs bots): the workflow screen is compared.",
    },
    // ---- The simple task: a new dashboard's first workflow
    {
        story: "EmptyWorkflow",
        ticket: "DASH-337",
        go: (p) => F.openWorkflow(p, INBOX),
    },
    {
        story: "NewBotStep",
        ticket: "DASH-337",
        go: seq(
            (p) => F.openWorkflow(p, INBOX),
            opt("Add a step at the end", clickButton("Add a step at the end")),
            opt("A bot does work", (p) =>
                S.click(p.getByRole("menuitem", { name: "A bot does work" }))
            )
        ),
    },
    {
        story: "NewBot",
        ticket: "DASH-337",
        go: screen("addbot/Name and SOUL.md"),
        note: "The story makes the bot from the new step; the app's New bot window (team bar + Add bot) is compared.",
    },
    {
        story: "SimpleTaskDone",
        ticket: "DASH-337",
        go: seq(
            (p) => F.openWorkflow(p, INBOX),
            opt("the workflow's end", (p) =>
                S.click(p.locator('[data-testid="workflow-end"]'))
            )
        ),
        note: "The fixture's Inbox summary has no steps yet, so its workflow is empty.",
    },
    // ---- 5. Jobs
    {
        story: "Jobs",
        ticket: "DASH-339",
        go: screen("jobs/sheet"),
        dataRegions: [DATA.jobs, DATA.ai],
        note: "Jobs is its own screen in the story (call 2); the app opens a job from the rail's History.",
    },
    // ---- App Settings
    {
        story: "BotsAndTeamsCall4A",
        ticket: "DASH-340",
        go: screen("settings/Bots & teams"),
        note: "Open call 4 (A).",
    },
    {
        story: "BotsAndTeamsAppBot",
        ticket: "DASH-340",
        go: seq(
            screen("settings/Bots & teams"),
            opt("Builder", clickText("Builder"))
        ),
    },
    {
        story: "LeadWindow",
        ticket: "DASH-340",
        go: seq(
            screen("settings/Bots & teams"),
            opt("Planner (Code Factory's lead)", clickText("Planner"))
        ),
    },
    {
        story: "BotsAndTeamsCall4B",
        ticket: "DASH-340",
        go: screen("settings/Bots & teams"),
        note: "Open call 4 (B).",
    },
    {
        story: "SettingsProviders",
        ticket: "DASH-342",
        ...providersConnected,
        go: screen("settings/Providers & tools"),
    },
    {
        story: "SettingsProviderGithub",
        ticket: "DASH-342",
        prep: async (page, ctx) => {
            await providersConnected.prep(page, ctx);
            await tropsUsedBy.prep(page, ctx);
        },
        undo: tropsUsedBy.undo,
        go: seq(
            screen("settings/Providers & tools"),
            opt("trops", clickText("trops"))
        ),
    },
    {
        story: "SettingsProviderNeedsSetup",
        ticket: "DASH-342",
        ...providersConnected,
        go: seq(
            screen("settings/Providers & tools"),
            opt("Algolia", clickText("Algolia"))
        ),
    },
    {
        story: "SettingsProviderLlmConnector",
        ticket: "DASH-342",
        ...providersConnected,
        go: seq(
            screen("settings/Providers & tools"),
            opt("Gmail (Claude)", clickText("Gmail (Claude)"))
        ),
    },
    {
        story: "SettingsNewProvider",
        ticket: "DASH-342",
        ...providersConnected,
        go: seq(
            screen("settings/Providers & tools"),
            opt("+ New provider", clickButton("+ New provider"))
        ),
    },
    {
        story: "SettingsAiModels",
        ticket: "DASH-343",
        fullFrame: true,
        ...aiKeySaved,
        go: screen("settings/AI models"),
    },
    {
        story: "SettingsAiModelsApiKey",
        ticket: "DASH-343",
        fullFrame: true,
        ...aiOnApiKey,
        go: screen("settings/AI models"),
    },
    {
        story: "SettingsSkills",
        ticket: "DASH-344",
        go: screen("settings/Skills"),
    },
    {
        story: "SettingsSkillFromBot",
        ticket: "DASH-344",
        go: seq(
            screen("settings/Skills"),
            opt("From a bot", clickButton(/From a bot/))
        ),
    },
    {
        story: "SettingsWidgets",
        ticket: "DASH-345",
        go: screen("settings/Widgets"),
    },
    {
        story: "SettingsWidgetPage",
        ticket: "DASH-345",
        go: seq(
            screen("settings/Widgets"),
            opt("Open tickets", clickText("Open tickets"))
        ),
    },
    {
        story: "SettingsWidgetRegistry",
        ticket: "DASH-345",
        go: seq(
            screen("settings/Widgets"),
            opt("Browse registry", clickButton(/Browse registry/))
        ),
    },
    // ---- One bot on many teams
    {
        story: "BotUsedIn",
        ticket: "DASH-338",
        go: screen("botsettings/Used in"),
    },
    {
        story: "BotUnsavedChange",
        ticket: "DASH-338",
        go: (p) => S.botPage(p, null),
        note: "The unsaved change isn't made (nothing is typed or saved): the bot window is compared.",
    },
    {
        story: "FolderClashOption",
        ticket: "DASH-330",
        go: screen("rail/inbox"),
        dataRegions: [DATA.ai],
    },
];

module.exports = { STATES };

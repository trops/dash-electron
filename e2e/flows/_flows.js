/**
 * Shared harness for the action flows (e2e/flows/*.spec.js).
 *
 * Every test gets a fresh app on the seed fixture (launchApp hermetic +
 * seed-fixture.js), acts like a user, and asserts the saved result: read
 * back through the app's own window.mainApi, or the UI after a reload.
 * Nothing is shared between tests, so nothing needs putting back.
 *
 * No test reaches a real model: bots run on e2e/helpers/fake-claude-cli.js
 * (the fixture points Dash at it), and ANTHROPIC_BASE_URL points nowhere.
 * Each run's prompt is logged to `<userData>/fake-claude.log` (`app.fakeLog`), so a test can assert that
 * a button really started a run (`await app.runs()`).
 */
const fs = require("fs");
const path = require("path");
const base = require("@playwright/test");
const { launchApp, closeApp } = require("../helpers/electron-app");
const { seedFixture, seedNewUser, FX } = require("../helpers/seed-fixture");
const { openSettings, settingsButton } = require("../helpers/open-settings");

const APP_ID = "@trops/dash-electron";
const DEV_URL = process.env.DASH_DEV_URL || "http://localhost:3100";
const SHOTS = path.join(__dirname, "report");
const VIEW = { width: 1440, height: 900 };

const test = base.test.extend({
    // More env for the app, for a spec's own stand-ins (widgets.spec.js:
    // the mock registry). Override it in the spec with
    // `F.test.extend({ appEnv: async ({}, use) => use({ ... }) })`.
    appEnv: [{}, { option: true }],
    // A bot run by itself (not part of a job), for the Jobs list.
    ownRun: [false, { option: true }],
    // A new user: no dashboards, bots or jobs (start.spec.js).
    newUser: [false, { option: true }],
    app: async ({ appEnv, ownRun, newUser }, use, testInfo) => {
        // On a fresh seed fixture, or again on `userData` as it was left.
        const open = async (userData = null) => {
            const opened = await launchApp({
                ...(userData
                    ? { userData }
                    : {
                          hermetic: true,
                          seedUserData: (ud) =>
                              newUser
                                  ? seedNewUser(ud)
                                  : seedFixture(ud, { ownRun }),
                      }),
                env: {
                    DASH_DEV_URL: DEV_URL,
                    // Nothing listens here: an API-key run fails instead of
                    // reaching Anthropic.
                    ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
                    ...appEnv,
                },
            });
            await opened.electronApp
                .evaluate(({ BrowserWindow }, v) => {
                    const w = BrowserWindow.getAllWindows()[0];
                    if (w) w.setSize(v.width, v.height);
                }, VIEW)
                .catch(() => {});
            return opened;
        };
        const { electronApp, window, tempUserData } = await open();
        const page = window;
        // The fixture's fake CLI logs every run here.
        const fakeLog = path.join(tempUserData, "fake-claude.log");
        const app = {
            electronApp,
            page,
            ud: tempUserData,
            fakeLog,
            // Close Dash and open it again: `app.page` is the new window.
            restart: async () => {
                await closeApp(app.electronApp, { keepUserData: true });
                const again = await open(tempUserData);
                app.electronApp = again.electronApp;
                app.page = again.window;
            },
            runs: () =>
                fs.existsSync(fakeLog)
                    ? fs
                          .readFileSync(fakeLog, "utf8")
                          .split("\n")
                          .filter(Boolean)
                          .map((l) => JSON.parse(l))
                    : [],
        };
        try {
            await use(app);
        } finally {
            if (testInfo.status !== testInfo.expectedStatus) {
                fs.mkdirSync(SHOTS, { recursive: true });
                const file = path.join(
                    SHOTS,
                    `${path.basename(testInfo.file, ".spec.js")}-${
                        testInfo.title.split(" ")[0]
                    }.png`
                );
                await app.page.screenshot({ path: file }).catch(() => {});
                if (fs.existsSync(file))
                    testInfo.attachments.push({
                        name: "screenshot",
                        path: file,
                        contentType: "image/png",
                    });
            }
            await closeApp(app.electronApp, { tempUserData });
        }
    },
});
const { expect } = base;

// ---- the app's own API, read back from the page ---------------------------------
async function api(page, p, ...args) {
    return page.evaluate(
        async ({ p, args }) => {
            let o = window.mainApi;
            const parts = p.split(".");
            const fn = parts.pop();
            for (const x of parts) o = o && o[x];
            if (!o || typeof o[fn] !== "function")
                throw new Error(`mainApi.${p} doesn't exist`);
            return await o[fn](...args);
        },
        { p, args }
    );
}
const bot = (page, id) => api(page, "bots.get", id);
async function workspaces(page) {
    const r = await api(page, "workspace.listWorkspacesForApplication", APP_ID);
    return Array.isArray(r) ? r : (r && r.workspaces) || [];
}
async function workspace(page, id) {
    return (
        (await workspaces(page)).find((w) => String(w.id) === String(id)) ||
        null
    );
}
const teamSettings = (page, wsId) => api(page, "bots.getTeamSettings", wsId);
function allItems(ws) {
    const out = [...((ws && ws.layout) || [])];
    for (const p of (ws && ws.pages) || []) out.push(...(p.layout || []));
    return out;
}
function gridOf(ws, pageIdx = null) {
    const layout = pageIdx === null ? ws.layout : ws.pages[pageIdx].layout;
    const g = (layout || []).find(
        (i) => i.parent === 0 || i.component === "LayoutGridContainer"
    );
    return g ? g.grid : null;
}
// The bot ids a bot takes finished work from (its `completed` hand-ons).
function handsFrom(b) {
    return ((b && b.subscriptions) || [])
        .map(
            (s) =>
                (s.source && s.source.event === "completed"
                    ? s.source.instanceId
                    : null) ||
                (String(s.eventType).match(/\[([^\]]+)\]\.completed$/) || [])[1]
        )
        .filter(Boolean);
}
const checkSteps = (b) => (b && b.checks && b.checks.steps) || [];
const cronOf = (b) =>
    ((b.schedules || []).find((s) => s && s.cron) || {}).cron || null;

// Dashboard settings › Wiring: opens a bot or widget to its events (grouped
// by sender since dash-core #1176), and returns them.
async function wiringEvents(scope, sender) {
    // Whole name, any capitals: a seeded widget reads "Open Tickets".
    const toggle = (verb) =>
        scope.getByRole("button", {
            name: new RegExp(`^${verb} events from ${sender}$`, "i"),
        });
    const show = toggle("Show");
    // The picked event's sender is open already; bots load a moment later.
    const hide = toggle("Hide");
    await show.or(hide).first().waitFor();
    if (await show.count()) await show.click();
    await hide.waitFor();
    return scope.locator('[data-testid^="event-"]');
}

// Workflow complete › On success › + Add › Show the result in a widget, with
// the end row picked: the widget matching `re`. False when it isn't offered.
async function showResultIn(page, re) {
    const c = page.locator('[data-testid="workflow-end-pass"]');
    const shown = c.locator('select[aria-label="Widget"] option:checked');
    if ((await shown.allInnerTexts()).some((t) => re.test(t))) return true;
    await c.getByRole("button", { name: "Add to On success" }).click();
    await c.getByRole("button", { name: /^Show the result in a wid/ }).click();
    const sel = c.locator('select[aria-label="Widget"]').last();
    const label = (await sel.locator("option").allInnerTexts()).find((o) =>
        re.test(o)
    );
    if (!label) return false;
    await sel.selectOption({ label });
    return true;
}

// Polls until fn() is truthy (saves are async). Fails with `what`.
async function until(fn, what, timeout = 8000) {
    await expect
        .poll(
            async () => {
                try {
                    return !!(await fn());
                } catch (_e) {
                    return false;
                }
            },
            { message: what, timeout }
        )
        .toBe(true);
}

// ---- the installed dash-core --------------------------------------------------------
// Some actions changed in dash-core while the old version may still be
// installed (CI tests the lockfile's, or the one a dispatch names). A test
// of a changed action asks `core.has(feature)` and skips, saying why, on a
// dash-core without it. Each feature is read from the installed bundles.
const CORE_DIR = path.resolve(__dirname, "../../node_modules/@trops/dash-core");
const coreFile = (() => {
    const cache = {};
    return (rel) => {
        if (!(rel in cache)) {
            const f = path.join(CORE_DIR, rel);
            cache[rel] = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
        }
        return cache[rel];
    };
})();
const FEATURES = {
    // dash-core DASH-374 (John, 2027-01-01): Dash opens on a home screen, or
    // the first screen with no dashboards, never on the last dashboard; a
    // dashboard opened from there narrows the left nav; Settings is in the
    // account menu.
    "start-screen": () => coreFile("dist/index.js").includes('"home-screen"'),
    // dash-core DASH-360: the user's own model server, by its URL.
    "own-model": () => coreFile("dist/index.js").includes("ai-server-"),
    // dash-core DASH-369: provider profiles; a model's own thinking levels
    // and an answer length, in place of Brief, Normal and Thorough.
    "provider-profiles": () =>
        coreFile("dist/index.js").includes("New provider profile"),
    // A job waiting for your answer still waits after Dash is closed.
    "waiting-jobs-survive": () =>
        coreFile("dist/electron/index.js").includes('"held.json"'),
    // Settings › Dashboards › ⋯ › Duplicate brings the dashboard's bots, with
    // Duplicate without bots beside it.
    "duplicate-with-bots": () =>
        coreFile("dist/index.js").includes('"Duplicate without bots"'),
    // dash-core feat/swap-widget (layout-builder-hybrid US-013): a widget's
    // ⋮ menu and its panel have Swap for another widget.
    "swap-widget": () =>
        coreFile("dist/index.js").includes('"Swap for another widget"'),
    // dash-core #1130 (DASH-321): "By hand, or by asking the lead" off
    // means only the schedule starts the workflow.
    "schedule-only": () =>
        coreFile("dist/electron/index.js").includes(
            "This workflow only runs on its schedule"
        ),
    // dash-core #1131 (DASH-322): Team budget…, Export team and Publish
    // team… left the Workflow header's ⋯ for Dashboard settings › Bots.
    "team-actions-in-bots-tab": () =>
        !coreFile("dist/index.js").includes('ariaLabel: "More team actions"'),
    // dash-core #1132 (DASH-323): Dashboard settings › Bots rows open the
    // bot's window; "Open in Bots view" is "Open workflow".
    "bots-tab-rows-open": () =>
        coreFile("dist/index.js").includes('title: "Open workflow"'),
    // dash-core #1134 (DASH-324): the Spending cap is No cap or an amount
    // a day, week or month (was the $5 / $20 a month presets).
    "spending-cap-period": () =>
        coreFile("dist/index.js").includes('ariaLabel: "Cap period"'),
    // dash-core #1133 (fix list #10): no "+ Add bot" in the Workflow header.
    "no-workflow-add-bot": () =>
        !coreFile("dist/index.js").includes('title: "+ Add bot"'),
    // dash-core #1137 (DASH-345): Settings › Widgets is one app-wide list
    // with a worded Install menu (From a .zip file…, From a folder…).
    "widgets-one-list": () =>
        coreFile("dist/index.js").includes(
            "Install a widget from a file or a folder"
        ),
    // dash-core DASH-329/336: the team bar has Workflow and Jobs only; the
    // run controls are on the Workflow header; a bot step shows its Step
    // panel (Edit bot opens its window).
    "workflow-path": () =>
        coreFile("dist/index.js").includes('"workflow-run-status"'),
    // dash-core #1165: a viewed dashboard's empty cell is blank but for a +
    // that opens the layout editor (no "+ Add something here" picker).
    "empty-cell-plus": () =>
        coreFile("dist/index.js").includes("Add to this empty cell"),
    // dash-core #1165: "Add to <dashboard>" adds widgets only (no Bots
    // tab), with Clear in its search field.
    "gallery-widgets-only": () =>
        coreFile("dist/index.js").includes("dash-own-clear"),
    // dash-core DASH-337 (lead-workspace release 8): every "make something"
    // door opens the Create window, not the Planner rail.
    "create-window": () =>
        coreFile("dist/index.js").includes('"create-window"'),
    // dash-core DASH-334 (#1140): Settings closes with an X (no "← Back to
    // <dashboard>"), and a job opened in the rail goes to Settings › Jobs
    // (the rail's job sheet is gone).
    "settings-close-x": () =>
        coreFile("dist/index.js").includes('"Close Settings"'),
    // dash-core DASH-334 (screen map marks 16, 30, 52–56): Dashboard
    // settings › Bots is Team (TeamPage: Bots tiles with + Add to team,
    // Shared values, Team skills, Budget with Each bot this period).
    "team-page": () => coreFile("dist/index.js").includes('"team-page"'),
    // dash-core DASH-337 (screen map marks 81–85, the owner's call
    // 2026-12-15): no Test. The Workflow header's Setup · Ready / Setup · N
    // to fix opens the Setup panel (each step's bot and what it needs,
    // checked on its own, each failing row's fix opens the app's own
    // place); no Team setup sheet, Setup N/5, Try it for real, Item to run,
    // Run a test job or Check again. Resume replaces Go live ("Fix setup
    // first"); How it runs has Stop and ask me before.
    "setup-panel": () =>
        coreFile("dist/index.js").includes('"workflow-setup-panel"'),
    // dash-core DASH-349 (mark 86): Dry run next to Setup opens the Dry
    // run window (pick steps, what the first works on, Start dry run).
    "dry-run": () => coreFile("dist/index.js").includes('"workflow-dry-run"'),
    // dash-core DASH-337 (marks 31, 66): a new bot step's panel: Find a
    // bot: yours or the registry, + Make a new bot, On this team with Use
    // here (was the "Which bot" picker and "make a new one").
    // dash-core bot-teams TEAM-018 AC28: a step opens with its whole flow;
    // Step N of M with ‹ ›; the line ends with Workflow complete.
    "step-flow": () =>
        coreFile("dist/index.js").includes('"workflow-step-flow"'),
    // dash-core app-navigation AC22a, bot-teams AC31a: answering a message.
    "answer-by-reply": () => coreFile("dist/index.js").includes('"dash-only"'),
    // dash-core bot-teams TEAM-018 AC35-AC37: a helper's job is a step.
    "helper-steps": () => coreFile("dist/index.js").includes("helper-job-"),
    // dash-core bot-teams TEAM-018 AC38-AC40: making a No AI bot.
    "no-ai-bot": () => coreFile("dist/index.js").includes("no-ai-steps"),
    "new-step-panel": () =>
        coreFile("dist/index.js").includes('"workflow-new-step"'),
    // dash-core DASH-337 D8c (John 2026-12-16): Turn off lead on the lead's
    // tile in Dashboard settings › Team.
    "team-lead-tile": () =>
        coreFile("dist/index.js").includes('"team-lead-tile"'),
    // dash-core DASH-333 (screen map marks 13–15): Dashboard settings opens
    // on General (Name, Folder, Theme, Scrollable, Pinned sidebar);
    // Providers is shown as Connections and Listeners as Wiring (page keys
    // and test ids stay providers / listeners).
    // dash-core DASH-335 (screen map marks 33–37): Dashboard settings ›
    // Connections: This dashboard uses, the team's bots with their own
    // picks (kept on the dashboard), LLM connectors for bots, and
    // + Connect a <service> account's setup on the page.
    "connections-page": () =>
        coreFile("dist/index.js").includes('"connect-account"'),
    "general-page": () =>
        coreFile("dist/index.js").includes('"Dashboard settings › Wiring"'),
    // dash-core DASH-343 (screen map mark 43): the Settings window as the
    // boards draw it (1240 × 844, Search at the top of the menu, groups
    // Capabilities / What you build with Spending and Activity log under
    // Bots & teams) and AI models (Bot models' always-on picker, the API
    // key dialog naming the bots on an LLM connector).
    "ai-models-board": () =>
        coreFile("dist/index.js").includes('"bots-spending"'),
    // dash-core DASH-332 (screen map Widget Settings, call 3 A): the widget
    // window is a centred window, and a Bot results widget's Settings has
    // Shows (its showResult listener, the link Wiring lists).
    "widget-shows": () =>
        coreFile("dist/index.js").includes('ariaLabel: "Shows"'),
    // dash-core DASH-350 (screen map marks 90–98): the workflow checks
    // library. Settings › What you build › Workflow checks; Create's sixth
    // kind, Check, with its ways; a Workflow check step starts on Pick a
    // check, with + New check in its header.
    "checks-library": () => coreFile("dist/index.js").includes('"checks-page"'),
    // dash-core DASH-339 (screen map story Jobs, call 2 A): the dashboard's
    // own Jobs screen (← <dashboard>, Workflow; Search jobs, Show, the list;
    // the picked job, each step opening to its bot's log, with Stop job /
    // Run again from here at its foot). The lead's Running and History
    // open a job there.
    "jobs-screen": () => coreFile("dist/index.js").includes('"job-foot"'),
    // The Jobs screen's bar has what the waiting step needs (Approve plan,
    // an answer, Allow once…); the plan is in its own step (John,
    // 2026-12-27; lead-workspace PRD AC10a, AC10b).
    "jobs-bar": () =>
        coreFile("dist/index.js").includes('"job-foot-needs-you"'),
    // The Jobs screen is one list with the bots' own runs, and a job reads
    // step by step with View its work (John, 2026-12-28; live-job-view PRD
    // LJV-003 AC7, AC8).
    "jobs-sequence": () =>
        coreFile("dist/index.js").includes("function sequenceOf("),
    // A bot at work turns a spinner and stays folded (John, 2026-12-29;
    // live-job-view PRD LJV-003 AC10).
    "job-working-folded": () =>
        coreFile("dist/index.js").includes('"row-working"'),
    // A stop for your OK says its name, what you approve and what each
    // button does (John, 2026-12-29; lead-workspace PRD AC10f).
    "approval-asks": () =>
        coreFile("dist/index.js").includes('"approval-asks"'),
    // Ask the lead on a job opens its panel about that job; it replaces
    // Message the team (John, 2026-12-27; lead-workspace PRD AC10d).
    "ask-about-job": () =>
        coreFile("dist/index.js").includes('"lead-about-job"'),
    // dash-core DASH-347 (#1151): a bot can be on more than one team
    // (bot.teams, workspaceId its first), a member, not a copy; a team's
    // Run now runs it for that team.
    "multi-team": () =>
        coreFile("dist/electron/index.js").includes(
            "leads one team, so it can't join another"
        ),
    // dash-core DASH-342 (screen map marks 38–41): Settings › Providers &
    // tools to the boards: a provider's page has Sign-in, Tools it may use
    // (Change…), Used by (Open, the default switch) and How it connects
    // (Edit…); + New provider picks MCP, Credential, WebSocket or LLM
    // connector; no "Choose where to use…" dialog.
    "providers-screen": () =>
        coreFile("dist/index.js").includes('"provider-used-by-row"'),
    // dash-core DASH-338 (screen map Bot Window, Bot Used In, Bot Unsaved
    // Change; marks 24, 25, W2): When it runs leaves a workflow step's bot
    // window (kept for a bot in no workflow, conflict C3); Used in lists
    // every team the bot is on with what it adds and Open; the title and
    // footer say when a bot is on two or more teams.
    "bot-window-teams": () =>
        coreFile("dist/index.js").includes('"bot-page-many-teams"'),
    // John 2026-12-27: Pause / Turn on for this one bot is back in its
    // window's title bar.
    "bot-window-pause": () =>
        coreFile("dist/index.js").includes('canPause ? "On" : null'),
    // dash-core DASH-338, C3 (John, 2026-12-17): no When it runs for any bot
    // but a lead (held for its team tasks); a bot runs as a workflow step,
    // a check's verdict, or when asked. No "Runs on its own …" wording.
    "no-own-starts": () =>
        coreFile("dist/index.js").includes('"bot-page-many-teams"') &&
        !coreFile("dist/index.js").includes("Runs on its own schedule"),
    // dash-core DASH-330 (screen map LeadOpen, mark L): the lead's icon in
    // a thin right sidebar opens the lead's panel (the bottom-right
    // launcher is gone); the panel is titled with the lead's name, its
    // tabs are "<lead> views", jobs are rows (the label on the row's
    // button) and History's filter is a segmented control.
    "lead-dock": () => coreFile("dist/index.js").includes('"lead-dock"'),
    // John 2026-12-23 (lead-workspace.md Release 7c): every team's lead in
    // that sidebar, the shown dashboard's first, each with its avatar.
    // A lead's job is built in: its window has no pages for doing work
    // (dash-core #1193).
    "lead-built-in": () =>
        coreFile("dist/index.js").includes('"lead-what-it-does"'),
    // Add an app's Official label and switch (John 2026-12-28).
    "official-filter": () =>
        coreFile("dist/index.js").includes("Who makes it and how it connects"),
    // Edit layout: a row's controls sit in the cells' own grid, which scrolls
    // (John 2026-12-28, layout-builder-hybrid US-012 AC4, AC5).
    "row-controls-in-grid": () =>
        coreFile("dist/index.js").includes(
            "grid py-4 pr-4 gap-5 overflow-x-hidden overflow-y-auto"
        ),
    // A question only the lead answered is a conversation, never shown as a
    // job (John, 2026-12-31; dash-core DASH-370).
    "lead-questions": () =>
        coreFile("dist/electron/index.js").includes("jobRequest"),
    "all-leads": () => coreFile("dist/index.js").includes('"lead-dock-lead"'),
    // Settings › MCP Server is its own page, no longer part of Account & app
    // (John, 2027-01-01; dash-core DASH-372).
    "mcp-page": () =>
        !/"mcp-server":\s*"account"/.test(coreFile("dist/index.js")),
    // Account & app and Profiles first in Settings' menu, MCP Server under
    // Capabilities (John, 2027-01-01).
    "settings-you-first": () => /key:\s*"you"/.test(coreFile("dist/index.js")),
    // Account & app, signed out: why to sign in (John, 2027-01-01).
    "why-sign-in": () => coreFile("dist/index.js").includes('"why-sign-in"'),
    // Its tools are one grid of checkboxes; what one team allows is in that
    // team's settings (John, 2027-01-01; dash-core DASH-373).
    "mcp-tools-grid": () =>
        coreFile("dist/index.js").includes('"mcp-teams-section"'),
    // Its Other computers section (John, 2026-12-31; dash-core DASH-371).
    "other-computers": () =>
        coreFile("dist/index.js").includes('"other-computers"'),
    // dash-core DASH-330 (John 2026-12-18): the Inbox's board cards (W3
    // Same folder, Plan, Question) and the replies a lead offers.
    // dash-core DASH-330 (John 2026-12-18): one approval card for a "You
    // approve" stop, in the lead chat (under the lead's note), the Inbox and
    // the Jobs screen.
    "approval-card": () =>
        coreFile("dist/index.js").includes('"approval-steps"'),
    "inbox-cards": () =>
        coreFile("dist/index.js").includes('"inbox-board-card"'),
    // dash-core DASH-331 (screen map Layout Editor, marks 19–22): the title
    // row is the edit bar ("Editing layout" badge, Cancel, Save; no + Row /
    // + Column); the gutters' size menus are in words ("Row N size",
    // "Column N size"); a card's merge pick is a checkbox; the side panel is
    // Add · Theme (no Dashboard tab) with the Add tab's Show and four
    // filters and each group's Show N more.
    "layout-editor-board": () =>
        coreFile("dist/index.js").includes('"Editing layout"'),
    // dash-core DASH-340 (screen map 17, 24, 26–28, call 4 A, C5): Settings
    // › Bots & teams lists every bot once with a picked bot's summary,
    // Pause all bots at its top (not in the lead's panel), and the Dash
    // team's Team page.
    "bots-directory": () =>
        coreFile("dist/index.js").includes('"dash-team-team-page"'),
    // dash-core DASH-341 (screen map 27–29): every dashboard has its lead
    // (made with it; can't be deleted), a lead passes build requests to
    // the Dash Lead, and you talk only to leads (no conversation with a
    // bot on no dashboard; Talk to a bot has no Bot setting).
    "leads-only": () =>
        coreFile("dist/electron/index.js").includes(
            "pass it to the Dash Lead with team_ask_dash_team"
        ),
    // dash-core DASH-353: a bot uses one provider of each type.
    "one-provider-per-type": () =>
        /a bot uses one (connection|provider) of each type/.test(
            coreFile("dist/electron/index.js")
        ),
    // A connection says which connector it is, and a widget's picker goes
    // by the connector and tools it was built with.
    "connector-identity": () =>
        coreFile("dist/index.js").includes('"provider-from"'),
    // A connection only the user has is published with what uses it.
    "own-connections": () =>
        coreFile("dist/index.js").includes('"own-connections"'),
    // DASH-351: apps connected by their API are on without a switch.
    "api-apps": () =>
        !coreFile("dist/electron/index.js").includes(
            "DASH_EXPERIMENTAL_CONNECTORS"
        ),
    // A widget missing a required connection sets it up in its own place.
    "widget-connections": () =>
        coreFile("dist/index.js").includes('"widget-connections"'),
    // DASH-351: Settings › Connections in place of Providers & tools.
    "connect-window": () =>
        coreFile("dist/index.js").includes("connections-page"),
};
const core = {
    get version() {
        try {
            return JSON.parse(coreFile("package.json")).version;
        } catch (_e) {
            return "(not installed)";
        }
    },
    has(feature) {
        if (!FEATURES[feature]) throw new Error(`unknown feature ${feature}`);
        return FEATURES[feature]();
    },
    // Skips the running test unless the installed dash-core has `feature`.
    need(feature, what) {
        base.test.skip(
            !core.has(feature),
            `installed dash-core ${core.version} doesn't have it yet: ${what}`
        );
    },
    // Skips the running test once the installed dash-core has `feature`
    // (a check of the old behaviour).
    before(feature, what) {
        base.test.skip(
            core.has(feature),
            `installed dash-core ${core.version} has replaced it: ${what}`
        );
    },
};

// ---- UI steps ----------------------------------------------------------------------
// The lead's panel (DASH-330: opened from the lead's icon in the right
// sidebar; before it, the bottom-right launcher).
const railTabs = (page) =>
    page.locator(
        '[data-testid="planner-rail"] [role="radiogroup"][aria-label$=" views"] button.dr-segment'
    );
async function openLead(page, tab) {
    const rail = page.locator('[data-testid="planner-rail"]');
    if (!(await rail.isVisible().catch(() => false)))
        await page
            .locator(
                core.has("lead-dock")
                    ? '[data-testid="lead-dock"] button'
                    : '[data-testid="planner-launcher"] button'
            )
            .first()
            .click();
    await base.expect(rail).toBeVisible();
    if (tab) await railTabs(page).filter({ hasText: tab }).click();
}
// A job's row in the panel's Running or History, by its number ("#10").
function railJob(page, n) {
    const label = `[aria-label*="${n}"]`;
    return core.has("lead-dock")
        ? page
              .locator('[data-testid="planner-job"]')
              .filter({ has: page.locator(label) })
        : page.locator(`[data-testid="planner-job"]${label}`);
}
// Opens a job from its row (the row's own button, not its Retry / Stop).
async function openRailJob(page, n) {
    const row = railJob(page, n).first();
    if (core.has("lead-dock"))
        await row.locator(`[aria-label*="${n}"]`).first().click();
    else await row.click();
}
async function closeRail(page) {
    const c = page.locator(
        '[aria-label="Close the Planner"], [data-testid="planner-rail-head"] button[aria-label^="Close "]'
    );
    if (
        await c
            .first()
            .isVisible()
            .catch(() => false)
    )
        await c.first().click();
}
// The left nav with its names. A dashboard opened from the home screen
// narrows it (DASH-374); the flows use its rows, so they open it again, and
// it stays open from one dashboard to the next.
async function wideNav(page) {
    const expand = page.getByRole("button", { name: "Expand sidebar" });
    if (await expand.isVisible().catch(() => false)) await expand.click();
}
const startPage = (page) => page.locator('[data-testid="start-page"]');
// The dashboard opened last, from the home screen's first card.
async function reopenLast(page) {
    await page.locator('[data-testid="home-card"]').first().click();
    await expect(startPage(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    await wideNav(page);
}
// A dashboard, opened from the sidebar, rail closed.
async function home(page, name = "Code Factory") {
    await closeRail(page);
    await wideNav(page);
    // Its sidebar row's name ends with its count of what needs you
    // ("Code Factory 1", dash-core DASH-292) while something does.
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const row = page
        .getByRole("button", { name: new RegExp(`^${esc}( \\d+)?$`) })
        .first();
    // In a folder that's closed (none opens by itself on the home screen).
    if (!(await row.isVisible().catch(() => false))) {
        const closed = page
            .locator('[data-testid^="nav-folder-"]')
            .filter({ has: page.getByRole("img", { name: "closed" }) });
        for (let n = await closed.count(); n > 0; n--)
            await closed.first().getByRole("button").first().click();
    }
    await row.click();
    await page.waitForTimeout(800);
    await wideNav(page);
    await page.keyboard.press("Escape");
}
// "Saved" means it's still there after leaving and coming back: reload. Dash
// then shows its home screen (DASH-374): a dashboard that was shown is opened
// again from there.
async function reload(page) {
    const onDashboard =
        core.has("start-screen") && !(await startPage(page).count());
    await page.reload();
    await page.waitForSelector("#root > *", { timeout: 30000 });
    await page.waitForTimeout(1500);
    if (onDashboard) await reopenLast(page);
}
async function openWorkflow(page, name = "Code Factory") {
    await home(page, name);
    // Workflow and Jobs are in the strip, or (the calmer dashboard) in the
    // title row.
    const bar = page.locator(
        ':is([data-testid="team-strip"],[data-testid="team-actions"])'
    );
    if (core.has("workflow-path"))
        await bar
            .getByRole("button", { name: "Workflow", exact: true })
            .first()
            .click();
    else {
        const strip = page.locator('[data-testid="team-name"]');
        if (
            await strip
                .first()
                .isVisible({ timeout: 2500 })
                .catch(() => false)
        )
            await strip.first().click();
        else await page.locator('[data-testid="header-team"]').first().click();
    }
    await expect(
        page.locator('[data-testid="workflow-view"]'),
        "the Workflow screen"
    ).toBeVisible();
    await page.waitForTimeout(500);
}

// A bot step's window: on the new dash-core a click shows its Step panel,
// and Edit bot opens the window.
async function openStepBot(page, stepLocator) {
    await stepLocator.click();
    if (core.has("workflow-path"))
        await page
            .getByRole("button", { name: "Edit bot", exact: true })
            .click();
    await expect(page.locator('[data-testid="bot-page"]')).toBeVisible();
}
// A bot's checks and stops are in its step panel (screen map mark 99), not
// on the line: pick the bot, then the check.
const botCheckRows = (page) => page.getByTestId("workflow-bot-check");
const botCheckRow = (page, name) =>
    botCheckRows(page).filter({ hasText: name }).first();
async function openBotCheck(page, bot, name) {
    await page
        .locator('[data-testid="workflow-step"]')
        .filter({ hasText: new RegExp(`^\\s*\\d+\\s*${bot}(\\s|⏸|\\d|$)`) })
        .first()
        .click();
    await botCheckRow(page, name).getByText(name, { exact: true }).click();
}
// A block on the line (the start, a step, the end) picked, or not: a click
// on the picked one picks nothing (How it runs). DASH-337: the Workflow
// opens with its start picked (What starts a job), as the boards draw it.
async function pickRow(loc) {
    const on = async () =>
        (await loc.getAttribute("data-selected")) === "true" ||
        (await loc.getAttribute("aria-current")) === "true";
    if (!(await on())) await loc.click();
}
async function nothingPicked(page) {
    const picked = page.locator(
        '[data-testid="workflow-view"] [data-selected="true"]:not([data-testid="workflow-step-block"]), [data-testid="workflow-view"] button[data-testid][aria-current="true"]'
    );
    if (await picked.count()) await picked.first().click();
}
// A new bot step's "make a new one" (DASH-337: "+ Make a new bot").
async function makeNewBot(page) {
    await page
        .getByRole("button", {
            name: core.has("new-step-panel")
                ? "+ Make a new bot"
                : "make a new one",
            exact: true,
        })
        .click();
}
// The Workflow header's run controls.
const wfHeader = (page) =>
    page.locator('[data-testid="workflow-view"] > div').first();

/**
 * Add bot's Name and SOUL.md. The window moves the cursor to Name when it
 * opens, and that can land again after typing has started (slower loads,
 * e.g. the larger fixture), putting SOUL.md's text in Name. So fill both,
 * check both, and retype until they hold.
 */
async function fillNameAndSoul(modal, name, soul) {
    const nameBox = modal.getByRole("textbox", { name: "Name", exact: true });
    const soulBox = modal.getByRole("textbox", { name: "SOUL.md" });
    await expect(async () => {
        await nameBox.fill(name);
        await soulBox.fill(soul);
        await expect(nameBox).toHaveValue(name, { timeout: 1000 });
        await expect(soulBox).toHaveValue(soul, { timeout: 1000 });
    }).toPass({ timeout: 20000 });
}

// The stories' Code Factory holds Open tickets, Pull requests and Runs this
// week, with Pull requests wired to Open tickets' ticketSelected; the seed
// fixture's Code Factory is one empty cell (other flows rely on that). So
// the states that show its wiring put those widgets on it first, through
// the app's own save. Each item carries its events and handlers inline, so
// the widgets don't need building. Their keys aren't the installed
// packages' (the app re-reads those and drops the seeded names).
async function seedCodeFactoryWidgets(page, { trigger = false } = {}) {
    const ws = await workspace(page, FX.cf);
    const grid = ws.layout.find((i) => i.parent === 0);
    const base = grid;
    const items = [
        ["fixture.jira.OpenTickets", "Open tickets", ["ticketSelected"], []],
        [
            "fixture.github.PullRequests",
            "Pull requests",
            ["prSelected"],
            ["showTicket"],
        ],
        ["dash.bots.RunsThisWeek", "Runs this week", [], ["showTicket"]],
    ].map(([component, title, events, eventHandlers], i) => ({
        ...base,
        id: i + 2,
        order: i + 2,
        component,
        componentName: component,
        hasChildren: 0,
        canHaveChildren: false,
        parent: grid.id,
        type: "widget",
        uuid: `${ws.id}-${component}-${i + 2}`,
        grid: null,
        events,
        eventHandlers,
        listeners: {},
        // The name the app shows (userPrefs.title isn't kept on save).
        userConfig: { title },
        userPrefs: { title },
    }));
    items[1].listeners = {
        showTicket: [`${items[0].component}[${items[0].id}].ticketSelected`],
    };
    const g = { cols: 12, gap: "gap-2", rows: 2, rowModes: { 1: "shrink" } };
    items.forEach((it, i) => {
        for (let k = 0; k < 4; k++)
            g[`1.${i * 4 + 1 + k}`] =
                k === 0
                    ? {
                          component: it.id,
                          hide: false,
                          span: { row: 1, col: 4 },
                      }
                    : { component: null, hide: true };
    });
    g["2.1"] = { component: null, hide: false, span: { row: 1, col: 12 } };
    for (let c = 2; c <= 12; c++) g[`2.${c}`] = { component: null, hide: true };
    const layout = [{ ...grid, grid: g, hasChildren: 1 }, ...items];
    const next = {
        ...ws,
        layout,
        pages: (ws.pages || []).map((p, i) => (i === 0 ? { ...p, layout } : p)),
    };
    await api(page, "workspace.saveWorkspaceForApplication", APP_ID, next);
    // The story's workflow starts on Open tickets' ticketSelected: the
    // subscription its first bot (Triage) keeps, as Wiring's tick saves it.
    if (trigger) {
        const ref = items[0].component;
        const triage = await bot(page, FX.triage);
        await api(page, "bots.save", {
            id: FX.triage,
            subscriptions: [
                ...((triage && triage.subscriptions) || []),
                {
                    eventType: `${ref}[${items[0].id}].ticketSelected`,
                    source: {
                        kind: "widget",
                        ref,
                        instanceId: String(items[0].id),
                        event: "ticketSelected",
                        workspaceId: String(ws.id),
                    },
                    label: `${ws.name} › Open tickets › ticketSelected`,
                },
            ],
        });
    }
    await reload(page);
}

// DASH-347: Coder on Probe too (the boards' "On 2 teams: Code Factory,
// Probe"), through the app's save (the renderer's add is
// bots.save({ id, teams })). Probe gets Code Factory's Work folder, so the
// two teams share a folder (DASH-338's Used in warning, W2) and Coder's
// {workRoot} is filled on both. Returns what to put back with
// coderOffProbe.
async function coderOnProbe(page) {
    const coder = await bot(page, FX.coder);
    const cf = await api(page, "bots.getTeamValues", FX.cf);
    const probe = await api(page, "bots.getTeamValues", FX.probe);
    const was = {
        teams: (coder && coder.teams) || [FX.cf],
        probeDeclared: ((probe && probe.declared) || []).map((d) => d.name),
        probeValues: (probe && probe.values) || {},
    };
    const folder = (cf && cf.values && cf.values.workRoot) || null;
    const decl = ((cf && cf.declared) || []).find((d) => d.name === "workRoot");
    if (folder && decl)
        await api(page, "bots.setTeamValues", FX.probe, {
            declare: [decl],
            values: { workRoot: folder },
        });
    const r = await api(page, "bots.save", {
        id: FX.coder,
        teams: [FX.cf, FX.probe],
    });
    if (r && r.errors && r.errors.length)
        throw new Error(`Coder couldn't join Probe: ${r.errors.join("; ")}`);
    return was;
}
async function coderOffProbe(page, was) {
    if (!was) return;
    await api(page, "bots.save", { id: FX.coder, teams: was.teams });
    if (!was.probeDeclared.includes("workRoot"))
        await api(page, "bots.setTeamValues", FX.probe, {
            remove: ["workRoot"],
        });
}

// A plan waiting for your OK (DASH-339's dry run, DASH-330's Inbox Plan
// card): Code Factory's dry run skips Triage and stops at Planner's "You
// approve the plan". With `asks`, the fake CLI's Planner asks that question
// in its handoff instead (the Inbox's Question card). Returns the job.
async function planStop(page, ud, { asks = null, plan = null } = {}) {
    const text = asks ? "DASH-ASK-251" : "DASH-251";
    // The fake CLI's Planner answers by script: a question, or a plan.
    const said = asks
        ? { status: "ask", question: asks }
        : plan
        ? { status: "ok", ...plan }
        : null;
    if (said) {
        const fsx = require("fs");
        const file = require("path").join(ud, "fake-claude.script.json");
        let rules = [];
        try {
            rules = JSON.parse(fsx.readFileSync(file, "utf8"));
        } catch (_e) {
            rules = [];
        }
        rules.push({
            match: text,
            answer: `${
                asks ? "I need one thing first." : "The plan is ready."
            }\n\n\`\`\`json\n${JSON.stringify(said)}\n\`\`\``,
        });
        fsx.writeFileSync(file, JSON.stringify(rules));
    }
    await api(page, "bots.resumeBot", FX.planner);
    // A second stop while the first waits: the team's one job at a time off.
    const before = new Set(
        ((await api(page, "bots.listJobs", FX.cf)) || [])
            .filter((j) => j.status === "needs-you")
            .map((j) => j.id)
    );
    if (before.size) await api(page, "bots.setOneJobAtATime", FX.cf, false);
    const t = FX.triage;
    await api(page, "bots.dryRun", FX.cf, {
        skip: [t, `${t}:step_c1`],
        input: { kind: "text", text },
    });
    let job = null;
    await until(
        async () => {
            job =
                ((await api(page, "bots.listJobs", FX.cf)) || []).find(
                    (j) => j.status === "needs-you" && !before.has(j.id)
                ) || null;
            return !!job;
        },
        "a job waiting on you",
        30000
    );
    return job;
}

// Two teams, one folder (dash-core DASH-330, W3): Probe works in Code
// Factory's work folder, Probe's lead holds a job running there (the fake
// CLI waits while the hold file names it), and Code Factory's lead starts
// a job: it waits for the folder. Returns { jobId, probeJobId, undo }.
const FOLDER_HOLD = "keep-probe-in-the-folder";
async function folderClash(page, ud, { waiting = true } = {}) {
    const fsx = require("fs");
    const pth = require("path");
    fsx.writeFileSync(pth.join(ud, "fake-claude.hold"), FOLDER_HOLD);
    const cf = await api(page, "bots.getTeamValues", FX.cf);
    const probe = await api(page, "bots.getTeamValues", FX.probe);
    const hadRoot = ((probe && probe.declared) || []).some(
        (d) => d.name === "workRoot"
    );
    const decl = ((cf && cf.declared) || []).find((d) => d.name === "workRoot");
    await api(page, "bots.setTeamValues", FX.probe, {
        declare: [decl],
        values: { workRoot: cf.values.workRoot },
    });
    // One job at a time is about a team's own jobs: off for Code Factory, so
    // its job waits only for the folder (whatever else it has going).
    await api(page, "bots.setOneJobAtATime", FX.cf, false);
    for (const id of [FX.probeLead, FX.cfLead])
        await api(page, "bots.resumeBot", id);
    const fire = (botId, prompt) =>
        page.evaluate(
            ([b, p]) => {
                window.mainApi.bots.run(b, p).catch(() => {});
                return true;
            },
            [botId, prompt]
        );
    await fire(FX.probeLead, `${FOLDER_HOLD}: probe the branch`);
    let probeJobId = null;
    await until(
        async () => {
            const j = ((await api(page, "bots.listJobs", FX.probe)) || []).find(
                (x) => x.status === "running"
            );
            probeJobId = j ? j.id : null;
            return !!j;
        },
        "Probe's job working in the folder",
        30000
    );
    const jobId = waiting ? await folderWaitStart(page) : null;
    const undo = async () => {
        fsx.rmSync(pth.join(ud, "fake-claude.hold"), { force: true });
        await until(
            async () =>
                !((await api(page, "bots.listJobs", FX.probe)) || []).some(
                    (x) => x.status === "running"
                ),
            "Probe's job ended",
            30000
        ).catch(() => {});
        await api(page, "bots.setOneJobAtATime", FX.cf, true);
        if (!hadRoot)
            await api(page, "bots.setTeamValues", FX.probe, {
                remove: ["workRoot"],
            });
    };
    return {
        jobId,
        probeJobId,
        undo,
        release: () =>
            fsx.rmSync(pth.join(ud, "fake-claude.hold"), { force: true }),
    };
}

// Code Factory's lead starts a job while the folder is busy: it waits.
async function folderWaitStart(page) {
    await api(page, "bots.resumeBot", FX.cfLead);
    await page.evaluate((b) => {
        window.mainApi.bots.run(b, "Fix DASH-251").catch(() => {});
        return true;
    }, FX.cfLead);
    let jobId = null;
    await until(
        async () => {
            const j = ((await api(page, "bots.listJobs", FX.cf)) || []).find(
                (x) => x.queued && x.waitsFor && x.waitsFor.kind === "folder"
            );
            jobId = j ? j.id : null;
            return !!j;
        },
        "Code Factory's job waiting for the folder",
        30000
    );
    return jobId;
}

// The Create window (DASH-337): a door opened it.
const createWindow = (page) => page.locator('[data-testid="create-window"]');

// The + beside Dash › Dashboard (the nav's own New dashboard is gone, John
// 2026-12-25): Create on Making a dashboard.
async function newDashboard(page) {
    await page.getByRole("button", { name: "Make something" }).click();
    await createWindow(page)
        .locator('[data-testid="create-kinds"]')
        .getByRole("button", { name: /^(A )?dashboard/i })
        .click();
}

module.exports = {
    openSettings,
    settingsButton,
    wideNav,
    startPage,
    reopenLast,
    newDashboard,
    wiringEvents,
    showResultIn,
    test,
    seedCodeFactoryWidgets,
    createWindow,
    fillNameAndSoul,
    core,
    expect,
    FX,
    pickRow,
    nothingPicked,
    makeNewBot,
    APP_ID,
    api,
    bot,
    workspaces,
    workspace,
    teamSettings,
    allItems,
    gridOf,
    handsFrom,
    checkSteps,
    cronOf,
    until,
    closeRail,
    openLead,
    railTabs,
    railJob,
    openRailJob,
    home,
    reload,
    openWorkflow,
    openStepBot,
    botCheckRows,
    botCheckRow,
    openBotCheck,
    wfHeader,
    coderOnProbe,
    coderOffProbe,
    folderClash,
    folderWaitStart,
    planStop,
};

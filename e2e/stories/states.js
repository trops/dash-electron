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
const { boardJobs } = require("./boardJobs");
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

// DASH-339: the dashboard's Jobs screen, from the team bar's Jobs; `pick`
// clicks the job row with that text.
async function jobsScreen(page, pick = null, skipped = null) {
    // The sidebar row says what needs you on it ("Code Factory 1"), so it
    // isn't found by its exact name while a job waits on you.
    await page
        .getByRole("button", { name: /^Code Factory(\s+\d+)?$/ })
        .first()
        .click({ timeout: 10000 });
    await page.waitForTimeout(800);
    await page.keyboard.press("Escape");
    await S.click(
        page
            .locator('[data-testid="team-strip"]')
            .getByRole("button", { name: /^Jobs/ })
    );
    await page
        .locator('section[aria-label="Jobs list"]')
        .waitFor({ timeout: 10000 });
    if (pick)
        await S.click(
            page
                .locator(
                    '[role="list"][aria-label="Jobs"] [data-testid="job-row"]'
                )
                .filter({ hasText: pick })
        );
    // Nothing hovered or focused (a row's quiet actions show on hover and
    // focus).
    await page.mouse.move(1, 1);
    await page.evaluate(
        () => document.activeElement && document.activeElement.blur()
    );
    await page.waitForTimeout(1500);
    // DASH-339 diagnostic: anything wider than the window (a page-level
    // horizontal scrollbar), named in the report.
    if (skipped) {
        const wide = await page.evaluate(() => {
            const out = [];
            const name = (el) =>
                `${el.tagName.toLowerCase()}${
                    el.getAttribute("data-testid")
                        ? `[${el.getAttribute("data-testid")}]`
                        : ""
                }.${String(el.className).slice(0, 50)}`;
            for (const el of document.querySelectorAll("*")) {
                const cs = getComputedStyle(el);
                const scrolls =
                    el === document.scrollingElement ||
                    ["auto", "scroll"].includes(cs.overflowX);
                if (!scrolls || el.scrollWidth <= el.clientWidth + 1) continue;
                const box = el.getBoundingClientRect();
                // Its widest descendant past its right edge.
                let worst = null;
                for (const c of el.querySelectorAll("*")) {
                    const r = c.getBoundingClientRect();
                    if (
                        r.right > box.right + 1 &&
                        (!worst || r.width < worst.w)
                    )
                        worst = {
                            w: r.width,
                            n: `${name(c)} ${Math.round(r.left)}–${Math.round(
                                r.right
                            )} "${String(c.textContent).slice(0, 40)}"`,
                        };
                }
                out.push(
                    `${name(el)} scrollWidth ${el.scrollWidth} > ${
                        el.clientWidth
                    }${worst ? `; past it: ${worst.n}` : ""}`
                );
                if (out.length >= 4) break;
            }
            return out;
        });
        for (const w of wide) skipped.push(`scrolls sideways: ${w}`);
        // And what makes the page taller than the window.
        const tall = await page.evaluate(() => {
            const se = document.scrollingElement;
            if (se.scrollHeight <= se.clientHeight + 1) return [];
            const out = [];
            const name = (el) =>
                `${el.tagName.toLowerCase()}${
                    el.getAttribute("data-testid")
                        ? `[${el.getAttribute("data-testid")}]`
                        : ""
                }.${String(el.className).slice(0, 60)}`;
            // Only what isn't clipped by a box on the way up.
            const clipped = (el) => {
                for (
                    let e = el.parentElement;
                    e && e !== document.body;
                    e = e.parentElement
                ) {
                    const cs = getComputedStyle(e);
                    if (
                        cs.overflowY !== "visible" ||
                        cs.overflowX !== "visible"
                    )
                        return true;
                }
                return false;
            };
            for (const el of document.querySelectorAll("body *")) {
                const r = el.getBoundingClientRect();
                if (r.bottom <= innerHeight + 1 || r.height === 0) continue;
                if (clipped(el)) continue;
                const kids = [...el.children].some(
                    (c) => c.getBoundingClientRect().bottom > innerHeight + 1
                );
                if (!kids)
                    out.push(
                        `${name(el)} ${Math.round(r.top)}–${Math.round(
                            r.bottom
                        )} "${String(el.textContent).slice(
                            0,
                            40
                        )}"; parents: ${[
                            el.parentElement,
                            el.parentElement && el.parentElement.parentElement,
                        ]
                            .filter(Boolean)
                            .map(
                                (p) =>
                                    `${name(p)} h${Math.round(
                                        p.getBoundingClientRect().height
                                    )}`
                            )
                            .join(" < ")}`
                    );
                if (out.length >= 3) break;
            }
            const chain = [];
            for (
                let e = document.querySelector('[data-testid="job-detail"]');
                e && e !== document.body;
                e = e.parentElement
            )
                chain.push(
                    `${e.tagName.toLowerCase()}${
                        e.getAttribute("data-testid")
                            ? `[${e.getAttribute("data-testid")}]`
                            : ""
                    }.${String(e.className).slice(0, 40)} h${Math.round(
                        e.getBoundingClientRect().height
                    )} sh${e.scrollHeight} top${Math.round(
                        e.getBoundingClientRect().top
                    )} ${getComputedStyle(e).overflowY}`
                );
            return [
                `page ${se.scrollHeight} > ${se.clientHeight} (scrolled ${se.scrollTop}; body sh${document.body.scrollHeight})`,
                ...out,
                `job-detail's parents: ${chain.join(" < ")}`,
            ];
        });
        for (const t of tall) skipped.push(`taller than the window: ${t}`);
    }
}
// A job held running (the board's "Coder · step 5 of 9"): the team's
// self-test on an item whose text the fake CLI holds (FAKE_CLAUDE_HOLD);
// undo lets it end.
const HOLD = "keep-this-job-running";
const heldJob = {
    prep: async (page, { electronApp }) => {
        const ud = await electronApp.evaluate(({ app }) =>
            app.getPath("userData")
        );
        require("fs").writeFileSync(
            require("path").join(ud, "fake-claude.hold"),
            HOLD
        );
        // The fixture's first bot is paused ("while paused: drop"): on,
        // so the self-test runs it and the fake CLI holds it.
        await F.api(page, "bots.resumeBot", F.FX.triage);
        await F.api(page, "bots.setTestItem", F.FX.cf, {
            id: "DASH-13",
            title: HOLD,
            source: "fixture",
        });
        await F.api(page, "bots.testTeam", F.FX.cf);
        await F.until(
            async () =>
                ((await F.api(page, "bots.listJobs", F.FX.cf)) || []).some(
                    (j) => j.status === "running"
                ),
            "a running job",
            20000
        ).catch(() => {});
    },
    undo: async (page, { electronApp }) => {
        const ud = await electronApp.evaluate(({ app }) =>
            app.getPath("userData")
        );
        require("fs").rmSync(require("path").join(ud, "fake-claude.hold"), {
            force: true,
        });
        await F.api(page, "bots.pauseBot", F.FX.triage);
    },
};

// A real job waiting on you (DASH-337's Dry run, dash-core #1144): a dry
// run that skips Triage and stops at Planner's "You approve the plan".
const waitingJob = {
    prep: async (page) => {
        const t = F.FX.triage;
        await F.api(page, "bots.dryRun", F.FX.cf, {
            skip: [t, `${t}:step_c1`],
            input: { kind: "text", text: "DASH-251" },
        });
        await F.until(
            async () =>
                ((await F.api(page, "bots.listJobs", F.FX.cf)) || []).some(
                    (j) => j.status === "needs-you"
                ),
            "a job waiting on you",
            30000
        ).catch(() => {});
    },
};
// Jobs: a dry-run job waiting at Planner and a job held running.
const jobsData = {
    prep: async (page, ctx) => {
        await heldJob.prep(page, ctx);
        await waitingJob.prep(page, ctx);
    },
    undo: async (page, ctx) => {
        await heldJob.undo(page, ctx);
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
        ...jobsData,
        go: (p, skipped) => jobsScreen(p, null, skipped),
        dataRegions: [DATA.jobs, DATA.ai],
        note: "The dashboard's Jobs screen from the team bar's Jobs (call 2 A). jobsData: a dry-run job waiting at Planner's plan (Dry run, dash-core #1144) and a job held running (the board's #13).",
    },
    {
        story: "JobsCheckFailed",
        ticket: "DASH-339",
        ...boardJobs,
        go: (p, skipped) => jobsScreen(p, "#10 ", skipped),
        dataRegions: [DATA.jobs, DATA.ai],
        note: "Job #10 on the Jobs screen: Coder's step open on its own (failed), with the boards' steps (boardJobs) and the fixture's Lint passes checks job (seed-fixture FX10_GOAL).",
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
        go: screen("settings/Providers & tools"),
    },
    {
        story: "SettingsProviderGithub",
        ticket: "DASH-342",
        go: seq(
            screen("settings/Providers & tools"),
            opt("trops", clickText("trops"))
        ),
    },
    {
        story: "SettingsProviderNeedsSetup",
        ticket: "DASH-342",
        go: seq(
            screen("settings/Providers & tools"),
            opt("Algolia", clickText("Algolia"))
        ),
    },
    {
        story: "SettingsProviderLlmConnector",
        ticket: "DASH-342",
        go: seq(
            screen("settings/Providers & tools"),
            opt("Gmail (Claude)", clickText("Gmail (Claude)"))
        ),
    },
    {
        story: "SettingsNewProvider",
        ticket: "DASH-342",
        go: seq(
            screen("settings/Providers & tools"),
            opt("New provider", clickButton(/^(\+ )?(New|Add)/))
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

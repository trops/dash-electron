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
 * - `prep(page)` / `undo(page)` (optional): put the fixture's data in the
 *   story's state before `go` (through the app's API, never running a bot),
 *   and put it back after the picture.
 * - `fullFrame` (optional): a window centred on the whole screen; with
 *   the shell left out (stories.screen-only.json) the app still keeps its
 *   full width, so the window sits where the board draws it.
 * - `boardViewport` (optional): a board drawn in a dash-react Modal; its
 *   items move back the 20px Storybook's wider viewport adds.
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
    PROVIDERS,
} = require("../helpers/seed-fixture");
const S = require("../inventory/screens");

const INBOX = "Inbox summary";
// BotResults' prep keeps Coder's results to put back (DASH-338).
let coderPublishes = [];
// The widget window (DASH-332 board): 720 × 600, centred, 48px down; a
// little room around it.
const WIDGET_WINDOW = [344, 44, 752, 620];
const CF = "Code Factory";
// DASH-351: Settings › Connections, "Providers & tools" before it.
const PROVIDERS_PAGE = F.core.has("connect-window")
    ? "settings/Connections"
    : "settings/Providers & tools";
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
// A connection's card: its app, then its name (DASH-351); before that, a row
// with the name alone.
const openConnection = (name, card) =>
    F.core.has("connect-window") ? clickButton(card) : clickText(name);
const clickButton = (name) => (page) =>
    S.click(page.getByRole("button", { name }));
// Settings › Bots & teams (DASH-340): pick a bot in the directory's list,
// then scroll the page back to its top (the boards draw it unscrolled).
const pickDirectoryBot = (name) => async (page) => {
    await S.click(
        page
            .locator('[data-testid="bots-directory"]')
            .getByRole("button", { name, exact: true })
            .first()
    );
    await page.evaluate(() => {
        for (const el of document.querySelectorAll("*"))
            if (el.scrollTop) el.scrollTop = 0;
    });
};
// The boards' bots in Settings › Bots & teams (DASH-340): the leads named
// as the boards name them (through the app's API; put back after), and
// the fixture's bots the boards don't have (Inbox summary's team, the
// prep's Probe triage) left out of the picture.
let leadNamesWas = null;
const boardLeadNames = {
    prep: async (page) => {
        leadNamesWas = {};
        for (const [id, name] of [
            [F.FX.algoliaLead, "Algolia lead"],
            [F.FX.widgetsLead, "Dash widgets lead"],
            [F.FX.probeLead, "Probe lead"],
        ]) {
            const b = await F.bot(page, id);
            if (!b) continue;
            leadNamesWas[id] = b.name;
            await F.api(page, "bots.save", { id, name });
        }
    },
    undo: async (page) => {
        for (const [id, name] of Object.entries(leadNamesWas || {}))
            await F.api(page, "bots.save", { id, name });
        leadNamesWas = null;
    },
};
// The boards' Triage and Tester are on Code Factory and Probe too.
let probeTeamsWas = null;
const triageTesterOnProbe = {
    prep: async (page) => {
        probeTeamsWas = {};
        for (const id of [F.FX.triage, F.FX.tester]) {
            const b = await F.bot(page, id);
            if (!b) continue;
            probeTeamsWas[id] = b.teams || [F.FX.cf];
            await F.api(page, "bots.save", {
                id,
                teams: [F.FX.cf, F.FX.probe],
            });
        }
    },
    undo: async (page) => {
        for (const [id, teams] of Object.entries(probeTeamsWas || {}))
            await F.api(page, "bots.save", { id, teams });
        probeTeamsWas = null;
    },
};
const NOT_ON_BOARD = ["Inbox summary Lead", "Mail summarizer", "Probe triage"];
const leaveOutRows = async (page) => {
    await page.evaluate((names) => {
        for (const row of document.querySelectorAll(
            '[data-testid="bots-directory"] [role="listitem"]'
        )) {
            const b = row.querySelector("button");
            const label = b && b.getAttribute("aria-label");
            if (
                names.some(
                    (n) => label && label.toLowerCase() === n.toLowerCase()
                )
            )
                row.remove();
        }
    }, NOT_ON_BOARD);
};
// With nothing picked in the line: How it runs (the app opens with its
// start picked, as the boards do).
const nothingPicked = (page) => F.nothingPicked(page);
// prep/undo steps, run in order, undone in reverse.
const both = (...ps) => ({
    prep: async (page, ctx) => {
        for (const p of ps) await p.prep(page, ctx);
    },
    undo: async (page, ctx) => {
        for (const p of [...ps].reverse())
            if (p.undo) await p.undo(page, ctx).catch(() => {});
    },
});
// The boards' Code Factory has work going (its Jobs: "1 running", "1 needs
// you"): two dry runs through the app's API, once, before its first story.
// One stops at Planner's "You approve the plan" (needs you); one is held at
// Coder by the fake CLI (FAKE_CLAUDE_HOLD), so it stays running. Left as
// they are for the stories after (the app closes at the end).
// Once per app: each ticket's test launches its own Dash, so a later
// ticket (DASH-350 after DASH-337) needs its own two jobs.
const busy = new WeakSet();
const busyJobs = {
    prep: async (page, { electronApp }) => {
        if (busy.has(electronApp)) return;
        busy.add(electronApp);
        const ud = await electronApp.evaluate(({ app }) =>
            app.getPath("userData")
        );
        require("fs").writeFileSync(
            require("path").join(ud, "fake-claude.hold"),
            HOLD
        );
        const t = F.FX.triage;
        const toPlanner = [t, `${t}:step_c1`];
        // Reviewer, run by hand, passes "Review approved" and waits at "You
        // approve opening the PR": a job that needs you.
        await F.api(
            page,
            "bots.run",
            F.FX.reviewer,
            "Review DASH-12's change."
        );
        await F.until(
            async () =>
                ((await F.api(page, "bots.listJobs", F.FX.cf)) || []).some(
                    (j) => j.status === "needs-you"
                ),
            "a job waiting on you",
            60000
        ).catch(() => {});
        const p = F.FX.planner;
        await F.api(page, "bots.dryRun", F.FX.cf, {
            skip: [...toPlanner, p, `${p}:step_c1`],
            input: { kind: "text", text: `DASH-13 ${HOLD}` },
        });
        await page.waitForTimeout(1500);
        // The dry runs keep their answers for the window's next time: put
        // back the boards' (every step on, Ticket DASH-12). Its job stops at
        // once (Triage is paused).
        await F.api(page, "bots.dryRun", F.FX.cf, {
            skip: [],
            input: { kind: "ticket", text: "DASH-12" },
        });
        // In the CI log: where the two jobs stand.
        const jobs = (await F.api(page, "bots.listJobs", F.FX.cf)) || [];
        console.log(
            "[stories] busy jobs:",
            JSON.stringify(
                jobs
                    .filter(
                        (j) => !["done", "failed", "stopped"].includes(j.status)
                    )
                    .map((j) => [
                        j.number,
                        j.status,
                        j.queued || false,
                        (j.steps || []).map(
                            (st) =>
                                `${st.botName}:${st.status}:${st.summary || ""}`
                        ),
                    ])
            )
        );
    },
};
// DASH-347: Coder on Probe too, Probe sharing Code Factory's Work folder:
// the bot window's "On 2 teams: Code Factory, Probe", Used in's Probe row
// (Open), the shared-folder warning (W2) and "Saving changes … on 2
// teams" (DASH-338's stories use it as `prep`). Put back after.
let coderTeamsWas = null;
const coderOnProbe = {
    prep: async (page) => {
        coderTeamsWas = await F.coderOnProbe(page);
    },
    undo: async (page) => {
        await F.coderOffProbe(page, coderTeamsWas);
        coderTeamsWas = null;
    },
};
// BotUsedIn's Probe row as the board draws it (DASH-338): Probe's
// workflow is "Weekly triage" and Coder is its step 2, after a Probe bot.
// Made through the app's API on top of coderOnProbe; put back after.
let probeLine = null;
const probeWeeklyTriage = {
    prep: async (page) => {
        const before =
            (await F.api(page, "bots.getTeamSettings", F.FX.probe)) || {};
        const coder = await F.bot(page, F.FX.coder);
        const made = await F.api(page, "bots.save", {
            name: "Probe triage",
            instructions: "Sorts Probe's work.",
            workspaceId: F.FX.probe,
        });
        const ref = (made && made.ref) || "local/probe-triage";
        probeLine = {
            name: before.workflowName || "",
            subs: (coder && coder.subscriptions) || [],
            botId: made && made.id,
        };
        await F.api(page, "bots.setWorkflowName", F.FX.probe, "Weekly triage");
        await F.api(page, "bots.save", {
            id: F.FX.coder,
            subscriptions: [
                ...probeLine.subs,
                {
                    eventType: `bot:${ref}[${made.id}].completed`,
                    action: "handOn",
                },
            ],
        });
    },
    undo: async (page) => {
        if (!probeLine) return;
        await F.api(page, "bots.save", {
            id: F.FX.coder,
            subscriptions: probeLine.subs,
        });
        if (probeLine.botId)
            await F.api(page, "bots.delete", probeLine.botId).catch(() => {});
        await F.api(page, "bots.setWorkflowName", F.FX.probe, probeLine.name);
        probeLine = null;
    },
};
// BotUsedIn's "what a team adds" as the board draws it (DASH-338): Code
// Factory works in dash-core and dash-electron, Probe in dash-registry,
// both in ~/Code/dash (made under the app's hermetic home, as
// workFolder does). Runs after coderOnProbe (which declares Probe's work
// folder); put back after.
let usedInWas = null;
const REPOS_DECL = {
    name: "repos",
    label: "Repos",
    type: "table",
    columns: [{ name: "url", label: "URL", type: "url" }],
};
const repoRows = (names) =>
    names.map((r) => ({ key: r, url: `https://github.com/trops/${r}` }));
const usedInValues = {
    prep: async (page, { electronApp } = {}) => {
        // The folder itself, under the hermetic home (best effort: the
        // rows only show its name; a reload can race the evaluate).
        if (electronApp) {
            try {
                const home = await electronApp.evaluate(({ app }) =>
                    app.getPath("home")
                );
                require("fs").mkdirSync(
                    require("path").join(home, "Code", "dash"),
                    { recursive: true }
                );
            } catch (_e) {
                // the value is still set below
            }
        }
        usedInWas = {};
        for (const [ws, repos] of [
            [F.FX.cf, ["dash-core", "dash-electron"]],
            [F.FX.probe, ["dash-registry"]],
        ]) {
            const t = (await F.api(page, "bots.getTeamValues", ws)) || {};
            const declared = (t.declared || []).map((d) => d.name);
            usedInWas[ws] = {
                hadRepos: declared.includes("repos"),
                values: {
                    workRoot: (t.values && t.values.workRoot) || "",
                    ...(declared.includes("repos")
                        ? { repos: (t.values && t.values.repos) || [] }
                        : {}),
                },
            };
            await F.api(page, "bots.setTeamValues", ws, {
                declare: [REPOS_DECL],
                values: { repos: repoRows(repos), workRoot: "~/Code/dash" },
            });
        }
    },
    undo: async (page) => {
        for (const [ws, was] of Object.entries(usedInWas || {})) {
            await F.api(page, "bots.setTeamValues", ws, { values: was.values });
            if (!was.hadRepos)
                await F.api(page, "bots.setTeamValues", ws, {
                    remove: ["repos"],
                });
        }
        usedInWas = null;
    },
};
// The board's Coder reports Pull requests (BotResults, DASH-338): given
// for the picture, put back after.
const coderResults = {
    prep: async (page) => {
        const c = await F.bot(page, F.FX.coder);
        coderPublishes = (c && c.publishes) || [];
        await F.api(page, "bots.save", {
            id: F.FX.coder,
            publishes: [{ name: "pull_requests", label: "Pull requests" }],
        });
    },
    undo: async (page) => {
        await F.api(page, "bots.save", {
            id: F.FX.coder,
            publishes: coderPublishes,
        });
    },
};
// The boards' paused team (Paused, Resume): every Code Factory bot, its
// lead too, paused as the header's Pause does; put back after.
let pausedWas = null;
const pausedTeam = {
    prep: async (page) => {
        const state = (await F.api(page, "bots.getPauseState")) || {};
        pausedWas = new Set(state.bots || []);
        const team = ((await F.api(page, "bots.list")) || []).filter(
            (b) => String(b.workspaceId) === F.FX.cf
        );
        for (const b of team)
            if (!pausedWas.has(b.id)) await F.api(page, "bots.pauseBot", b.id);
    },
    undo: async (page) => {
        if (!pausedWas) return;
        const team = ((await F.api(page, "bots.list")) || []).filter(
            (b) => String(b.workspaceId) === F.FX.cf
        );
        for (const b of team)
            if (!pausedWas.has(b.id)) await F.api(page, "bots.resumeBot", b.id);
        pausedWas = null;
    },
};
// The simple task done (SimpleTaskDone): Mail summarizer is Inbox
// summary's step 1, weekdays at 08:00, its result in the Unread email
// summary widget (already on the dashboard, showing it).
// The boards' new dashboard: Inbox summary's workflow has no steps yet.
// The fixture's Mail summarizer (on Inbox summary, as DASH-332's flows
// need) goes onto no dashboard for the picture, then back.
let emptyWas = null;
const inboxEmpty = {
    prep: async (page) => {
        const b = await F.api(page, "bots.get", F.FX.mail);
        emptyWas = { workspaceId: b.workspaceId };
        await F.api(page, "bots.save", { id: F.FX.mail, workspaceId: null });
    },
    undo: async (page) => {
        if (!emptyWas) return;
        await F.api(page, "bots.save", { id: F.FX.mail, ...emptyWas });
        emptyWas = null;
    },
};
let mailWas = null;
const mailOnInbox = {
    prep: async (page) => {
        const b = await F.api(page, "bots.get", F.FX.mail);
        const state = (await F.api(page, "bots.getPauseState")) || {};
        mailWas = {
            bot: { workspaceId: b.workspaceId, schedules: b.schedules || [] },
            paused: (state.bots || []).includes(F.FX.mail),
        };
        await F.api(page, "bots.save", {
            id: F.FX.mail,
            workspaceId: F.FX.inbox,
            schedules: [
                { cron: "0 8 * * 1-5", prompt: "Sum up my unread mail." },
            ],
        });
        if (mailWas.paused) await F.api(page, "bots.resumeBot", F.FX.mail);
        // Its result in the Unread email summary widget, as When it ends ›
        // Show the result in wires it (the same listener).
        await F.reload(page);
        await F.openWorkflow(page, INBOX);
        await F.pickRow(page.locator('[data-testid="workflow-end"]'));
        const sel = page.locator('select[aria-label="Show the result in"]');
        const opt = (await sel.locator("option").allInnerTexts()).find((o) =>
            /Unread email summary/.test(o)
        );
        if (opt) await sel.selectOption({ label: opt });
        await page.waitForTimeout(800);
    },
    undo: async (page) => {
        if (!mailWas) return;
        await F.api(page, "bots.save", { id: F.FX.mail, ...mailWas.bot });
        if (mailWas.paused) await F.api(page, "bots.pauseBot", F.FX.mail);
        mailWas = null;
    },
};
// A just-downloaded team (the Setup boards' state A): Triage's ticket source
// is Jira · DASH, and Jira isn't connected. Put back after the picture.
let triageWas = null;
const brokenTriage = {
    prep: async (page) => {
        const b = await F.api(page, "bots.get", F.FX.triage);
        triageWas = {
            settings: b.settings || [],
            settingValues: b.settingValues || {},
            mcpServers: b.mcpServers || [],
        };
        await F.api(page, "bots.save", {
            id: F.FX.triage,
            // Just downloaded: no Jira provider of its own yet.
            mcpServers: [],
            settings: [
                ...(b.settings || []).filter((x) => x.name !== "tickets"),
                {
                    name: "tickets",
                    label: "Where tickets come from",
                    type: "tracker",
                },
            ],
            settingValues: {
                ...(b.settingValues || {}),
                tickets: { source: "jira", project: "DASH" },
            },
        });
    },
    undo: async (page) => {
        if (!triageWas) return;
        await F.api(page, "bots.save", { id: F.FX.triage, ...triageWas });
        triageWas = null;
    },
};
// The boards' Slack (Triage reads it): a provider made for the stories that
// need it (the global seed has none: the Settings boards draw none), its
// server stubbed by the story check. Removed after.
const SLACK = {
    name: "Slack",
    type: "slack",
    providerClass: "mcp",
    credentials: { xoxbToken: "fixture-not-a-token" },
    mcpConfig: {
        transport: "stdio",
        command: "npx",
        args: ["-y", "slack-mcp-server"],
        envMapping: { SLACK_MCP_XOXB_TOKEN: "xoxbToken" },
    },
    // Its tools (declared, so known without starting it): Triage may read
    // a channel's history, the boards' "Connected · read".
    allowedTools: ["conversations_history", "conversations_add_message"],
};
const SLACK_READ = "conversations_history";
const slack = {
    prep: async (page) => {
        await saveProviderNow(page, SLACK);
        const b = await F.api(page, "bots.get", F.FX.triage);
        const mine = (b.mcpServers || []).filter((n) => n !== "Slack");
        await F.api(page, "bots.save", {
            id: F.FX.triage,
            mcpServers: [...mine, "Slack"],
            allowedTools: [
                ...(b.allowedTools || []).filter((t) => t !== SLACK_READ),
                SLACK_READ,
            ],
        });
    },
    undo: async (page) => {
        const b = await F.api(page, "bots.get", F.FX.triage);
        await F.api(page, "bots.save", {
            id: F.FX.triage,
            mcpServers: (b.mcpServers || []).filter((n) => n !== "Slack"),
            allowedTools: (b.allowedTools || []).filter(
                (t) => t !== SLACK_READ
            ),
        });
        await deleteProviderNow(page, "Slack");
    },
};
// Just downloaded (the Setup boards' state A): the team names its services
// (Triage: Jira, Slack; the others: GitHub) and none is in this Dash yet
// (the seeded Jira providers removed, put back after), and no work folder
// is set. Setup's rows say Connect and Set in Team.
let downloadedWas = null;
const downloaded = {
    prep: async (page) => {
        downloadedWas = { bots: {}, values: null };
        const uses = {
            [F.FX.triage]: ["Jira", "Slack"],
            [F.FX.planner]: ["GitHub"],
            [F.FX.coder]: ["GitHub"],
            [F.FX.reviewer]: ["GitHub"],
        };
        // A bot is saved only with providers Dash has: make them for the
        // save, then remove them (and the seeded Jira ones), as a team
        // downloaded into a Dash without them is.
        const TEMP = [
            { ...SLACK, name: "Jira", type: "jira" },
            SLACK,
            { ...SLACK, name: "GitHub", type: "github" },
        ];
        for (const p of TEMP) await saveProviderNow(page, p);
        for (const [id, mcpServers] of Object.entries(uses)) {
            const b = await F.api(page, "bots.get", id);
            downloadedWas.bots[id] = b.mcpServers || [];
            await F.api(page, "bots.save", { id, mcpServers });
        }
        for (const p of TEMP) await deleteProviderNow(page, p.name);
        const tv = (await F.api(page, "bots.getTeamValues", F.FX.cf)) || {};
        const v = tv.values;
        downloadedWas.values = { workRoot: (v && v.workRoot) || "" };
        // Its Work folder has no default either (a package has none).
        const wr = (tv.declared || []).find((d) => d.name === "workRoot");
        downloadedWas.declared = wr || null;
        if (wr && wr.default !== undefined) {
            const { default: _d, ...rest } = wr;
            await F.api(page, "bots.setTeamValues", F.FX.cf, {
                declare: [rest],
            });
        }
        // Not set up on this computer: no Work folder yet (the boards'
        // "Empty").
        await F.api(page, "bots.setTeamValues", F.FX.cf, {
            values: { workRoot: "" },
        });
        for (const name of ["databake", "Atlassian (Claude)"])
            await deleteProviderNow(page, name);
    },
    undo: async (page) => {
        if (!downloadedWas) return;
        for (const [id, mcpServers] of Object.entries(downloadedWas.bots))
            await F.api(page, "bots.save", { id, mcpServers });
        await F.api(page, "bots.setTeamValues", F.FX.cf, {
            ...(downloadedWas.declared
                ? { declare: [downloadedWas.declared] }
                : {}),
            values: downloadedWas.values,
        });
        for (const name of ["databake", "Atlassian (Claude)"]) {
            const p = PROVIDERS.find((x) => x.name === name);
            if (p) await saveProviderNow(page, p);
        }
        downloadedWas = null;
    },
};
// The boards' ready team: Triage's ticket source is Jira · DASH, through
// its Jira provider (databake, seeded for the stories). Put back after.
const readyTriage = {
    prep: async (page) => {
        const b = await F.api(page, "bots.get", F.FX.triage);
        triageWas = {
            settings: b.settings || [],
            settingValues: b.settingValues || {},
            mcpServers: b.mcpServers || [],
        };
        await F.api(page, "bots.save", {
            id: F.FX.triage,
            mcpServers: ["databake"],
            settings: [
                ...(b.settings || []).filter((x) => x.name !== "tickets"),
                {
                    name: "tickets",
                    label: "Where tickets come from",
                    type: "tracker",
                },
            ],
            settingValues: {
                ...(b.settingValues || {}),
                tickets: { source: "jira", project: "DASH" },
            },
        });
    },
    undo: brokenTriage.undo,
};
// The boards' step bots (Setup's rows, mark 82): GitHub (trops, seeded for
// the stories; its server and API are stubbed by the story check), the
// team's Repos (dash-core, dash-electron, dash-react) and Base branch
// (master), read by their text. Put back after.
let githubWas = null;
const REPOS = ["dash-core", "dash-electron", "dash-react"];
const githubSteps = {
    prep: async (page) => {
        githubWas = {};
        const reads = {
            [F.FX.planner]: " Repos: {repos}.",
            [F.FX.coder]: " Repos: {repos}. Base: {baseBranch}.",
            [F.FX.reviewer]: " Repos: {repos}. Base: {baseBranch}.",
        };
        for (const [id, more] of Object.entries(reads)) {
            const b = await F.api(page, "bots.get", id);
            githubWas[id] = {
                mcpServers: b.mcpServers || [],
                instructions: b.instructions || "",
            };
            await F.api(page, "bots.save", {
                id,
                mcpServers: ["trops"],
                instructions: (b.instructions || "") + more,
            });
        }
        await F.api(page, "bots.setTeamValues", F.FX.cf, {
            declare: [
                {
                    name: "repos",
                    label: "Repos",
                    type: "table",
                    columns: [{ name: "url", label: "URL", type: "url" }],
                },
                { name: "baseBranch", label: "Base branch", type: "text" },
            ],
            values: {
                repos: REPOS.map((r) => ({
                    key: r,
                    url: `https://github.com/trops/${r}`,
                })),
                baseBranch: "master",
            },
        });
    },
    undo: async (page) => {
        for (const [id, was] of Object.entries(githubWas || {}))
            await F.api(page, "bots.save", { id, ...was });
        await F.api(page, "bots.setTeamValues", F.FX.cf, {
            remove: ["repos", "baseBranch"],
        });
        githubWas = null;
    },
};
// The boards' Work folder is ~/Code/dash: made under the app's (hermetic)
// home and set as the team's, then put back.
let folderWas = null;
const workFolder = {
    prep: async (page, { electronApp } = {}) => {
        if (!electronApp) return;
        const home = await electronApp.evaluate(({ app }) =>
            app.getPath("home")
        );
        const dir = require("path").join(home, "Code", "dash");
        require("fs").mkdirSync(dir, { recursive: true });
        const v = ((await F.api(page, "bots.getTeamValues", F.FX.cf)) || {})
            .values;
        folderWas = { workRoot: (v && v.workRoot) || "" };
        await F.api(page, "bots.setTeamValues", F.FX.cf, {
            values: { workRoot: dir },
        });
    },
    undo: async (page) => {
        if (!folderWas) return;
        await F.api(page, "bots.setTeamValues", F.FX.cf, { values: folderWas });
        folderWas = null;
    },
};
// The boards' end row: "show the result in the Open tickets widget". The
// Code Factory gets Dash's Bot results widget named Open tickets, showing
// Reviewer (the last bot): its result shows there. Its layout is put back
// after.
let layoutWas = null;
const resultWidget = {
    prep: async (page) => {
        layoutWas = await F.workspace(page, F.FX.cf);
        // Dash's own bot results widget, named Open tickets (as Inbox
        // summary's Unread email summary is): installed, so no "missing
        // widgets" banner, and it takes a bot's result.
        const ws = layoutWas;
        const grid = ws.layout.find((i) => i.parent === 0);
        const item = {
            ...grid,
            id: 2,
            order: 2,
            component: "dash.bots.BotResults",
            componentName: "dash.bots.BotResults",
            hasChildren: 0,
            canHaveChildren: false,
            parent: grid.id,
            type: "widget",
            uuid: `${ws.id}-dash.bots.BotResults-2`,
            grid: null,
            events: [],
            eventHandlers: [],
            listeners: {},
            userPrefs: { title: "Open tickets", botId: F.FX.reviewer },
        };
        const g = {
            cols: 1,
            gap: "gap-2",
            rows: 1,
            1.1: { component: 2, hide: false },
        };
        const layout = [{ ...grid, grid: g, hasChildren: 1 }, item];
        await F.api(page, "workspace.saveWorkspaceForApplication", F.APP_ID, {
            ...ws,
            layout,
            pages: (ws.pages || []).map((pg, i) =>
                i === 0 ? { ...pg, layout } : pg
            ),
        });
        await F.reload(page);
        await F.openWorkflow(page);
        await F.pickRow(page.locator('[data-testid="workflow-end"]'));
        const sel = page.locator('select[aria-label="Show the result in"]');
        const opt = (await sel.locator("option").allInnerTexts()).find((o) =>
            /Open tickets/.test(o)
        );
        if (opt) await sel.selectOption({ label: opt });
        await page.waitForTimeout(800);
    },
    undo: async (page) => {
        if (!layoutWas) return;
        await F.api(
            page,
            "workspace.saveWorkspaceForApplication",
            F.APP_ID,
            layoutWas
        );
        layoutWas = null;
        await F.reload(page);
    },
};
// The Workflow header's Setup, once it has checked on its own.
const openSetup = async (page) => {
    const b = page.locator('[data-testid="workflow-setup"]').first();
    await b
        .filter({ hasText: /^Setup · (Ready|\d+ to fix)$/ })
        .waitFor({ timeout: 30000 })
        .catch(() => {});
    await S.click(b);
    await page
        .locator('[data-testid="workflow-setup-panel"]')
        .waitFor({ timeout: 20000 });
};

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

// Connections' Code Factory as the board draws it (DASH-335): Pull requests
// and Open tickets on the dashboard; Planner, Coder and Plan Reviewer on
// trops (the default GitHub account), Reviewer on trops-reviewer, Triage on
// databake and its own API key (Model source). Through the app's API; put
// back after.
let connWas = null;
const CONN_BOTS = () => [
    [F.FX.planner, { mcpServers: ["trops"] }],
    [F.FX.coder, { mcpServers: ["trops"] }],
    [F.FX.reviewer, { mcpServers: ["trops-reviewer"] }],
    [F.FX.planreviewer, { mcpServers: ["trops"] }],
    [F.FX.triage, { mcpServers: ["databake"], provider: "anthropic" }],
];
const connectionsCf = {
    prep: async (page) => {
        connWas = [];
        for (const [id, patch] of CONN_BOTS()) {
            const b = (await F.bot(page, id)) || {};
            connWas.push([
                id,
                {
                    mcpServers: b.mcpServers || [],
                    toolSelections: b.toolSelections || {},
                    ...("provider" in patch
                        ? { provider: b.provider || null }
                        : {}),
                },
            ]);
            await F.api(page, "bots.save", { id, ...patch });
        }
        await F.seedCodeFactoryWidgets(page);
        // The installed widgets (@trops/jira, @trops/github), so their
        // providers are known: the seeded ones are stand-ins by name.
        const ws = await F.workspace(page, F.FX.cf);
        const real = (c) =>
            String(c || "").replace(/^fixture\.(jira|github)\./, "trops.$1.");
        const fix = (layout) =>
            (layout || []).map((i) =>
                i && i.component
                    ? {
                          ...i,
                          component: real(i.component),
                          componentName: real(i.componentName),
                      }
                    : i
            );
        await F.api(page, "workspace.saveWorkspaceForApplication", F.APP_ID, {
            ...ws,
            layout: fix(ws.layout),
            pages: (ws.pages || []).map((pg) => ({
                ...pg,
                layout: fix(pg.layout),
            })),
        });
    },
    undo: async (page) => {
        for (const [id, was] of connWas || [])
            await F.api(page, "bots.save", { id, ...was });
        connWas = null;
    },
};

// The Layout Editor board (DASH-331): Code Factory's grid is 2 × 2, row 1
// Open tickets and Pull requests, row 2 Runs this week and an empty cell,
// every row 1× and every column Grow. The installed widgets (@trops/jira,
// @trops/github), as connectionsCf uses. Put back after.
let editorWas = null;
const editorGrid = {
    prep: async (page) => {
        editorWas = await F.workspace(page, F.FX.cf);
        await F.seedCodeFactoryWidgets(page);
        const ws = await F.workspace(page, F.FX.cf);
        const real = (c) =>
            String(c || "").replace(/^fixture\.(jira|github)\./, "trops.$1.");
        const grid = ws.layout.find((i) => i.parent === 0);
        // Runs this week: the fixture's dash.bots.RunsThisWeek isn't a
        // widget Dash has, so it's Dash's Bot activity under the board's
        // name. Listeners follow the renamed components.
        const renamed = (c) =>
            c === "dash.bots.RunsThisWeek" ? "dash.bots.BotActivity" : real(c);
        const items = ws.layout
            .filter((i) => i.type === "widget")
            .map((i) => ({
                ...i,
                component: renamed(i.component),
                componentName: renamed(i.componentName),
                // The board's names on the cards. The app builds a card's
                // userPrefs from userConfigValues (LayoutModel), so the
                // stand-in's title goes there: "Runs this week".
                ...(i.component === "dash.bots.RunsThisWeek"
                    ? {
                          userConfigValues: {
                              ...(i.userConfigValues || {}),
                              title: "Runs this week",
                          },
                          userPrefsSet: ["title"],
                      }
                    : {}),
                listeners: Object.fromEntries(
                    Object.entries(i.listeners || {}).map(([k, v]) => [
                        k,
                        (v || []).map((ref) =>
                            String(ref).replace(
                                /^fixture\.(jira|github)\./,
                                "trops.$1."
                            )
                        ),
                    ])
                ),
            }));
        const at = (n) => items[n] && items[n].id;
        const g = {
            cols: 2,
            rows: 2,
            gap: "gap-2",
            1.1: { component: at(0), hide: false },
            1.2: { component: at(1), hide: false },
            2.1: { component: at(2), hide: false },
            2.2: { component: null, hide: false },
        };
        const layout = [{ ...grid, grid: g, hasChildren: 1 }, ...items];
        await F.api(page, "workspace.saveWorkspaceForApplication", F.APP_ID, {
            ...ws,
            layout,
            pages: (ws.pages || []).map((pg, i) =>
                i === 0 ? { ...pg, layout } : pg
            ),
        });
        await F.reload(page);
    },
    undo: async (page) => {
        if (!editorWas) return;
        await F.api(
            page,
            "workspace.saveWorkspaceForApplication",
            F.APP_ID,
            editorWas
        );
        editorWas = null;
        await F.reload(page);
    },
};

// The Layout Editor board's Add tab (DASH-331): Recently created lists Fs
// Probe 2 Text, Read and Film first ("Show 2 more" after them). The seed
// registers every package at the same moment, so the app orders them by
// key (Sprint burndown first). Reinstalling the three from copies of their
// own folders, Film then Read then Text, makes them the newest, in the
// board's order. Undo reinstalls them Text, Read, Film, so Film, Read, Text
// keep their seed order among themselves (the ticket's app is thrown away
// after its stories; the seed's shared registered time can't be written
// back through the app).
const BOARD_RECENT = [
    "@ai-built/fsprobe2film",
    "@ai-built/fsprobe2read",
    "@ai-built/fsprobe2text",
];
async function reinstallInOrder(page, ids) {
    const fs = require("fs");
    const os = require("os");
    const path = require("path");
    const list = (await F.api(page, "widgets.list")) || [];
    for (const id of ids) {
        const entry = list.find((e) => (e.packageId || e.name) === id);
        if (!entry || !entry.path) throw new Error(`no installed ${id}`);
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dash331-"));
        fs.cpSync(entry.path, tmp, { recursive: true });
        await F.api(page, "widgets.installLocal", id, tmp);
        // Distinct registered times, newest last.
        await page.waitForTimeout(50);
    }
}
const boardRecent = {
    prep: async (page) => {
        await reinstallInOrder(page, BOARD_RECENT);
        await F.reload(page);
    },
    undo: async (page) => {
        await reinstallInOrder(page, [...BOARD_RECENT].reverse());
        await F.reload(page);
    },
};

// The Layout Editor board's widgets draw made-up tickets, pull requests
// and runs; the app's are the fixture's stand-ins (no data) and Dash's Bot
// activity: what's inside a card is data, compared for presence only.
const EDITOR_WIDGET_DATA = {
    name: "Layout editor: what the widgets show (data)",
    mock: [/^DASH-\d+ · /, /^fix\/DASH-\d+/, /jobs · \d+ done/],
    app: [
        /Fixture widget: no data/,
        /^Open tickets$/,
        /^Pull requests$/,
        // The stand-in's own body (Dash's Bot activity) heads it so.
        /^Bot activity$/,
        /^No bot runs yet/,
        /^No bot runs on this dashboard yet/,
    ],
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

// ---- The checks library (DASH-350, marks 90–98) -----------------------------
// The boards' Your checks: the fixture's bots' own checks (Ticket has a
// size and a label, Lint passes, Review approved), adopted the first time
// the library loads, and three made for the stories (made and removed by
// prep). "Release notes mention every PR" came with the boards' Release
// notes workflow (the fixture has none).
const STORY_CHECKS = [
    {
        name: "PR links its ticket",
        what: "The pull request's description links the Jira ticket it fixes.",
        kind: "script",
        check: {
            kind: "script",
            script: 'function check({ input }) {\n  const body = String((input && input.answer) || "");\n  return /DASH-\\d+/.test(body)\n    ? { pass: true, reason: "Links its ticket" }\n    : { pass: false, reason: "The PR doesn\'t name its ticket" };\n}',
            timeoutSec: 10,
        },
        inputs: [
            {
                key: "project",
                label: "The Jira project's key",
                default: "DASH",
            },
        ],
    },
    {
        name: "Release notes mention every PR",
        what: "Every pull request merged since the last release has a line in the notes.",
        kind: "script",
        check: {
            kind: "script",
            script: [
                "function check({ input }) {",
                '  const notes = String((input && input.notes) || "");',
                "  const missing = (input.prs || []).filter((n) => !notes.includes(`#${n}`));",
                "  return missing.length",
                '    ? { pass: false, reason: `No line for ${missing.map((n) => `#${n}`).join(", ")}` }',
                '    : { pass: true, reason: "Every PR is in the notes" };',
                "}",
            ].join("\n"),
            timeoutSec: 10,
        },
        came: {
            workflow: "Release notes",
            from: "registry",
            at: "2026-12-14T12:00:00.000Z",
        },
    },
    {
        name: "Ticket is still open",
        what: "The Jira ticket isn't Done or closed before anyone starts work on it.",
        kind: "tool",
        check: {
            kind: "tool",
            server: "databake",
            tool: "getJiraIssue",
            args: { issueIdOrKey: { field: "input.ticket" } },
            answerRules: [
                { path: "fields.status.name", op: "notEquals", value: "Done" },
            ],
        },
        inputs: [
            {
                key: "ticket",
                label: "Which ticket",
                default: "the handoff's ticket",
            },
        ],
    },
];
let storyCheckIds = [];
// The boards' words on the fixture's adopted checks: Ticket has a size and
// a label says what it checks and takes the labels; Review approved is a
// bot's verdict (Plan Reviewer judges). Put back after.
let adoptedWas = [];
const BOARD_WORDS = {
    "Ticket has a size and a label": (c) => ({
        ...c,
        what: "The ticket Triage hands on has a size (S, M or L) and exactly one of the labels you allow.",
        // The board's two rules (Settings shows each as one line).
        check: {
            ...(c.check || {}),
            rules: [
                {
                    type: "equals",
                    field: "input.size",
                    values: ["S", "M", "L"],
                    on: true,
                },
                {
                    type: "equals",
                    field: "input.labels",
                    values: ["bug", "feature", "chore"],
                    on: true,
                },
            ],
        },
        inputs: [
            {
                key: "labels",
                label: "The labels a ticket may have",
                default: "bug, feature, chore",
            },
        ],
    }),
    "Review approved": (c) => ({
        ...c,
        what: "A bot reads the change like a senior developer and says pass or fail, with what to fix.",
        kind: "bot",
        check: {
            botId: F.FX.planreviewer,
            judge: "Read the change like a senior developer: pass or fail, with what to fix.",
        },
    }),
};
const plain = ({ used: _u, runs: _r, cost: _c, ...rest }) => rest;
const storyChecks = {
    prep: async (page) => {
        storyCheckIds = [];
        adoptedWas = [];
        const all = (await F.api(page, "checkLibrary.list")) || [];
        for (const c of all) {
            const words = c.source === "yours" && BOARD_WORDS[c.name];
            if (!words) continue;
            adoptedWas.push(plain(c));
            await F.api(page, "checkLibrary.save", words(plain(c)));
        }
        for (const c of STORY_CHECKS) {
            const r = await F.api(page, "checkLibrary.save", c);
            if (r && r.check) storyCheckIds.push(r.check.id);
        }
    },
    undo: async (page) => {
        for (const id of storyCheckIds)
            await F.api(page, "checkLibrary.remove", id).catch(() => {});
        storyCheckIds = [];
        for (const c of adoptedWas)
            await F.api(page, "checkLibrary.save", c).catch(() => {});
        adoptedWas = [];
    },
};
// The boards' registry check package (came with Release notes), stubbed
// as an installed package: its files in <userData>/check-packages, and the
// library's "came" note. Removed after.
let regDir = null;
const REG_ID = "@registry/changelog-has-an-entry";
const userDataOf = (electronApp) =>
    electronApp.evaluate(({ app }) => app.getPath("userData"));
const registryPackage = {
    prep: async (page, { electronApp }) => {
        const fs = require("fs");
        const path = require("path");
        const ud = await userDataOf(electronApp);
        regDir = path.join(
            ud,
            "check-packages",
            "registry",
            "changelog-has-an-entry"
        );
        fs.mkdirSync(regDir, { recursive: true });
        fs.writeFileSync(
            path.join(regDir, "check.json"),
            JSON.stringify({
                name: "changelog-has-an-entry",
                description:
                    "CHANGELOG.md has a section for the version being released.",
                version: "1.2.0",
                author: "trops",
                kind: "file",
                run: "check.sh",
                inputs: [
                    {
                        name: "version",
                        label: "Which version",
                        type: "text",
                        default: "the handoff's version",
                    },
                ],
            })
        );
        fs.writeFileSync(
            path.join(regDir, "check.sh"),
            "#!/usr/bin/env bash\nexit 0\n"
        );
        fs.writeFileSync(
            path.join(regDir, "source.json"),
            JSON.stringify({
                from: "registry",
                version: "1.2.0",
                installedAt: "2026-12-14T12:00:00.000Z",
            })
        );
        const lib = path.join(ud, "check-library.json");
        let data = { checks: [], adopted: false, came: {} };
        try {
            data = JSON.parse(fs.readFileSync(lib, "utf8"));
        } catch (_e) {
            // The library opens with its first list.
        }
        data.came = {
            ...(data.came || {}),
            [REG_ID]: {
                workflow: "Release notes",
                from: "registry",
                at: "2026-12-14T12:00:00.000Z",
            },
        };
        fs.writeFileSync(lib, JSON.stringify(data, null, 2));
    },
    undo: async (page, { electronApp }) => {
        const fs = require("fs");
        const path = require("path");
        if (regDir) fs.rmSync(regDir, { recursive: true, force: true });
        regDir = null;
        const lib = path.join(
            await userDataOf(electronApp),
            "check-library.json"
        );
        try {
            const data = JSON.parse(fs.readFileSync(lib, "utf8"));
            if (data.came) delete data.came[REG_ID];
            fs.writeFileSync(lib, JSON.stringify(data, null, 2));
        } catch (_e) {
            // Nothing to put back.
        }
    },
};
// Describe it, sent (the fake CLI's Dash Lead answers with a canned
// check), as Here's what it will run shows it; then saved.
const inCreate = (page) => page.locator('[data-testid="create-window"]');
const describeSent = async (page) => {
    await S.click(
        inCreate(page).getByRole("button", {
            name: "The plan lists the files it will change, each with a test",
        })
    );
    await page
        .locator('[data-testid="check-will-run"]')
        .waitFor({ timeout: 60000 });
};
const describeSaved = async (page) => {
    await describeSent(page);
    await S.click(inCreate(page).getByRole("button", { name: "Save check" }));
    await page
        .getByText("Plan lists files and their tests is saved")
        .waitFor({ timeout: 15000 });
};
// The check Save check made, removed after.
const forgetMade = {
    undo: async (page) => {
        const all = (await F.api(page, "checkLibrary.list")) || [];
        for (const c of all)
            if (
                c.source === "yours" &&
                c.name === "Plan lists files and their tests"
            )
                await F.api(page, "checkLibrary.remove", c.id).catch(() => {});
    },
};
// No checks of yours (the empty board): the adopted ones are set aside
// (their steps keep the checks they run) and put back after.
let setAside = [];
const noChecksOfYours = {
    prep: async (page) => {
        const all = (await F.api(page, "checkLibrary.list")) || [];
        setAside = all.filter((c) => c.source === "yours");
        const bots = (await F.api(page, "bots.list")) || [];
        // Keep the bots' steps as they are: only the library entries go.
        const was = bots.map((b) => ({ id: b.id, checks: b.checks || null }));
        for (const c of setAside)
            await F.api(page, "checkLibrary.remove", c.id).catch(() => {});
        for (const b of was) await F.api(page, "bots.save", b);
    },
    undo: async (page) => {
        // Saved back they get new ids: point the bots' steps at them again,
        // or later stories show them as Not used.
        const ids = {};
        for (const c of setAside) {
            const { id, used: _u, runs: _r, cost: _c, ...rest } = c;
            const r = await F.api(page, "checkLibrary.save", rest).catch(
                () => null
            );
            if (r && r.check) ids[id] = r.check.id;
        }
        const bots = (await F.api(page, "bots.list")) || [];
        for (const b of bots) {
            const steps = (b.checks && b.checks.steps) || [];
            if (!steps.some((x) => x && ids[x.libraryId])) continue;
            await F.api(page, "bots.save", {
                id: b.id,
                checks: {
                    ...b.checks,
                    steps: steps.map((x) =>
                        x && ids[x.libraryId]
                            ? { ...x, libraryId: ids[x.libraryId] }
                            : x
                    ),
                },
            });
        }
        setAside = [];
    },
};
// The check made in Planner's checks (WorkflowNewCheckLanded) is made in the story
// itself (+ New check › Describe it › Save check › Done), so the panel
// shows it first as Just made. Planner's checks and the made check are put
// back after.
let plannerWas = null;
const checkLanded = {
    prep: async (page) => {
        const p = await F.api(page, "bots.get", F.FX.planner);
        plannerWas = (p && p.checks) || null;
    },
    undo: async (page) => {
        await F.api(page, "bots.save", {
            id: F.FX.planner,
            checks: plannerWas,
        });
        plannerWas = null;
        await forgetMade.undo(page);
    },
};
const makeCheck = (way) => async (page) => {
    await F.home(page);
    await S.click(page.getByRole("button", { name: "Make something" }));
    await S.click(
        page
            .locator('[data-testid="create-kinds"]')
            .getByRole("button", { name: /^Check/ })
    );
    if (way)
        await S.click(
            page
                .locator('[data-testid="create-window"]')
                .getByRole("button", { name: new RegExp(`^${way}`) })
        );
    // The board has no pointer on it: move off so no row shows its hover.
    await page.mouse.move(0, 0);
};
// + › Check the work after Planner (the boards' Planner, step 2).
const newCheckStep = seq(
    screen("workflow"),
    opt("Add a step before step 3", clickButton("Add a step before step 3")),
    opt("Check the work", (p) =>
        S.click(p.getByRole("menuitem", { name: "Check the work" }))
    )
);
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
            .locator(
                ':is([data-testid="team-strip"],[data-testid="team-actions"])'
            )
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
        // The fixture's bots are paused ("while paused: drop"): Planner on,
        // so the dry run reaches its stop (paused again in undo).
        await F.api(page, "bots.resumeBot", F.FX.planner);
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
        ).catch(async () => {
            // In the CI log: why not.
            const jobs = (await F.api(page, "bots.listJobs", F.FX.cf)) || [];
            const pause = await F.api(page, "bots.getPauseState");
            console.log(
                `[stories] DASH-339 waitingJob: ${JSON.stringify(
                    jobs
                        .slice(0, 4)
                        .map((j) => [
                            j.number,
                            j.status,
                            (j.steps || []).map(
                                (st) => `${st.botName}:${st.status}`
                            ),
                        ])
                )} paused ${JSON.stringify(pause)}`
            );
        });
    },
};
// Jobs: a dry-run job waiting at Planner and a job held running.
const jobsData = {
    prep: async (page, ctx) => {
        // The job waiting on you first: a self-test already running would
        // hold the team's one job at a time.
        await waitingJob.prep(page, ctx);
        // The board's words on it: its steps, ticket, plan check (undone after).
        await boardJobs.onWaiting(page, ctx);
        await heldJob.prep(page, ctx);
    },
    undo: async (page, ctx) => {
        await boardJobs.undo(page, ctx).catch(() => {});
        await heldJob.undo(page, ctx);
        await F.api(page, "bots.pauseBot", F.FX.planner).catch(() => {});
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
// Settings › Skills (DASH-344): the board's skills (AppSkills.js SKILLS).
// Yours are the board's eight, each with the board's "When to use it" and
// instructions (ticket-sizing has none, so it needs a fix); the fixture's
// other four are set aside. Who has each is the board's: Code Factory has
// code-review-checklist as a team, and only Plan Reviewer and Reviewer get
// it from there (Planner, Triage, Coder and Tester are off the team while
// the picture is taken); the rest are bots' own. Triage failed "Ticket has
// a size and a label" and fixed it in three jobs, so the banner offers the
// repeat fix as a skill. All put back after.
const BOARD_SKILLS = [
    [
        "catalog-rules",
        "When checking an Algolia catalog for products that break the merchandising rules",
        "1. List the products in the index.\n2. Flag any that break a rule in the playbook.",
    ],
    [
        "code-review-checklist",
        "When reviewing a pull request or a plan in dash-core or dash-electron",
        "- Tests cover the change.\n- No new lint problems.\n- The PR says what it changes for the user.",
    ],
    [
        "dash-repo-map",
        "When a task needs to find where something lives in the Dash repos",
        "dash-core: the app's screens and electron side.\ndash-react: the components.\ndash-electron: the shell and e2e.",
    ],
    [
        "jira-labels",
        "When filing or triaging a ticket in the DASH project",
        "Every ticket gets one of: bug, feature, chore. A UI ticket also gets ui.",
    ],
    [
        "merch-playbook",
        "When changing merchandising rules or boosting products in Algolia",
        "Boost new arrivals for 14 days. Never bury a product that's on sale.",
    ],
    [
        "release-notes",
        "When writing release notes from merged pull requests",
        "One line per change, in the user's words. Group by Added, Changed, Fixed.",
    ],
    [
        "ticket-sizing",
        "",
        "Give every item a size (S, M, L) and one label: bug, feature or chore.",
    ],
    [
        "writing-tests",
        "When a change needs tests, or a test fails",
        "Write the failing test first. Run npm test before you hand off.",
    ],
];
const NOT_ON_SKILLS_BOARD = [
    "security-review",
    "spot-duplicates",
    "summaries",
    "write-docs",
];
// Each bot's own skills on the board.
const BOARD_OWN_SKILLS = () => ({
    [F.FX.catalog]: ["catalog-rules"],
    [F.FX.merch]: ["merch-playbook"],
    [F.FX.docs]: ["release-notes"],
    [F.FX.planner]: ["dash-repo-map"],
    [F.FX.triage]: ["ticket-sizing", "jira-ticket-work"],
    [F.FX.coder]: ["writing-tests", "git-pr-workflow"],
    [F.FX.tester]: ["writing-tests"],
});
const OFF_CF_FOR_SKILLS = () => [
    F.FX.planner,
    F.FX.triage,
    F.FX.coder,
    F.FX.tester,
];
// Three jobs where Triage's "Ticket has a size and a label" failed on the
// first try and passed after one fix (dash-core failurePatterns.js).
const repeatFixRuns = () => {
    const out = [];
    for (let i = 0; i < 3; i++) {
        const goalId = `goal_fx_skills_${i}`;
        const day = `2026-12-1${i + 1}`;
        out.push(
            {
                startedAt: `${day}T09:00:00.000Z`,
                endedAt: `${day}T09:02:00.000Z`,
                at: `${day}T09:02:00.000Z`,
                status: "completed",
                prompt: "Take the next ticket.",
                output: "Sized it.",
                checks: { goalId, state: "failed" },
            },
            {
                startedAt: `${day}T09:03:00.000Z`,
                endedAt: `${day}T09:05:00.000Z`,
                at: `${day}T09:05:00.000Z`,
                status: "completed",
                prompt: 'Take the next ticket.\n\n"Ticket has a size and a label" failed: the ticket has no size label.\nFix that, then answer again in full.',
                output: "Added the size label.",
                usage: { inputTokens: 9000, outputTokens: 1200 },
                checks: { goalId, state: "passed" },
            }
        );
    }
    return out;
};
let skillsWas = null;
const boardSkills = {
    prep: async (page, { electronApp }) => {
        const fs = require("fs");
        const path = require("path");
        const ud = await userDataOf(electronApp);
        const dir = path.join(ud, "skills");
        const aside = path.join(ud, "skills-set-aside-DASH-344");
        skillsWas = { files: {}, bots: {}, team: null, aside, dir };
        // The board's eight, as the fixture writes a skill (SKILL.md).
        for (const [name, description, body] of BOARD_SKILLS) {
            const file = path.join(dir, name, "SKILL.md");
            skillsWas.files[file] = fs.existsSync(file)
                ? fs.readFileSync(file, "utf8")
                : null;
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(
                file,
                `---\nname: ${name}\ndescription: "${description}"\n---\n\n${body}\n`
            );
        }
        fs.mkdirSync(aside, { recursive: true });
        for (const name of NOT_ON_SKILLS_BOARD)
            if (fs.existsSync(path.join(dir, name)))
                fs.renameSync(path.join(dir, name), path.join(aside, name));
        // Code Factory's team skills: code-review-checklist only.
        const all = (await F.api(page, "skills.list")) || [];
        skillsWas.team = all
            .filter((s) =>
                (s.teams || []).some(
                    (t) => String(t.workspaceId) === String(F.FX.cf)
                )
            )
            .map((s) => s.name);
        await F.api(page, "skills.setTeamSkills", F.FX.cf, [
            "code-review-checklist",
        ]);
        const own = BOARD_OWN_SKILLS();
        const off = OFF_CF_FOR_SKILLS();
        for (const id of new Set([...Object.keys(own), ...off])) {
            const b = await F.bot(page, id);
            if (!b) continue;
            skillsWas.bots[id] = {
                skills: b.skills || [],
                teams: b.teams || (b.workspaceId ? [b.workspaceId] : []),
            };
            await F.api(page, "bots.save", {
                id,
                ...(own[id] ? { skills: own[id] } : {}),
                ...(off.includes(id) ? { teams: [] } : {}),
            });
        }
        // Triage's repeat fix (its runs live in dash-bots.json).
        const file = path.join(ud, "dash-bots.json");
        const saved = JSON.parse(fs.readFileSync(file, "utf8"));
        const store = saved.store || saved;
        store.runs = store.runs || {};
        skillsWas.runs = store.runs[F.FX.triage] || null;
        store.runs[F.FX.triage] = [
            ...(store.runs[F.FX.triage] || []),
            ...repeatFixRuns(),
        ];
        fs.writeFileSync(file, JSON.stringify(saved, null, 2));
    },
    undo: async (page, { electronApp }) => {
        const fs = require("fs");
        const path = require("path");
        if (!skillsWas) return;
        const was = skillsWas;
        skillsWas = null;
        for (const [file, text] of Object.entries(was.files)) {
            if (text == null)
                fs.rmSync(path.dirname(file), { recursive: true, force: true });
            else fs.writeFileSync(file, text);
        }
        for (const name of NOT_ON_SKILLS_BOARD)
            if (fs.existsSync(path.join(was.aside, name)))
                fs.renameSync(
                    path.join(was.aside, name),
                    path.join(was.dir, name)
                );
        fs.rmSync(was.aside, { recursive: true, force: true });
        for (const [id, b] of Object.entries(was.bots))
            await F.api(page, "bots.save", {
                id,
                skills: b.skills,
                teams: b.teams,
            });
        await F.api(page, "skills.setTeamSkills", F.FX.cf, was.team || []);
        const ud = await userDataOf(electronApp);
        const file = path.join(ud, "dash-bots.json");
        const saved = JSON.parse(fs.readFileSync(file, "utf8"));
        const store = saved.store || saved;
        if (store.runs) {
            if (was.runs) store.runs[F.FX.triage] = was.runs;
            else delete store.runs[F.FX.triage];
        }
        fs.writeFileSync(file, JSON.stringify(saved, null, 2));
    },
};
// The board's open skill: code-review-checklist (useSkillsPage's default).
const openBoardSkill = clickButton(/^code-review-checklist\b/);
// + New skill ▾ › From a bot… (a menu item).
const fromABot = seq(
    opt("+ New skill", clickButton(/^\+ New skill/)),
    opt("From a bot…", (page) =>
        S.click(page.getByRole("menuitem", { name: /^From a bot/ }))
    )
);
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

// DASH-330: the board's Inbox, from real jobs, once per app (the three
// lead stories share one Dash): a plan waiting for your OK (Planner's "You
// approve the plan") and a question (the fake CLI's Planner asks in its
// handoff): the Inbox counts 2, as the board does. Left as they are.
const QUESTION = "Which branch should the probe run against?";
const needed = new WeakSet();
const boardNeeds = {
    prep: async (page, ctx) => {
        if (needed.has(ctx.electronApp)) return;
        needed.add(ctx.electronApp);
        const ud = await userDataOf(ctx.electronApp);
        // Probe's job working in Code Factory's folder first (W3): the
        // dry runs below start anyway (a dry run never waits for a folder).
        await F.folderClash(page, ud, { waiting: false });
        // The question first, then the plan: the Inbox lists the newest
        // first (W3's job, then the plan, then the question, as the board).
        await F.planStop(page, ud, { asks: QUESTION });
        await F.planStop(page, ud, {
            plan: {
                title: "Fix negative numbers in formatCount",
                steps: [
                    "Format the absolute value, then put the sign back",
                    "Add tests for -999, -1200 and -1,500,000",
                    "Open a pull request on dash-core",
                ],
            },
        });
        // The board's chat: the lead's note on the stop first, then the
        // fixture's exchange. Dash posted its note last (when the stop
        // came); it takes the fixture note's place, so its card answers
        // the real stop.
        await F.until(
            async () =>
                (
                    (
                        (
                            (await F.api(
                                page,
                                "bots.getCreateRecent",
                                "plan_fx_cf_lead_conversation"
                            )) || {}
                        ).conversation || {}
                    ).messages || []
                ).some((m) => m.stop && m.stop.jobId !== "job_fxcf12"),
            "the lead's note on the stop",
            30000
        );
        const entry = await F.api(
            page,
            "bots.getCreateRecent",
            "plan_fx_cf_lead_conversation"
        );
        const msgs = entry.conversation.messages;
        const note = msgs.find((m) => m.stop && m.stop.jobId !== "job_fxcf12");
        const rest = msgs.filter((m, i) => m !== note && !(i === 0 && m.stop));
        await F.api(page, "bots.saveCreateRecent", {
            id: entry.id,
            conversation: {
                ...entry.conversation,
                messages: [{ ...msgs[0], stop: note.stop }, ...rest],
            },
        });
    },
};
// W3: Code Factory's lead starts a job while Probe's works in the folder.
const folderWait = {
    prep: async (page) => {
        // The board's folder words: both teams' work folder as "~/Code/dash"
        // (the fixture's is a long temp path that wraps the card's line).
        for (const ws of [F.FX.cf, F.FX.probe])
            await F.api(page, "bots.setTeamValues", ws, {
                values: { workRoot: "~/Code/dash" },
            });
        await F.folderWaitStart(page);
    },
};

// The Inbox cards' words that come from the jobs (DASH-330): which job
// wants to start (its number), and whose question it is and its dashboard
// (the fixture's question is Planner's on Code Factory, the board's Probe
// lead's on Probe). Checked for presence.
const INBOX_WHO = {
    name: "Inbox: whose job (data)",
    mock: [/ · Job #\d+ wants to start$/, /^Probe lead · Probe$/, /^Go to /],
    app: [/ · Job #\d+ wants to start$/, /^Planner · Code Factory$/, /^Go to /],
};

// DASH-330's own part of the screen: the lead's panel (400px) and the thin
// right sidebar (48px) at the right edge. The dashboard beside it is
// DASH-329's story (Dashboard) and is compared there.
const LEAD_SIDE = [1440 - 448, 0, 448, 900];
const LEAD_NOTE =
    "Only the lead's panel and right sidebar (the right 448px) are compared; the dashboard beside them is DASH-329's (story Dashboard).";

const STATES = [
    // ---- 1. Dashboard
    { story: "Dashboard", ticket: "DASH-329", go: screen("dashboard") },
    {
        story: "LeadOpen",
        ticket: "DASH-330",
        // A real job waiting on you (Planner's "You approve the plan"):
        // the Inbox lists it and its tab counts it (the board's Job #12).
        ...both(boardNeeds),
        go: screen("rail/lead"),
        dataRegions: [DATA.ai],
        scope: { mock: LEAD_SIDE, app: LEAD_SIDE },
        note: LEAD_NOTE,
    },
    {
        story: "NewDashboardLeadRunning",
        ticket: "DASH-330",
        ...both(boardNeeds),
        go: (p) => S.railTab(p, "Running", INBOX),
        scope: { mock: LEAD_SIDE, app: LEAD_SIDE },
        note: LEAD_NOTE,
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
    {
        story: "LayoutEditor",
        ticket: "DASH-331",
        ...both(editorGrid, boardRecent),
        go: screen("layout/edit"),
        dataRegions: [EDITOR_WIDGET_DATA],
        // The board's word before the rename (John, 2026-12-24).
        aliases: [["All Providers", "All Connections"]],
        note: "Code Factory's grid as the board draws it (editorGrid: 2 × 2, Open tickets, Pull requests, Runs this week and an empty cell), then Edit layout.",
    },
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
        ...connectionsCf,
        go: (p) => S.dashSettings(p, "Providers", CF),
        note: "Code Factory's widgets and bots on the board's accounts (connectionsCf). Connections is the Providers key (DASH-335).",
    },
    {
        story: "ConnectionsLlmConnector",
        ticket: "DASH-335",
        go: (p) => S.dashSettings(p, "Providers", INBOX),
    },
    {
        story: "ConnectionsLlmOnApiKey",
        ticket: "DASH-335",
        ...aiOnApiKey,
        go: (p) => S.dashSettings(p, "Providers", INBOX),
        note: "The main LLM on an API key (aiOnApiKey): Mail summarizer's Gmail (Claude) says Won't run.",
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
    {
        story: "BotWindow",
        ticket: "DASH-338",
        // The boards' Coder is on Code Factory and Probe (DASH-347).
        ...coderOnProbe,
        go: (p) => S.botPage(p, null),
    },
    // ---- Setup and Dry run (DASH-337 marks 81–85, DASH-349 mark 86)
    {
        story: "WorkflowHowItRuns",
        ticket: "DASH-337",
        ...both(busyJobs, resultWidget),
        go: seq(screen("workflow"), nothingPicked),
        note: "Nothing picked in the line: How it runs (mark 57).",
    },
    {
        story: "SetupReady",
        ticket: "DASH-337",
        ...both(
            pausedTeam,
            readyTriage,
            slack,
            githubSteps,
            workFolder,
            resultWidget
        ),
        go: seq(screen("workflow"), opt("Setup", openSetup)),
    },
    {
        story: "SetupJustDownloaded",
        ticket: "DASH-337",
        ...both(
            pausedTeam,
            brokenTriage,
            githubSteps,
            downloaded,
            resultWidget
        ),
        go: seq(screen("workflow"), opt("Setup", openSetup)),
        note: "A just-downloaded team: Triage's ticket source is Jira · DASH and Jira isn't connected (prep).",
    },
    // DASH-351: Connect opens the app's connect window (flow SP3).
    ...(F.core.has("connect-window")
        ? []
        : [
              {
                  story: "SetupConnectJira",
                  // The Providers create screen Connect opens is DASH-342's; the
                  // Workflow's side (the Setup row, its Connect, the screen it opens)
                  // is SetupJustDownloaded and flow SP3. The board draws Configure as
                  // the app does (John 2026-12-17, "Keep everything": the back, the
                  // description, the connection box, Advanced Configuration closed,
                  // the hints), so it blocks again.
                  ticket: "DASH-342",
                  ...both(pausedTeam, brokenTriage, githubSteps, downloaded),
                  go: seq(
                      screen("workflow"),
                      opt("Setup", openSetup),
                      opt("a failing row's Connect", (p) =>
                          S.click(
                              p
                                  .locator(
                                      '[data-testid="workflow-setup-panel"]'
                                  )
                                  .getByRole("button", { name: "Connect" })
                                  .first()
                          )
                      )
                  ),
                  note: "Setup › Triage › Jira › Connect opens Settings › Providers & tools at Jira's setup.",
              },
          ]),
    {
        story: "DryRunWindow",
        ticket: "DASH-337",
        fullFrame: true,
        boardViewport: true,
        // The boards' values: Repos, Base branch, Work folder ~/Code/dash.
        ...both(readyTriage, githubSteps, workFolder),
        go: seq(
            screen("workflow"),
            opt("Dry run", (p) =>
                S.click(p.locator('[data-testid="workflow-dry-run"]'))
            )
        ),
        note: "DASH-349, built with DASH-337. Start dry run is never pressed.",
    },
    {
        story: "WorkflowCantTakeWork",
        ticket: "DASH-337",
        ...both(
            pausedTeam,
            brokenTriage,
            githubSteps,
            downloaded,
            resultWidget
        ),
        // Opening it can leave the pointer over Stop: move off, so the
        // button doesn't show its hover.
        go: seq(screen("workflow"), (p) => p.mouse.move(1, 1)),
    },
    // ---- The simple task: a new dashboard's first workflow
    {
        story: "EmptyWorkflow",
        ticket: "DASH-337",
        ...inboxEmpty,
        go: (p) => F.openWorkflow(p, INBOX),
    },
    {
        story: "NewBotStep",
        ticket: "DASH-337",
        ...inboxEmpty,
        go: seq(
            (p) => F.openWorkflow(p, INBOX),
            opt("Add the first step", clickButton("Add the first step")),
            opt("A bot does work", (p) =>
                S.click(p.getByRole("menuitem", { name: "A bot does work" }))
            )
        ),
    },
    {
        story: "NewBot",
        ticket: "DASH-337",
        ...inboxEmpty,
        fullFrame: true,
        // Mark 66: the new step's + Make a new bot opens Create on Making:
        // a bot; A blank bot is the New bot form there.
        go: seq(
            (p) => F.openWorkflow(p, INBOX),
            opt("Add the first step", clickButton("Add the first step")),
            opt("A bot does work", (p) =>
                S.click(p.getByRole("menuitem", { name: "A bot does work" }))
            ),
            opt("+ Make a new bot", (p) => F.makeNewBot(p)),
            opt("A blank bot", (p) =>
                S.click(
                    p
                        .locator('[data-testid="create-window"]')
                        .getByRole("button", { name: /^A blank bot/ })
                )
            )
        ),
        note: "Inbox summary's new step › + Make a new bot › A blank bot: the New bot form in the Create window (mark 66).",
    },
    {
        story: "SimpleTaskDone",
        ticket: "DASH-337",
        ...mailOnInbox,
        go: seq(
            (p) => F.openWorkflow(p, INBOX),
            opt("the workflow's end", (p) =>
                F.pickRow(p.locator('[data-testid="workflow-end"]'))
            )
        ),
        note: "Mail summarizer put on Inbox summary as step 1 at 08:00 (prep), as Create bot leaves it.",
    },
    // ---- The checks library (DASH-350, marks 90–98)
    {
        story: "SettingsWorkflowChecks",
        ticket: "DASH-350",
        ...both(storyChecks, registryPackage),
        go: seq(
            screen("settings/Workflow checks"),
            opt(
                "Ticket has a size and a label",
                clickText("Ticket has a size and a label")
            )
        ),
        note: "Your checks: the fixture's adopted ones and three made by prep. From packages lists every @trops/dash-check factory check and Dash's starter packages (the board draws a few).",
    },
    {
        story: "SettingsWorkflowChecksEmpty",
        ticket: "DASH-350",
        ...noChecksOfYours,
        go: screen("settings/Workflow checks"),
        note: "The adopted checks are set aside by prep (their steps keep what they run).",
    },
    {
        story: "SettingsWorkflowCheckPackage",
        ticket: "DASH-350",
        ...both(storyChecks, registryPackage),
        go: seq(
            screen("settings/Workflow checks"),
            opt("Changelog has an entry", clickText("Changelog has an entry"))
        ),
        note: "The board's registry package is stubbed by prep as installed, came with Release notes.",
    },

    {
        story: "SettingsWorkflowChecksFromRegistry",
        ticket: "DASH-350",
        ...both(storyChecks, registryPackage),
        go: seq(
            screen("settings/Workflow checks"),
            opt(
                "Release notes mention every PR",
                clickText("Release notes mention every PR")
            )
        ),
        note: "Release notes mention every PR is saved by prep as having come with Release notes; its registry package is stubbed as installed.",
    },

    {
        story: "CreateCheck",
        ticket: "DASH-350",
        fullFrame: true,
        go: makeCheck(null),
    },
    {
        story: "CreateCheckDescribe",
        ticket: "DASH-350",
        fullFrame: true,
        go: makeCheck("Describe it"),
    },
    {
        story: "CreateCheckCommand",
        ticket: "DASH-350",
        fullFrame: true,
        go: makeCheck("Run a command"),
    },
    {
        story: "CreateCheckWrite",
        ticket: "DASH-350",
        fullFrame: true,
        go: makeCheck("Write it yourself"),
    },
    {
        story: "CreateCheckBot",
        ticket: "DASH-350",
        fullFrame: true,
        go: makeCheck("A bot's verdict"),
    },
    {
        story: "CreateCheckReview",
        ticket: "DASH-350",
        fullFrame: true,
        go: seq(
            makeCheck("Describe it"),
            opt("an example, sent", describeSent)
        ),
        note: "The example is sent to the Dash Lead, which runs on the fake CLI (a canned check).",
    },

    {
        story: "CreateCheckSaved",
        ticket: "DASH-350",
        fullFrame: true,
        ...forgetMade,
        go: seq(
            makeCheck("Describe it"),
            opt("sent, then Save check", describeSaved)
        ),
        note: "Sent to the Dash Lead (fake CLI), then Save check; the saved check is removed after.",
    },

    {
        story: "WorkflowNewCheck",
        ticket: "DASH-350",
        ...both(busyJobs, resultWidget, storyChecks),
        go: newCheckStep,
    },
    {
        story: "WorkflowNewCheckMake",
        ticket: "DASH-350",
        fullFrame: true,
        ...both(busyJobs, resultWidget, storyChecks),
        go: seq(
            newCheckStep,
            opt("+ New check", (p) =>
                S.click(
                    p
                        .locator("aside")
                        .getByRole("button", { name: "New check" })
                )
            )
        ),
    },
    {
        story: "WorkflowNewCheckLanded",
        ticket: "DASH-350",
        ...both(busyJobs, resultWidget, storyChecks, checkLanded),
        go: seq(
            newCheckStep,
            opt("+ New check", (p) =>
                S.click(
                    p
                        .locator("aside")
                        .getByRole("button", { name: "New check" })
                )
            ),
            opt("Describe it", (p) =>
                S.click(
                    p
                        .locator('[data-testid="create-window"]')
                        .getByRole("button", { name: /^Describe it/ })
                )
            ),
            opt("sent, then Save check", describeSaved),
            opt("Done", async (p) => {
                await S.click(
                    inCreate(p).getByRole("button", { name: "Done" })
                );
                await p.mouse.move(0, 0);
            })
        ),
        note: "Made in the story: + New check › Describe it (the Dash Lead runs on the fake CLI) › Save check › Done. Planner's checks and the check are put back after.",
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
    // DASH-340 (John 2026-12-19: call 4 A, C5 the Dash team's Team page).
    // The boards pick Coder (on Code Factory and Probe: coderOnProbe, W2).
    {
        story: "BotsAndTeamsCall4A",
        ticket: "DASH-340",
        // The Settings window is the standard xl size, centred on the
        // whole screen (batch 2, John 2026-12-20).
        fullFrame: true,
        ...both(
            coderOnProbe,
            probeWeeklyTriage,
            triageTesterOnProbe,
            usedInValues,
            boardLeadNames
        ),
        go: seq(
            screen("settings/Bots & teams"),
            pickDirectoryBot("Coder"),
            leaveOutRows
        ),
        note: "Call 4 A (John 2026-12-19). Coder picked, on Code Factory and Probe and Probe's Weekly triage, step 2 (coderOnProbe, probeWeeklyTriage).",
    },
    {
        story: "BotsAndTeamsAppBot",
        ticket: "DASH-340",
        // The Settings window is the standard xl size, centred on the
        // whole screen (batch 2, John 2026-12-20).
        fullFrame: true,
        ...both(
            coderOnProbe,
            probeWeeklyTriage,
            triageTesterOnProbe,
            usedInValues,
            boardLeadNames
        ),
        go: seq(
            screen("settings/Bots & teams"),
            pickDirectoryBot("Builder"),
            leaveOutRows
        ),
    },
    {
        story: "BotsAndTeamsDashTeam",
        ticket: "DASH-340",
        // The Settings window is the standard xl size, centred on the
        // whole screen (batch 2, John 2026-12-20).
        fullFrame: true,
        go: seq(
            screen("settings/Bots & teams"),
            pickDirectoryBot("Builder"),
            opt("Open the Dash team", clickButton("Open Builder on Dash team"))
        ),
        note: "C5 (John 2026-12-19): Builder's On these teams › Dash team › Open.",
    },
    {
        story: "LeadWindow",
        ticket: "DASH-340",
        fullFrame: true,
        // The board draws Code Factory's lead's window over its dashboard,
        // on SOUL.md: opened the way the app's notifications open a bot.
        go: async (page) => {
            await F.home(page, CF);
            const bots = await F.api(page, "bots.list");
            const ws = (await F.workspaces(page)).find((w) => w.name === CF);
            const lead = (bots || []).find(
                (b) =>
                    b.role === "lead" &&
                    ws &&
                    String(b.workspaceId) === String(ws.id)
            );
            if (!lead) throw new Error("Code Factory has no lead");
            await page.evaluate(
                (botId) =>
                    window.dispatchEvent(
                        new CustomEvent("dash:open-bot", {
                            detail: { botId, tab: "settings" },
                        })
                    ),
                lead.id
            );
            await page
                .locator('[data-testid="bot-page"]')
                .first()
                .waitFor({ state: "visible", timeout: 15000 });
            // The pointer off the window: the xl window's menu sits where
            // the sidebar was clicked, and its hover isn't the board's.
            await page.mouse.move(1, 1);
        },
    },
    {
        // Call 4 B wasn't chosen (John picked A): report only.
        story: "BotsAndTeamsCall4B",
        ticket: "DASH-340-call4B",
        // The Settings window is the standard xl size, centred on the
        // whole screen (batch 2, John 2026-12-20).
        fullFrame: true,
        ...both(
            coderOnProbe,
            probeWeeklyTriage,
            triageTesterOnProbe,
            usedInValues,
            boardLeadNames
        ),
        go: seq(
            screen("settings/Bots & teams"),
            pickDirectoryBot("Coder"),
            leaveOutRows
        ),
        note: "Call 4 B, not chosen (John picked A): report only.",
    },
    // DASH-351: Settings › Connections replaces this screen.
    ...(F.core.has("connect-window")
        ? []
        : [
              {
                  story: "SettingsProviders",
                  ticket: "DASH-342",
                  ...providersConnected,
                  go: screen(PROVIDERS_PAGE),
              },
          ]),
    {
        story: "SettingsProviderGithub",
        ticket: "DASH-342",
        prep: async (page, ctx) => {
            await providersConnected.prep(page, ctx);
            await tropsUsedBy.prep(page, ctx);
        },
        undo: tropsUsedBy.undo,
        go: seq(
            screen(PROVIDERS_PAGE),
            opt("trops", openConnection("trops", /^trops: /))
        ),
    },
    {
        story: "SettingsProviderNeedsSetup",
        ticket: "DASH-342",
        ...providersConnected,
        go: seq(screen(PROVIDERS_PAGE), opt("Algolia", clickText("Algolia"))),
    },
    {
        story: "SettingsProviderLlmConnector",
        ticket: "DASH-342",
        ...providersConnected,
        go: seq(
            screen(PROVIDERS_PAGE),
            opt(
                "Gmail (Claude)",
                openConnection("Gmail (Claude)", /^Gmail \(Claude\): /)
            )
        ),
    },
    // DASH-351: Settings › Connections replaces this screen.
    ...(F.core.has("connect-window")
        ? []
        : [
              {
                  story: "SettingsNewProvider",
                  ticket: "DASH-342",
                  ...providersConnected,
                  go: seq(
                      screen(PROVIDERS_PAGE),
                      opt("+ New provider", clickButton("+ New provider"))
                  ),
              },
          ]),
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
        ...boardSkills,
        go: seq(
            screen("settings/Skills"),
            opt("code-review-checklist", openBoardSkill)
        ),
    },
    {
        story: "SettingsSkillFromBot",
        ticket: "DASH-344",
        ...boardSkills,
        go: seq(screen("settings/Skills"), fromABot),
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
        ...both(coderOnProbe, probeWeeklyTriage, usedInValues),
        go: screen("botsettings/Used in"),
    },
    {
        story: "BotResults",
        ticket: "DASH-338",
        overlay: true,
        ...both(coderOnProbe, coderResults),
        go: screen("botsettings/Results it reports"),
    },
    {
        story: "BotUnsavedChange",
        ticket: "DASH-338",
        ...coderOnProbe,
        go: seq(
            (p) => S.botPage(p, null),
            opt("an unsaved change in SOUL.md", async (p) => {
                const box = p
                    .locator('[data-testid="bot-page"]')
                    .getByRole("textbox", { name: "SOUL.md" });
                await box.click();
                await box.press("End");
                await box.type(" ");
            })
        ),
        note: "One unsaved change typed in SOUL.md (never saved); Coder on Code Factory and Probe (coderOnProbe), so the footer says it saves on 2 teams (25).",
    },
    {
        story: "FolderClashOption",
        ticket: "DASH-330",
        // A real job waiting on you (Planner's "You approve the plan"):
        // the Inbox lists it and its tab counts it (the board's Job #12).
        ...both(boardNeeds, folderWait),
        go: screen("rail/inbox"),
        dataRegions: [DATA.ai, INBOX_WHO],
        scope: { mock: LEAD_SIDE, app: LEAD_SIDE },
        note: `${LEAD_NOTE} W3 built (John 2026-12-18): Code Factory's lead job waits for the folder Probe's lead job works in.`,
    },
];

// Preps other tickets' states use (DASH-338: coderOnProbe).
module.exports = { STATES, PREPS: { coderOnProbe } };

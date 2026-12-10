/**
 * The Dash Test fixture as a seed for hermetic e2e launches (the action
 * flows in e2e/flows and the inventory in e2e/inventory).
 *
 *   const { seedFixture, FX } = require("../helpers/seed-fixture");
 *   await launchApp({ hermetic: true, seedUserData: seedFixture });
 *
 * Small and deterministic: the same ids and files every run, no real
 * accounts, no providers, nothing that can run on its own.
 *
 * - Dashboards, in this order: Code Factory, Probe, Algolia
 *   merchandising, Code Factory (Dash widgets). Code Factory has one empty
 *   cell; the last one holds the five built-in Dash widgets.
 * - Code Factory's team, 6 bots: Planner (the lead), Triage, Coder,
 *   Reviewer, Plan Reviewer, Tester. The workflow "Fix DASH bugs":
 *     Triage · check "Ticket has a size and a label" · Planner ·
 *     stop "You approve the plan" · Coder · check "Lint passes"
 *   Reviewer, Plan Reviewer and Tester are on the team, off the line.
 * - The schedule "weekdays 09:00" on Triage, which is paused with
 *   "while paused: drop" (Tester too), so nothing ever runs on its own.
 * - Team settings: a work folder inside the user-data dir, approve plans,
 *   test item DASH-234, a passed self-test.
 * - Leads for the other dashboards; Algolia merchandising has one more
 *   bot, Merchandiser (paused, no triggers).
 * - Ten skills; two themes; four past jobs (#12 waiting on you, #11 done,
 *   #10 failed, #9 stopped) and one lead conversation.
 * - App settings: no update check, the Dash MCP server off (never a port).
 *
 * Ported from the Dash Test fixture (side-session verify/fixture/seed.js
 * plus what its reset.sh restores: themes and settings).
 */
const fs = require("fs");
const path = require("path");

const NOW = "2026-12-08T09:00:00.000Z";
const T = (min) => new Date(Date.parse(NOW) - min * 60000).toISOString();
const APP_DIR = ["Dashboard", "@trops", "dash-electron"];
// Bots run on a stand-in Claude Code CLI: canned answers, no model.
const FAKE_CLI = path.join(__dirname, "fake-claude-cli.js");

const DASH = {
    cf: { id: 1797000000001, name: "Code Factory", at: T(1) },
    probe: { id: 1797000000002, name: "Probe", at: T(2) },
    algolia: { id: 1797000000003, name: "Algolia merchandising", at: T(3) },
    widgets: {
        id: 1797000000004,
        name: "Code Factory (Dash widgets)",
        at: T(4),
    },
};

// Ids the flows use.
const FX = {
    cf: String(DASH.cf.id),
    probe: String(DASH.probe.id),
    algolia: String(DASH.algolia.id),
    widgets: String(DASH.widgets.id),
    planner: "bot_fx_cf_planner",
    triage: "bot_fx_cf_triage",
    coder: "bot_fx_cf_coder",
    reviewer: "bot_fx_cf_reviewer",
    planreviewer: "bot_fx_cf_planreviewer",
    tester: "bot_fx_cf_tester",
    merch: "bot_fx_algolia_merch",
    probeLead: "bot_fx_probe_lead",
    algoliaLead: "bot_fx_algolia_lead",
    widgetsLead: "bot_fx_widgets_lead",
    names: DASH,
};

const THEMES = {
    "theme-1": {
        name: "Default 1",
        primary: "gray",
        secondary: "indigo",
        tertiary: "blue",
        shadeBackgroundFrom: 600,
        shadeBorderFrom: 600,
        shadeTextFrom: 100,
        dark: {},
        light: {},
    },
    "theme-2": {
        name: "Default 2",
        primary: "gray",
        secondary: "slate",
        tertiary: "orange",
        shadeBackgroundFrom: 200,
        shadeBorderFrom: 300,
        shadeTextFrom: 700,
        dark: {},
        light: {},
    },
};

const SKILLS = [
    ["ticket-sizing", "Size a ticket S, M or L from what it asks for."],
    ["dash-repo-map", "Where things live in Dash's repos."],
    ["jira-labels", "Which Jira labels to use and when."],
    ["spot-duplicates", "Find tickets that ask for the same thing."],
    ["writing-tests", "Write a failing test first, then the fix."],
    ["code-review-checklist", "What to check before approving a change."],
    ["summaries", "Short summaries of what a run did."],
    ["release-notes", "Write release notes from merged work."],
    ["security-review", "Look for secrets, injection and unsafe commands."],
    ["write-docs", "Keep docs in step with the code."],
];

function write(p, v) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof v === "string" ? v : JSON.stringify(v, null, 2));
}

function cell(id, dashboardId, extra) {
    return {
        id,
        order: id,
        scrollable: false,
        space: false,
        grow: false,
        contexts: [],
        direction: "col",
        width: "w-full",
        height: "h-full",
        workspace: "layout",
        dashboardId,
        listeners: {},
        events: [],
        eventHandlers: [],
        siblingCount: 0,
        userPrefs: {},
        userPrefsSet: [],
        userPrefsDefaults: {},
        defaultChanges: [],
        selectedProviders: {},
        packageId: null,
        parentWorkspaceName: "layout",
        ...extra,
    };
}

// rows: [[widget, colSpan], ...] per row on 12 columns; else one empty cell.
function workspace(d, rows = null) {
    let grid;
    const widgets = [];
    if (rows) {
        grid = { cols: 12, gap: "gap-2", rows: rows.length, rowModes: {} };
        rows.forEach((row, r) => {
            grid.rowModes[String(r + 1)] = "shrink";
            let c = 1;
            for (const [w, span] of row) {
                widgets.push(w);
                for (let k = 0; k < span; k++) {
                    grid[`${r + 1}.${c + k}`] =
                        k === 0
                            ? {
                                  component: widgets.length + 1,
                                  hide: false,
                                  span: { row: 1, col: span },
                              }
                            : { component: null, hide: true };
                }
                c += span;
            }
        });
    } else {
        grid = {
            cols: 1,
            gap: "gap-2",
            rows: 1,
            1.1: { component: null, hide: false },
        };
    }
    const layout = [
        cell(1, d.id, {
            component: "LayoutGridContainer",
            hasChildren: 1,
            canHaveChildren: true,
            parent: 0,
            type: "grid",
            uuid: `${d.id}-LayoutGridContainer-1`,
            grid,
        }),
        ...widgets.map((w, i) =>
            cell(i + 2, d.id, {
                component: w,
                componentName: w,
                hasChildren: 0,
                canHaveChildren: false,
                parent: 1,
                type: "widget",
                uuid: `${d.id}-${w}-${i + 2}`,
                grid: null,
            })
        ),
    ];
    const page = `page-${d.id}`;
    return {
        id: d.id,
        name: d.name,
        type: "workspace",
        label: d.name,
        version: Date.parse(d.at),
        layout,
        menuId: 1,
        themeKey: "theme-1",
        selectedProviders: {},
        pages: [{ id: page, name: "Page 1", order: 0, layout }],
        activePageId: page,
        updatedAt: d.at,
    };
}

const BASE_BOT = {
    schemaVersion: 1,
    instructions: "",
    provider: null,
    model: null,
    modelSelection: { mode: "recommended" },
    engine: null,
    mcpServers: [],
    toolSelections: {},
    allowedTools: [],
    approvalPolicy: "ask",
    schedules: [],
    subscriptions: [],
    publishes: [],
    projects: [],
    checks: null,
    step: null,
    setup: null,
    teardown: null,
    always: null,
    whilePaused: "queue",
    session: null,
    promptLayers: 1,
    skills: [],
    alwaysSkills: [],
    style: null,
    runLimits: {},
    commands: { allowed: [], blocked: [] },
    builtinTools: "read-only",
    createdAt: NOW,
    updatedAt: NOW,
};
const after = (id, name, ref = `local/${name.toLowerCase()}`) => ({
    eventType: `bot:${ref}[${id}].completed`,
    source: { kind: "bot", ref, instanceId: id, event: "completed" },
    label: `${name} › Completed`,
});
const checksOf = (...steps) => ({
    steps,
    onFail: "retry",
    maxTries: 3,
    handsOn: "answer",
});
const NOTE = "\n\n(Fixture bot: it never acts outside Dash.)";

function bots(workRoot) {
    const out = {};
    const bot = (id, def) => {
        out[id] = { ...BASE_BOT, ...def, id };
    };
    const ws = (d) => String(d.id);
    bot(FX.planner, {
        name: "Planner",
        role: "lead",
        namedFor: "Code Factory",
        ref: "local/code-factory-lead",
        workspaceId: ws(DASH.cf),
        createdAt: T(60),
        subscriptions: [after(FX.triage, "Triage")],
        checks: checksOf({
            id: "step_c1",
            kind: "you",
            name: "You approve the plan",
        }),
    });
    bot(FX.triage, {
        name: "Triage",
        ref: "local/triage",
        workspaceId: ws(DASH.cf),
        createdAt: T(59),
        skills: ["ticket-sizing"],
        instructions:
            "Read the job's ticket, decide which repo it belongs in and how to fix it. Never change any file." +
            NOTE,
        schedules: [{ cron: "0 9 * * 1-5", prompt: "Take the next ticket." }],
        whilePaused: "drop",
        checks: checksOf({
            id: "step_c1",
            kind: "check",
            name: "Ticket has a size and a label",
            check: {
                kind: "rules",
                rules: [{ type: "required", field: "input.answer", on: true }],
            },
        }),
    });
    bot(FX.coder, {
        name: "Coder",
        ref: "local/coder",
        workspaceId: ws(DASH.cf),
        createdAt: T(58),
        instructions:
            "Make the planned change in the job's workspace, with tests." +
            NOTE,
        subscriptions: [
            after(FX.planner, "Planner", "local/code-factory-lead"),
        ],
        checks: checksOf({
            id: "step_c1",
            kind: "check",
            name: "Lint passes",
            check: {
                kind: "command",
                command: "npm run lint",
                timeoutSec: 120,
                passWhen: { type: "exit0" },
            },
        }),
    });
    bot(FX.reviewer, {
        name: "Reviewer",
        ref: "local/reviewer",
        workspaceId: ws(DASH.cf),
        createdAt: T(57),
        instructions:
            "Review the Coder's change: approve it or send it back with a fix list." +
            NOTE,
    });
    bot(FX.planreviewer, {
        name: "Plan Reviewer",
        ref: "local/plan-reviewer",
        workspaceId: ws(DASH.cf),
        createdAt: T(56),
        instructions: "Review Triage's plan before anyone writes code." + NOTE,
    });
    bot(FX.tester, {
        name: "Tester",
        ref: "local/tester",
        workspaceId: ws(DASH.cf),
        createdAt: T(55),
        instructions:
            "Runs the tests when asked. Paused, so it never runs." + NOTE,
        whilePaused: "drop",
    });
    bot(FX.merch, {
        name: "Merchandiser",
        ref: "local/merchandiser",
        workspaceId: ws(DASH.algolia),
        createdAt: T(49),
        instructions:
            "Suggest merchandising rules for the store's top queries." + NOTE,
        whilePaused: "drop",
    });
    for (const [k, d] of Object.entries(DASH)) {
        if (k === "cf") continue;
        bot(`bot_fx_${k}_lead`, {
            name: `${d.name} Lead`,
            role: "lead",
            namedFor: d.name,
            ref: `local/${d.name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/-$/, "")}-lead`,
            workspaceId: ws(d),
            createdAt: T(50),
        });
    }
    return {
        store: {
            bots: out,
            runs: {},
            settings: {
                autoLeads: true,
                background: false,
                startAtLogin: false,
                keepAwake: false,
            },
            teams: {
                [ws(DASH.cf)]: {
                    leadEnabled: true,
                    usesHandoffs: true,
                    takesMcpBots: true,
                    takesMcpTasks: false,
                    declared: [
                        {
                            name: "workRoot",
                            label: "Work folder",
                            type: "folder",
                            description: "The only folder the factory touches.",
                            default: workRoot,
                        },
                        {
                            name: "approvePlans",
                            label: "Approve plans first",
                            type: "boolean",
                            default: true,
                        },
                        {
                            name: "mergeWhenGreen",
                            label: "Merge when CI is green",
                            type: "boolean",
                            default: false,
                        },
                    ],
                    values: {
                        workRoot,
                        approvePlans: true,
                        mergeWhenGreen: false,
                    },
                    testItem: {
                        id: "DASH-234",
                        title: "formatBytes(1024)",
                        source: "fixture",
                    },
                    workflowName: "Fix DASH bugs",
                    lastTest: { jobId: "fixture", at: T(2), passed: true },
                    skills: [],
                },
            },
            pause: { global: false, bots: [FX.tester, FX.triage, FX.merch] },
            samples: {},
        },
    };
}

function jobs(workRoot) {
    const CF = FX.cf;
    const url = (key) => `https://jira.fixture.test/browse/${key}`;
    const branch = (key, slug) => ({
        dir: workRoot,
        branch: `fix/${key}-${slug}`,
    });
    const step = (id, botId, botName, status, start, secs, summary) => ({
        id,
        botId,
        botName,
        status,
        why: null,
        runAt: start,
        startedAt: start,
        endedAt:
            status === "needs-you"
                ? null
                : new Date(Date.parse(start) + secs * 1000).toISOString(),
        summary,
        goalId: null,
        conversationId: null,
    });
    const rec = (
        n,
        { item, title, status, at, endAt = null, steps, workspace = null }
    ) => ({
        id: `job_fxcf${n}`,
        number: n,
        workspaceId: CF,
        leadId: FX.planner,
        leadName: "Planner",
        title,
        request: title,
        startedBy: { kind: "trigger", label: "Triage" },
        conversationId: null,
        status,
        steps,
        createdAt: at,
        updatedAt: endAt || at,
        endedAt: endAt,
        item,
        ...(workspace ? { workspace } : {}),
    });
    const plus = (iso, s) => new Date(Date.parse(iso) + s * 1000).toISOString();
    const J12 = T(3),
        J11 = T(60),
        J10 = T(26 * 60),
        J9 = T(27 * 60);
    return [
        rec(12, {
            item: {
                id: "DASH-251",
                url: url("DASH-251"),
                title: 'formatCount(-1200) shows "-1200"',
                source: "fixture",
            },
            title: 'DASH-251 formatCount(-1200) shows "-1200"',
            status: "needs-you",
            at: J12,
            workspace: branch("DASH-251", "formatcount"),
            steps: [
                step(
                    "step_fx12a",
                    FX.triage,
                    "Triage",
                    "done",
                    J12,
                    21,
                    "Picked up DASH-251 (bug)."
                ),
                step(
                    "step_fx12b",
                    FX.planner,
                    "Planner",
                    "needs-you",
                    plus(J12, 21),
                    0,
                    "Fix negative numbers in formatCount"
                ),
            ],
        }),
        rec(11, {
            item: {
                id: "DASH-251",
                url: url("DASH-251"),
                title: "formatCount(-1200)",
                source: "fixture",
            },
            title: "DASH-251 formatCount(-1200)",
            status: "done",
            at: J11,
            endAt: plus(J11, 30),
            steps: [
                step(
                    "step_fx11a",
                    FX.triage,
                    "Triage",
                    "done",
                    J11,
                    6,
                    "Picked up DASH-251."
                ),
                step(
                    "step_fx11b",
                    FX.coder,
                    "Coder",
                    "done",
                    plus(J11, 6),
                    18,
                    "Changed src/utils/format.js."
                ),
            ],
        }),
        rec(10, {
            item: {
                id: "DASH-247",
                url: url("DASH-247"),
                title: "formatCount(999999)",
                source: "fixture",
            },
            title: "DASH-247 formatCount(999999)",
            status: "failed",
            at: J10,
            endAt: plus(J10, 95),
            steps: [
                step(
                    "step_fx10a",
                    FX.triage,
                    "Triage",
                    "done",
                    J10,
                    15,
                    "Picked up DASH-247 (bug)."
                ),
                step(
                    "step_fx10b",
                    FX.coder,
                    "Coder",
                    "failed",
                    plus(J10, 15),
                    80,
                    "The tests failed."
                ),
            ],
        }),
        rec(9, {
            item: {
                id: "DASH-246",
                url: url("DASH-246"),
                title: "README links",
                source: "fixture",
            },
            title: "DASH-246 README links",
            status: "stopped",
            at: J9,
            endAt: plus(J9, 40),
            steps: [
                step(
                    "step_fx9a",
                    FX.triage,
                    "Triage",
                    "done",
                    J9,
                    12,
                    "Picked up DASH-246."
                ),
                step(
                    "step_fx9b",
                    FX.coder,
                    "Coder",
                    "stopped",
                    plus(J9, 12),
                    28,
                    "Stopped by you."
                ),
            ],
        }),
    ];
}

/**
 * Writes the fixture into a fresh user-data dir (before the app starts).
 * Pass it as launchApp's `seedUserData`.
 *
 * @param {string} ud  the hermetic user-data dir
 * @param {{ jobs?: boolean }} [opts]  jobs: write the four past jobs (default true)
 */
function seedFixture(ud, opts = {}) {
    const DE = path.join(ud, ...APP_DIR);
    const workRoot = path.join(ud, "fsroot", "factory");
    fs.mkdirSync(workRoot, { recursive: true });

    write(path.join(DE, "workspaces.json"), [
        workspace(DASH.cf),
        workspace(DASH.probe),
        workspace(DASH.algolia),
        workspace(DASH.widgets, [
            [
                ["dash.bots.StartJob", 4],
                ["dash.bots.JobRun", 8],
            ],
            [
                ["dash.bots.TalkToBot", 5],
                ["dash.bots.BotActivity", 4],
                ["dash.bots.Team", 3],
            ],
        ]),
    ]);
    write(path.join(DE, "menuItems.json"), []);
    write(path.join(DE, "providers.json"), {});
    write(path.join(DE, "provider-holds.json"), {});
    write(path.join(DE, "themes.json"), THEMES);

    const store = bots(workRoot);
    write(path.join(ud, "dash-bots.json"), store);
    // Each bot's working folder, as the app makes it when it creates a bot
    // (BotStore.workingDir): a run starts in it.
    for (const id of Object.keys(store.store.bots))
        fs.mkdirSync(path.join(ud, "bots", id, "files"), { recursive: true });
    for (const [name, description] of SKILLS) {
        write(
            path.join(ud, "skills", name, "SKILL.md"),
            `---\nname: ${name}\ndescription: "${description}"\n---\n\n# ${name}\n\n${description}\n`
        );
    }
    for (const d of ["jobs", "goals", "bots"])
        fs.mkdirSync(path.join(ud, d), { recursive: true });
    if (opts.jobs !== false) {
        for (const j of jobs(workRoot))
            write(path.join(ud, "jobs", `${j.id}.json`), j);
        write(path.join(ud, "jobs", "numbers.json"), {
            v: 1,
            last: { [FX.cf]: 12 },
        });
    }
    const conv = {
        id: "plan_fx_cf_lead_conversation",
        kind: "question",
        prompt: "What's left on DASH-264?",
        title: "What's left on DASH-264?",
        createdAt: T(30),
        updatedAt: T(29),
        build: null,
        conversation: {
            recipient: {
                botId: FX.planner,
                leadName: "Planner",
                dashboardId: FX.cf,
                dashboardName: "Code Factory",
                dashboardLabel: "Code Factory",
                running: false,
                paused: false,
                overBudget: false,
            },
            messages: [
                {
                    who: "lead",
                    by: "Planner",
                    text: "Morning. DASH-251 came in overnight.",
                    meta: "fixture · no model ran",
                },
                { who: "you", text: "What's left on DASH-264?" },
                {
                    who: "lead",
                    by: "Planner",
                    text: "Nothing started yet.",
                    meta: "fixture · no model ran",
                },
            ],
        },
    };
    write(path.join(ud, "dash-create-recent.json"), {
        store: { entries: { [conv.id]: conv } },
    });
    write(path.join(ud, "dash-scheduler.json"), { tasks: {} });
    write(path.join(ud, "dash-session.json"), {
        recents: [
            { workspaceId: DASH.cf.id, name: DASH.cf.name, openedAt: NOW },
        ],
        sessionState: { openTabIds: [DASH.cf.id], activeTabId: DASH.cf.id },
    });
    // Bots, tests and lead questions run on the fake CLI (no model). A
    // wrapper with node's absolute path, so it starts even when Dash runs
    // it with a bare environment; it logs each run to <ud>/fake-claude.log.
    const wrapper = path.join(ud, "fake-claude");
    write(
        wrapper,
        `#!/bin/sh\nFAKE_CLAUDE_LOG=${JSON.stringify(
            path.join(ud, "fake-claude.log")
        )} exec ${JSON.stringify(process.execPath)} ${JSON.stringify(
            FAKE_CLI
        )} "$@"\n`
    );
    fs.chmodSync(wrapper, 0o755);
    write(path.join(ud, "dash-claude-cli.json"), { path: wrapper });
    write(path.join(ud, "Dashboard", "settings.json"), {
        checkForUpdatesOnLaunch: false,
        schemaVersion: "1",
        debug: false,
        theme: "theme-1",
        // Never open a port: the real Dash uses 3141.
        mcpDashServer: { enabled: false, port: 3199, tools: {} },
    });
}

module.exports = { seedFixture, FX, THEMES, FAKE_CLI };

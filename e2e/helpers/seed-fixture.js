/**
 * The Dash Test fixture as a seed for hermetic e2e launches (the action
 * flows in e2e/flows and the inventory in e2e/inventory).
 *
 *   const { seedFixture, FX } = require("../helpers/seed-fixture");
 *   await launchApp({ hermetic: true, seedUserData: seedFixture });
 *
 * Small and deterministic: the same ids and files every run, no real
 * accounts (fake, labelled values only), nothing that can run on its own.
 *
 * - Dashboards, in this order: Code Factory, Probe, Algolia
 *   merchandising, Code Factory (Dash widgets), Inbox summary. Code
 *   Factory has one empty cell; the fourth holds the five built-in Dash
 *   widgets; Inbox summary holds one Bot results widget, "Unread email
 *   summary", showing Mail summarizer.
 * - Code Factory's team, 7 bots, as the DASH-326 boards draw it (DASH-337,
 *   fix #33: you talk only to the team lead, and Planner is a step bot):
 *   Code Factory lead (the lead, not a step), Triage, Planner, Coder,
 *   Reviewer, Plan Reviewer, Tester. The workflow "Fix DASH bugs", 9 steps:
 *     Triage · check "Ticket has a size and a label" · Planner ·
 *     stop "You approve the plan" · Coder · check "Lint passes" ·
 *     Reviewer · check "Review approved" · stop "You approve opening the PR"
 *   Plan Reviewer and Tester are on the team, off the line.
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
 * Added for the DASH-326 screen map stories (DASH-328), names as the
 * stories have them:
 * - Bots, all paused ("while paused: drop"), no triggers, no schedules:
 *   Catalog checker (Algolia merchandising, skill catalog-rules, tools
 *   Algolia), Mail summarizer (Inbox summary, skill summaries, tools
 *   Gmail (Claude), read-only), Docs helper (on no dashboard, skill
 *   release-notes, tools trops); Inbox summary's lead (made like the
 *   others), and its team's workflow name "Inbox summary".
 * - Skills catalog-rules and merch-playbook (12 in all).
 * - Providers: trops and trops-reviewer (GitHub), personal (Gmail),
 *   databake (Jira), Algolia (set up, needs its API key), and the LLM
 *   connectors Gmail (Claude) and Atlassian (Claude). Keys are sealed by
 *   the app (safeStorage), so only Algolia's keyless entry is on disk at
 *   launch; `await seedProviders(page)` saves them all after launch.
 * - Widget packages in <userData>/widgets + registry.json: @trops/jira
 *   2.1.0 (Open tickets, Ticket detail), @trops/github 1.2.0 (Pull
 *   requests), @trops/slack 1.0.4 (Channel digest; no Slack provider),
 *   @acme/sprint-charts 0.4.0 (Sprint burndown; loaded in place from
 *   <userData>/fsroot/acme-sprint-charts; fails its checks: it reaches
 *   mainApi.bots), @ai-built/releasechecklist and @ai-built/fsprobe2film,
 *   fsprobe2read, fsprobe2text; and the draft "Deploy status".
 * - REGISTRY_PACKAGES for the mock registry (registerFixtureRegistry):
 *   @trops/github at 1.3.0, so an update shows against the installed 1.2.0.
 *
 * Ported from the Dash Test fixture (side-session verify/fixture/seed.js
 * plus what its reset.sh restores: themes and settings).
 */
const fs = require("fs");
const path = require("path");

const NOW = "2026-12-08T09:00:00.000Z";
const T = (min) => new Date(Date.parse(NOW) - min * 60000).toISOString();
// When the seed's packages were installed. The Add panel's "Recently
// created" keeps only packages installed in the last 14 days of the real
// clock (recentlyCreated.js), so a fixed date ages out: T(60 * 24) dropped
// every seed package from it on 2026-12-21 and failed DASH-331's stories.
// A day before the run keeps them in, whatever day the run is.
const INSTALLED_AT = new Date(Date.now() - 24 * 60 * 60000).toISOString();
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
    inbox: { id: 1797000000005, name: "Inbox summary", at: T(5) },
};

// Ids the flows use.
const FX = {
    cf: String(DASH.cf.id),
    probe: String(DASH.probe.id),
    algolia: String(DASH.algolia.id),
    widgets: String(DASH.widgets.id),
    cfLead: "bot_fx_cf_lead",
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
    inbox: String(DASH.inbox.id),
    inboxLead: "bot_fx_inbox_lead",
    mail: "bot_fx_inbox_mail",
    catalog: "bot_fx_algolia_catalog",
    docs: "bot_fx_docs_helper",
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
    // From the Settings › Skills story (DASH-326); its built-in skills ship
    // with Dash and aren't seeded.
    [
        "catalog-rules",
        "When checking an Algolia catalog for products that break the merchandising rules",
        "1. List the products in the index.\n2. Flag any that break a rule in the playbook.",
    ],
    [
        "merch-playbook",
        "When changing merchandising rules or boosting products in Algolia",
        "Boost new arrivals for 14 days. Never bury a product that's on sale.",
    ],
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
// A widget is its component key, or { component, userPrefs }.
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
        ...widgets.map((w0, i) => {
            const w = typeof w0 === "string" ? w0 : w0.component;
            return cell(i + 2, d.id, {
                component: w,
                componentName: w,
                hasChildren: 0,
                canHaveChildren: false,
                parent: 1,
                type: "widget",
                uuid: `${d.id}-${w}-${i + 2}`,
                grid: null,
                ...(typeof w0 === "string" ? {} : { userPrefs: w0.userPrefs }),
            });
        }),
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

// Today at 10:42 and 09:15, and yesterday (the boards' times).
function boardRoutes() {
    const at = (days, h, m) => {
        const d = new Date();
        d.setDate(d.getDate() - days);
        d.setHours(h, m, 0, 0);
        return d.toISOString();
    };
    return [
        {
            id: "route_fx_1",
            task: "Add a stock ticker widget",
            from: "Claude Desktop",
            at: at(0, 10, 42),
            team: { id: String(DASH.widgets.id), name: DASH.widgets.name },
        },
        {
            id: "route_fx_2",
            task: "Make a bot for my reading list",
            from: "Claude Code",
            at: at(0, 9, 15),
            ambiguous: [DASH.cf.name, DASH.probe.name],
        },
        {
            id: "route_fx_3",
            task: "Book a table for Friday",
            from: "Claude Desktop",
            at: at(1, 18, 30),
            none: true,
        },
    ];
}

function bots(workRoot) {
    const out = {};
    const bot = (id, def) => {
        out[id] = { ...BASE_BOT, ...def, id };
    };
    const ws = (d) => String(d.id);
    // The lead you talk to (Frame.js CODE_TEAM "Code Factory lead"): not a
    // step of the workflow.
    bot(FX.cfLead, {
        name: "Code Factory lead",
        role: "lead",
        namedFor: "Code Factory",
        ref: "local/code-factory-lead",
        workspaceId: ws(DASH.cf),
        createdAt: T(61),
    });
    bot(FX.planner, {
        name: "Planner",
        ref: "local/planner",
        workspaceId: ws(DASH.cf),
        createdAt: T(60),
        instructions:
            "Plan the change from Triage's handoff in {workRoot}: which files, which tests. Never change any file." +
            NOTE,
        subscriptions: [after(FX.triage, "Triage")],
        // The stop is on while "Approve plans" is (the boards' Dry run
        // option "Approve plans: Ask me / Auto-approve").
        checks: checksOf({
            id: "step_c1",
            kind: "you",
            name: "You approve the plan",
            when: "{approvePlans}",
        }),
    });
    bot(FX.triage, {
        name: "Triage",
        ref: "local/triage",
        // Its package says it needs Slack (DASH-335): no Slack account
        // yet, so Connections lists Slack with Triage Required.
        providers: [{ type: "slack" }],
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
            "Make the planned change in the job's workspace under {workRoot}, with tests." +
            NOTE,
        subscriptions: [after(FX.planner, "Planner", "local/planner")],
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
        subscriptions: [after(FX.coder, "Coder")],
        checks: checksOf(
            {
                id: "step_c1",
                kind: "check",
                name: "Review approved",
                // The board's "If it fails → Send back → To: Coder" (DASH-337).
                backTo: FX.coder,
                check: {
                    kind: "rules",
                    rules: [
                        { type: "required", field: "input.answer", on: true },
                    ],
                },
            },
            {
                id: "step_c2",
                kind: "you",
                name: "You approve opening the PR",
            }
        ),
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
    // From the DASH-326 screen map stories (Bots.js ALL_BOTS). Paused, no
    // triggers, like Merchandiser.
    bot(FX.catalog, {
        name: "Catalog checker",
        ref: "local/catalog-checker",
        workspaceId: ws(DASH.algolia),
        createdAt: T(48),
        instructions: "Checks product data for gaps." + NOTE,
        skills: ["catalog-rules"],
        mcpServers: ["Algolia"],
        whilePaused: "drop",
    });
    bot(FX.mail, {
        name: "Mail summarizer",
        ref: "local/mail-summarizer",
        workspaceId: ws(DASH.inbox),
        createdAt: T(47),
        instructions:
            "# Mail summarizer\n\nReads my unread email and writes a short summary:\none line per message that needs me, then a count of the rest." +
            NOTE,
        skills: ["summaries"],
        mcpServers: ["Gmail (Claude)"],
        toolSelections: { "Gmail (Claude)": GMAIL_CONNECTOR_READ },
        whilePaused: "drop",
    });
    bot(FX.docs, {
        name: "Docs helper",
        ref: "local/docs-helper",
        // Not on a dashboard: it uses the default GitHub account.
        workspaceId: null,
        createdAt: T(46),
        instructions: "Keeps READMEs current." + NOTE,
        skills: ["release-notes"],
        mcpServers: ["trops"],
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
            // The Dash Lead's Routed via MCP, as the Dash team's Team page
            // board draws it (DASH-340, C5): sent, asked back, no team.
            // Kept as plain JSON (the store opens plain values as they are).
            // Stored oldest first; the app lists newest first.
            mcpRoutes: JSON.stringify(boardRoutes().reverse()),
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
                            label: "Approve plans",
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
                [ws(DASH.inbox)]: {
                    leadEnabled: true,
                    workflowName: "Inbox summary",
                },
            },
            pause: {
                global: false,
                bots: [
                    FX.tester,
                    FX.triage,
                    FX.merch,
                    FX.catalog,
                    FX.mail,
                    FX.docs,
                ],
            },
            samples: {},
        },
    };
}

// ---- Providers (Settings › Providers & tools story, AppProviders.js) --------
//
// dash-core keeps each provider's key sealed with Electron's safeStorage
// (providerController.saveProvider: `credentials` is
// safeStorage.encryptString(JSON) in base64), and listProviders skips any
// entry it can't decrypt. A seed written before the app starts can't seal
// them, so the providers are saved through the running app instead:
// `await seedProviders(page)` after launch (window.mainApi.providers
// .saveProvider, as provider-resolution-layering.spec.js does). The values
// are fake and say so. Algolia is the exception that starts on disk: an
// entry with no key and `needsSetup` (what a profile load leaves), which
// saveProvider keeps while the key stays empty ("Needs your key").
const FAKE = "fixture-not-a-token";
const GITHUB_TOOLS = [
    "create_or_update_file",
    "search_repositories",
    "create_repository",
    "get_file_contents",
    "push_files",
    "create_issue",
    "create_pull_request",
    "fork_repository",
    "create_branch",
    "list_commits",
    "list_issues",
    "update_issue",
    "add_issue_comment",
    "search_code",
    "search_issues",
    "search_users",
    "get_issue",
    "get_pull_request",
    "list_pull_requests",
    "create_pull_request_review",
    "merge_pull_request",
    "get_pull_request_files",
    "get_pull_request_status",
    "update_pull_request_branch",
    "get_pull_request_comments",
    "get_pull_request_reviews",
];
const readOnly = (tools) => tools.filter((t) => /^(get|list|search)/.test(t));
const GMAIL_CONNECTOR_READ = [
    "search_threads",
    "get_thread",
    "get_message",
    "list_labels",
    "list_drafts",
];
const ATLASSIAN_CONNECTOR_READ = [
    "search",
    "getJiraIssue",
    "getConfluencePage",
];
const GITHUB_MCP = {
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-github"],
    envMapping: { GITHUB_PERSONAL_ACCESS_TOKEN: "token" },
};
const ALGOLIA_MCP = {
    transport: "streamable_http",
    url: "{{url}}",
    headerTemplate: { Authorization: "Bearer {{apiKey}}" },
};

/** In the order saveProvider gets them (the last default of a type wins). */
const PROVIDERS = [
    {
        name: "trops",
        type: "github",
        providerClass: "mcp",
        credentials: { token: FAKE },
        mcpConfig: GITHUB_MCP,
        allowedTools: null,
        isDefaultForType: true,
    },
    {
        name: "trops-reviewer",
        type: "github",
        providerClass: "mcp",
        credentials: { token: FAKE },
        mcpConfig: GITHUB_MCP,
        allowedTools: [
            ...readOnly(GITHUB_TOOLS),
            "add_issue_comment",
            "create_pull_request_review",
        ],
        isDefaultForType: false,
    },
    {
        name: "personal",
        type: "gmail",
        providerClass: "mcp",
        // A path that doesn't exist: nothing can sign in with it.
        credentials: { oauthKeysPath: "/fixture/not-a-keys-file.json" },
        mcpConfig: {
            transport: "stdio",
            command: "npx",
            args: ["-y", "@gongrzhe/server-gmail-autoauth-mcp"],
        },
        allowedTools: null,
        isDefaultForType: true,
    },
    {
        // No Jira server in Dash's catalog: a custom MCP provider.
        name: "databake",
        type: "jira",
        providerClass: "mcp",
        credentials: {
            url: "https://databake.atlassian.net",
            email: "bots@databake.example",
            apiToken: FAKE,
        },
        mcpConfig: {
            transport: "stdio",
            command: "uvx",
            args: ["mcp-atlassian"],
            envMapping: {
                JIRA_URL: "url",
                JIRA_USERNAME: "email",
                JIRA_API_TOKEN: "apiToken",
            },
        },
        allowedTools: null,
        isDefaultForType: true,
    },
    {
        // Set up, missing its key: starts on disk with needsSetup (below).
        name: "Algolia",
        type: "algolia",
        providerClass: "mcp",
        credentials: {
            url: "https://mcp.algolia.com/1/merchandising/mcp",
            apiKey: "",
        },
        mcpConfig: ALGOLIA_MCP,
        allowedTools: null,
        isDefaultForType: true,
    },
    {
        name: "Gmail (Claude)",
        type: "claude-connector",
        providerClass: "connector",
        credentials: {},
        mcpConfig: { transport: "claude-connector", server: "claude.ai Gmail" },
        allowedTools: GMAIL_CONNECTOR_READ,
    },
    {
        name: "Atlassian (Claude)",
        type: "claude-connector",
        providerClass: "connector",
        credentials: {},
        mcpConfig: {
            transport: "claude-connector",
            server: "claude.ai Atlassian",
        },
        allowedTools: ATLASSIAN_CONNECTOR_READ,
    },
];

/** What providers.json holds before launch: Algolia, waiting for its key. */
function providersOnDisk() {
    const a = PROVIDERS.find((p) => p.name === "Algolia");
    return {
        [a.name]: {
            type: a.type,
            providerClass: a.providerClass,
            mcpConfig: a.mcpConfig,
            isDefaultForType: true,
            needsSetup: true,
            dateCreated: T(70),
            dateUpdated: T(70),
        },
    };
}

/**
 * Save the fixture's providers through the running app (their keys must be
 * sealed by it). Call after launchApp; reloads the window so every screen
 * reads them.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<object[]>} saveProvider's answers, in order
 */
/**
 * Linux CI runners have no keychain, so safeStorage can't encrypt and the
 * app refuses to save provider keys. In that case only, swap the app's
 * safeStorage for a plain one (main process, this test app only) so
 * seedProviders can save the fixture's accounts. Returns true if swapped.
 */
async function plainKeychainIfMissing(electronApp) {
    return electronApp.evaluate(({ safeStorage }) => {
        if (safeStorage.isEncryptionAvailable()) return false;
        const tag = "e2e-plain:";
        const set = (k, fn) =>
            Object.defineProperty(safeStorage, k, {
                value: fn,
                configurable: true,
                writable: true,
            });
        set("isEncryptionAvailable", () => true);
        set("encryptString", (text) => Buffer.from(tag + String(text)));
        set("decryptString", (buf) =>
            Buffer.from(buf).toString().replace(tag, "")
        );
        return true;
    });
}

// A provider saved or removed through the running app (as seedProviders
// does), for a story that needs one the global seed doesn't have.
async function saveProviderNow(page, p) {
    return page.evaluate(
        async ({ appId, p }) =>
            window.mainApi.providers.saveProvider(
                appId,
                p.name,
                p.type,
                p.credentials,
                p.providerClass,
                p.mcpConfig || null,
                p.allowedTools || null,
                null,
                !!p.isDefaultForType
            ),
        { appId: APP_DIR.slice(1).join("/"), p }
    );
}
async function deleteProviderNow(page, name) {
    return page.evaluate(
        async ({ appId, name }) =>
            window.mainApi.providers.deleteProvider(appId, name),
        { appId: APP_DIR.slice(1).join("/"), name }
    );
}

async function seedProviders(page, { reload = true } = {}) {
    const out = await page.evaluate(
        async ({ appId, list }) => {
            const res = [];
            for (const p of list) {
                res.push(
                    await window.mainApi.providers.saveProvider(
                        appId,
                        p.name,
                        p.type,
                        p.credentials,
                        p.providerClass,
                        p.mcpConfig || null,
                        p.allowedTools || null,
                        null,
                        p.isDefaultForType
                    )
                );
            }
            return res;
        },
        { appId: APP_DIR.slice(1).join("/"), list: PROVIDERS }
    );
    const bad = out.find((r) => !r || r.error);
    if (bad) throw new Error(`seedProviders: ${bad && bad.message}`);
    if (reload) {
        await page.reload();
        await page.waitForSelector("#root > *", { timeout: 30000 });
    }
    return out;
}

/**
 * Algolia still needs its key after seedProviders (the boards' "Needs key",
 * Finish setup). saveProvider drops `needsSetup` once any credential has a
 * value, and the fixture's Algolia has its URL, so it's put back on disk
 * (main process) and the window reloaded. Call after seedProviders.
 */
async function algoliaNeedsKey(electronApp, page) {
    await electronApp.evaluate(({ app }, dir) => {
        const req = globalThis.__e2eRequire || process.mainModule.require;
        const fs = req("fs");
        const path = req("path");
        const f = path.join(app.getPath("userData"), ...dir, "providers.json");
        const all = JSON.parse(fs.readFileSync(f, "utf8"));
        if (all.Algolia && !all.Algolia.needsSetup) {
            all.Algolia.needsSetup = true;
            fs.writeFileSync(f, JSON.stringify(all, null, 2), { mode: 0o600 });
        }
    }, APP_DIR);
    await page.reload();
    await page.waitForSelector("#root > *", { timeout: 30000 });
}

// ---- Widgets (Settings › Widgets story, AppWidgets.js PACKAGES) -------------
//
// dash-core's widget registry (electron/widgetRegistry.js) keeps installed
// packages in <userData>/widgets/<@scope>/<name>/ and lists them in
// <userData>/widgets/registry.json ({ widgets: [[id, entry], ...] }, as
// saveRegistry writes it). At startup checkInstalled() checks each listed
// package with the app's gate (public/lib/installGate.cjs) and records
// entry.checks; a package that fails stays installed, flagged. Packages ship
// source only (widgets/<Name>.js + <Name>.dash.js): Dash builds them when a
// widget is first shown. The Widget Builder's drafts are
// <userData>/Dashboard/widget-drafts.json plus their package in
// widgets/@ai-built/draft-<id>/ with `dash.draft: true` (public/
// widgetDrafts.cjs); a draft folder is registered without checks.
const wdef = (name, displayName, description, more = {}) => ({
    name,
    displayName,
    description,
    icon: "puzzle-piece",
    providers: [],
    events: [],
    eventHandlers: [],
    settings: [],
    ...more,
});
const jiraP = [{ type: "jira", providerClass: "mcp", required: true }];

const PACKAGES = [
    {
        id: "@trops/jira",
        version: "2.1.0",
        source: "registry",
        description:
            "Jira on your dashboard: a filtered list of tickets, and one ticket in full.",
        widgets: [
            wdef(
                "OpenTickets",
                "Open tickets",
                "Tickets from a Jira filter, with where each stands.",
                {
                    providers: jiraP,
                    settings: ["Jira filter", "Show"],
                    events: ["ticketSelected"],
                }
            ),
            wdef(
                "TicketDetail",
                "Ticket detail",
                "One ticket in full: its summary, status and latest comments.",
                {
                    providers: jiraP,
                    settings: ["Ticket"],
                    eventHandlers: ["showTicket"],
                }
            ),
        ],
    },
    {
        // The mock registry has 1.3.0 (REGISTRY_PACKAGES).
        id: "@trops/github",
        version: "1.2.0",
        source: "registry",
        description: "Pull requests from your GitHub repos, with their checks.",
        widgets: [
            wdef(
                "PullRequests",
                "Pull requests",
                "Open and recent pull requests, and where each stands.",
                {
                    providers: [
                        {
                            type: "github",
                            providerClass: "mcp",
                            required: true,
                        },
                    ],
                    settings: ["Repos"],
                    events: ["prSelected"],
                    eventHandlers: ["showTicket"],
                }
            ),
        ],
    },
    {
        // No Slack provider in the fixture: its provider isn't set up.
        id: "@trops/slack",
        version: "1.0.4",
        source: "registry",
        description: "Slack channels on your dashboard.",
        widgets: [
            wdef(
                "ChannelDigest",
                "Channel digest",
                "The latest messages in a channel you pick.",
                {
                    providers: [
                        { type: "slack", providerClass: "mcp", required: true },
                    ],
                    settings: ["Channel"],
                }
            ),
        ],
    },
    {
        // Loaded in place from a folder; fails its checks: its code reaches
        // mainApi.bots (never called — nothing renders it).
        id: "@acme/sprint-charts",
        version: "0.4.0",
        source: "folder",
        description: "Sprint charts from Jira boards.",
        startsBots: true,
        widgets: [
            wdef(
                "SprintBurndown",
                "Sprint burndown",
                "Points left in the sprint, day by day.",
                { providers: jiraP, settings: ["Board"] }
            ),
        ],
    },
    {
        id: "@ai-built/releasechecklist",
        version: "1.0.0",
        source: "ai",
        builtAt: NOW,
        description:
            "What's left before a release: changelog, version, CI and notes.",
        widgets: [
            wdef(
                "ReleaseChecklist",
                "Release checklist",
                "What's left before a release, ticked off as it's done."
            ),
        ],
    },
    ...[
        ["fsprobe2film", "FsProbe2Film", "Fs Probe 2 Film"],
        ["fsprobe2read", "FsProbe2Read", "Fs Probe 2 Read"],
        ["fsprobe2text", "FsProbe2Text", "Fs Probe 2 Text"],
    ].map(([pkg, name, title]) => ({
        id: `@ai-built/${pkg}`,
        version: "1.0.0",
        source: "ai",
        builtAt: T(17 * 60),
        description: "Reads files in a folder you pick.",
        widgets: [
            wdef(name, title, "Reads files in a folder you pick.", {
                settings: ["Folder"],
            }),
        ],
    })),
];
const DRAFT = {
    id: "draft-fxdeploystatus",
    widget: wdef(
        "DeployStatus",
        "Deploy status",
        "Where each environment's last deploy stands."
    ),
};

function widgetSource(pkg, w) {
    const [scope, packageName] = pkg.id.slice(1).split("/");
    const userConfig = {
        title: {
            type: "text",
            defaultValue: w.displayName,
            displayName: "Title",
            required: false,
        },
    };
    for (const s of w.settings) {
        userConfig[
            s
                .replace(/[^A-Za-z0-9]+(.)?/g, (_, c) =>
                    c ? c.toUpperCase() : ""
                )
                .replace(/^./, (c) => c.toLowerCase())
        ] = {
            type: "text",
            defaultValue: "",
            displayName: s,
            required: false,
        };
    }
    const config = {
        packageName,
        scope,
        id: `${scope}.${packageName}.${w.name}`,
        name: w.name,
        displayName: w.displayName,
        canHaveChildren: false,
        workspace: `${packageName}-workspace`,
        package: packageName,
        author: scope,
        icon: w.icon,
        description: w.description,
        type: "widget",
        events: w.events,
        eventHandlers: w.eventHandlers,
        providers: w.providers,
        userConfig,
    };
    const dash = `import ${w.name} from "./${
        w.name
    }";\n\nexport default ${JSON.stringify(config, null, 4).replace(
        /\n\}$/,
        `,\n    "component": ${w.name}\n}`
    )};\n`;
    // Fixture widgets show a line of text; none calls a provider or a bot
    // (sprint-charts holds a call it never makes, so its checks fail).
    const bots = pkg.startsBots
        ? `\n// Never called: it's here so the package fails its checks.\nexport const startSprintBot = () => window.mainApi.bots.run("bot_fx_none");\n`
        : "";
    const js = `import React from "react";\nimport { Panel } from "@trops/dash-react";\n${bots}\nconst ${
        w.name
    } = ({ title = ${JSON.stringify(
        w.displayName
    )}, ...rest }) => (\n    <Panel {...rest}>\n        <div className="p-3">\n            <h3 className="text-sm font-semibold">{title}</h3>\n            <p className="text-xs">${
        w.description
    } (Fixture widget: no data.)</p>\n        </div>\n    </Panel>\n);\n\nexport default ${
        w.name
    };\n`;
    return { js, dash };
}

// The connection each service's widgets were built with, kept in their
// package as Dash's own build keeps it: Dash refuses a widget that doesn't
// say which one it is.
const BUILT_WITH = {
    jira: "mcp-atlassian",
    github: "@modelcontextprotocol/server-github",
    slack: "slack-mcp-server",
    gmail: "@gongrzhe/server-gmail-autoauth-mcp",
};
const builtWith = (pkg) => {
    const out = {};
    for (const w of pkg.widgets) {
        for (const p of w.providers || []) {
            if (p.providerClass !== "mcp" || !BUILT_WITH[p.type]) continue;
            out[w.name] = { ...out[w.name], [p.type]: BUILT_WITH[p.type] };
        }
    }
    return Object.keys(out).length ? out : null;
};

function writePackage(dir, pkg, { draft = false } = {}) {
    const [scope, name] = pkg.id.slice(1).split("/");
    const connectors = builtWith(pkg);
    const dash = {
        ...(draft ? { draft: true } : {}),
        ...(connectors ? { connectors } : {}),
    };
    write(path.join(dir, "package.json"), {
        name: pkg.id,
        version: pkg.version,
        description: pkg.description || "",
        author: scope,
        main: `widgets/${pkg.widgets[0].name}.js`,
        ...(Object.keys(dash).length ? { dash } : {}),
    });
    if (!draft) {
        write(path.join(dir, "dash.json"), {
            name,
            scope,
            displayName: pkg.widgets.map((w) => w.displayName).join(", "),
            version: pkg.version,
            description: pkg.description,
            author: scope,
            ...(pkg.builtAt ? { builtAt: pkg.builtAt } : {}),
            widgets: pkg.widgets.map(({ settings, ...w }) => w),
        });
    }
    for (const w of pkg.widgets) {
        const { js, dash } = widgetSource(pkg, w);
        write(path.join(dir, "widgets", `${w.name}.js`), js);
        write(path.join(dir, "widgets", `${w.name}.dash.js`), dash);
    }
}

/** The installed packages, a draft, and registry.json listing them. */
function seedWidgets(ud) {
    const root = path.join(ud, "widgets");
    const entries = [];
    for (const pkg of PACKAGES) {
        const [scope] = pkg.id.slice(1).split("/");
        // A folder package runs from the user's own folder (loaded in place).
        const dir =
            pkg.source === "folder"
                ? path.join(ud, "fsroot", "acme-sprint-charts")
                : path.join(root, ...pkg.id.split("/"));
        writePackage(dir, pkg);
        const widgets = pkg.widgets.map(({ settings, ...w }) => w);
        entries.push([
            pkg.id,
            {
                name: pkg.id,
                packageId: pkg.id,
                scope,
                path: dir,
                version: pkg.version,
                displayName: widgets.map((w) => w.displayName).join(", "),
                description: pkg.description,
                author: scope,
                widgets,
                componentNames: widgets.map((w) => w.name),
                registeredAt: INSTALLED_AT,
                installSource: pkg.source === "registry" ? "registry" : "local",
                ...(pkg.builtAt ? { builtAt: pkg.builtAt } : {}),
            },
        ]);
    }
    write(path.join(root, "registry.json"), {
        lastUpdated: T(60 * 24),
        widgets: entries,
        _scopeMigrated: true,
    });
    // The draft: found on disk and registered at startup (drafts aren't
    // checked); widget-drafts.json is what Resume / Delete read.
    const draftDir = path.join(root, "@ai-built", DRAFT.id);
    writePackage(
        draftDir,
        {
            id: `@ai-built/${DRAFT.id}`,
            version: "0.0.0",
            widgets: [DRAFT.widget],
        },
        { draft: true }
    );
    write(path.join(ud, "Dashboard", "widget-drafts.json"), {
        drafts: [
            {
                id: DRAFT.id,
                name: DRAFT.widget.displayName,
                componentName: DRAFT.widget.name,
                packageDir: draftDir,
                messages: [],
                createdAt: Date.parse(T(90)),
                updatedAt: Date.parse(T(80)),
                schemaVersion: 2,
            },
        ],
    });
}

// ---- The registry (Browse registry story, AppWidgets.js REGISTRY) -----------
//
// For e2e/helpers/mock-registry.js: `registerFixtureRegistry(registerPackage)`
// before launch, with DASH_REGISTRY_API_URL pointing at the mock. Index
// entries only (no download zips): enough for Browse and for
// "@trops/github 1.3.0 available" against the installed 1.2.0.
const REGISTRY_PACKAGES = [
    ["jira", "2.1.0", "Jira", ["jira", "tickets"], PACKAGES[0]],
    ["github", "1.3.0", "GitHub", ["github", "code"], PACKAGES[1]],
    ["slack", "1.0.4", "Slack", ["slack", "chat"], PACKAGES[2]],
    [
        "google-calendar",
        "1.1.0",
        "Google Calendar",
        ["calendar", "google"],
        {
            description:
                "Your calendar on a dashboard: today, and what's next.",
            widgets: [
                wdef("Today", "Today", "Today's events, the next one first."),
                wdef(
                    "NextMeeting",
                    "Next meeting",
                    "Your next meeting and who's in it."
                ),
            ],
        },
    ],
    [
        "algolia",
        "2.0.1",
        "Algolia",
        ["algolia", "search", "analytics"],
        {
            description: "Search analytics from your Algolia indices.",
            widgets: [
                wdef(
                    "TopSearches",
                    "Top searches",
                    "What people search for most."
                ),
                wdef(
                    "NoResultSearches",
                    "No-result searches",
                    "Searches that found nothing."
                ),
                wdef(
                    "SearchAnalytics",
                    "Search analytics",
                    "Searches, clicks and conversions."
                ),
            ],
        },
    ],
].map(([name, version, displayName, tags, src]) => ({
    type: "widget",
    scope: "trops",
    name,
    version,
    metadata: {
        displayName,
        description: src.description,
        author: "trops",
        category: "general",
        tags,
        widgets: src.widgets.map((w) => ({
            name: w.name,
            displayName: w.displayName,
            description: w.description,
        })),
    },
}));
REGISTRY_PACKAGES.push(
    {
        type: "widget",
        scope: "community",
        name: "weather",
        version: "0.9.2",
        metadata: {
            displayName: "Weather",
            description: "The weather where you are.",
            author: "community",
            category: "general",
            tags: ["weather"],
            widgets: [{ name: "Weather", displayName: "Weather" }],
        },
    },
    {
        type: "widget",
        scope: "acme",
        name: "kiosk-clock",
        version: "1.0.0",
        metadata: {
            displayName: "Kiosk clock",
            description: "A full-screen clock for a wall display.",
            author: "acme",
            category: "general",
            tags: ["clock"],
            widgets: [{ name: "Clock", displayName: "Clock" }],
        },
    }
);

/** Register the fixture's registry packages with the mock registry. */
function registerFixtureRegistry(registerPackage) {
    for (const p of REGISTRY_PACKAGES) registerPackage(p);
}

// DASH-339: job #10's Coder step keeps a checks job: Lint passes failed
// on each of its 3 tries, its output kept (the Jobs screen's step log).
const FX10_GOAL = "goal_fx10coder";
// A day ago, so it always reads "Yesterday": 26 hours ago was two days back
// between midnight and 2 AM, which moved the picture's buttons.
const J10_AT = () => Date.now() - 24 * 60 * 60 * 1000;
function fx10Goal(at) {
    const flow = {
        kind: "bot-checks",
        botId: FX.coder,
        onFail: "retry",
        handsOn: "answer",
        maxRounds: 3,
        steps: [
            { id: "step_work", kind: "bot", name: "Coder", botId: FX.coder },
            {
                id: "step_c1",
                kind: "check",
                name: "Lint passes",
                check: { kind: "command" },
            },
        ],
    };
    const LINT =
        "src/utils/format.js\n  14:9  error  'rounded' is assigned a value but never used  no-unused-vars\n\n✖ 1 problem (1 error, 0 warnings)";
    const history = [];
    for (let r = 1; r <= 3; r++) {
        history.push({
            stepId: "step_work",
            status: "passed",
            said: "bot",
            botName: "Coder",
            round: r,
            at: at + r * 20000,
            output: { answer: "Changed src/utils/format.js." },
        });
        history.push({
            stepId: "step_c1",
            status: "failed",
            by: "dash",
            said: "dash",
            round: r,
            at: at + r * 20000 + 5000,
            summary: "npm run lint failed (exit code 1).",
            evidence: [
                { label: "exit code", value: "1" },
                { label: "output", value: LINT },
            ],
        });
    }
    return [
        [
            "goal.json",
            {
                id: FX10_GOAL,
                workspaceId: FX.cf,
                title: "Coder · DASH-247 formatCount(999999)",
                status: "closed",
                closed: true,
                source: { kind: "bot", label: "Coder", ref: FX.coder },
                createdAt: at,
                updatedAt: at + 80000,
                flow,
            },
        ],
        [
            "tasks/task_fx10coder.json",
            {
                id: "task_fx10coder",
                goalId: FX10_GOAL,
                title: "DASH-247 formatCount(999999)",
                status: "closed",
                round: 3,
                maxRounds: 3,
                stepId: "step_c1",
                holder: null,
                history,
            },
        ],
    ];
}

// Planner run by itself, not part of a job: its first try had no handoff,
// its second passed. Three hours before the seed's NOW, so between jobs #11
// and #10.
const OWN_RUN = "goal_fxownrun";
function ownRunGoal() {
    const at = Date.parse(T(180));
    const work = (r, answer) => ({
        stepId: "step_work",
        status: "passed",
        said: "bot",
        botName: "Planner",
        round: r,
        at: at + r * 20000,
        output: { answer },
    });
    const check = (r, status, summary) => ({
        stepId: "step_h",
        status,
        by: "dash",
        said: "dash",
        round: r,
        at: at + r * 20000 + 1000,
        summary,
    });
    return [
        [
            "goal.json",
            {
                id: OWN_RUN,
                workspaceId: FX.cf,
                title: "Planner: its run",
                status: "done",
                source: { kind: "manual" },
                createdAt: at,
                updatedAt: at + 41000,
                flow: {
                    kind: "bot-checks",
                    botId: FX.planner,
                    onFail: "retry",
                    handsOn: "answer",
                    maxRounds: 3,
                    steps: [
                        {
                            id: "step_work",
                            kind: "bot",
                            name: "Planner",
                            botId: FX.planner,
                        },
                        {
                            id: "step_h",
                            kind: "check",
                            name: "Handoff",
                            check: { kind: "handoff" },
                        },
                    ],
                },
            },
        ],
        [
            "tasks/task_fxownrun.json",
            {
                id: "task_fxownrun",
                goalId: OWN_RUN,
                title: "Plan the week",
                status: "done",
                round: 2,
                maxRounds: 3,
                stepId: "step_h",
                holder: null,
                history: [
                    work(1, "A first plan, without its handoff."),
                    check(1, "failed", "Your answer has no handoff."),
                    work(2, "The plan, with its handoff."),
                    check(2, "passed", "Has its handoff."),
                ],
            },
        ],
    ];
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
        leadId: FX.cfLead,
        leadName: "Code Factory lead",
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
                {
                    ...step(
                        "step_fx10b",
                        FX.coder,
                        "Coder",
                        "failed",
                        plus(J10, 15),
                        80,
                        "The tests failed."
                    ),
                    // DASH-339: its checks job (Lint passes failed on try
                    // 3 of 3) and its handoff, for the Jobs screen's step log.
                    goalId: FX10_GOAL,
                    handoff: {
                        status: "failed",
                        summary: "Round 999999 to 1M in formatCount",
                        files_changed: ["src/utils/format.js"],
                    },
                },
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
 * @param {{ jobs?: boolean, ownRun?: boolean }} [opts]  jobs: write the four
 *   past jobs (default true); ownRun: also a bot's own run (default false)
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
        workspace(DASH.inbox, [
            [
                [
                    {
                        component: "dash.bots.BotResults",
                        userPrefs: {
                            title: "Unread email summary",
                            botId: FX.mail,
                        },
                    },
                    12,
                ],
            ],
        ]),
    ]);
    write(path.join(DE, "menuItems.json"), []);
    write(path.join(DE, "providers.json"), providersOnDisk());
    write(path.join(DE, "provider-holds.json"), {});
    write(path.join(DE, "themes.json"), THEMES);

    const store = bots(workRoot);
    write(path.join(ud, "dash-bots.json"), store);
    // Each bot's working folder, as the app makes it when it creates a bot
    // (BotStore.workingDir): a run starts in it.
    for (const id of Object.keys(store.store.bots))
        fs.mkdirSync(path.join(ud, "bots", id, "files"), { recursive: true });
    for (const [name, description, body = description] of SKILLS) {
        write(
            path.join(ud, "skills", name, "SKILL.md"),
            `---\nname: ${name}\ndescription: "${description}"\n---\n\n# ${name}\n\n${body}\n`
        );
    }
    seedWidgets(ud);
    for (const d of ["jobs", "goals", "bots"])
        fs.mkdirSync(path.join(ud, d), { recursive: true });
    if (opts.jobs !== false) {
        for (const j of jobs(workRoot))
            write(path.join(ud, "jobs", `${j.id}.json`), j);
        for (const [file, rec] of fx10Goal(J10_AT()))
            write(path.join(ud, "goals", FX10_GOAL, file), rec);
        write(path.join(ud, "jobs", "numbers.json"), {
            v: 1,
            last: { [FX.cf]: 12 },
        });
    }
    if (opts.ownRun)
        for (const [file, rec] of ownRunGoal())
            write(path.join(ud, "goals", OWN_RUN, file), rec);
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
                botId: FX.cfLead,
                leadName: "Code Factory lead",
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
                    by: "Code Factory lead",
                    text: "Morning. DASH-251 came in overnight. Triage sized it and Planner wrote a plan. It needs your OK.",
                    meta: "fixture · no model ran",
                    // The lead's note on a job's "You approve" stop (dash-core
                    // DASH-330): the approval card under it. Job #12 is
                    // stopped when Dash starts, so its card says so.
                    stop: {
                        key: "job_fxcf12:step_fx12b:1",
                        jobId: "job_fxcf12",
                        stepId: "step_fx12b",
                    },
                },
                { who: "you", text: "What's left on DASH-264?" },
                {
                    who: "lead",
                    by: "Code Factory lead",
                    text: "Nothing started yet. Want me to queue it after #12, or run it tonight?",
                    meta: "fixture · no model ran",
                    // The replies it offers (dash-core DASH-330): buttons
                    // under it, as the screen map's LeadOpen draws them.
                    replies: ["Queue after #12", "Tonight"],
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
    seedBasics(ud);
}

/**
 * Someone who has just installed Dash: no dashboards, bots, jobs or skills,
 * so the first screen shows (start.spec.js).
 */
function seedNewUser(ud) {
    seedBasics(ud);
}

// What every seeded app needs: bots on the fake CLI, and settings.
function seedBasics(ud) {
    // Bots, tests and lead questions run on the fake CLI (no model). A
    // wrapper with node's absolute path, so it starts even when Dash runs
    // it with a bare environment; it logs each run to <ud>/fake-claude.log.
    const wrapper = path.join(ud, "fake-claude");
    write(
        wrapper,
        `#!/bin/sh\nFAKE_CLAUDE_LOG=${JSON.stringify(
            path.join(ud, "fake-claude.log")
        )} FAKE_CLAUDE_HOLD=${JSON.stringify(
            path.join(ud, "fake-claude.hold")
        )} FAKE_CLAUDE_SCRIPT=${JSON.stringify(
            path.join(ud, "fake-claude.script.json")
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

module.exports = {
    seedFixture,
    seedNewUser,
    seedProviders,
    algoliaNeedsKey,
    saveProviderNow,
    deleteProviderNow,
    plainKeychainIfMissing,
    registerFixtureRegistry,
    FX,
    THEMES,
    FAKE_CLI,
    PROVIDERS,
    PACKAGES,
    REGISTRY_PACKAGES,
    // For specs that make more widget packages (widgets.spec.js: a .zip,
    // a folder, a newer registry version).
    wdef,
    writePackage,
};

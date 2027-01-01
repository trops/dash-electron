/**
 * Settings (sidebar › Settings): every page of the Library menu, Search,
 * Back, and the actions that save. See ACTIONS.md › Settings.
 */
const fs = require("fs");
const path = require("path");
const F = require("./_flows");
const { test, expect, FX, until } = F;

// Built by `npm run build:open-connector-node`; in every packaged app.
const CONNECTOR_HELPER = path.resolve(
    __dirname,
    "../../build-sidecar/open-connector-node/server.mjs"
);

const nav = (page) => page.locator('nav[aria-label="Settings sections"]');
async function open(page, item) {
    await F.home(page);
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await expect(nav(page)).toBeVisible();
    if (item)
        await nav(page)
            .getByRole("button", {
                name: new RegExp(`^${item.replace(/[&]/g, "\\&")}`),
            })
            .first()
            .click();
}
const footerSave = (page) =>
    page
        .locator('[data-testid="settings-footer-actions"]')
        .getByRole("button", { name: /^(Save|Create)$/ });

// DASH-351: Settings › Connections, "Providers & tools" before it.
const PROVIDERS = F.core.has("connect-window")
    ? "Connections"
    : "Providers & tools";
// DASH-372: MCP Server was part of Account & app before it.
const MCP_PAGE = F.core.has("mcp-page") ? "MCP Server" : "Account & app";
const PAGES = [
    PROVIDERS,
    "AI models",
    "Skills",
    "Bots & teams",
    "Widgets",
    "Themes",
    "Permissions & approvals",
    "Notifications",
    "Account & app",
    "Dashboards",
    "Jobs",
    "Issues",
    "Profiles",
    // DASH-350: Settings › What you build › Workflow checks (S1.14).
    ...(F.core.has("checks-library") ? ["Workflow checks"] : []),
    // DASH-372: its own page (S1.15).
    ...(F.core.has("mcp-page") ? ["MCP Server"] : []),
];
for (const [i, p] of PAGES.entries()) {
    test(`S1.${i + 1} Page opens: ${p}`, async ({ app: { page } }) => {
        await open(page, p);
        await expect(
            nav(page)
                .getByRole("button", { name: new RegExp(`^${p}`) })
                .first()
        ).toHaveAttribute("aria-current", "page");
    });
}

test("S2 Search settings, Enter opens the match", async ({ app: { page } }) => {
    await open(page);
    await page
        .getByRole("textbox", { name: "Search settings" })
        .or(page.getByRole("searchbox", { name: "Search settings" }))
        .first()
        .fill("skills");
    await page.keyboard.press("Enter");
    await expect(
        nav(page)
            .getByRole("button", { name: /^Skills/ })
            .first()
    ).toHaveAttribute("aria-current", "page");
});

test("S3 Back closes Settings", async ({ app: { page } }) => {
    await open(page, "Skills");
    if (F.core.has("settings-close-x")) {
        // DASH-334: the X at the top right closes Settings.
        await page.getByRole("button", { name: "Close Settings" }).click();
        await expect(nav(page)).toBeHidden();
        return;
    }
    await page
        .getByRole("button", { name: /^← Back/ })
        .first()
        .click();
    await expect(nav(page)).toBeHidden();
});

test("S5 Widgets › Build a widget › Build it by hand", async ({
    app: { page },
}) => {
    await open(page, "Widgets");
    await page
        .locator('[data-testid="build-widget-menu"]')
        .getByRole("button")
        .first()
        .click();
    await page.getByRole("menuitem", { name: /Build it by hand/ }).click();
    // The fixture has a draft (Deploy status), so the builder opens on its
    // Drafts list first; Build new widget starts a new one.
    await page.getByRole("button", { name: "Build new widget" }).click();
    await expect(
        page.getByText("What kind of widget do you want?")
    ).toBeVisible();
});

test("S6 Skills: write a new skill, then delete it", async ({
    app: { page },
}) => {
    await open(page, "Skills");
    await page.getByRole("button", { name: /^\+ New skill/ }).click();
    await page.getByRole("menuitem", { name: /^Write one/ }).click();
    await page
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("flow-skill");
    await page
        .getByRole("textbox", { name: /When to use it/ })
        .fill("When the flow suite runs.");
    await page
        .getByRole("textbox", { name: "Instructions" })
        .fill("Say hello.");
    await footerSave(page).click();
    const names = async () =>
        ((await F.api(page, "skills.list")) || []).map((s) => s.name);
    await until(
        async () => (await names()).includes("flow-skill"),
        "skill saved"
    );
    await page
        .getByRole("button", { name: /^Delete skill/ })
        .first()
        .click();
    await page
        .getByRole("dialog")
        .last()
        .getByRole("button", { name: "Delete", exact: true })
        .click();
    await until(
        async () => !(await names()).includes("flow-skill"),
        "skill deleted"
    );
});

test("S8 Themes: new from a preset", async ({ app: { page } }) => {
    await open(page, "Themes");
    const count = async () =>
        Object.keys(
            (
                (await F.api(
                    page,
                    "themes.listThemesForApplication",
                    F.APP_ID
                )) || {}
            ).themes || {}
        ).length;
    const n = await count();
    await page.getByRole("button", { name: /^\+ New theme/ }).click();
    await page.getByRole("menuitem", { name: /^From a preset/ }).click();
    // The new-theme wizard starts on a preset: Create theme makes it. (Its
    // first button is the ✕ close, so "the first button" isn't a choice.)
    const create = page.getByRole("button", { name: "Create theme" });
    await expect(create, "the new-theme wizard").toBeVisible();
    await create.click();
    await until(async () => (await count()) > n, "a new theme saved");
});

test("S9 Dashboards: rename", async ({ app: { page } }) => {
    await open(page, "Dashboards");
    await page
        .locator('[data-testid="dashboard-row"]')
        .filter({ hasText: "Probe" })
        .first()
        .click();
    await page.getByRole("textbox", { name: "Dashboard name" }).fill("Probe 2");
    await footerSave(page).click();
    await until(
        async () => (await F.workspace(page, FX.probe)).name === "Probe 2",
        "name saved"
    );
});

test("S10 Dashboards: new folder", async ({ app: { page } }) => {
    await open(page, "Dashboards");
    await page.getByRole("button", { name: /^\+ New folder/ }).click();
    await page
        .getByRole("textbox", { name: "Folder name" })
        .fill("Flow folder");
    await footerSave(page).click();
    await expect(
        page.getByRole("button", { name: /^Flow folder folder/ })
    ).toBeVisible();
    await F.reload(page);
    await open(page, "Dashboards");
    await expect(
        page.getByRole("button", { name: /^Flow folder folder/ }),
        "the folder is still there after a reload"
    ).toBeVisible();
});

test("S11 Dashboards: duplicate, then delete the copy", async ({
    app: { page },
}) => {
    await open(page, "Dashboards");
    const n = (await F.workspaces(page)).length;
    await page
        .locator('[data-testid="dashboard-row"]')
        .filter({ hasText: "Probe" })
        .first()
        .click();
    await page.getByRole("button", { name: "More actions" }).first().click();
    await page
        .getByRole("menuitem", { name: "Duplicate", exact: true })
        .click();
    await until(
        async () => (await F.workspaces(page)).length === n + 1,
        "a copy saved"
    );
    const copy = (await F.workspaces(page)).find(
        (w) => !Object.values(FX.names).some((d) => d.id === w.id)
    );
    await page
        .locator('[data-testid="dashboard-row"]')
        .filter({ hasText: copy.name })
        .first()
        .click();
    await page.getByRole("button", { name: "More actions" }).first().click();
    await page.getByRole("menuitem", { name: /^Delete dashboard/ }).click();
    await page
        .getByRole("dialog")
        .last()
        .getByRole("button", { name: "Delete", exact: true })
        .click();
    await until(
        async () => (await F.workspaces(page)).length === n,
        "the copy deleted"
    );
});

test("S11b Dashboards: Duplicate brings the bots, set up as they were", async ({
    app: { page },
}) => {
    F.core.need("duplicate-with-bots", "Duplicate brings the bots");
    const orig = FX.names.cf;
    const onTeam = async (id) =>
        (await F.api(page, "bots.list")).filter((b) =>
            (b.teams || []).includes(String(id))
        );
    const duplicate = async (item) => {
        await page
            .locator('[data-testid="dashboard-row"]')
            .filter({ hasText: orig.name })
            .first()
            .click();
        const had = (await F.workspaces(page)).map((w) => w.id);
        await page
            .getByRole("button", { name: "More actions" })
            .first()
            .click();
        await page.getByRole("menuitem", { name: item, exact: true }).click();
        let copy = null;
        await until(async () => {
            copy = (await F.workspaces(page)).find((w) => !had.includes(w.id));
            return !!copy;
        }, `${item}: a copy saved`);
        return copy;
    };
    // What a bot is, without which bot it is.
    const setup = (b) => ({
        instructions: b.instructions,
        projects: b.projects,
        approvalPolicy: b.approvalPolicy,
        builtinTools: b.builtinTools,
        skills: b.skills,
        after: b.after || null, // unset reads as null once saved
        checks: ((b.checks && b.checks.steps) || []).length,
        triggers: (b.subscriptions || []).length,
    });
    // Its first bot starts from one of its widgets: the copy's has to start
    // from the copy's widget (dash-core fix/duplicate-widget-triggers).
    await F.seedCodeFactoryWidgets(page, { trigger: true });
    await open(page, "Dashboards");
    const before = (await onTeam(orig.id)).filter((b) => b.role !== "lead");
    const copy = await duplicate("Duplicate");
    // The dashboard is saved first, then its bots, each one's checks and
    // triggers last: read them once they're all in.
    let team = [];
    let bots = [];
    await until(async () => {
        team = await onTeam(copy.id);
        bots = team.filter((b) => b.role !== "lead");
        const parts = (l) => JSON.stringify(l.map(setup));
        return parts(bots) === parts(before);
    }, "every bot copied, set up as it was").catch(() => {});
    expect(bots.map((b) => b.name)).toEqual(before.map((b) => b.name));
    expect(bots.map(setup)).toEqual(before.map(setup));
    expect(team.filter((b) => b.role === "lead")).toHaveLength(1);
    // Nothing in the copy points at an original bot, or shares one.
    const copied = JSON.stringify([bots, copy]);
    for (const b of before) expect(copied).not.toContain(b.id);
    expect((await onTeam(orig.id)).map((b) => b.id).sort()).not.toContain(
        bots[0].id
    );
    const first = bots.find((b) =>
        (b.subscriptions || []).some((s) => s.source.kind === "widget")
    );
    expect(first.subscriptions[0].source.workspaceId).toBe(String(copy.id));
    const values = (id) => F.api(page, "bots.getTeamValues", id);
    expect((await values(copy.id)).values).toEqual(
        (await values(orig.id)).values
    );
    const alone = await duplicate("Duplicate without bots");
    expect((await onTeam(alone.id)).filter((b) => b.role !== "lead")).toEqual(
        []
    );
});

test("S12b MCP Server: All teams, including new ones covers bots and tasks", async ({
    app: { page },
}) => {
    const settings = () => F.api(page, "bots.getMcpBotSettings");
    const taskTeams = async () =>
        (await F.api(page, "bots.listMcpTaskTeams")).length;
    expect((await settings()).allTeams, "off until turned on").toBe(false);
    const before = await taskTeams();
    await open(page, MCP_PAGE);
    const all = page.getByRole("switch", {
        name: "All teams, including new ones",
    });
    await all.click();
    // DASH-373: no list of teams here; before it, their boxes lock.
    const team = page.getByRole("checkbox", {
        name: "Code Factory",
        exact: true,
    });
    if (F.core.has("mcp-tools-grid")) await expect(team).toHaveCount(0);
    else await expect(team).toBeDisabled();
    await footerSave(page).click();
    await until(async () => (await settings()).allTeams === true, "saved: on");
    await all.click();
    await footerSave(page).click();
    await until(
        async () => (await settings()).allTeams === false,
        "saved: off"
    );
    // Each team's own choice is as it was.
    expect(await taskTeams()).toBe(before);
});

test("S12c MCP Server is its own page, whole; Account & app keeps the rest", async ({
    app: { page },
}) => {
    test.skip(!F.core.has("mcp-page"), "needs dash-core DASH-372");
    await open(page, "MCP Server");
    const mcp = page.getByTestId("mcp-server-page");
    await expect(
        mcp.getByRole("heading", { name: "MCP Server", level: 1 })
    ).toBeVisible();
    for (const part of ["Server", "Authentication", "Task passphrase", "Tools"])
        await expect(
            mcp.getByRole("heading", { name: part, exact: true })
        ).toHaveCount(1);
    // A port typed here is on the page; the server stays off.
    await mcp.getByRole("textbox", { name: "Port" }).fill("3999");
    await expect(
        mcp.getByRole("button", { name: "Start server" })
    ).toBeEnabled();
    // Account & app is Account and General only.
    await nav(page).getByRole("button", { name: "Account & app" }).click();
    await expect(mcp).toHaveCount(0);
    for (const part of ["Account", "General"])
        await expect(
            page
                .getByTestId("account-app-page")
                .getByRole("group", { name: part, exact: true })
        ).toBeVisible();
    // Search finds it by what it's for.
    await page
        .getByRole("textbox", { name: "Search settings" })
        .or(page.getByRole("searchbox", { name: "Search settings" }))
        .first()
        .fill("claude desktop");
    await page.keyboard.press("Enter");
    await expect(mcp).toBeVisible();
});

test("S12d MCP Server: every tool is a box in the grid; Safe only, Select all and one tool are saved by Save", async ({
    app: { page },
}) => {
    test.skip(!F.core.has("mcp-tools-grid"), "needs dash-core DASH-373");
    const tools = () => F.api(page, "mcpDashServer.listTools");
    const on = async (want) => (await tools()).every((t) => t.on === !!want(t));
    const all = await tools();
    await open(page, "MCP Server");
    const grid = page.getByTestId("mcp-tools-section");
    const box = (name) => grid.getByRole("checkbox", { name, exact: true });
    await expect(grid.getByRole("checkbox")).toHaveCount(all.length);
    for (const t of all) {
        await expect(box(t.name)).toBeVisible();
        await expect(box(t.name)).toBeChecked({ checked: !!t.on });
    }
    // What a tool does, from its ⓘ.
    await grid.getByRole("button", { name: "About list_bots" }).click();
    await expect(page.getByRole("note")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("note")).toHaveCount(0);

    await grid.getByRole("button", { name: "Safe only" }).click();
    await footerSave(page).click();
    await until(() => on((t) => t.risk === "safe"), "saved: the safe ones");
    await grid.getByRole("button", { name: "Select all" }).click();
    await footerSave(page).click();
    await until(() => on(() => true), "saved: every tool");
    await expect(page.getByTestId("mcp-tools-count")).toHaveText(
        `${all.length} of ${all.length} on`
    );
    await box("list_bots").click();
    await footerSave(page).click();
    await until(() => on((t) => t.name !== "list_bots"), "saved: one off");
});

test("S12e MCP Server: Ask me before an app creates or changes a bot is saved by Save", async ({
    app: { page },
}) => {
    test.skip(!F.core.has("mcp-tools-grid"), "needs dash-core DASH-373");
    const asks = async () =>
        (await F.api(page, "bots.getMcpBotSettings")).asksPassphrase;
    expect(await asks(), "on until turned off").toBe(true);
    await open(page, "MCP Server");
    await page
        .getByTestId("mcp-teams-section")
        .getByRole("switch", {
            name: "Ask me before an app creates or changes a bot",
        })
        .click();
    await footerSave(page).click();
    await until(async () => (await asks()) === false, "saved: off");
});

test("S12f MCP Server: Other computers is off at first; add, copy key, new key, remove and off are saved", async ({
    app: { page, electronApp },
}) => {
    test.skip(!F.core.has("other-computers"), "needs dash-core DASH-371");
    const state = () => F.api(page, "mcpDashServer.getOtherComputers");
    const key = async (id) =>
        (await F.api(page, "mcpDashServer.getOtherComputerKey", id)).token;
    expect((await state()).on, "off until turned on").toBe(false);

    // Search finds it by name.
    await open(page);
    await page
        .getByRole("textbox", { name: "Search settings" })
        .or(page.getByRole("searchbox", { name: "Search settings" }))
        .first()
        .fill("other computers");
    await page.keyboard.press("Enter");
    const part = page.getByTestId("other-computers");
    const sw = part.getByRole("switch", {
        name: "Let other computers connect",
    });
    await expect(sw).not.toBeChecked();
    await sw.click();
    await until(async () => (await state()).on, "saved: on");
    await expect(part.getByText(/nothing can connect/)).toBeVisible();

    // An address on the internet isn't taken, and says why.
    const add = async (name, address) => {
        await part.getByLabel("Name").fill(name);
        await part.getByLabel("IP address").fill(address);
        await part.getByRole("button", { name: "Add computer" }).click();
    };
    await part.getByRole("button", { name: "+ Add a computer" }).click();
    await add("Kitchen tablet", "8.8.8.8");
    await expect(part.getByText(/your own network/)).toBeVisible();
    expect((await state()).computers).toHaveLength(0);
    await add("Kitchen tablet", "192.168.77.60");
    const row = part.getByTestId("other-computer-192.168.77.60");
    await expect(row).toContainText("Never used");
    const [saved] = (await state()).computers;
    expect(saved).toMatchObject({
        name: "Kitchen tablet",
        address: "192.168.77.60",
    });
    // The list never carries a key. The server is off, so nothing listens.
    expect(JSON.stringify(await state())).not.toContain(await key(saved.id));
    expect((await state()).listening).toBe(false);

    const clip = () =>
        electronApp.evaluate(({ clipboard }) => clipboard.readText());
    const first = await key(saved.id);
    await row
        .getByRole("button", { name: "Copy key for Kitchen tablet" })
        .click();
    await until(async () => (await clip()) === first, "its key is copied");
    await row
        .getByRole("button", { name: "New key for Kitchen tablet" })
        .click();
    await until(async () => (await key(saved.id)) !== first, "a new key");

    await sw.click();
    await until(async () => !(await state()).on, "saved: off");
    expect((await state()).computers, "off keeps the list").toHaveLength(1);
    await sw.click();
    await row.getByRole("button", { name: "Remove Kitchen tablet" }).click();
    await until(
        async () => (await state()).computers.length === 0,
        "saved: removed"
    );
    await expect(row).toHaveCount(0);
});

test("S12 Account & app: delete finished jobs after 90 days", async ({
    app: { page },
}) => {
    await open(page, "Account & app");
    const was = !!(await F.api(page, "bots.getSettings")).clearOldJobs;
    await page
        .getByRole("switch", { name: /Delete finished jobs after 90 days/ })
        .click();
    await footerSave(page).click();
    await until(
        async () =>
            !!(await F.api(page, "bots.getSettings")).clearOldJobs !== was,
        "clearOldJobs saved"
    );
});

test("S12g Account & app, signed out: the ⓘ says why to sign in", async ({
    app: { page },
}) => {
    test.skip(!F.core.has("why-sign-in"), "needs the Why sign in note");
    await open(page, "Account & app");
    await expect(
        page.getByText("You can use Dash without an account.")
    ).toBeVisible();
    const note = page.getByTestId("why-sign-in-note");
    await expect(note).toHaveCount(0);
    await page.getByRole("button", { name: "About Why sign in" }).click();
    await expect(note).toContainText("Publish what you make");
    await expect(note).toContainText("Export a dashboard or team to a file");
    // Escape closes the note, not Settings.
    await page.keyboard.press("Escape");
    await expect(note).toHaveCount(0);
    await expect(nav(page)).toBeVisible();
});

test("S13 AI models: time per run", async ({ app: { page } }) => {
    await open(page, "AI models");
    await page
        .getByRole("textbox", { name: /Time per run/ })
        .or(page.getByRole("spinbutton", { name: /Time per run/ }))
        .first()
        .fill("17");
    await footerSave(page).click();
    await until(
        async () =>
            JSON.stringify(
                (await F.api(page, "bots.getSettings")).ai || {}
            ).includes("17"),
        "time per run saved"
    );
});

test("S14 Bots & teams: Edit a bot opens its window", async ({
    app: { page },
}) => {
    await open(page, "Bots & teams");
    await page
        .getByRole("button", { name: /^Edit / })
        .first()
        .click();
    await expect(
        page
            .locator('[data-testid="bot-page"]')
            .or(page.getByRole("heading", { name: "Dash team", level: 1 }))
            .first(),
        "the bot's settings"
    ).toBeVisible();
});

// ---- Settings › Providers & tools (DASH-342, screen map marks 38–41) ------------
// The fixture's accounts (seed-fixture PROVIDERS) are saved through the app;
// their MCP servers answer from a stand-in (no process, no network).
const {
    seedProviders,
    algoliaNeedsKey,
    plainKeychainIfMissing,
} = require("../helpers/seed-fixture");
const { stubMcpServer } = require("../helpers/mock-mcp-transport");
const PROV_TOOLS = [
    { name: "get_file_contents", inputSchema: { type: "object" } },
    { name: "list_issues", inputSchema: { type: "object" } },
    { name: "create_issue", inputSchema: { type: "object" } },
];
async function providersPage(app) {
    F.core.need("providers-screen", "Providers & tools to the boards");
    await plainKeychainIfMissing(app.electronApp);
    await seedProviders(app.page);
    await algoliaNeedsKey(app.electronApp, app.page);
    await stubMcpServer(app.electronApp, {
        match: { commandIncludes: "server-github" },
        tools: PROV_TOOLS,
        callResults: {},
    });
    await open(app.page, PROVIDERS);
    await expect(
        app.page.locator(
            F.core.has("connect-window")
                ? '[data-testid="connections-page"]'
                : '[data-testid="providers-page"]'
        )
    ).toBeVisible();
}
const provRow = (page, name) =>
    page.getByRole("button", {
        name: new RegExp(`^${name.replace(/[()]/g, "\\$&")}: `),
    });
const provDetail = (page) => page.locator('[data-testid="provider-settings"]');
async function openProvider(page, name) {
    await provRow(page, name).first().click();
    await expect(provDetail(page)).toBeVisible();
}
async function providerList(page) {
    const r = await F.api(page, "providers.listProviders", F.APP_ID);
    return Array.isArray(r) ? r : (r && r.providers) || [];
}
const providerNamed = async (page, name) =>
    (await providerList(page)).find((p) => p.name === name) || null;
const provSave = (page) =>
    page
        .locator('[data-testid="provider-save-bar"]')
        .getByRole("button", { name: /^(Save|Create)$/ });

test("SM-P2 Open a connection, then back to the list", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "trops");
    await expect(
        provDetail(page).getByRole("button", { name: "Rename trops" })
    ).toBeVisible();
    await page
        .getByRole("button", { name: `← ${PROVIDERS}` })
        .first()
        .click();
    await expect(provRow(page, "trops").first()).toBeVisible();
});

test("SM-P1 Needs setup: Finish setup opens it at Finish setting it up", async ({
    app,
}) => {
    const { page } = app;
    await providersPage(app);
    // On Connections the card itself opens it, and says what it needs.
    await (F.core.has("connect-window")
        ? page.getByRole("button", { name: /^Algolia: Needs/ })
        : page.getByRole("button", { name: "Finish setting up Algolia" })
    ).click();
    await expect(
        provDetail(page).locator('[data-testid="provider-finish-setup"]')
    ).toBeVisible();
});

test("SM-P10 Finish setting it up: its key, Save", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "Algolia");
    const finish = provDetail(page).locator(
        '[data-testid="provider-finish-setup"]'
    );
    await finish
        .getByRole("textbox", { name: /API Key/i })
        .first()
        .fill("fixture-algolia-key");
    // Test connection only tests, and Save saves (John, 2026-12-22); a
    // dash-core from before that has Connect, which did both.
    const connect = finish.getByRole("button", { name: "Connect" });
    if (await connect.count()) await connect.click();
    else
        await page
            .getByRole("button", { name: "Save", exact: true })
            .last()
            .click();
    await until(
        async () => {
            const p = await providerNamed(page, "Algolia");
            return (
                !!p && (p.credentials || {}).apiKey === "fixture-algolia-key"
            );
        },
        "Algolia's key saved",
        15000
    );
    if (F.core.has("connect-window")) {
        await page
            .getByRole("button", { name: `← ${PROVIDERS}` })
            .first()
            .click();
        await expect(provRow(page, "Algolia").first()).toBeVisible();
    }
    await expect(
        page.getByRole("button", {
            name: /^(Finish setting up Algolia|Algolia: Needs .*)$/,
        })
    ).toBeHidden({ timeout: 15000 });
});

test("SM-P3 New connection › Credential: name, a field, Create", async ({
    app,
}) => {
    const { page } = app;
    await providersPage(app);
    if (F.core.has("connect-window")) {
        await page
            .locator('[data-testid="connections-page"]')
            .getByRole("button", { name: "API key", exact: true })
            .click();
    } else {
        await page.getByRole("button", { name: "+ New provider" }).click();
        await page.locator('[data-testid="new-provider-credential"]').click();
    }
    const form = page.locator('[data-testid="new-provider"]');
    await form
        .getByRole("textbox", { name: /^(Connection|Provider) name$/ })
        .fill("Flow key");
    await form
        .getByRole("textbox", { name: /^(Connection|Provider) type$/ })
        .fill("openai");
    const field = form.getByRole("textbox", { name: "Field name" }).first();
    if (!(await field.isVisible().catch(() => false)))
        await form.getByRole("button", { name: "Add field" }).click();
    await form
        .getByRole("textbox", { name: "Field name" })
        .first()
        .fill("apiKey");
    await form
        .locator('input[aria-label="apiKey value"]')
        .fill("fixture-flow-key");
    await provSave(page).click();
    await until(async () => {
        const p = await providerNamed(page, "Flow key");
        return !!p && (p.credentials || {}).apiKey === "fixture-flow-key";
    }, "the new connection saved");
});

const connections = (page) => page.locator('[data-testid="connections-page"]');
const connectWindow = (page, app) =>
    page.getByRole("dialog", { name: `Connect ${app}` });

test("SM-P22 Connections: apps A to Z, the switches, and by hand", async ({
    app,
}) => {
    F.core.need("connect-window", "Settings › Connections (DASH-351)");
    const { page } = app;
    await providersPage(app);
    const list = connections(page);
    const names = () =>
        // The name alone: "Official" sits beside it.
        list
            .locator('[data-testid^="app-"] > b')
            .evaluateAll((bs) => bs.map((b) => b.firstChild.textContent));
    // Dash's own servers load after the page opens.
    await expect(list.locator('[data-testid="app-filesystem"]')).toBeVisible();
    const all = await names();
    expect(all.length).toBeGreaterThan(20);
    expect(all).toEqual([...all].sort((a, b) => a.localeCompare(b)));
    expect(new Set(all).size, "each app once").toBe(all.length);
    await list.getByRole("button", { name: "No key", exact: true }).click();
    const noKey = await names();
    expect(noKey).toContain("Memory");
    expect(noKey).not.toContain("GitHub");
    await list.getByRole("button", { name: "No key", exact: true }).click();
    expect(await names()).toEqual(all);
    if (F.core.has("official-filter")) {
        const official = list.getByRole("button", {
            name: "Official",
            exact: true,
        });
        await official.click();
        const theirs = await names();
        expect(theirs).toContain("Notion");
        expect(theirs).not.toContain("GitHub");
        await expect(
            list.locator('[data-testid^="app-"] > b', { hasText: "Official" })
        ).toHaveCount(theirs.length);
        await official.click();
        expect(await names()).toEqual(all);
    }
    for (const way of [
        "MCP server",
        "API key",
        "Live data",
        "Your Claude account",
    ]) {
        await list.getByRole("button", { name: way, exact: true }).click();
        await expect(list).toBeHidden();
        await page
            .getByRole("button", { name: `← ${PROVIDERS}` })
            .first()
            .click();
        await expect(list).toBeVisible();
    }
});

test("SM-P23 Connections: connect an app with its key, pick its bot", async ({
    app,
}) => {
    F.core.need("connect-window", "Settings › Connections (DASH-351)");
    const { page, electronApp } = app;
    await providersPage(app);
    await stubMcpServer(electronApp, {
        match: { commandIncludes: "server-brave-search" },
        tools: [{ name: "search_web", inputSchema: { type: "object" } }],
        callResults: {},
    });
    await connections(page)
        .getByRole("textbox", { name: "Search apps and MCP servers" })
        .fill("brave");
    await page.locator('[data-testid="app-brave_search"]').click();
    const win = connectWindow(page, "Brave Search");
    await win.locator('input[type="password"]').first().fill("fixture-key");
    await win.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(win).toContainText("Brave Search is connected");
    await win.getByRole("button", { name: "Triage" }).first().click();
    await win.getByRole("button", { name: "Done", exact: true }).click();
    await expect(win).toBeHidden();
    const saved = await providerNamed(page, "Brave Search");
    expect(saved && (saved.credentials || {}).apiKey).toBe("fixture-key");
    expect((await F.bot(page, FX.triage)).mcpServers).toContain("Brave Search");
});

test("SM-P24 Connections: sign in in the browser; Cancel saves nothing", async ({
    app,
}) => {
    F.core.need("connect-window", "Settings › Connections (DASH-351)");
    const { page, electronApp } = app;
    await providersPage(app);
    const signIn = (finishes) =>
        electronApp.evaluate(({ ipcMain }, ok) => {
            ipcMain.removeHandler("mcp-authorize");
            ipcMain.handle("mcp-authorize", () =>
                ok ? { success: true } : new Promise(() => {})
            );
        }, finishes);
    const open = async () => {
        await page.locator('[data-testid="app-canva"]').click();
        return connectWindow(page, "Canva");
    };
    await signIn(false);
    let win = await open();
    await expect(win).toContainText("Waiting for you to finish");
    await win.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(win).toBeHidden();
    expect(await providerNamed(page, "Canva")).toBeNull();
    await signIn(true);
    win = await open();
    await expect(win).toContainText("Canva is connected");
    await win.getByRole("button", { name: "Done", exact: true }).click();
    const saved = await providerNamed(page, "Canva");
    expect(saved && saved.mcpConfig.url).toBe("https://mcp.canva.com/mcp");
});

test("SM-P27 Connections: connect an app by its API, through OpenConnector", async ({
    app,
}) => {
    F.core.need("api-apps", "apps connected by their API are on (DASH-351)");
    test.skip(
        !fs.existsSync(CONNECTOR_HELPER),
        "OpenConnector isn't built here: npm run build:open-connector-node"
    );
    const { page, electronApp } = app;
    // CI's Linux has no keychain, and Dash won't keep a connector's key
    // without one. This profile is thrown away, so it says it has one.
    await electronApp.evaluate(({ safeStorage }) => {
        if (process.platform !== "linux") return;
        safeStorage.getSelectedStorageBackend = () => "gnome_libsecret";
    });
    await providersPage(app);
    // Needs no key, so nothing here leaves the computer.
    await page.locator('[data-testid="app-hackernews"]').click();
    const win = connectWindow(page, "Hacker News");
    await expect(win).toContainText("Hacker News needs no key");
    await win.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(win).toContainText("Hacker News is connected");
    await win.getByRole("button", { name: "Triage" }).first().click();
    await win.getByRole("button", { name: "Done", exact: true }).click();
    await expect(win).toBeHidden();
    const saved = await providerNamed(page, "Hacker News");
    expect(saved && saved.mcpConfig).toMatchObject({
        transport: "openconnector",
        service: "hackernews",
    });
    expect(saved.allowedTools).toContain("get_top_stories_hackernews");
    expect((await F.bot(page, FX.triage)).mcpServers).toContain("Hacker News");
});

test("SM-P26 Connections: which connector it is, and where it's from", async ({
    app,
}) => {
    F.core.need("connector-identity", "a connection's connector ID");
    const { page } = app;
    await providersPage(app);
    const ID = "@modelcontextprotocol/server-github";
    await expect(connections(page).getByText(ID).first()).toBeVisible();
    await openProvider(page, "trops");
    const from = provDetail(page).locator('[data-testid="provider-from"]');
    await expect(from).toContainText(ID);
    await expect(from).toContainText("not GitHub");
    await expect(from).toContainText("github.com/modelcontextprotocol");
});

test("SM-P25 Connections: a public server names its maker and links to it", async ({
    app,
}) => {
    F.core.need("connect-window", "Settings › Connections (DASH-351)");
    const { page, electronApp } = app;
    await providersPage(app);
    await electronApp.evaluate(({ ipcMain }) => {
        ipcMain.removeHandler("mcp-search-apps");
        ipcMain.handle("mcp-search-apps", () => ({
            servers: [
                {
                    id: "io.github.jo/zebra-notes",
                    name: "Zebra Notes",
                    maker: "jo",
                    description: "Read and write notes.",
                    more: "https://github.com/jo/zebra-notes",
                    mcpConfig: {
                        transport: "stdio",
                        command: "npx",
                        args: ["-y", "zebra-notes@1.0.0"],
                    },
                    credentialSchema: {},
                },
            ],
        }));
    });
    await stubMcpServer(electronApp, {
        match: { commandIncludes: "zebra-notes" },
        tools: [{ name: "read_note", inputSchema: { type: "object" } }],
        callResults: {},
    });
    await connections(page)
        .getByRole("textbox", { name: "Search apps and MCP servers" })
        .fill("zebra");
    await expect(connections(page)).toContainText("Made by other people");
    await page
        .getByRole("button", { name: /Zebra Notes/ })
        .first()
        .click();
    const win = connectWindow(page, "Zebra Notes");
    await expect(win).toContainText("made by jo");
    // Not clicked: it opens the system browser, which a test can't stub
    // (the preload calls Electron's shell itself).
    await expect(
        win.getByRole("button", { name: "See it on GitHub" })
    ).toBeVisible();
    await win.getByRole("button", { name: "Add it", exact: true }).click();
    await expect(win).toContainText("Zebra Notes is connected");
    await win.getByRole("button", { name: "Done", exact: true }).click();
    expect(await providerNamed(page, "Zebra Notes")).not.toBeNull();
});

test("S15 Connections: Delete connection", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "trops-reviewer");
    await provDetail(page)
        .getByRole("button", { name: /^Delete (connection|provider)$/ })
        .click();
    await page
        .getByRole("dialog")
        .last()
        .getByRole("button", { name: "Delete", exact: true })
        .click();
    await until(
        async () => !(await providerNamed(page, "trops-reviewer")),
        "trops-reviewer deleted"
    );
});

test("SM-P8 Rename in place, Save", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "trops-reviewer");
    await provDetail(page)
        .getByRole("button", { name: "Rename trops-reviewer" })
        .click();
    await provDetail(page)
        .getByRole("textbox", { name: /^(Connection|Provider) name$/ })
        .fill("trops-review");
    await provSave(page).click();
    // Something that uses it asks first.
    const ask = page.getByRole("dialog").filter({ hasText: /^Rename / });
    if (await ask.isVisible().catch(() => false))
        await ask.getByRole("button", { name: "Rename", exact: true }).click();
    await until(
        async () =>
            !!(await providerNamed(page, "trops-review")) &&
            !(await providerNamed(page, "trops-reviewer")),
        "renamed"
    );
});

test("SM-P18 Discard drops an unsaved change", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "trops-reviewer");
    await provDetail(page)
        .getByRole("button", { name: "Rename trops-reviewer" })
        .click();
    await provDetail(page)
        .getByRole("textbox", { name: /^(Connection|Provider) name$/ })
        .fill("not saved");
    await page
        .locator('[data-testid="provider-save-bar"]')
        .getByRole("button", { name: "Discard" })
        .click();
    await expect(
        provDetail(page).getByRole("button", { name: "Rename trops-reviewer" })
    ).toBeVisible();
    expect(await providerNamed(page, "not saved")).toBeNull();
    expect(await providerNamed(page, "trops-reviewer")).not.toBeNull();
});

test("SM-P14 Used by › the default switch, Save", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "trops-reviewer");
    await provDetail(page)
        .locator('[data-testid="provider-used-by"]')
        .getByRole("switch")
        .click();
    await provSave(page).click();
    await until(
        async () =>
            (await providerNamed(page, "trops-reviewer")).isDefaultForType ===
                true &&
            (await providerNamed(page, "trops")).isDefaultForType === false,
        "trops-reviewer is GitHub's default, trops isn't"
    );
});

test("SM-P16 Show a saved secret", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "trops");
    const signIn = provDetail(page).locator('[data-testid="provider-sign-in"]');
    const token = signIn.locator("input").first();
    await expect(token).toHaveAttribute("type", "password");
    await signIn.getByRole("button", { name: /^Show/ }).first().click();
    await expect(token).toHaveAttribute("type", "text");
});

test("SM-P9 Test connection: Connected. N tools.", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "trops");
    await provDetail(page)
        .getByRole("button", { name: "Test connection" })
        .click();
    await expect(
        provDetail(page).locator('[data-testid="provider-test-result"]')
    ).toContainText(`Connected. ${PROV_TOOLS.length} tools.`, {
        timeout: 30000,
    });
});

test("SM-P12 Tools it may use: Change…, untick one, Done, Save", async ({
    app,
}) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "trops");
    const tools = provDetail(page).locator('[data-testid="provider-tools"]');
    await tools.getByRole("button", { name: "Change allowed tools" }).click();
    const box = tools.getByRole("checkbox", { name: "create_issue" });
    await expect(box).toBeVisible({ timeout: 30000 });
    await box.click();
    await tools.getByRole("button", { name: "Done choosing tools" }).click();
    await provSave(page).click();
    await until(async () => {
        const t = (await providerNamed(page, "trops")).allowedTools;
        return (
            Array.isArray(t) &&
            !t.includes("create_issue") &&
            t.includes("list_issues")
        );
    }, "trops may use every tool but create_issue");
});

test("SM-P15 How it connects › Edit…, Done, Save", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    await openProvider(page, "trops");
    const conn = provDetail(page).locator(
        '[data-testid="provider-connection"]'
    );
    await conn.getByRole("button", { name: "Edit how it connects" }).click();
    const runs = conn.getByRole("textbox", { name: "Runs" });
    const was = await runs.inputValue();
    await runs.fill(`${was} --flow`);
    await conn
        .getByRole("button", { name: "Done editing how it connects" })
        .click();
    await provSave(page).click();
    await until(async () => {
        const mc = (await providerNamed(page, "trops")).mcpConfig || {};
        return (mc.args || []).includes("--flow");
    }, "trops runs with --flow");
});

test("SM-P13 Used by › a bot's Open opens its window", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    // Docs helper is on no dashboard: its own Bot row (a bot on a dashboard
    // counts in that dashboard's row, databake being Jira's default).
    await F.api(page, "bots.save", { id: FX.docs, mcpServers: ["databake"] });
    await F.reload(page);
    await open(page, PROVIDERS);
    await openProvider(page, "databake");
    const row = provDetail(page)
        .locator('[data-testid="provider-used-by-row"]')
        .filter({ hasText: "Bot" })
        .first();
    await expect(row).toBeVisible({ timeout: 15000 });
    await row.getByRole("button", { name: /^Open / }).click();
    await expect(
        page.locator('[data-testid="bot-page"]').first(),
        "the bot's window"
    ).toBeVisible();
});

// How it connects › Edit… reaches every field the old Edit connection form
// had (mark 41, John 2026-12-16): env var → sign-in field, header value
// templates, a remote server's sign-in.
async function editConnection(page, name) {
    await openProvider(page, name);
    const conn = provDetail(page).locator(
        '[data-testid="provider-connection"]'
    );
    await conn.getByRole("button", { name: "Edit how it connects" }).click();
    return conn;
}

test("SM-P19 Edit…: an env var takes a sign-in field, Save", async ({
    app,
}) => {
    const { page } = app;
    await providersPage(app);
    const conn = await editConnection(page, "trops");
    await conn.getByRole("button", { name: "+ Add env var" }).click();
    await conn
        .getByRole("textbox", { name: "ENV_VAR_NAME 2" })
        .fill("GITHUB_TOKEN");
    await conn
        .getByRole("combobox", { name: "GITHUB_TOKEN takes" })
        .selectOption("token");
    await provSave(page).click();
    await until(async () => {
        const mc = (await providerNamed(page, "trops")).mcpConfig || {};
        return (
            (mc.envMapping || {}).GITHUB_TOKEN === "token" &&
            (mc.envMapping || {}).GITHUB_PERSONAL_ACCESS_TOKEN === "token"
        );
    }, "trops passes token as GITHUB_TOKEN too");
});

test("SM-P20 Edit…: a header's value template, Save", async ({ app }) => {
    const { page } = app;
    await providersPage(app);
    const conn = await editConnection(page, "Algolia");
    await conn
        .getByRole("textbox", { name: "Header 1 value" })
        .fill("Token {{apiKey}}");
    await provSave(page).click();
    await until(async () => {
        const mc = (await providerNamed(page, "Algolia")).mcpConfig || {};
        return (mc.headerTemplate || {}).Authorization === "Token {{apiKey}}";
    }, "Algolia's Authorization header template saved");
});

test("SM-P21 Edit…: a remote server signs in with OAuth 2.0, Save", async ({
    app,
}) => {
    const { page } = app;
    await providersPage(app);
    const conn = await editConnection(page, "Algolia");
    await conn.getByRole("combobox", { name: "Sign-in" }).selectOption("oauth");
    await conn.getByRole("textbox", { name: "Scopes" }).fill("read write");
    await conn.getByRole("textbox", { name: "Client ID" }).fill("flow-client");
    await provSave(page).click();
    await until(async () => {
        const mc = (await providerNamed(page, "Algolia")).mcpConfig || {};
        return (
            mc.auth === "oauth" &&
            (mc.oauth || {}).scopes === "read write" &&
            (mc.oauth || {}).clientId === "flow-client" &&
            !mc.headerTemplate
        );
    }, "Algolia signs in with OAuth 2.0");
});

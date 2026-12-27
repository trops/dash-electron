/**
 * Settings › Widgets (DASH-345): one app-wide list of every widget, its
 * Install / Build a widget / Browse registry, a widget's page, a package's
 * page and the registry. See ACTIONS.md › Settings › Widgets (SM-W1…W26).
 *
 * Stand-ins, so nothing leaves the machine:
 * - The registry is e2e/helpers/mock-registry.js with the fixture's
 *   packages (registerFixtureRegistry), plus @trops/github 1.3.0 (an update
 *   for the installed 1.2.0), @community/weather to install, and a package
 *   that needs an API this app lacks (Show all packages). The app refuses
 *   http downloads and the mock is http, so a package it installs names a
 *   local .zip as its downloadUrl: the app installs it from that file.
 * - The OS file and folder pickers: e2e/helpers/file-dialog-override.js.
 * - A preview's MCP server: e2e/helpers/mock-mcp-transport.js (no process).
 * - Publishing: the mock registry, signed in with auth-token-injector.js.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const AdmZip = require("adm-zip");
const F = require("./_flows");
const { expect, until } = F;
const reg = require("../helpers/mock-registry");
const { overrideOpenDialog } = require("../helpers/file-dialog-override");
const { seedAuthToken } = require("../helpers/auth-token-injector");
const { stubMcpServer } = require("../helpers/mock-mcp-transport");
const {
    PACKAGES,
    registerFixtureRegistry,
    seedProviders,
    plainKeychainIfMissing,
    wdef,
    writePackage,
} = require("../helpers/seed-fixture");

// The page these tests drive is dash-core #1137's.
F.test.skip(
    !F.core.has("widgets-one-list"),
    `installed dash-core ${F.core.version} doesn't have it yet: dash-core #1137 (DASH-345, Settings › Widgets as one list)`
);

// ---- packages the tests make --------------------------------------------------------
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "dash-flows-widgets-"));
F.test.afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const ZIP_PKG = {
    id: "@flows/zipclock",
    version: "1.0.0",
    description: "A clock, installed from a .zip file.",
    widgets: [wdef("ZipClock", "Zip clock", "The time, from a .zip file.")],
};
const FOLDER_PKG = {
    id: "@flows/folderclock",
    version: "1.0.0",
    description: "A clock, loaded from a folder.",
    widgets: [wdef("FolderClock", "Folder clock", "The time, from a folder.")],
};
const WEATHER_PKG = {
    id: "@community/weather",
    version: "0.9.2",
    description: "The weather where you are.",
    widgets: [wdef("Weather", "Weather", "The weather where you are.")],
};
const GITHUB_13 = {
    ...PACKAGES.find((p) => p.id === "@trops/github"),
    version: "1.3.0",
};

// A package's folder, new each time (an install may take it over).
function makeFolder(pkg) {
    const dir = path.join(
        fs.mkdtempSync(path.join(TMP, "src-")),
        pkg.id.split("/")[1]
    );
    writePackage(dir, pkg);
    return dir;
}
function makeZip(pkg) {
    const file = path.join(
        TMP,
        `${pkg.id.replace(/[@/]/g, "_")}-${pkg.version}.zip`
    );
    if (!fs.existsSync(file)) {
        const zip = new AdmZip();
        zip.addLocalFolder(makeFolder(pkg));
        zip.writeZip(file);
    }
    return file;
}

// Every test runs on the mock registry (no test reaches the real one).
const test = F.test.extend({
    appEnv: async ({}, use) => {
        const port = await reg.startMockRegistry({ seedThemes: false });
        registerFixtureRegistry(reg.registerPackage);
        reg.registerPackage({
            type: "widget",
            scope: "trops",
            name: "github",
            version: "1.3.0",
            metadata: { downloadUrl: makeZip(GITHUB_13) },
        });
        reg.registerPackage({
            type: "widget",
            scope: "community",
            name: "weather",
            version: "0.9.2",
            metadata: { downloadUrl: makeZip(WEATHER_PKG) },
        });
        // Hidden until "Show all packages": it needs an API Dash doesn't have.
        reg.registerPackage({
            type: "widget",
            scope: "acme",
            name: "floor-gauge",
            version: "1.0.0",
            metadata: {
                displayName: "Factory floor gauge",
                description: "Needs the factory-floor API.",
                author: "acme",
                category: "general",
                tags: ["gauge"],
                widgets: [
                    {
                        name: "FloorGauge",
                        displayName: "Floor gauge",
                        providers: [
                            {
                                type: "factory-floor",
                                providerClass: "api",
                                required: true,
                            },
                        ],
                    },
                ],
            },
        });
        try {
            await use({
                DASH_REGISTRY_API_URL: `http://127.0.0.1:${port}`,
                // Publishing signs with a cert the mock issues.
                DASH_REGISTRY_ROOT_PUBLIC_KEY: reg.getMockRootPublicKey(),
            });
        } finally {
            await reg.stopMockRegistry();
        }
    },
});

// ---- the screen ----------------------------------------------------------------------
const nav = (page) => page.locator('nav[aria-label="Settings sections"]');
const wpage = (page) => page.locator('[data-testid="widgets-page"]');
const rows = (page) => wpage(page).locator('[data-testid="widget-row"]');
const row = (page, re) => rows(page).filter({ hasText: re });
const count = (page) => wpage(page).locator('[data-testid="widget-count"]');
const detail = (page) => page.locator('[data-testid="widget-detail"]');
const widgetPage = (page) => page.locator('[data-testid="widget-page"]');
const pkgPage = (page) => page.locator('[data-testid="package-detail"]');
const back = (page, label) =>
    page.getByRole("button", { name: `← ${label}`, exact: true });
const done = (page) => page.getByRole("button", { name: "Done", exact: true });

async function openWidgets(page) {
    await F.home(page);
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await expect(nav(page)).toBeVisible();
    await nav(page)
        .getByRole("button", { name: /^Widgets/ })
        .first()
        .click();
    await expect(wpage(page)).toBeVisible();
    await expect(rows(page).first()).toBeVisible({ timeout: 20000 });
}
async function headerMenu(page, testId, item) {
    await page
        .locator(`[data-testid="${testId}"]`)
        .getByRole("button")
        .first()
        .click();
    await page.getByRole("menuitem", { name: item }).click();
}
async function openWidget(page, re) {
    await row(page, re).first().click();
    await expect(widgetPage(page)).toBeVisible();
}
// A widget's page, then its package through the header's link.
async function openPackageOf(page, re) {
    await openWidget(page, re);
    await widgetPage(page)
        .getByRole("button", { name: /^Open the .+ package$/ })
        .click();
    await expect(pkgPage(page)).toBeVisible();
}
// A package header action: a button, or in its ⋯ (three or more).
async function packageAction(page, label) {
    const header = pkgPage(page).locator(
        '[data-testid="widgets-detail-header"]'
    );
    const direct = header.getByRole("button", { name: label, exact: true });
    if (await direct.isVisible().catch(() => false)) return direct.click();
    await header.getByRole("button", { name: "More actions" }).first().click();
    await page.getByRole("menuitem", { name: label }).click();
}
const installedIds = async (page) =>
    ((await F.api(page, "widgets.list")) || []).map(
        (w) => w.packageId || w.name
    );
const versionOf = async (page, id) =>
    (
        ((await F.api(page, "widgets.list")) || []).find(
            (w) => (w.packageId || w.name) === id
        ) || {}
    ).version;
const draftIds = async (page) =>
    ((await F.api(page, "drafts.list")) || []).map((d) => d.id);

// Counts the OS picker's openings (after overrideOpenDialog).
async function countPicker(electronApp) {
    await electronApp.evaluate(({ dialog }) => {
        const answer = dialog.showOpenDialog;
        global.__flowsPicks = 0;
        dialog.showOpenDialog = async (...a) => {
            global.__flowsPicks += 1;
            return answer(...a);
        };
    });
}
const picks = (electronApp) =>
    electronApp.evaluate(() => global.__flowsPicks || 0);

// The Dash Lead opened with nothing sent (no run of the fake CLI).
// (openWidgets starts from F.home, which closes the Planner rail.)
async function leadOpenNotSent(app, runsBefore, making = false) {
    // DASH-337: a making door (not a change) opens the Create window, on
    // Ask AI; Change with AI still opens the rail.
    if (making && F.core.has("create-window")) {
        await expect(
            F.createWindow(app.page).locator('[data-testid="lead-workspace"]'),
            "Create's Ask AI"
        ).toBeVisible();
        await app.page.waitForTimeout(1000);
        expect(app.runs().length, "nothing sent to the lead").toBe(runsBefore);
        return;
    }
    const rail = app.page.locator('[data-testid="planner-rail"]');
    await expect(rail, "the Planner rail opened").toBeVisible();
    await expect(
        rail.locator('[data-testid="lead-workspace"]'),
        "the Dash Lead"
    ).toBeVisible();
    await app.page.waitForTimeout(1000);
    expect(app.runs().length, "nothing sent to the lead").toBe(runsBefore);
}
// DASH-351: Settings › Connections, "Providers & tools" before it.
const PROVIDERS = F.core.has("connect-window")
    ? "Connections"
    : "Providers & tools";
const settingsPage = (page, name) =>
    expect(
        nav(page)
            .getByRole("button", { name: new RegExp(`^${name}`) })
            .first()
    ).toHaveAttribute("aria-current", "page");

// ---- Install, Build a widget ----------------------------------------------------------
test("SM-W1 Install › From a .zip file…: installed, Done closes onto the refreshed list", async ({
    app,
}) => {
    const { page, electronApp } = app;
    await openWidgets(page);
    const n = await rows(page).count();
    await overrideOpenDialog(electronApp, { filePaths: [makeZip(ZIP_PKG)] });
    await headerMenu(page, "install-widget-menu", /^From a \.zip file/);
    await expect(page.getByText("Installation Complete")).toBeVisible({
        timeout: 60000,
    });
    await done(page).click();
    await expect(page.getByText("Installation Complete")).toBeHidden();
    await until(
        async () => (await installedIds(page)).includes(ZIP_PKG.id),
        "the package in widgets.list()"
    );
    // The list, refreshed: no result page after it.
    await expect(detail(page)).toBeHidden();
    await expect(row(page, /^Zip ?clock/i)).toHaveCount(1);
    await expect(rows(page)).toHaveCount(n + 1);
});

test("SM-W2 Install › From a folder…: loaded, Done closes onto the refreshed list", async ({
    app,
}) => {
    const { page, electronApp } = app;
    await openWidgets(page);
    const n = await rows(page).count();
    await overrideOpenDialog(electronApp, {
        filePaths: [makeFolder(FOLDER_PKG)],
    });
    await headerMenu(page, "install-widget-menu", /^From a folder/);
    await expect(page.getByText("Loaded", { exact: true })).toBeVisible({
        timeout: 60000,
    });
    await done(page).click();
    await until(
        async () => (await installedIds(page)).includes(FOLDER_PKG.id),
        "the widget in widgets.list()"
    );
    await expect(detail(page)).toBeHidden();
    await expect(row(page, /^Folder ?clock/i)).toHaveCount(1);
    await expect(rows(page)).toHaveCount(n + 1);
});

for (const [sub, item] of [
    ["1", /^From a \.zip file/],
    ["2", /^From a folder/],
]) {
    test(`SM-W3.${sub} Cancel the picker (${
        sub === "1" ? ".zip file" : "folder"
    }): the screen stays as it was`, async ({ app }) => {
        const { page, electronApp } = app;
        await openWidgets(page);
        const n = await rows(page).count();
        const before = await installedIds(page);
        await overrideOpenDialog(electronApp, { canceled: true });
        await countPicker(electronApp);
        await headerMenu(page, "install-widget-menu", item);
        await until(
            async () => (await picks(electronApp)) === 1,
            "the picker opened"
        );
        await page.waitForTimeout(1000);
        // No install window, no other screen, nothing installed.
        await expect(done(page)).toBeHidden();
        await expect(detail(page)).toBeHidden();
        await expect(count(page)).toHaveText(`${n} widgets`);
        await expect(rows(page)).toHaveCount(n);
        expect(await installedIds(page)).toEqual(before);
    });
}

test("SM-W4 Build a widget › Make with AI: the Dash Lead opens, not sent", async ({
    app,
}) => {
    await openWidgets(app.page);
    const runs = app.runs().length;
    await headerMenu(app.page, "build-widget-menu", /^Make with AI/);
    await leadOpenNotSent(app, runs, true);
    await expect(
        app.page.locator('[data-testid="lead-workspace"]')
    ).toContainText(/widget/i);
});

// ---- the list --------------------------------------------------------------------------
test("SM-W5 One list of every widget, A to Z, with package, connections and where it's used", async ({
    app: { page },
}) => {
    await openWidgets(page);
    const names = await rows(page).evaluateAll((els) =>
        els.map((e) => e.getAttribute("data-name"))
    );
    const sorted = await page.evaluate(
        (n) => [...n].sort((a, b) => a.localeCompare(b)),
        names
    );
    expect(names, "A to Z").toEqual(sorted);
    expect(new Set(names).size, "each widget once").toBe(names.length);
    await expect(count(page)).toHaveText(`${names.length} widgets`);
    // Every installed package's widgets, under its package id.
    for (const p of PACKAGES)
        await expect(
            rows(page).filter({ hasText: p.id }),
            `${p.id}'s widgets`
        ).toHaveCount(p.widgets.length);
    // Dash's own, as @dash/bots, with where it's used.
    const startJob = row(page, /^Start a job/);
    await expect(startJob).toContainText("@dash/bots");
    await expect(startJob).toContainText("on Code Factory (Dash widgets)");
    // Its providers; and the draft, tagged.
    await expect(row(page, /^Open ?tickets/i)).toContainText(
        "Jira · not on a dashboard"
    );
    await expect(row(page, /^Deploy ?status/i)).toContainText("Draft");
});

test("SM-W6 Search widgets narrows the list: N of M widgets", async ({
    app: { page },
}) => {
    await openWidgets(page);
    const total = await rows(page).count();
    await wpage(page)
        .getByRole("searchbox", { name: "Search widgets" })
        .fill("checklist");
    await expect(row(page, /^Release ?checklist/i)).toHaveCount(1);
    await expect(row(page, /^Open ?tickets/i)).toHaveCount(0);
    const shown = await rows(page).count();
    expect(shown).toBeLessThan(total);
    await expect(count(page)).toHaveText(`${shown} of ${total} widgets`);
});

test("SM-W7 Filters: Show, Packages, Connections, Events, Handlers narrow the list", async ({
    app: { page },
}) => {
    await openWidgets(page);
    const total = await rows(page).count();
    const filters = wpage(page).getByRole("group", { name: "Filters" });
    const set = (name, value) =>
        filters
            .getByRole("combobox", { name, exact: true })
            .selectOption(value);
    const clear = () =>
        wpage(page).getByRole("button", { name: "Clear", exact: true }).click();
    const texts = () => rows(page).allInnerTexts();

    await set("Show", "builtin");
    await expect(count(page)).toHaveText(/^\d+ of \d+ widgets$/);
    for (const t of await texts()) expect(t).toContain("@dash/");
    await clear();

    await set("Show", "mine");
    await expect(row(page, /^Release ?checklist/i)).toHaveCount(1);
    // Mine: the @ai-built packages, plus the draft (a draft has no package
    // subtitle).
    await expect(row(page, /^Deploy ?status/i)).toHaveCount(1);
    for (const t of await texts())
        if (!/^Deploy ?status/i.test(t)) expect(t).toContain("@ai-built/");
    await clear();

    await set("Packages", { label: "@trops/jira" });
    await expect(rows(page)).toHaveCount(2);
    await expect(count(page)).toHaveText(`2 of ${total} widgets`);
    await clear();

    await set(/^(Connections|Providers)$/, "slack");
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, /^Channel ?digest/i)).toHaveCount(1);
    await clear();

    await set("Events", "yes");
    await expect(row(page, /^Open ?tickets/i)).toHaveCount(1);
    await expect(row(page, /^Release ?checklist/i)).toHaveCount(0);
    await clear();

    await set("Handlers", "yes");
    await expect(row(page, /^Ticket ?detail/i)).toHaveCount(1);
    await expect(row(page, /^Open ?tickets/i)).toHaveCount(0);
});

test("SM-W8 Clear and Clear filters list every widget again", async ({
    app: { page },
}) => {
    await openWidgets(page);
    const total = await rows(page).count();
    const clearBtn = wpage(page).getByRole("button", {
        name: "Clear",
        exact: true,
    });
    await expect(clearBtn, "off with no filter").toBeDisabled();
    await wpage(page)
        .getByRole("group", { name: "Filters" })
        .getByRole("combobox", { name: "Show", exact: true })
        .selectOption("builtin");
    await expect(clearBtn).toBeEnabled();
    await clearBtn.click();
    await expect(count(page)).toHaveText(`${total} widgets`);
    await expect(rows(page)).toHaveCount(total);

    const search = wpage(page).getByRole("searchbox", {
        name: "Search widgets",
    });
    await search.fill("zz-no-such-widget");
    await expect(wpage(page).getByText("No widgets match")).toBeVisible();
    await wpage(page)
        .getByRole("button", { name: "Clear filters", exact: true })
        .click();
    await expect(rows(page)).toHaveCount(total);
    await expect(search).toHaveValue("");
});

test("SM-W9 Update all: pick the packages, Update N packages", async ({
    app: { page },
}) => {
    await openWidgets(page);
    // The registry has @trops/github 1.3.0 over the installed 1.2.0.
    const updateAll = wpage(page).getByRole("button", { name: /Update all$/ });
    await expect(updateAll).toBeEnabled({ timeout: 20000 });
    await expect(updateAll).toHaveText(/1 update/);
    await updateAll.click();
    await expect(
        page.locator('[data-testid="update-all-selected-count"]')
    ).toHaveText("Selected 1 of 1");
    await page.locator('[data-testid="update-all-deselect-all"]').click();
    await expect(
        page.getByRole("button", { name: "Update 0 packages" })
    ).toBeDisabled();
    await page.locator('[data-testid="update-all-select-all"]').click();
    await page.getByRole("button", { name: "Update 1 package" }).click();
    await expect(page.getByText(/Run complete: 1 succeeded/)).toBeVisible({
        timeout: 60000,
    });
    await until(
        async () => (await versionOf(page, "@trops/github")) === "1.3.0",
        "@trops/github 1.3.0 in widgets.list()"
    );
    await page.getByRole("button", { name: "Close", exact: true }).click();
    // Nothing left to update: on screen, off.
    const none = wpage(page).getByRole("button", {
        name: "Update all",
        exact: true,
    });
    await expect(none).toBeVisible();
    await expect(none).toBeDisabled();
});

test("SM-W10 Clean up drafts: Delete N drafts", async ({ app: { page } }) => {
    await openWidgets(page);
    expect(await draftIds(page)).toHaveLength(1);
    await wpage(page)
        .getByRole("button", { name: /^Clean up 1 draft$/ })
        .click();
    await page.getByRole("button", { name: "Delete 1 draft" }).click();
    await until(
        async () => (await draftIds(page)).length === 0,
        "the draft gone (drafts.list())"
    );
    await expect(row(page, /^Deploy ?status/i)).toHaveCount(0);
    const off = wpage(page).getByRole("button", {
        name: "Clean up drafts",
        exact: true,
    });
    await expect(off).toBeVisible();
    await expect(off).toBeDisabled();
});

// ---- a widget's page --------------------------------------------------------------------
// The widget page's ⋯ (John, 2026-12-26).
async function widgetAction(page, name) {
    await widgetPage(page)
        .locator('[data-testid="widgets-detail-header"]')
        .getByRole("button", { name: "More actions", exact: true })
        .click();
    await page.getByRole("menuitem", { name, exact: true }).click();
}

test("SM-W11 Open a widget: its page, and its package from the header", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openWidget(page, /^Open ?tickets/i);
    const wp = widgetPage(page);
    await expect(
        wp.locator('[data-testid="widgets-detail-header"]')
    ).toContainText(/Widget · from\s*@trops\/jira/);
    await expect(wp.locator("h1")).toHaveText(/Open ?tickets/i);
    await expect(
        wp.locator('[data-testid="widget-preview-section"]')
    ).toBeVisible();
    await expect(wp.locator('[data-testid="widget-used-on"]')).toContainText(
        "Not on a dashboard yet."
    );
    await expect(wp.locator('[data-testid="widget-settings"]')).toBeVisible();
    await wp
        .getByRole("button", { name: "Open the @trops/jira package" })
        .click();
    await expect(pkgPage(page)).toBeVisible();
    await expect(pkgPage(page).locator("h1")).toHaveText("@trops/jira");
    await back(page, "Widgets").click();
    await expect(count(page)).toBeVisible();
});

test("SM-W12.1 Change with AI: the Dash Lead opens on the widget, not sent", async ({
    app,
}) => {
    await openWidgets(app.page);
    await openWidget(app.page, /^Release ?checklist/i);
    const runs = app.runs().length;
    await widgetAction(app.page, "Change with AI");
    await leadOpenNotSent(app, runs);
});

test("SM-W12.2 Edit the code yourself: the Widget Builder opens with its code", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openWidget(page, /^Release ?checklist/i);
    await widgetAction(page, "Edit the code yourself");
    await expect(
        page.locator('[data-testid="widget-builder-modal"]')
    ).toBeAttached();
    // The builder's header names the widget it's editing, and its Code tab
    // shows that widget's source.
    await expect(
        page.getByText(/Release ?Checklist · editing the code/i)
    ).toBeVisible({ timeout: 20000 });
    await expect(
        page.getByRole("button", { name: "ReleaseChecklist.js", exact: true })
    ).toBeVisible();
    await expect(
        page.getByText("export default ReleaseChecklist;").first()
    ).toBeVisible();
});

test("SM-W13.1 Preview runs by itself; Stop, Reload", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openWidget(page, /^Release ?checklist/i);
    const prev = widgetPage(page).locator(
        '[data-testid="widget-preview-section"]'
    );
    const frame = prev.locator('[data-testid="widget-preview-frame"]');
    await expect(frame, "the widget runs in the preview").toBeVisible({
        timeout: 60000,
    });
    await prev.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(frame).toBeHidden();
    await prev.getByRole("button", { name: "Reload", exact: true }).click();
    await expect(frame).toBeVisible({ timeout: 60000 });
});

test("SM-W13.2 Preview › Set up opens that connection's setup", async ({
    app: { page },
}) => {
    await openWidgets(page);
    // No Slack provider in the fixture.
    await openWidget(page, /^Channel ?digest/i);
    const prev = widgetPage(page).locator(
        '[data-testid="widget-preview-section"]'
    );
    await expect(prev).toContainText(
        /Needs a (connection to slack|slack provider)/i
    );
    await prev.getByRole("button", { name: "Set up Slack" }).click();
    await expect(
        page.getByRole("dialog", { name: "Connect Slack" })
    ).toBeVisible();
});

test("SM-W13.3 Preview › Start preview starts its server (a stand-in)", async ({
    app: { page, electronApp },
}) => {
    await plainKeychainIfMissing(electronApp);
    await seedProviders(page);
    // Its MCP server: no process, no tools, no network.
    await stubMcpServer(electronApp, {
        match: { commandIncludes: "github" },
        tools: [],
    });
    await openWidgets(page);
    await openWidget(page, /^Pull ?requests/i);
    const prev = widgetPage(page).locator(
        '[data-testid="widget-preview-section"]'
    );
    // Two GitHub accounts in the fixture: pick one when asked.
    const choose = prev.getByRole("combobox", {
        name: /connection to github|github (connection|provider)/i,
    });
    if (await choose.isVisible().catch(() => false))
        await choose.selectOption("trops");
    await expect(prev.locator('[data-testid="preview-status"]')).toContainText(
        /starts your .* server/
    );
    await prev
        .getByRole("button", { name: "Start preview", exact: true })
        .click();
    await expect(
        prev.locator('[data-testid="widget-preview-frame"]')
    ).toBeVisible({ timeout: 60000 });
    await prev.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(
        prev.getByRole("button", { name: "Start preview", exact: true })
    ).toBeVisible();
});

test("SM-W14 Used on › Open opens that dashboard", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openWidget(page, /^Start a job/);
    await widgetPage(page)
        .locator('[data-testid="widget-used-on"]')
        .getByRole("button", { name: "Open Code Factory (Dash widgets)" })
        .click();
    await expect(nav(page)).toBeHidden();
    await expect(
        page
            .getByRole("button", {
                name: "Code Factory (Dash widgets)",
                exact: true,
            })
            .first()
    ).toHaveAttribute("aria-current", "page");
});

// ---- a package's page -------------------------------------------------------------------
test("SM-W15 Package › Update to vN (none: Up to date, off)", async ({
    app: { page },
}) => {
    await openWidgets(page);
    // The registry has the installed @trops/jira 2.1.0: nothing newer.
    await openPackageOf(page, /^Open ?tickets/i);
    const upToDate = pkgPage(page).getByRole("button", {
        name: "Up to date",
        exact: true,
    });
    await expect(upToDate).toBeVisible({ timeout: 20000 });
    await expect(upToDate).toBeDisabled();
    await back(page, "Widgets").click();
    // @trops/github: 1.3.0 over the installed 1.2.0.
    await openPackageOf(page, /^Pull ?requests/i);
    await pkgPage(page)
        .getByRole("button", { name: "Update to v1.3.0", exact: true })
        .click({ timeout: 20000 });
    await until(
        async () => (await versionOf(page, "@trops/github")) === "1.3.0",
        "@trops/github 1.3.0 in widgets.list()",
        60000
    );
    await expect(
        pkgPage(page).getByRole("button", { name: "Up to date", exact: true })
    ).toBeDisabled();
});

test("SM-W16 Package › Resume: the draft opens to go on with", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openPackageOf(page, /^Deploy ?status/i);
    await packageAction(page, "Resume");
    await expect(
        page.locator('[data-testid="widget-builder-modal"]')
    ).toBeAttached();
    // Straight to the draft: not the builder's Drafts list.
    await page.waitForTimeout(1500);
    await expect(
        page.getByRole("button", { name: "Build new widget" })
    ).toBeHidden();
});

test("SM-W17 Package › Publish…: Version bump, Allow remixes, Publish", async ({
    app: { page, electronApp },
}) => {
    await plainKeychainIfMissing(electronApp);
    await seedAuthToken(electronApp);
    await openWidgets(page);
    await openPackageOf(page, /^Release ?checklist/i);
    await pkgPage(page)
        .getByRole("button", { name: /^Publish/ })
        .first()
        .click({ timeout: 20000 });
    // This machine's first publish: its signing key first.
    const keygen = page.getByRole("button", { name: "Generate Key" });
    await expect(keygen.or(page.getByText("Version Bump")).first()).toBeVisible(
        { timeout: 30000 }
    );
    if (await keygen.isVisible()) await keygen.click();
    await expect(page.getByText("Version Bump")).toBeVisible({
        timeout: 30000,
    });
    await expect(page.getByText(/Allow remix/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const anyway = page.getByRole("button", { name: "Publish anyway" });
    if (await anyway.isVisible({ timeout: 3000 }).catch(() => false))
        await anyway.click();
    await expect(page.getByText(/^Published v/)).toBeVisible({
        timeout: 60000,
    });
    const sent = reg.getPublishHistory();
    expect(sent, "one publish reached the registry").toHaveLength(1);
    expect(JSON.stringify(sent[0].manifest || {})).toMatch(/releasechecklist/i);
});

/** Release checklist, as built with a connection only this user has. */
async function builtWith(page, ud, { name, type, connector, creds, server }) {
    await F.api(
        page,
        "providers.saveProvider",
        F.APP_ID,
        name,
        type,
        creds,
        "mcp",
        server
    );
    const dir = path.join(ud, "widgets/@ai-built/releasechecklist");
    const file = path.join(dir, "package.json");
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    pkg.dash = {
        ...pkg.dash,
        permissions: { mcp: { servers: { [type]: { tools: ["echo"] } } } },
    };
    fs.writeFileSync(file, JSON.stringify(pkg, null, 2));
    fs.writeFileSync(
        path.join(dir, "widgets/ReleaseChecklist.js"),
        `import React from "react";
import { useConnection } from "@trops/dash-core";
export default function ReleaseChecklist() {
    const c = useConnection("${connector}");
    return <button onClick={() => c.callTool("echo", { message: "hi" })}>Load</button>;
}
`
    );
    fs.writeFileSync(
        path.join(dir, "widgets/ReleaseChecklist.dash.js"),
        `import ReleaseChecklist from "./ReleaseChecklist";
export default { component: ReleaseChecklist, canHaveChildren: false, workspace: "ai-built", type: "widget", userConfig: {}, connections: [{ id: "${connector}" }] };
`
    );
    // The window read its connections before this one was added.
    await F.reload(page);
}

/** Its Publish window; the first one makes this machine's signing key. */
async function openPublish(page) {
    await openWidgets(page);
    await openPackageOf(page, /^Release ?checklist/i);
    await pkgPage(page)
        .getByRole("button", { name: /^Publish/ })
        .first()
        .click({ timeout: 20000 });
    const keygen = page.getByRole("button", { name: "Generate Key" });
    await expect(keygen.or(page.getByText("Version Bump")).first()).toBeVisible(
        { timeout: 30000 }
    );
    if (await keygen.isVisible()) await keygen.click();
    await expect(page.getByText("Version Bump")).toBeVisible({
        timeout: 30000,
    });
}

test("SM-W27 Package › Publish…: your own connection goes out with it, without what you filled in", async ({
    app: { page, electronApp, ud },
}) => {
    F.core.need("own-connections", "publishing a connection of your own");
    await plainKeychainIfMissing(electronApp);
    await seedAuthToken(electronApp);
    await builtWith(page, ud, {
        name: "Orders",
        type: "orders",
        connector: "acme-orders-mcp",
        creds: { apiKey: "never-sent-1" },
        server: {
            transport: "stdio",
            command: "npx",
            args: ["-y", "acme-orders-mcp"],
            envMapping: { ORDERS_KEY: "apiKey" },
        },
    });
    const before = reg.getPublishHistory().length;
    await openPublish(page);
    const own = page.getByTestId("own-connections");
    await expect(own).toContainText("Your connection, published with it");
    await expect(own).toContainText("npx acme-orders-mcp");
    await expect(own).toContainText("What you filled in isn't published");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText(/^Published v/)).toBeVisible({
        timeout: 60000,
    });
    await expect(page.getByText(/Published your connection/)).toBeVisible();
    // The connection first, so nobody can get the widget without it.
    const sent = reg.getPublishHistory().slice(before);
    expect(sent.map((s) => s.manifest.type || "widget")).toEqual([
        "connection",
        "widget",
    ]);
    const id = `@trops/${sent[0].manifest.name}`;
    await expect(page.getByText(id).first()).toBeVisible();
    expect(JSON.stringify(sent[1].manifest)).toContain(id);
    expect(JSON.stringify(sent)).not.toContain("never-sent-1");
});

test("SM-W28 Package › Publish…: a connection only your Mac can reach stops it", async ({
    app: { page, electronApp, ud },
}) => {
    F.core.need("own-connections", "publishing a connection of your own");
    await plainKeychainIfMissing(electronApp);
    await seedAuthToken(electronApp);
    await builtWith(page, ud, {
        name: "Stock",
        type: "stock",
        connector: "own/stock",
        creds: {},
        server: {
            transport: "streamable_http",
            url: "http://localhost:7777/mcp",
        },
    });
    const before = reg.getPublishHistory().length;
    await openPublish(page);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(
        page.getByText("This widget can't be published yet")
    ).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId("cant-publish")).toContainText("Stock");
    await expect(
        page.getByRole("button", { name: "Publish anyway" })
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Open Connections" }).click();
    await expect(page.getByText("http://localhost:7777/mcp")).toBeVisible({
        timeout: 20000,
    });
    expect(reg.getPublishHistory(), "nothing was sent").toHaveLength(before);
});

test("SM-W18.1 Package ⋯ › View code: the code window, Close", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openPackageOf(page, /^Open ?tickets/i);
    const header = pkgPage(page).locator(
        '[data-testid="widgets-detail-header"]'
    );
    await header.getByRole("button", { name: "More actions" }).first().click();
    await expect(
        page.getByRole("menuitem", { name: "Open in Finder" })
    ).toBeVisible();
    await page.getByRole("menuitem", { name: "View code" }).click();
    const code = page.getByRole("dialog", { name: / code$/ });
    await expect(code).toBeVisible();
    await expect(code).toContainText("The code running now");
    await code.getByRole("button", { name: "Close", exact: true }).click();
    await expect(code).toBeHidden();
});

test("SM-W18.2 Package ⋯ › Open in Finder", async () => {
    test.skip(
        true,
        "window.mainApi.shell.openPath calls Electron's shell in the preload, not through the main process, so a main-process stub can't catch it (mainApi is frozen by contextBridge); unstubbed it opens the OS file manager"
    );
});

test("SM-W19.1 Package ⋯ › Uninstall package…: gone from widgets.list()", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openPackageOf(page, /^Channel ?digest/i);
    await packageAction(page, "Uninstall package…");
    await page
        .getByRole("button", { name: "Uninstall", exact: true })
        .last()
        .click();
    await until(
        async () => !(await installedIds(page)).includes("@trops/slack"),
        "@trops/slack gone from widgets.list()"
    );
    await expect(pkgPage(page)).toBeHidden();
    await expect(row(page, /^Channel ?digest/i)).toHaveCount(0);
});

test("SM-W19.3 Widget ⋯ › Uninstall package…: names the package, then it's gone", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openWidget(page, /^Channel ?digest/i);
    await widgetAction(page, "Uninstall package…");
    await expect(page.getByText("Uninstall slack?")).toBeVisible();
    await page
        .getByRole("button", { name: "Uninstall", exact: true })
        .last()
        .click();
    await until(
        async () => !(await installedIds(page)).includes("@trops/slack"),
        "@trops/slack gone from widgets.list()"
    );
    await expect(widgetPage(page)).toBeHidden();
    await expect(row(page, /^Channel ?digest/i)).toHaveCount(0);
});

test("SM-W19.2 A draft's Delete package…: the draft is gone", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openPackageOf(page, /^Deploy ?status/i);
    await packageAction(page, "Delete package…");
    await page
        .getByRole("button", { name: "Delete", exact: true })
        .last()
        .click();
    await until(
        async () => (await draftIds(page)).length === 0,
        "the draft gone (drafts.list())"
    );
    await expect(row(page, /^Deploy ?status/i)).toHaveCount(0);
});

test("SM-W20 Package › Checks: passed, or what to fix and Fix with AI", async ({
    app,
}) => {
    const { page } = app;
    await openWidgets(page);
    await openPackageOf(page, /^Release ?checklist/i);
    await expect(
        pkgPage(page).locator('[data-testid="package-checks"]')
    ).toContainText("Passed its checks.");
    await back(page, "Widgets").click();
    // @acme/sprint-charts reaches mainApi.bots: it fails its checks.
    await openPackageOf(page, /^Sprint ?burndown/i);
    const checks = pkgPage(page).locator('[data-testid="package-checks"]');
    await expect(checks).toContainText("pass its checks");
    const runs = app.runs().length;
    await checks.getByRole("button", { name: "Fix with AI" }).click();
    await leadOpenNotSent(app, runs);
});

test("SM-W21.1 Package › Widgets in it › Open: that widget's page", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openPackageOf(page, /^Open ?tickets/i);
    await pkgPage(page)
        .locator('[data-testid="package-widgets"]')
        .getByRole("button", { name: /^Open Ticket ?detail/i })
        .click();
    await expect(widgetPage(page).locator("h1")).toHaveText(/Ticket ?detail/i);
});

test("SM-W21.2 Package › Needs connections › Set up: that connection's setup", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openPackageOf(page, /^Channel ?digest/i);
    const need = pkgPage(page).locator('[data-testid="needed-provider"]');
    await expect(need).toContainText("Not set up");
    await need.getByRole("button", { name: "Set up slack" }).click();
    await settingsPage(page, PROVIDERS);
});

test("SM-W21.3 Package › Needs connections › Open: that connection's page", async ({
    app: { page, electronApp },
}) => {
    await plainKeychainIfMissing(electronApp);
    await seedProviders(page);
    await openWidgets(page);
    await openPackageOf(page, /^Open ?tickets/i);
    await pkgPage(page)
        .locator('[data-testid="needed-provider"]')
        .getByRole("button", { name: "Open databake" })
        .click();
    await settingsPage(page, PROVIDERS);
    await expect(page.getByText("databake").first()).toBeVisible();
});

test("SM-W22 Package › Permissions › Manage in Permissions & approvals", async ({
    app: { page },
}) => {
    await openWidgets(page);
    await openPackageOf(page, /^Open ?tickets/i);
    await pkgPage(page)
        .locator('[data-testid="package-permissions"]')
        .getByRole("button", { name: "Manage in Permissions & approvals" })
        .click();
    await settingsPage(page, "Permissions & approvals");
});

// ---- Browse registry --------------------------------------------------------------------
// A registry row: its name, "Installed" when it is, its widget count.
const regRow = (page, name) =>
    detail(page).getByRole("button", {
        name: new RegExp(`^${name}\\s*(Installed)?\\s*\\d*$`),
    });
async function browse(page) {
    await openWidgets(page);
    await wpage(page)
        .getByRole("button", { name: "Browse registry", exact: true })
        .click();
    await expect(regRow(page, "Jira")).toBeVisible({ timeout: 20000 });
}
// A row's opacity, with every element it sits in.
const shownOpacity = (loc) =>
    loc.evaluate((el) => {
        let o = 1;
        for (let e = el; e && e !== document.body; e = e.parentElement)
            o *= parseFloat(getComputedStyle(e).opacity || "1");
        return o;
    });

test("SM-W23 Browse registry lists the registry's packages", async ({
    app: { page },
}) => {
    await browse(page);
    await expect(detail(page)).toHaveAttribute("aria-label", "Browse registry");
    for (const name of [
        "Jira",
        "GitHub",
        "Slack",
        "Google Calendar",
        "Algolia",
        "Weather",
        "Kiosk clock",
    ])
        await expect(regRow(page, name), name).toBeVisible();
    // Installed ones say so.
    await expect(regRow(page, "Jira")).toContainText("Installed");
    await expect(regRow(page, "Weather")).not.toContainText("Installed");
});

test("SM-W24 One back in the registry: ← Widgets, then ← Browse registry", async ({
    app: { page },
}) => {
    await browse(page);
    await expect(back(page, "Widgets")).toHaveCount(1);
    await expect(back(page, "Browse registry")).toHaveCount(0);
    await regRow(page, "Weather").click();
    await expect(back(page, "Browse registry")).toHaveCount(1);
    await expect(back(page, "Widgets")).toHaveCount(0);
    await back(page, "Browse registry").click();
    await expect(regRow(page, "Weather")).toBeVisible();
    await back(page, "Widgets").click();
    await expect(detail(page)).toBeHidden();
    await expect(count(page)).toBeVisible();
});

test("SM-W25 Registry › Search packages, Show all packages", async ({
    app: { page },
}) => {
    await browse(page);
    const search = detail(page).getByRole("searchbox", {
        name: "Search packages...",
    });
    await search.fill("calendar");
    await expect(regRow(page, "Google Calendar")).toBeVisible();
    await expect(regRow(page, "Jira")).toHaveCount(0);
    await expect(
        detail(page).getByText("1 package", { exact: true })
    ).toBeVisible();
    await search.fill("");
    await expect(regRow(page, "Jira")).toBeVisible();
    // A package needing an API this app lacks shows only with Show all.
    await expect(regRow(page, "Factory floor gauge")).toHaveCount(0);
    await detail(page)
        .getByRole("checkbox", { name: "Show all packages" })
        .check();
    await expect(regRow(page, "Factory floor gauge")).toBeVisible();
});

test("SM-W26 Registry › Install Package: installed, Done stays on the package", async ({
    app: { page },
}) => {
    await browse(page);
    await regRow(page, "Weather").click();
    await page
        .getByRole("button", { name: "Install Package", exact: true })
        .click();
    await expect(page.getByText("Installation Complete")).toBeVisible({
        timeout: 60000,
    });
    await done(page).click();
    await until(
        async () => (await installedIds(page)).includes(WEATHER_PKG.id),
        "@community/weather in widgets.list()"
    );
    // Still on the package, which shows Installed.
    await expect(back(page, "Browse registry")).toBeVisible();
    const button = page.getByRole("button", { name: "Installed", exact: true });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    // Its row on the list: Installed, and not faded.
    await back(page, "Browse registry").click();
    const weather = regRow(page, "Weather");
    await expect(weather).toContainText("Installed");
    expect(await shownOpacity(weather)).toBe(
        await shownOpacity(regRow(page, "Kiosk clock"))
    );
    expect(await weather.evaluate((el) => getComputedStyle(el).opacity)).toBe(
        "1"
    );
});

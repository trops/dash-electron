/**
 * What Dash opens on (dash-core DASH-374, first-screen PRD): the home screen
 * with dashboards, the first screen without. See ACTIONS.md › Start.
 *
 * Every test runs on the mock registry, whose stock themes include the four
 * the first screen offers. Bots and Dash Lead answer from the fake CLI.
 */
const F = require("./_flows");
const reg = require("../helpers/mock-registry");
const { registerFixtureRegistry } = require("../helpers/seed-fixture");
const { expect, until } = F;

const NEED = "the home screen and the first screen (DASH-374)";
const withRegistry = async ({}, use) => {
    const port = await reg.startMockRegistry();
    registerFixtureRegistry(reg.registerPackage);
    try {
        await use({ DASH_REGISTRY_API_URL: `http://127.0.0.1:${port}` });
    } finally {
        await reg.stopMockRegistry();
    }
};
const test = F.test.extend({ appEnv: withRegistry });
const newUser = F.test.extend({
    appEnv: withRegistry,
    newUser: async ({}, use) => use(true),
});

const homeScreen = (page) => page.locator('[data-testid="home-screen"]');
const firstScreen = (page) => page.locator('[data-testid="first-screen"]');
const part = (page, name) => page.getByRole("region", { name, exact: true });
const press = (scope, name) =>
    scope.getByRole("button", { name, exact: true }).first().click();
const collapse = (page) =>
    page.getByRole("button", { name: "Collapse sidebar" });
const expand = (page) => page.getByRole("button", { name: "Expand sidebar" });
const settingsNav = (page) =>
    page.locator('nav[aria-label="Settings sections"]');
const settingsPage = (page, name) =>
    settingsNav(page)
        .getByRole("button", { name: new RegExp(`^${name}`) })
        .first();
const makingTitle = (page) =>
    F.createWindow(page).getByRole("heading", { level: 2 }).first();
const openCard = (page, name) =>
    press(part(page, "Recent dashboards"), `Open ${name}`);
const shownDashboard = (page, name) =>
    expect(page.getByText(new RegExp(`^${name} team`)).first()).toBeVisible();

test("HS1 Dash opens on the home screen: the last opened first, three at most", async ({
    app: { page },
}) => {
    F.core.need("start-screen", NEED);
    await expect(homeScreen(page)).toBeVisible();
    await expect(page.getByText("Hi, I'm Dash Lead")).toBeVisible();
    const cards = page.locator('[data-testid="home-card"]');
    await expect(cards).toHaveCount(3);
    // The fixture's only recent.
    await expect(cards.first()).toContainText("Code Factory");
    await expect(collapse(page), "the nav has its names").toBeVisible();
});

test("HS2 A card opens its dashboard and narrows the nav; Home goes back and opens it", async ({
    app: { page },
}) => {
    F.core.need("start-screen", NEED);
    await openCard(page, "Code Factory");
    await shownDashboard(page, "Code Factory");
    await expect(expand(page)).toBeVisible();
    await page
        .locator('[data-testid="dash-nav"]')
        .getByTitle("Home", { exact: true })
        .click();
    await expect(homeScreen(page)).toBeVisible();
    await expect(collapse(page)).toBeVisible();
});

test("HS3 The nav opened by hand stays open to the next dashboard; Dash goes home", async ({
    app: { page },
}) => {
    F.core.need("start-screen", NEED);
    await openCard(page, "Code Factory");
    await expand(page).click();
    await page
        .getByRole("button", { name: /^Probe( \d+)?$/ })
        .first()
        .click();
    await shownDashboard(page, "Probe");
    await expect(collapse(page)).toBeVisible();
    await press(page, "Dash: all your dashboards");
    await expect(homeScreen(page)).toBeVisible();
    // The one just opened is first.
    await expect(
        page.locator('[data-testid="home-card"]').first()
    ).toContainText("Probe");
});

test("HS4 View more: dashboards and jobs open their Settings pages", async ({
    app: { page },
}) => {
    F.core.need("start-screen", NEED);
    await press(page, "View more dashboards");
    await expect(settingsPage(page, "Dashboards")).toHaveAttribute(
        "aria-current",
        "page"
    );
    await press(page, "Close Settings");
    await press(page, "View more jobs");
    await expect(settingsPage(page, "Jobs")).toHaveAttribute(
        "aria-current",
        "page"
    );
});

test("HS5 Browse the registry opens its dashboards", async ({
    app: { page },
}) => {
    F.core.need("start-screen", NEED);
    await press(part(page, "Recent dashboards"), "Browse the registry");
    await expect(makingTitle(page)).toHaveText("Making a dashboard");
});

test("HS6 Send asks Dash Lead those words and narrows the nav; Home opens it", async ({
    app,
}) => {
    F.core.need("start-screen", NEED);
    const { page } = app;
    const box = page.getByRole("textbox", { name: "Ask Dash Lead" });
    const send = page
        .locator('[data-testid="start-ask"]')
        .getByRole("button", { name: "Send", exact: true });
    await expect(send, "nothing to send").toBeDisabled();
    // An idea fills the box, to change first.
    await press(page, "Make me a habit tracker");
    await expect(box).toHaveValue("Make me a habit tracker");
    expect(app.runs(), "nothing sent yet").toHaveLength(0);
    await send.click();
    await until(
        () =>
            app
                .runs()
                .some((r) =>
                    JSON.stringify(r).includes("Make me a habit tracker")
                ),
        "Dash Lead was asked those words",
        20000
    );
    await expect(box).toHaveValue("");
    await expect(expand(page)).toBeVisible();
});

test("HS7 A job opens on its dashboard", async ({ app: { page } }) => {
    F.core.need("start-screen", NEED);
    const jobs = part(page, "Jobs").locator('[data-testid="home-job"]');
    await expect(jobs.first()).toBeVisible();
    expect(await jobs.count()).toBeLessThanOrEqual(5);
    await jobs.filter({ hasText: "DASH-246" }).first().click();
    await expect(homeScreen(page)).toHaveCount(0);
    await expect(page.locator('[data-testid="job-foot"]')).toBeVisible();
});

test("HS8 Opened again, Dash shows the home screen, not the last dashboard", async ({
    app,
}) => {
    F.core.need("start-screen", NEED);
    await openCard(app.page, "Code Factory");
    await shownDashboard(app.page, "Code Factory");
    await app.restart();
    await expect(homeScreen(app.page)).toBeVisible();
});

test("HS9 The account menu has Settings", async ({ app: { page } }) => {
    F.core.need("start-screen", NEED);
    await expect(
        page
            .locator('[data-testid="dash-nav"]')
            .getByRole("button", { name: "Settings", exact: true })
    ).toHaveCount(0);
    await F.openSettings(page);
    await expect(settingsNav(page)).toBeVisible();
});

newUser(
    "FS1 No dashboards: the first screen, and no Welcome window",
    async ({ app: { page } }) => {
        F.core.need("start-screen", NEED);
        await expect(firstScreen(page)).toBeVisible();
        for (const name of [
            "Choose a look",
            "Connect an AI model so the bots can work",
            "Pick a dashboard and start using it",
        ])
            await expect(part(page, name)).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(page.getByText("Kitchen Sink")).toHaveCount(0);
    }
);

newUser("FS2 Light or dark is used and kept", async ({ app: { page } }) => {
    F.core.need("start-screen", NEED);
    const light = page.getByRole("radio", { name: "Light", exact: true });
    const dark = page.getByRole("radio", { name: "Dark", exact: true });
    const toLight = (await dark.getAttribute("aria-checked")) === "true";
    const pick = toLight ? light : dark;
    await pick.click();
    await expect(pick).toHaveAttribute("aria-checked", "true");
    await page.waitForTimeout(500);
    await F.reload(page);
    await expect(pick, "kept").toHaveAttribute("aria-checked", "true");
});

newUser(
    "FS3 A theme is installed and used in one click, and kept",
    async ({ app: { page } }) => {
        F.core.need("start-screen", NEED);
        const used = page.getByRole("button", {
            name: "Nordic Frost, in use",
        });
        await expect(used).toHaveCount(0);
        await page.getByRole("button", { name: "Use Nordic Frost" }).click();
        await expect(used).toBeVisible({ timeout: 20000 });
        await F.reload(page);
        await expect(used, "kept").toBeVisible();
    }
);

newUser(
    "FS4 The look's buttons: the registry's themes, and making one",
    async ({ app: { page } }) => {
        F.core.need("start-screen", NEED);
        const look = part(page, "Choose a look");
        for (const name of ["Browse the registry", "Create your own"]) {
            await press(look, name);
            await expect(makingTitle(page)).toHaveText("Making a theme");
            await press(F.createWindow(page), "Close");
            await expect(F.createWindow(page)).toHaveCount(0);
        }
    }
);

newUser(
    "FS5 The AI models' buttons open their windows",
    async ({ app: { page } }) => {
        F.core.need("start-screen", NEED);
        const ai = part(page, "Connect an AI model so the bots can work");
        await press(ai, "Add key: Anthropic API key");
        const key = page.locator('[data-testid="start-key"]');
        await expect(key).toBeVisible();
        await press(key, "Cancel");
        await expect(key).toHaveCount(0);
        await press(ai, "Add a provider");
        await expect(page.getByRole("dialog").last()).toBeVisible();
    }
);

newUser(
    "FS6 A dashboard: your own, or one from the registry",
    async ({ app: { page } }) => {
        F.core.need("start-screen", NEED);
        const pick = part(page, "Pick a dashboard and start using it");
        for (const name of [
            "Create your own dashboard",
            "Browse the registry",
        ]) {
            await press(pick, name);
            await expect(makingTitle(page)).toHaveText("Making a dashboard");
            await press(F.createWindow(page), "Close");
            await expect(F.createWindow(page)).toHaveCount(0);
        }
    }
);

newUser(
    "FS7 Load a profile from my account opens Settings › Profiles",
    async ({ app: { page } }) => {
        F.core.need("start-screen", NEED);
        await press(page, "Load a profile from my account");
        await expect(settingsPage(page, "Profiles")).toHaveAttribute(
            "aria-current",
            "page"
        );
    }
);

newUser(
    "FS8 Send asks Dash Lead those words and narrows the nav",
    async ({ app }) => {
        F.core.need("start-screen", NEED);
        const { page } = app;
        await page
            .getByRole("textbox", { name: "Ask Dash Lead" })
            .fill("Watch my pull requests, please");
        await page
            .locator('[data-testid="start-ask"]')
            .getByRole("button", { name: "Send", exact: true })
            .click();
        await until(
            () =>
                app
                    .runs()
                    .some((r) =>
                        JSON.stringify(r).includes(
                            "Watch my pull requests, please"
                        )
                    ),
            "Dash Lead was asked those words",
            20000
        );
        await expect(expand(page)).toBeVisible();
    }
);

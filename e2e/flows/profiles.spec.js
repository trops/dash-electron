/**
 * Settings › Profiles when each profile is its own setup (dash-core
 * dash-profiles PRD, US-6; DASH_PROFILE_FOLDERS=1). See ACTIONS.md ›
 * "Profiles that are separate setups".
 *
 * A switch restarts Dash: it exits with DASH_RESTART_CODE and the test
 * starts it again on the same data.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { gzipSync } = require("zlib");
const F = require("./_flows");
const { expect } = F;
const { closeApp } = require("../helpers/electron-app");

const test = F.test.extend({
    appEnv: async ({}, use) =>
        use({ DASH_PROFILE_FOLDERS: "1", DASH_RESTART_CODE: "75" }),
});

const nav = (page) => page.locator('nav[aria-label="Settings sections"]');
const detail = (page) => page.locator('[data-testid="profile-detail"]');
const press = (at, name) =>
    at.getByRole("button", { name, exact: true }).first().click();
const box = (at, name) => at.getByRole("checkbox", { name, exact: true });
const win = (page, name) => page.getByRole("dialog", { name, exact: true });

async function openSettings(page, section) {
    // A new profile has no dashboard to open first.
    await F.closeRail(page).catch(() => {});
    await page.keyboard.press("Escape");
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await nav(page).getByRole("button", { name: section }).first().click();
}
const openProfiles = async (page) => {
    await openSettings(page, /^Profiles/);
    await expect(page.getByTestId("profile-connections")).toBeVisible();
};
const host = async (page, method, ...args) => {
    const r = await F.api(page, `profiles.host.${method}`, ...args);
    if (r.error) throw new Error(r.error);
    return r.value;
};

/** Do what restarts Dash, then start it again as the restart would. */
async function restartBy(app, act) {
    const proc = app.electronApp.process();
    const ended = new Promise((resolve) => proc.once("exit", resolve));
    await act();
    expect(await ended).toBe(75);
    await closeApp(app.electronApp, { keepUserData: true }).catch(() => {});
    await app.restart();
    return app.page;
}

async function newProfile(page, name, start) {
    await page.getByTestId("profiles-new").click();
    await page.getByLabel("Name", { exact: true }).fill(name);
    await expect(detail(page).getByRole("heading", { level: 1 })).toHaveText(
        name
    );
    if (start) await detail(page).getByText(start, { exact: true }).click();
    await press(detail(page), "Create profile");
    await expect(
        page.locator('[data-testid^="profile-row-"]', { hasText: name })
    ).toBeVisible();
}
const idOf = async (page, name) =>
    (await host(page, "list")).profiles.find((p) => p.name === name).id;
async function switchTo(app, name) {
    const id = await idOf(app.page, name);
    return restartBy(app, async () => {
        await app.page.getByTestId(`profile-row-${id}`).click();
        await app.page.getByTestId("profile-switch").click();
    });
}

test("PF-1 A tick is saved after its window, and shares only that", async ({
    app: { page },
}) => {
    await openProfiles(page);
    const ticks = detail(page).getByRole("checkbox");
    const first = ticks.first();
    await first.check();
    await expect(page.getByTestId("settings-changes")).toHaveText(
        "Unsaved changes"
    );
    expect(Object.values((await host(page, "mine")).ticked).flat()).toEqual([]);
    await page
        .getByTestId("settings-footer-actions")
        .getByRole("button", { name: "Save", exact: true })
        .click();
    const ask = win(page, "Save sharing");
    await expect(
        ask.getByRole("list", { name: "Sharing" }).getByRole("listitem")
    ).toHaveCount(1);
    await press(ask, "Save");
    await expect(ask).toBeHidden();
    await expect
        .poll(async () =>
            Object.values((await host(page, "mine")).ticked).flat()
        )
        .toHaveLength(1);
});

test("PF-2 Make one based on Default and one fresh, switch, rename, delete", async ({
    app,
}) => {
    let page = app.page;
    await openProfiles(page);
    const names = await detail(page)
        .getByRole("list", { name: "Skills" })
        .getByRole("listitem")
        .count();
    await newProfile(page, "Side projects");
    await newProfile(page, "Client demo", "Start fresh");
    const made = (await host(page, "list")).profiles;
    expect(made.map((p) => [p.name, !!p.fresh])).toEqual([
        ["Default", false],
        ["Side projects", false],
        ["Client demo", true],
    ]);

    page = await switchTo(app, "Side projects");
    await openProfiles(page);
    await expect(detail(page).getByRole("heading", { level: 1 })).toHaveText(
        "Side projects"
    );
    await expect(
        detail(page).getByRole("list", { name: "Skills" }).getByRole("listitem")
    ).toHaveCount(names);
    await expect(detail(page).getByTestId("profile-dashboards")).toContainText(
        "None yet."
    );
    await detail(page).getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.getByLabel("Profile name").fill("Hobby");
    await press(detail(page), "Save name");
    await expect(detail(page).getByRole("heading", { level: 1 })).toHaveText(
        "Hobby"
    );

    await page.getByTestId("profile-delete").click();
    const ask = win(page, "Delete Hobby");
    await expect(ask).toContainText("Everything in Hobby will be deleted");
    await expect(ask).not.toContainText("Your other profiles will lose these");
    page = await restartBy(app, () => press(ask, "Delete profile"));
    const left = await host(page, "list");
    expect(left.activeId).toBe("default");
    expect(left.profiles.map((p) => p.name)).toEqual([
        "Default",
        "Client demo",
    ]);
});

test("PF-3 Copy a dashboard to another profile, which adds it with its bots paused", async ({
    app,
}) => {
    let page = app.page;
    await openProfiles(page);
    await newProfile(page, "Client demo", "Start fresh");
    await nav(page)
        .getByRole("button", { name: /^Dashboards/ })
        .click();
    const [ws] = await F.workspaces(page);
    await page
        .getByTestId("dashboards-page")
        .getByRole("button", { name: new RegExp(`^${ws.name}`) })
        .first()
        .click();
    await page.getByTestId("overflow-menu").getByRole("button").last().click();
    await page
        .getByRole("menuitem", { name: "Copy to other profiles…" })
        .click();
    const copy = win(page, "Copy to other profiles");
    await expect(
        copy.getByRole("button", { name: "Copy", exact: true })
    ).toBeDisabled();
    await box(copy, "Client demo").check();
    await press(copy, "Copy");
    await expect(copy).toBeHidden();
    await nav(page)
        .getByRole("button", { name: /^Profiles/ })
        .click();

    page = await switchTo(app, "Client demo");
    const offer = win(page, "A dashboard from Default");
    await expect(offer).toContainText(ws.name);
    await press(offer, "Add dashboard");
    await expect(offer).toBeHidden();
    await expect
        .poll(async () => (await F.workspaces(page)).map((w) => w.name))
        .toEqual([ws.name]);
    const bots = (await F.api(page, "bots.list")).filter(
        (b) => b.workspaceId && b.role !== "lead"
    );
    expect(bots.length).toBeGreaterThan(0);
    const paused = JSON.stringify(await F.api(page, "bots.getPauseState"));
    for (const b of bots) expect(paused).toContain(b.id);
    expect(await host(page, "offers")).toEqual([]);
});

/** A saved profile (dash-core profileSetup.js), with no widgets to fetch. */
function savedProfile(file) {
    const setup = {
        dashboards: [{ id: 501, name: "Trips", menuId: 502, layout: [] }],
        folders: [{ id: 502, name: "Travel" }],
        themes: {},
        bots: [
            {
                id: "bot_trip",
                name: "Trip planner",
                instructions: "Plan trips.",
                workspaceId: "501",
            },
        ],
    };
    fs.writeFileSync(
        file,
        JSON.stringify({
            kind: "dash-profile",
            schemaVersion: 3,
            profileId: "p-saved",
            name: "Side projects",
            createdOn: "Laptop",
            widgets: {},
            providers: [],
            setup: gzipSync(JSON.stringify(setup)).toString("base64"),
        })
    );
}

test("PF-4 Load a profile from a file: it opens as its own, and the open one is unchanged", async ({
    app,
}) => {
    let page = app.page;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dash-saved-"));
    const file = path.join(dir, "side.dashprofile");
    savedProfile(file);
    try {
        const before = (await F.workspaces(page)).map((w) => w.name);
        await openProfiles(page);
        await app.electronApp.evaluate(({ dialog }, picked) => {
            dialog.showOpenDialog = async () => ({
                canceled: false,
                filePaths: [picked],
            });
        }, file);
        await page.getByTestId("profiles-load").click();
        await expect(page.getByTestId("load-v2-dashboard")).toContainText(
            "Trips · new"
        );
        await expect(page.getByLabel("Profile name")).toHaveValue(
            "Side projects"
        );
        page = await restartBy(app, () =>
            page.getByRole("button", { name: "Load", exact: true }).click()
        );
        await expect
            .poll(async () => (await F.workspaces(page)).map((w) => w.name), {
                timeout: 30000,
            })
            .toEqual(["Trips"]);
        await expect(win(page, "Loading Side projects")).toBeHidden();
        expect((await F.api(page, "bots.getPauseState")).bots).toContain(
            "bot_trip"
        );

        await openProfiles(page);
        await expect(
            detail(page).getByRole("heading", { level: 1 })
        ).toHaveText("Side projects");
        page = await switchTo(app, "Default");
        expect((await F.workspaces(page)).map((w) => w.name)).toEqual(before);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

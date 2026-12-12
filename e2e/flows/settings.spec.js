/**
 * Settings (sidebar › Settings): every page of the Library menu, Search,
 * Back, and the actions that save. See ACTIONS.md › Settings.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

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

const PAGES = [
    "Providers & tools",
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
    await page
        .getByRole("button", { name: /^← Back/ })
        .first()
        .click();
    await expect(nav(page)).toBeHidden();
});

test("S4 Widgets › Add to Code Factory", async ({ app: { page } }) => {
    await open(page, "Widgets");
    await page
        .getByRole("button", { name: /^Add to Code Factory/ })
        .first()
        .click();
    const cfg = page.locator('[data-testid="add-configure"]');
    await expect(cfg).toBeVisible();
    await cfg.getByRole("button", { name: /^Add to Code Factory/ }).click();
    await until(
        async () =>
            F.allItems(await F.workspace(page, FX.cf)).some(
                (i) => i.type === "widget"
            ),
        "a widget on Code Factory"
    );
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
    await page.getByRole("menuitem", { name: /^Duplicate/ }).click();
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

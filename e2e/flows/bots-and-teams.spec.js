/**
 * Settings › Bots & teams (dash-core DASH-340; screen map marks 17, 24,
 * 26–28, call 4 A and C5, John 2026-12-19). See ACTIONS.md › Settings ›
 * Bots & teams. Each action's result is read back through the app's own
 * API (`window.mainApi`) or the UI.
 */
const F = require("./_flows");
const { test, expect, until } = F;

const nav = (page) => page.locator('nav[aria-label="Settings sections"]');
async function open(page) {
    F.core.need("bots-directory", "Settings › Bots & teams (DASH-340)");
    await F.home(page);
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await expect(nav(page)).toBeVisible();
    await nav(page)
        .getByRole("button", { name: /^Bots & teams/ })
        .first()
        .click();
    await expect(page.locator('[data-testid="bots-directory"]')).toBeVisible();
}
const list = (page) => page.locator('[data-testid="bots-directory"]');
const yours = (page) => page.getByRole("list", { name: "Your bots" });
const summary = (page) => page.locator('[data-testid="bot-summary"]');
const pick = (page, name) =>
    list(page).getByRole("button", { name, exact: true }).first().click();
async function dashTeam(page) {
    return (await F.api(page, "bots.listDashTeam")) || [];
}

test("SM-BT1 Search bots narrows the list", async ({ app: { page } }) => {
    await open(page);
    await page
        .getByRole("searchbox", { name: "Search bots" })
        .or(page.getByRole("textbox", { name: "Search bots" }))
        .or(page.getByPlaceholder("Search bots"))
        .first()
        .fill("Coder");
    await expect(
        yours(page).getByRole("button", { name: "Coder", exact: true })
    ).toBeVisible();
    await expect(
        yours(page).getByRole("button", { name: "Triage", exact: true })
    ).toHaveCount(0);
});

test("SM-BT2 Team narrows the list to one team's bots", async ({
    app: { page },
}) => {
    await open(page);
    await list(page)
        .getByRole("combobox", { name: "Team" })
        .selectOption({ label: "Not on a dashboard" });
    await expect(
        yours(page).getByRole("button", { name: "Docs helper", exact: true })
    ).toBeVisible();
    await expect(
        yours(page).getByRole("button", { name: "Coder", exact: true })
    ).toHaveCount(0);
});

test("SM-BT3 Pick a bot: its summary and the teams it's on", async ({
    app: { page },
}) => {
    await open(page);
    await pick(page, "Coder");
    await expect(summary(page)).toContainText("Coder");
    await expect(
        summary(page).locator('[data-testid="bot-summary-rows"]')
    ).toContainText("SOUL.md");
    await expect(
        summary(page).locator('[data-testid="bot-summary-teams"]')
    ).toContainText("Code Factory");
});

test("SM-BT4 On these teams › Open opens that dashboard's Workflow", async ({
    app: { page },
}) => {
    await open(page);
    await pick(page, "Coder");
    await summary(page)
        .getByRole("button", { name: "Open Coder on Code Factory" })
        .click();
    await expect(F.wfHeader(page)).toBeVisible({ timeout: 15000 });
});

test("SM-BT5 A bot built into Dash is view only", async ({ app: { page } }) => {
    await open(page);
    await pick(page, "Builder");
    await expect(summary(page)).toContainText("Built into Dash · view only");
    await expect(
        summary(page).getByRole("button", { name: "Edit bot Builder" })
    ).toBeDisabled();
    await expect(
        page.getByRole("button", { name: "Edit Dash Lead" })
    ).toHaveCount(0);
});

test("SM-BT6 The Dash team's Team page: pause a role, then resume it (C5)", async ({
    app: { page },
}) => {
    await open(page);
    await pick(page, "Builder");
    await summary(page)
        .getByRole("button", { name: "Open Builder on Dash team" })
        .click();
    const team = page.locator('[data-testid="dash-team-team-page"]');
    await expect(team).toBeVisible();
    await expect(team).toContainText("Routed via MCP");
    const scout = (await dashTeam(page)).find((b) => b.role === "scout");
    expect(scout, "the Dash team's Scout").toBeTruthy();
    await team.getByRole("button", { name: `Pause ${scout.name}` }).click();
    await until(
        async () =>
            !!(await dashTeam(page)).find((b) => b.id === scout.id).paused,
        "the Scout paused"
    );
    await team.getByRole("button", { name: `Resume ${scout.name}` }).click();
    await until(
        async () =>
            !(await dashTeam(page)).find((b) => b.id === scout.id).paused,
        "the Scout resumed"
    );
    // ← Bots & teams goes back to the list.
    await team.getByRole("button", { name: "\u2190 Bots & teams" }).click();
    await expect(list(page)).toBeVisible();
});

test("SM-BT6b The Dash team's Pause team pauses every role, Resume team resumes them", async ({
    app: { page },
}) => {
    await open(page);
    await pick(page, "Builder");
    await summary(page)
        .getByRole("button", { name: "Open Builder on Dash team" })
        .click();
    const team = page.locator('[data-testid="dash-team-team-page"]');
    await team.getByRole("button", { name: "Pause team" }).click();
    await until(
        async () => (await dashTeam(page)).every((b) => !!b.paused),
        "every Dash team role paused"
    );
    await team.getByRole("button", { name: "Resume team" }).click();
    await until(
        async () => (await dashTeam(page)).every((b) => !b.paused),
        "every Dash team role resumed"
    );
});

test("SM-BT7 Pause all bots, then Resume all bots (call 4 A)", async ({
    app: { page },
}) => {
    await open(page);
    await page.getByRole("button", { name: "Pause all bots" }).click();
    await until(
        async () => (await F.api(page, "bots.getPauseState")).global === true,
        "global pause on"
    );
    await page.getByRole("button", { name: "Resume all bots" }).click();
    await until(
        async () => (await F.api(page, "bots.getPauseState")).global === false,
        "global pause off"
    );
});

test("SM-BT8 A lead's window has no Duplicate or Delete bot (28)", async ({
    app: { page },
}) => {
    await open(page);
    await pick(page, "Code Factory lead");
    await summary(page)
        .getByRole("button", { name: "Edit bot Code Factory lead" })
        .click();
    const win = page.locator('[data-testid="bot-page"]').first();
    await expect(win).toBeVisible();
    await expect(win.getByRole("button", { name: "Duplicate" })).toHaveCount(0);
    await expect(win.getByRole("button", { name: /^Delete bot/ })).toHaveCount(
        0
    );
    await expect(
        win.getByRole("button", { name: "Turn off lead" })
    ).toHaveCount(0);
});

test("SM-BT8b A lead's job is built in: said, not edited; its name still saves", async ({
    app: { page },
}) => {
    F.core.need("lead-built-in", "a lead's built-in job (dash-core #1193)");
    await open(page);
    await pick(page, "Code Factory lead");
    await summary(page)
        .getByRole("button", { name: "Edit bot Code Factory lead" })
        .click();
    const win = page.locator('[data-testid="bot-page"]').first();
    await expect(win.getByTestId("lead-what-it-does")).toBeVisible();
    await expect(win.getByTestId("bot-instructions")).toHaveCount(0);
    for (const gone of [
        "Tools and permissions",
        "Commands",
        "Results it reports",
        "Setup and teardown",
        "Its own settings",
    ])
        await expect(
            win.getByRole("button", { name: gone, exact: true }),
            gone
        ).toHaveCount(0);
    await win.getByRole("button", { name: "Skills", exact: true }).click();
    await expect(win.getByTestId("skill-explain-a-job")).toBeVisible();
    await expect(win.getByRole("checkbox")).toHaveCount(0);
    await win.getByRole("button", { name: "SOUL.md", exact: true }).click();
    await win.getByRole("textbox", { name: "Name" }).fill("Factory Butler");
    await win.getByRole("button", { name: "Save", exact: true }).click();
    await expect
        .poll(async () =>
            (
                await F.api(page, "bots.list")
            ).some((b) => b.role === "lead" && b.name === "Factory Butler")
        )
        .toBe(true);
});

test("SM-BT9 New bot opens the Create window on Making a bot", async ({
    app: { page },
}) => {
    await open(page);
    await page.getByRole("button", { name: "New bot" }).click();
    await expect(page.getByText("Making a bot").first()).toBeVisible();
});

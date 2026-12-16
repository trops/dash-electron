/**
 * The command bar (⌘K). See ACTIONS.md › Command bar.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

const bar = (page) => page.locator('[data-testid="command-bar"]');
const KEY = process.platform === "darwin" ? "Meta+k" : "Control+k";
async function run(page, text, label = text) {
    await F.home(page);
    await page.keyboard.press(KEY);
    await expect(bar(page)).toBeVisible();
    await bar(page)
        .getByRole("textbox", { name: "Command" })
        .or(bar(page).getByRole("combobox", { name: "Command" }))
        .first()
        .fill(text);
    await bar(page)
        .locator("button[data-command-index]")
        .filter({ hasText: label })
        .first()
        .click();
    await page.waitForTimeout(600);
}

test("CB1 ⌘K opens, Escape closes", async ({ app: { page } }) => {
    await F.home(page);
    await page.keyboard.press(KEY);
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bar(page)).toBeHidden();
});

test("CB2 Add a bot to Code Factory", async ({ app: { page } }) => {
    await run(page, "Add a bot", "Add a bot to Code Factory");
    await expect(page.locator('[data-testid="new-bot-modal"]')).toBeVisible();
});

// DASH-333: the command is "Dashboard settings › Wiring" (was Listeners).
test("CB3 Dashboard settings › Wiring", async ({ app: { page } }) => {
    if (F.core.has("general-page"))
        await run(page, "Wiring", "Dashboard settings › Wiring");
    else await run(page, "Listeners", "Dashboard settings › Listeners");
    await expect(
        page.locator('[data-testid="dashboard-settings-listeners"]')
    ).toBeVisible();
});

test("CB4 Settings › Skills", async ({ app: { page } }) => {
    await run(page, "Skills", "Skills");
    await expect(
        page
            .locator('nav[aria-label="Settings sections"]')
            .getByRole("button", { name: /^Skills/ })
    ).toHaveAttribute("aria-current", "page");
});

test("CB5 Open another dashboard", async ({ app: { page } }) => {
    await run(page, "Probe", "Probe");
    await expect(
        page.getByRole("button", { name: "Probe", exact: true }).first()
    ).toHaveAttribute("aria-current", "page");
});

test("CB6 Pause all bots, then Resume all bots", async ({ app: { page } }) => {
    await run(page, "Pause all bots");
    await until(
        async () => (await F.api(page, "bots.getPauseState")).global === true,
        "global pause on"
    );
    await page.keyboard.press(KEY);
    await bar(page)
        .getByRole("textbox", { name: "Command" })
        .or(bar(page).getByRole("combobox", { name: "Command" }))
        .first()
        .fill("Resume all bots");
    await bar(page)
        .locator("button[data-command-index]")
        .filter({ hasText: "Resume all bots" })
        .first()
        .click();
    await until(
        async () => (await F.api(page, "bots.getPauseState")).global === false,
        "global pause off"
    );
});

test("CB7 Run Code Factory team now (fake CLI)", async ({ app }) => {
    await run(app.page, "Run Code Factory", "Run Code Factory team now");
    await until(
        () => app.runs().length > 0 || null,
        "a run on the fake CLI",
        20000
    );
});

test("CB8 Test the Code Factory team (fake CLI)", async ({ app: { page } }) => {
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    await run(page, "Test the", "Test the Code Factory team");
    await until(
        async () =>
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).length > before,
        "a test job",
        20000
    );
});

test("CB9 Open a recent job", async ({ app: { page } }) => {
    await F.home(page);
    await page.keyboard.press(KEY);
    await bar(page)
        .getByRole("textbox", { name: "Command" })
        .first()
        .fill("formatCount");
    const hit = bar(page)
        .locator("button[data-command-index]")
        .filter({ hasText: "formatCount" })
        .first();
    expect(
        await hit.isVisible({ timeout: 3000 }).catch(() => false),
        "the command bar finds a job by its title (it says Nothing matches: jobs aren't searchable since #1120)"
    ).toBe(true);
    await hit.click();
    // It opens the job: in the job sheet or on Settings › Jobs.
    await expect(
        page
            .locator('[data-testid="job-sheet"]')
            .or(page.getByRole("heading", { name: /formatCount/ }))
            .first()
    ).toBeVisible();
});

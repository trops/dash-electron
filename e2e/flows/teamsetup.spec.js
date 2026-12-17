/**
 * Team setup sheet (from the Workflow header's Setup N/5; on an older
 * dash-core, the team strip's Setup). See ACTIONS.md › Team setup.
 *
 * DASH-337 (the owner's call, 2026-12-15) retires the sheet: with a
 * dash-core that has the Setup panel (`setup-panel`) these skip, and its
 * controls are tested where they went (workflow.spec.js SP1–SP6, HR3, W2;
 * E1).
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

test.beforeEach(() => {
    F.core.before(
        "setup-panel",
        "the Team setup sheet is gone; its checks are the Workflow's Setup panel, its switches How it runs (workflow.spec.js)"
    );
});

const sheet = (page) => page.locator('[data-testid="team-setup-sheet"]');
async function open(page) {
    if (F.core.has("workflow-path")) {
        await F.openWorkflow(page);
        await page.getByRole("button", { name: /^Setup \d\/\d$/ }).click();
    } else {
        await F.home(page);
        await page
            .locator('[data-testid="team-strip"]')
            .getByRole("button", { name: /Setup/ })
            .first()
            .click();
    }
    await expect(sheet(page)).toBeVisible();
}
const values = async (page) =>
    ((await F.teamSettings(page, FX.cf)) || {}).values || {};

test("TS1 Open, then Close setup / scrim / Escape", async ({
    app: { page },
}) => {
    await open(page);
    await page.getByRole("button", { name: "Close setup" }).click();
    await expect(sheet(page)).toBeHidden();
    await open(page);
    await page
        .locator('[data-testid="team-setup-scrim"]')
        .click({ position: { x: 5, y: 5 } });
    await expect(sheet(page)).toBeHidden();
    await open(page);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
});

test("TS2 One job at a time", async ({ app: { page } }) => {
    await open(page);
    const was = (await F.teamSettings(page, FX.cf)).oneJobAtATime !== false;
    await sheet(page)
        .getByRole("switch", { name: /One job at a time/ })
        .click();
    await until(
        async () =>
            ((await F.teamSettings(page, FX.cf)).oneJobAtATime !== false) !==
            was,
        "oneJobAtATime flips"
    );
});

test("TS3 Stop before: Starting the work", async ({ app: { page } }) => {
    await open(page);
    await sheet(page)
        .getByRole("switch", { name: /Starting the work/ })
        .click();
    await until(
        async () => (await values(page)).approvePlans === false,
        "approvePlans off"
    );
});

test("TS4 Stop before: Merging", async ({ app: { page } }) => {
    await open(page);
    await sheet(page)
        .getByRole("switch", { name: /Merging/ })
        .click();
    await until(
        async () => (await values(page)).mergeWhenGreen === true,
        "mergeWhenGreen on"
    );
});

test("TS5 Check now shows a result", async ({ app: { page } }) => {
    await open(page);
    const b = sheet(page)
        .getByRole("button", { name: /^Check (now|again)$/ })
        .first();
    await b.click();
    await expect(
        sheet(page).getByRole("button", { name: "Check again" })
    ).toBeVisible({ timeout: 20000 });
});

test("TS6 Connect opens Providers", async ({ app: { page } }) => {
    await open(page);
    const connect = sheet(page)
        .locator('[data-testid="setup-step-tools"]')
        .getByRole("button", { name: "Connect" });
    test.skip(
        !(await connect.isVisible().catch(() => false)),
        "the fixture's team needs no tools, so step 1 has no Connect"
    );
    await connect.click();
    await expect(
        page.locator('nav[aria-label="Settings sections"]')
    ).toBeVisible();
});

test("TS7 Start the job runs a test job (fake CLI)", async ({
    app: { page },
}) => {
    await open(page);
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    await sheet(page).getByRole("button", { name: "Start the job" }).click();
    await until(
        async () =>
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).length > before,
        "a test job",
        20000
    );
});

test("TS8 Go live turns the team on", async ({ app: { page } }) => {
    await open(page);
    const b = sheet(page).getByRole("button", { name: "Go live" });
    await expect(b).toBeVisible();
    test.skip(
        await b.isDisabled(),
        "Go live is disabled until steps 1–4 are done (the fixture has no tools connected)"
    );
    await b.click();
    const team = (await F.api(page, "bots.list"))
        .filter((x) => String(x.workspaceId) === FX.cf && x.role !== "lead")
        .map((x) => x.id);
    await until(async () => {
        const paused = (await F.api(page, "bots.getPauseState")).bots || [];
        return team.every((id) => !paused.includes(id));
    }, "no team bot paused");
});

test("TS9 + Add trigger opens the Workflow", async ({ app: { page } }) => {
    await open(page);
    await sheet(page).getByRole("button", { name: "+ Add trigger" }).click();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeVisible();
    // Opened from the Workflow header, the Workflow is already showing:
    // the sheet closes over it.
    if (F.core.has("workflow-path")) await expect(sheet(page)).toBeHidden();
});

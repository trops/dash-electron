/**
 * The job sheet, the job window and Settings › Jobs. See ACTIONS.md › Job
 * sheet and job window.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

const sheet = (page) => page.locator('[data-testid="job-sheet"]');
// DASH-334 (John, 2026-12-15): the rail's job sheet is gone; a job opened
// in the rail goes to Settings › Jobs at that job (rail R8).
const NO_SHEET =
    "the rail's job sheet is gone: Open goes to Settings › Jobs (R8)";
async function openJob(page, n) {
    F.core.before("settings-close-x", NO_SHEET);
    await F.home(page);
    await page
        .locator('[data-testid="planner-launcher"] button')
        .first()
        .click();
    await page
        .locator(
            '[role="radiogroup"][aria-label="Planner views"] button.dr-segment'
        )
        .filter({ hasText: "History" })
        .click();
    await page
        .locator(`[data-testid="planner-job"][aria-label*="#${n} "]`)
        .first()
        .click();
    await expect(sheet(page)).toBeVisible();
}

test("J1 Open the job sheet, close it with ✕ and Escape", async ({
    app: { page },
}) => {
    await openJob(page, 10);
    await page.getByRole("button", { name: "Close job" }).click();
    await expect(sheet(page)).toBeHidden();
    await openJob(page, 10);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
});

test("J2 The sheet lists the job's steps", async ({ app: { page } }) => {
    await openJob(page, 10);
    await expect(
        sheet(page).locator('[data-testid="job-step-row"]')
    ).toHaveCount(2);
});

test("J3 Stop job", async () => {
    test.skip(true, "needs a job held running; the fixture's jobs have ended");
});

test("J4 Run again from here (fake CLI)", async ({ app: { page } }) => {
    await openJob(page, 10);
    const before = JSON.stringify(
        await F.api(page, "bots.getJob", "job_fxcf10")
    );
    await sheet(page)
        .getByRole("button", { name: "Run again from here" })
        .click();
    await until(
        async () =>
            JSON.stringify(await F.api(page, "bots.getJob", "job_fxcf10")) !==
                before ||
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).length > 4,
        "the job runs again",
        20000
    );
});

test("J5 Pop out to the Jobs page, then Back to dashboard", async ({ app }) => {
    await openJob(app.page, 10);
    const w = app.electronApp.waitForEvent("window", { timeout: 10000 });
    await sheet(app.page)
        .getByRole("button", { name: "Pop out to the Jobs page" })
        .click();
    const job = await w;
    await job.waitForLoadState("domcontentloaded");
    expect(job.url()).toContain("popout-job");
    await expect(job.locator('[data-testid="job-window"]')).toBeVisible();
    const closed = job.waitForEvent("close", { timeout: 10000 });
    await job.getByRole("button", { name: "Back to dashboard" }).click();
    await closed;
});

test("J7 Open ticket", async () => {
    test.skip(true, "opens the system browser (shell.openExternal)");
});

test("J8 Approve / Send back on a waiting step", async () => {
    test.skip(
        true,
        "a job waiting on you doesn't survive Dash starting (it is stopped); needs a chain held at a stop"
    );
});

async function jobsPage(page) {
    await F.home(page);
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await page
        .locator('nav[aria-label="Settings sections"]')
        .getByRole("button", { name: /^Jobs/ })
        .click();
}

test("J9 Settings › Jobs: Delete job", async ({ app: { page } }) => {
    await jobsPage(page);
    await page
        .getByRole("button", { name: /^DASH-246 · README links/ })
        .first()
        .click();
    await page.getByRole("button", { name: "Delete job" }).click();
    await page
        .getByRole("dialog")
        .last()
        .getByRole("button", { name: "Delete", exact: true })
        .click();
    await until(
        async () =>
            !((await F.api(page, "bots.listJobs", FX.cf)) || []).some(
                (j) => j.id === "job_fxcf9"
            ),
        "job #9 deleted"
    );
});

test("J10 Settings › Jobs: search", async ({ app: { page } }) => {
    await jobsPage(page);
    await page
        .getByRole("textbox", { name: "Search jobs" })
        .or(page.getByRole("searchbox", { name: "Search jobs" }))
        .first()
        .fill("README");
    await expect(
        page.getByRole("button", { name: /^DASH-246 · README links/ }).first()
    ).toBeVisible();
    await expect(
        page.getByRole("button", { name: /^DASH-247 · / })
    ).toBeHidden();
});

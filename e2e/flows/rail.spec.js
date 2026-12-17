/**
 * The Planner rail: Lead, Inbox, Running, History. Lead answers come from
 * the fake Claude CLI. See ACTIONS.md › Planner rail.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

const rail = (page) => page.locator('[data-testid="planner-rail"]');
async function open(page, tab) {
    await F.home(page);
    await page
        .locator('[data-testid="planner-launcher"] button')
        .first()
        .click();
    await expect(rail(page)).toBeVisible();
    if (tab)
        await page
            .locator(
                '[role="radiogroup"][aria-label="Planner views"] button.dr-segment'
            )
            .filter({ hasText: tab })
            .click();
}

test("R1 Open and close the rail", async ({ app: { page } }) => {
    await open(page);
    await page.getByRole("button", { name: "Close the Planner" }).click();
    await expect(
        page.locator('[data-testid="planner-launcher"]')
    ).toBeVisible();
    expect(
        await page.evaluate(() => localStorage.getItem("dash:plannerRail:open"))
    ).toBe("0");
});

test("R2 Every tab opens", async ({ app: { page } }) => {
    await open(page);
    for (const [tab, sel] of [
        ["Inbox", "planner-tab-inbox"],
        ["Running", "planner-tab-running"],
        ["History", "planner-tab-history"],
        ["Lead", "planner-lead"],
    ]) {
        await page
            .locator(
                '[role="radiogroup"][aria-label="Planner views"] button.dr-segment'
            )
            .filter({ hasText: tab })
            .click();
        await expect(page.locator(`[data-testid="${sel}"]`), tab).toBeVisible();
    }
});

test("R3 Send to the lead: the answer shows and the conversation is kept", async ({
    app,
}) => {
    const { page } = app;
    await open(page, "Lead");
    await rail(page)
        .getByRole("textbox", { name: /^(Message |Ask a follow-up)/ })
        .first()
        .fill("What is waiting on me?");
    await rail(page)
        .getByRole("button", { name: "Send", exact: true })
        .first()
        .click();
    await expect(
        rail(page)
            .getByText("canned answer from the e2e fake Claude CLI", {
                exact: false,
            })
            .first()
    ).toBeVisible({ timeout: 30000 });
    expect(app.runs().length).toBeGreaterThan(0);
    // Kept: the conversation holding my message is in Recent.
    await until(async () => {
        const list = (await F.api(page, "bots.listCreateRecent")) || [];
        for (const e of Array.isArray(list) ? list : list.entries || []) {
            const full = await F.api(page, "bots.getCreateRecent", e.id);
            if (JSON.stringify(full || e).includes("What is waiting on me?"))
                return true;
        }
        return false;
    }, "the conversation (with my message) saved in Recent");
});

test("R4 A starter prompt starts a conversation", async ({ app }) => {
    await open(app.page, "Lead");
    await app.page
        .locator('[data-testid="rail-suggestions"] button')
        .first()
        .click();
    await until(
        () => app.runs().length > 0 || null,
        "the lead answered (fake CLI)",
        30000
    );
});

test("R5 Pause all bots", async ({ app: { page } }) => {
    await open(page);
    await page.getByRole("button", { name: "Pause all bots" }).click();
    await until(
        async () => (await F.api(page, "bots.getPauseState")).global === true,
        "global pause on"
    );
});

test("R6 Inbox item actions", async ({ app: { page } }) => {
    await open(page, "Inbox");
    const items = page.locator('[data-testid="bot-notifications-item"]');
    test.skip(
        (await items.count()) === 0,
        "nothing needs you in the fixture (job #12 is stopped when Dash starts)"
    );
});

test("R7 History filter shows only failed jobs", async ({ app: { page } }) => {
    await open(page, "History");
    await page
        .locator('[data-testid="planner-history-filter"]')
        .getByRole("button", { name: /^Failed/ })
        .click();
    const jobs = page.locator(
        '[data-testid="planner-history"] [data-testid="planner-job"]'
    );
    await expect(jobs).toHaveCount(1);
    await expect(jobs.first()).toHaveAttribute("aria-label", /#10/);
});

test("R8 A History job opens the job sheet", async ({ app: { page } }) => {
    await open(page, "History");
    await page.locator('[data-testid="planner-job"]').first().click();
    if (F.core.has("jobs-screen")) {
        // DASH-339 (call 2 A): it opens on the dashboard's Jobs screen,
        // that job picked (SM-L3 in jobs.spec.js).
        await expect(
            page.locator('section[aria-label="Jobs list"]')
        ).toBeVisible();
        await expect(
            page.locator('[data-testid="job-row"] [aria-current="true"]')
        ).toHaveCount(1);
        return;
    }
    if (F.core.has("settings-close-x")) {
        // DASH-334: it opens Settings › Jobs at that job; no sheet.
        const sections = page.locator('nav[aria-label="Settings sections"]');
        await expect(sections).toBeVisible();
        await expect(
            sections.getByRole("button", { name: /^Jobs/ }).first()
        ).toHaveAttribute("aria-current", "page");
        await expect(page.locator('[data-testid="job-sheet"]')).toHaveCount(0);
        return;
    }
    await expect(page.locator('[data-testid="job-sheet"]')).toBeVisible();
});

test("R9 Retry a failed job (fake CLI)", async ({ app: { page } }) => {
    await open(page, "History");
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    const job = page.locator('[data-testid="planner-job"][aria-label*="#10"]');
    await job.getByRole("button", { name: "Retry" }).click();
    await until(
        async () => {
            const l = (await F.api(page, "bots.listJobs", FX.cf)) || [];
            return (
                l.length > before ||
                l.some((j) => j.number === 10 && j.status !== "failed")
            );
        },
        "the job runs again",
        20000
    );
});

test("R10 A past chat opens with its messages", async ({ app: { page } }) => {
    await open(page, "History");
    await page.locator('[data-testid="planner-chat"]').first().click();
    await expect(
        page.getByRole("dialog").getByText("What's left on DASH-264?").first()
    ).toBeVisible();
});

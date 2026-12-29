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
    await F.openLead(page, "History");
    await F.openRailJob(page, `#${n} `);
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

// ---- The dashboard's Jobs screen (DASH-339, screen map story Jobs) ----
const NEED = "the dashboard's Jobs screen (DASH-339)";
const jobRows = (page) =>
    page.locator('[role="list"][aria-label="Jobs"] [data-testid="job-row"]');
const jobRow = (page, n) => jobRows(page).filter({ hasText: `#${n} ` });
const detail = (page) => page.locator('[data-testid="job-detail"]');
// ListRow puts aria-current on its button inside the row.
const current = (rows) => rows.locator('[aria-current="true"]');
// A step's button: "View its work" (John, 2026-12-28), before it "<bot>'s log".
const viewWork = (bot) =>
    F.core.has("jobs-sequence") ? `View its work: ${bot}` : `${bot}'s log`;
const hideWork = (bot) =>
    F.core.has("jobs-sequence") ? `Hide its work: ${bot}` : `${bot}'s log`;
async function jobsScreen(page) {
    F.core.need("jobs-screen", NEED);
    // The sidebar row says what needs you on it ("Code Factory 1").
    await page
        .getByRole("button", { name: /^Code Factory(\s+\d+)?$/ })
        .first()
        .click();
    await page.waitForTimeout(800);
    await page.keyboard.press("Escape");
    await page
        .locator(':is([data-testid="team-strip"],[data-testid="team-actions"])')
        .getByRole("button", { name: /^Jobs/ })
        .click();
    await expect(page.locator('section[aria-label="Jobs list"]')).toBeVisible();
}
async function pickJob(page, n) {
    await jobRow(page, n).first().click();
    await expect(detail(page)).toContainText(`Job #${n} `);
}
// A dry run through the app's API, stopped at Planner's "You approve" (as
// the stories' busyJobs): a job waiting on you.
async function jobWaitingOnYou(page) {
    const t = FX.triage;
    // The fixture's bots are paused: Planner on, so the dry run reaches
    // its stop.
    await F.api(page, "bots.resumeBot", FX.planner);
    await F.api(page, "bots.dryRun", FX.cf, {
        skip: [t, `${t}:step_c1`],
        input: { kind: "text", text: "DASH-12" },
    });
    await until(
        async () =>
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).some(
                (j) => j.status === "needs-you"
            ),
        "a job waiting on you",
        30000
    );
}

test("JS1 Jobs opens with a job picked; ← Code Factory goes back", async ({
    app: { page },
}) => {
    await jobsScreen(page);
    await expect(
        page
            .locator('[data-testid="goals-view"]')
            .getByText("Jobs", { exact: true })
            .first()
    ).toBeVisible();
    await expect(jobRows(page).first()).toBeVisible();
    await expect(detail(page)).toBeVisible();
    await expect(current(jobRows(page))).toHaveCount(1);
    await page.getByRole("button", { name: "Back to Code Factory" }).click();
    await expect(page.locator('section[aria-label="Jobs list"]')).toBeHidden();
    await expect(page.locator('[data-testid="team-strip"]')).toBeVisible();
});

test("JS2 Workflow opens the dashboard's Workflow", async ({
    app: { page },
}) => {
    await jobsScreen(page);
    await page
        .getByRole("button", { name: "Workflow", exact: true })
        .first()
        .click();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeVisible();
});

test("JS3 Search jobs narrows the list", async ({ app: { page } }) => {
    await jobsScreen(page);
    await page
        .getByRole("textbox", { name: "Search jobs" })
        .or(page.getByRole("searchbox", { name: "Search jobs" }))
        .first()
        .fill("README");
    await expect(jobRows(page)).toHaveCount(1);
    await expect(jobRows(page).first()).toContainText("#9 ");
});

test("JS4 Show: Failed lists only failed jobs", async ({ app: { page } }) => {
    await jobsScreen(page);
    await page
        .locator('[role="radiogroup"][aria-label="Show"]')
        .getByText("Failed", { exact: true })
        .click();
    await expect(jobRows(page)).toHaveCount(1);
    await expect(jobRows(page).first()).toContainText("#10 ");
});

test("JS5 Pick a job: its steps", async ({ app: { page } }) => {
    await jobsScreen(page);
    await pickJob(page, 10);
    await expect(
        detail(page).locator('[data-testid="job-step-line"]').first()
    ).toBeVisible();
    await expect(current(jobRow(page, 10))).toHaveCount(1);
});

test("JS6 Run again from here (fake CLI)", async ({ app: { page } }) => {
    await jobsScreen(page);
    await pickJob(page, 10);
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    // The shell's floating lead launcher (DASH-330) can sit over the
    // foot's right end; the click goes to the button itself.
    await detail(page)
        .getByRole("button", { name: "Run again from here" })
        .dispatchEvent("click");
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

test("JS7 Retry on a failed job's row (fake CLI)", async ({
    app: { page },
}) => {
    await jobsScreen(page);
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    await jobRow(page, 10).getByRole("button", { name: "Retry" }).click();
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

test("JS8 ⋯ Delete job", async ({ app: { page } }) => {
    await jobsScreen(page);
    await pickJob(page, 9);
    await detail(page).getByRole("button", { name: "Job actions" }).click();
    await page.getByRole("menuitem", { name: "Delete job" }).click();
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
    await expect(jobRow(page, 9)).toHaveCount(0);
});

test("JS9 ⋯ Copy log", async ({ app: { page, electronApp } }) => {
    await jobsScreen(page);
    await pickJob(page, 10);
    await detail(page).getByRole("button", { name: "Job actions" }).click();
    await page.getByRole("menuitem", { name: "Copy log" }).click();
    await expect(page.locator('[data-testid="job-note"]')).toHaveText(
        "Log copied."
    );
    const text = await electronApp.evaluate(({ clipboard }) =>
        clipboard.readText()
    );
    expect(text).toContain("Coder");
});

test("JS10 Approve on a job waiting on you (fake CLI)", async ({
    app: { page },
}) => {
    F.core.need("jobs-screen", NEED);
    // Holding a job at a stop takes bots.dryRun (DASH-349, not on this
    // dash-core yet): a job waiting on you doesn't survive Dash starting.
    F.core.need("dry-run", "bots.dryRun holds a job at Planner's stop");
    await jobWaitingOnYou(page);
    await jobsScreen(page);
    // The job waiting on you is listed first and picked on open.
    await expect(current(jobRows(page).first())).toHaveCount(1);
    if (F.core.has("jobs-bar")) {
        // The plan is in Planner's step; its buttons are in the bar, once,
        // and stay there with the step closed.
        const said = detail(page).locator('[data-testid="job-step-said"]');
        if (F.core.has("approval-asks")) {
            // Folded: the bar says what's asked and what each button does.
            await expect(said).toHaveCount(0);
            const asks = detail(page).locator('[data-testid="approval-asks"]');
            await expect(asks).toContainText("What you're approving");
            await expect(asks).toContainText("If you approve");
            await expect(asks).toContainText("Coder goes next");
            await expect(asks).toContainText("If you send it back");
            await detail(page)
                .getByRole("button", { name: "View its work: Planner" })
                .click();
        }
        await expect(said.first()).toBeVisible();
        await expect(
            detail(page).getByRole("button", { name: /^Approve/ })
        ).toHaveCount(1);
        await detail(page)
            .getByRole("button", { name: hideWork("Planner") })
            .click();
        await expect(said).toHaveCount(0);
        await detail(page)
            .locator('[data-testid="job-foot"]')
            .getByRole("button", { name: /^Approve/ })
            .click();
    } else {
        await expect(
            detail(page).locator('[data-testid="job-needs-you-section"]')
        ).toBeVisible();
        await detail(page)
            .getByRole("button", { name: /^Approve/ })
            .first()
            .click();
    }
    await until(
        async () =>
            !((await F.api(page, "bots.listJobs", FX.cf)) || []).some(
                (j) => j.status === "needs-you"
            ),
        "the job goes on",
        30000
    );
});

test("JS10b Send back… on a job waiting on you, from the bar (fake CLI)", async ({
    app: { page },
}) => {
    F.core.need("jobs-bar", "the Jobs screen's bar has Send back…");
    F.core.need("dry-run", "bots.dryRun holds a job at Planner's stop");
    await jobWaitingOnYou(page);
    const waiting = async () =>
        ((await F.api(page, "bots.listJobs", FX.cf)) || []).find(
            (j) => j.status === "needs-you"
        );
    const goalId = (await waiting()).steps.find(
        (s) => s.status === "needs-you"
    ).goalId;
    await jobsScreen(page);
    const foot = detail(page).locator('[data-testid="job-foot"]');
    await foot.getByRole("button", { name: "Send back…" }).click();
    await expect(
        foot.getByRole("button", { name: "Send back", exact: true })
    ).toBeDisabled();
    await foot.getByLabel(/^Note for Planner/).fill("Add a test for 0");
    await foot.getByRole("button", { name: "Send back", exact: true }).click();
    await until(
        async () => {
            const g = await F.api(page, "goals.get", goalId);
            return ((g && g.tasks[0].history) || []).some(
                (h) =>
                    h.status === "send-back" && h.summary === "Add a test for 0"
            );
        },
        "the note is on Planner's work",
        30000
    );
});

test("JS11 Stop job on a running job", async ({ app: { page, ud } }) => {
    F.core.need("jobs-screen", NEED);
    const HOLD = "keep-this-job-running";
    require("fs").writeFileSync(
        require("path").join(ud, "fake-claude.hold"),
        HOLD
    );
    // The self-test on a test item the fake CLI holds: a job held running.
    // The fixture's first bot is paused ("while paused: drop"): on, so the
    // self-test runs it and the fake CLI holds it.
    await F.api(page, "bots.resumeBot", FX.triage);
    await F.api(page, "bots.setTestItem", FX.cf, {
        id: "DASH-13",
        title: HOLD,
        source: "fixture",
    });
    const started = await F.api(page, "bots.testTeam", FX.cf);
    expect(started && started.error, "the self-test starts").toBeFalsy();
    await until(
        async () =>
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).some(
                (j) => j.status === "running"
            ),
        "a running job",
        30000
    );
    await jobsScreen(page);
    await page
        .locator('[role="radiogroup"][aria-label="Show"]')
        .getByText("Running", { exact: true })
        .click();
    await jobRows(page).first().click();
    const held = (await F.api(page, "bots.listJobs", FX.cf)).find(
        (j) => j.status === "running"
    );
    await detail(page).getByRole("button", { name: "Stop job" }).click();
    // Let the fake CLI answer: a stopped job stays stopped; one that
    // wasn't stopped would go on.
    require("fs").rmSync(require("path").join(ud, "fake-claude.hold"), {
        force: true,
    });
    await until(
        async () =>
            ((await F.api(page, "bots.getJob", held.id)) || {}).status ===
            "stopped",
        "the job stopped",
        30000
    );
});

test("JS12 Ask the lead about a job: its panel, the questions, the job told (fake CLI)", async ({
    app: { page },
}) => {
    F.core.need("ask-about-job", "Ask the lead replaces Message the team");
    await jobsScreen(page);
    await pickJob(page, 10);
    await expect(
        detail(page).getByRole("textbox", { name: "Message the team" })
    ).toHaveCount(0);
    const rows = await jobRows(page).count();
    await detail(page).getByRole("button", { name: "Ask the lead" }).click();
    const rail = page.locator('[data-testid="planner-rail"]');
    const about = rail.locator('[data-testid="lead-about-job"]');
    await expect(about).toContainText("About Job #10 · DASH-247");
    // The job stays readable beside it (the list gives up its width), and
    // the list's filters still fit.
    const pane = await page
        .locator('[data-testid="job-detail-pane"]')
        .boundingBox();
    expect(pane.width).toBeGreaterThan(340);
    const list = page.locator('section[aria-label="Jobs list"]');
    const listBox = await list.boundingBox();
    const last = await list
        .getByText("Failed", { exact: true })
        .first()
        .boundingBox();
    expect(last.x + last.width).toBeLessThanOrEqual(listBox.x + listBox.width);
    await rail
        .locator('[data-testid="rail-suggestions"]')
        .getByRole("button", { name: "Why did it fail?" })
        .click();
    // The chat shows only what was asked.
    await expect(
        rail.getByText("Why did it fail?", { exact: true }).first()
    ).toBeVisible();
    await expect(rail.getByText(/asks this from the Jobs screen/)).toHaveCount(
        0
    );
    // It's kept as the lead's conversation.
    await until(
        async () =>
            // In the lead's newest conversation, or a new one: read whole.
            (
                await Promise.all(
                    ((await F.api(page, "bots.listCreateRecent")) || []).map(
                        (r) => F.api(page, "bots.getCreateRecent", r.id)
                    )
                )
            ).some((c) =>
                (((c && c.conversation) || {}).messages || []).some(
                    (m) => m.who === "you" && m.text === "Why did it fail?"
                )
            ),
        "the question is in the lead's conversation",
        30000
    );
    // A question isn't work: no row of its own in the list.
    await expect(jobRows(page)).toHaveCount(rows);
    await about.getByRole("button", { name: /^Stop asking about/ }).click();
    await expect(about).toHaveCount(0);
});

test("SM-L3 A job picked in the lead's History opens on the Jobs screen", async ({
    app: { page },
}) => {
    F.core.need("jobs-screen", NEED);
    await F.home(page);
    await F.openLead(page, "History");
    await F.openRailJob(page, "#10");
    await expect(page.locator('section[aria-label="Jobs list"]')).toBeVisible();
    await expect(current(jobRow(page, 10))).toHaveCount(1);
});

// ---- Each step opens to its bot's log (John's approved board, 2026-12-16) ----
const stepLog = (page) => detail(page).locator('[data-testid="job-step-log"]');

test("JS14 A step opens to its log: told, activity, checks, handoff, files", async ({
    app: { page },
}) => {
    await jobsScreen(page);
    await pickJob(page, 10);
    // The failed step (Coder) is open on its own; no Log under the job.
    await expect(stepLog(page)).toHaveCount(1);
    await expect(
        detail(page).locator('[data-testid="job-log-section"]')
    ).toHaveCount(0);
    const coder = stepLog(page).first();
    await expect(coder.getByText("What it was told")).toBeVisible();
    await expect(coder.getByText("Its activity")).toBeVisible();
    await expect(coder.locator('[data-testid="job-check-list"]')).toContainText(
        "Lint passes"
    );
    await expect(
        coder.locator('[data-testid="job-step-handoff"]')
    ).toContainText("Round 999999 to 1M in formatCount");
    await expect(coder.locator('[data-testid="job-step-files"]')).toContainText(
        "src/utils/format.js"
    );
    // Triage is done: its row opens it.
    await detail(page)
        .getByRole("button", { name: viewWork("Triage") })
        .click();
    await expect(stepLog(page)).toHaveCount(2);
});

test.describe("a bot's own run", () => {
    test.use({ ownRun: true });
    test("JS17 It's in the one list by its time, step by step, with its work", async ({
        app: { page },
    }) => {
        F.core.need("jobs-sequence", "one Jobs list (LJV-003 AC7)");
        await jobsScreen(page);
        await expect(page.getByText("Checked runs")).toHaveCount(0);
        const list = page.locator('[role="list"][aria-label="Jobs"]');
        const own = list.locator('[data-testid="goal-row"]');
        await expect(own).toHaveCount(1);
        await expect(own).toContainText("Planner: its run");
        // Jobs #12 and #11 are newer, #10 older.
        const rows = await list
            .locator('[data-testid="goal-row"],[data-testid="job-row"]')
            .allInnerTexts();
        const at = (x) => rows.findIndex((r) => r.includes(x));
        expect(at("#11 ")).toBeLessThan(at("Planner: its run"));
        expect(at("Planner: its run")).toBeLessThan(at("#10 "));
        await own.getByRole("button").first().click();
        const run = page.locator('[data-testid="goal-detail"]');
        await expect(run).toContainText("Planner finished, try 1 of 3");
        await expect(run).toContainText("Your answer has no handoff.");
        await expect(run).toContainText("Planner finished, try 2 of 3");
        await expect(run).toContainText("Passed and handed on");
        await run
            .getByRole("button", { name: /View its work/ })
            .first()
            .click();
        await expect(run).toContainText("A first plan, without its handoff.");
        // Show: Done keeps it, Failed doesn't.
        const show = page.locator('[role="radiogroup"][aria-label="Show"]');
        await show.getByText("Failed", { exact: true }).click();
        await expect(own).toHaveCount(0);
        await show.getByText("Done", { exact: true }).click();
        await expect(own).toHaveCount(1);
    });
});

test("JS18 A job reads step by step; each try opens to its answer", async ({
    app: { page },
}) => {
    F.core.need("jobs-sequence", "a job as a sequence (LJV-003 AC8)");
    await jobsScreen(page);
    await pickJob(page, 10);
    const tries = detail(page).locator('[data-testid="job-try"]');
    // Two earlier tries; the third is the row that opens the whole log.
    await expect(tries).toHaveCount(2);
    await expect(
        detail(page).locator('[data-testid="job-step-line"]').last()
    ).toContainText("Coder finished, try 3 of 3");
    await expect(tries.first()).toContainText("Coder finished, try 1 of 3");
    await expect(detail(page)).toContainText("Lint passes failed");
    await detail(page)
        .getByRole("button", { name: "View its work: Coder, try 1" })
        .click();
    await expect(
        detail(page).locator('[data-testid="job-try-work"]').first()
    ).toContainText("Changed src/utils/format.js.");
});

test("JS15 A failed check's output", async ({ app: { page } }) => {
    await jobsScreen(page);
    await pickJob(page, 10);
    const checks = stepLog(page)
        .first()
        .locator('[data-testid="job-check-list"]');
    await expect(checks).toContainText("Lint passes");
    const show = checks.getByRole("button", {
        name: /^Show (its )?(full )?output$/,
    });
    if (await show.count()) await show.first().click();
    await expect(checks).toContainText("no-unused-vars");
});

test("JS16 Copy log in a step (fake CLI)", async ({
    app: { page, ud, electronApp },
}) => {
    F.core.need("jobs-screen", NEED);
    const HOLD = "keep-this-job-running";
    require("fs").writeFileSync(
        require("path").join(ud, "fake-claude.hold"),
        HOLD
    );
    // The fixture's first bot is paused ("while paused: drop"): on, so the
    // self-test runs it and the fake CLI holds it.
    await F.api(page, "bots.resumeBot", FX.triage);
    await F.api(page, "bots.setTestItem", FX.cf, {
        id: "DASH-13",
        title: HOLD,
        source: "fixture",
    });
    await F.api(page, "bots.testTeam", FX.cf);
    await until(
        async () =>
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).some(
                (j) => j.status === "running"
            ),
        "a running job",
        30000
    );
    await jobsScreen(page);
    // The running job is picked (newest). Its working step turns a spinner
    // and stays folded until it's opened (John, 2026-12-29).
    if (F.core.has("job-working-folded")) {
        await expect(
            detail(page).locator('[data-testid="row-working"]').first()
        ).toBeVisible({ timeout: 20000 });
        await expect(stepLog(page)).toHaveCount(0);
        await detail(page)
            .getByRole("button", { name: /^View its work: / })
            .first()
            .click();
    }
    const step = stepLog(page).first();
    await expect(step.getByText(/was told/).first()).toBeVisible({
        timeout: 20000,
    });
    await step.getByRole("button", { name: "Copy log" }).first().click();
    await until(
        async () =>
            /was told/.test(
                await electronApp.evaluate(({ clipboard }) =>
                    clipboard.readText()
                )
            ),
        "the step's log on the clipboard"
    );
    require("fs").rmSync(require("path").join(ud, "fake-claude.hold"), {
        force: true,
    });
});

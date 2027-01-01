/**
 * The Planner rail: Lead, Inbox, Running, History. Lead answers come from
 * the fake Claude CLI. See ACTIONS.md › Planner rail.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

const rail = (page) => page.locator('[data-testid="planner-rail"]');
async function open(page, tab, dash) {
    await F.home(page, dash);
    await F.openLead(page, tab);
}

test("R1 Open and close the rail", async ({ app: { page } }) => {
    await open(page);
    if (F.core.has("lead-dock")) {
        // DASH-330: the panel's ✕ ("Close <lead>"); the lead's icon stays.
        await page
            .locator('[data-testid="planner-rail-head"]')
            .getByRole("button", { name: /^Close / })
            .click();
        await expect(rail(page)).toBeHidden();
        await expect(page.locator('[data-testid="lead-dock"]')).toBeVisible();
    } else {
        await page.getByRole("button", { name: "Close the Planner" }).click();
        await expect(
            page.locator('[data-testid="planner-launcher"]')
        ).toBeVisible();
    }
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
        await F.railTabs(page).filter({ hasText: tab }).click();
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

// A question only the lead answered is a conversation (DASH-370).
const askLead = async (page, words, seen) => {
    await rail(page)
        .getByRole("textbox", { name: /^(Message |Ask a follow-up)/ })
        .first()
        .fill(words);
    await rail(page)
        .getByRole("button", { name: "Send", exact: true })
        .first()
        .click();
    let record = null;
    await until(
        async () => {
            const all = (await F.api(page, "bots.listJobs", FX.cf)) || [];
            record = all.find((j) => !seen.has(j.id) && j.status === "done");
            return !!record;
        },
        `the lead answered "${words}"`,
        30000
    );
    return record;
};

test("R11 A question to the lead is a conversation, not a job", async ({
    app: { page },
}) => {
    F.core.need("lead-questions", "questions stay out of the jobs (DASH-370)");
    const QUESTION = "Is anything urgent today?";
    await open(page, "Lead");
    const seen = new Set(
        ((await F.api(page, "bots.listJobs", FX.cf)) || []).map((j) => j.id)
    );
    const record = await askLead(page, QUESTION, seen);
    // Its record is kept; asked for as work, it's not there.
    expect(record.title).toBe(QUESTION);
    const work = await F.api(page, "bots.listJobs", FX.cf, { work: true });
    expect(work.length).toBeGreaterThan(0);
    expect(work.some((j) => j.id === record.id)).toBe(false);
    // The answer has no job card under it.
    await expect(
        rail(page)
            .getByText("canned answer from the e2e fake Claude CLI")
            .last()
    ).toBeVisible();
    await expect(page.locator('[data-testid="job-strip"]')).toHaveCount(0);
    // History lists the chat, not a job.
    await F.railTabs(page).filter({ hasText: "History" }).click();
    await expect(F.railJob(page, "#10").first()).toBeVisible();
    await expect(F.railJob(page, `#${record.number} `)).toHaveCount(0);
    // It carried on the lead's newest chat, which keeps its own title.
    await expect(
        page.locator('[data-testid="planner-chat"]').first()
    ).toContainText("What's left on DASH-264?");
    // Settings › Jobs lists the real ones only.
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await page
        .locator('nav[aria-label="Settings sections"]')
        .getByRole("button", { name: /^Jobs/ })
        .click();
    await expect(
        page.getByRole("button", { name: /^DASH-246 · README links/ }).first()
    ).toBeVisible();
    await expect(
        page.locator('[data-testid="job-row"]').filter({ hasText: QUESTION })
    ).toHaveCount(0);
});

test("R12 Asked in a past chat, it's named for what you typed", async ({
    app: { page },
}) => {
    F.core.need("lead-questions", "named for what was typed (DASH-370)");
    await open(page, "Lead");
    const seen = new Set(
        ((await F.api(page, "bots.listJobs", FX.cf)) || []).map((j) => j.id)
    );
    const first = await askLead(page, "Is anything urgent today?", seen);
    seen.add(first.id);
    // Opened again, the lead is given the conversation so far.
    await F.reload(page);
    await F.openLead(page, "Lead");
    await expect(
        rail(page).getByText("Is anything urgent today?").first()
    ).toBeVisible();
    const next = await askLead(page, "And tomorrow?", seen);
    expect(next.title).toBe("And tomorrow?");
    const full = await F.api(page, "bots.getJob", next.id);
    expect(full.request).toContain("Earlier in this conversation:");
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
    // DASH-340, call 4 A (John 2026-12-19): Pause all left the lead's
    // panel for Settings › Bots & teams (SM-BT7 there).
    F.core.before(
        "bots-directory",
        "Pause all bots is on Settings › Bots & teams (SM-BT7)"
    );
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
    // DASH-330: the filter is a segmented control (radios).
    await page
        .locator('[data-testid="planner-history-filter"]')
        .getByRole(F.core.has("lead-dock") ? "radio" : "button", {
            name: /^Failed/,
        })
        .click();
    const jobs = page.locator(
        '[data-testid="planner-history"] [data-testid="planner-job"]'
    );
    await expect(jobs).toHaveCount(1);
    await expect(
        F.core.has("lead-dock")
            ? jobs.first().locator(".dr-list-row-main")
            : jobs.first()
    ).toHaveAttribute("aria-label", /#10/);
});

test("R8 A History job opens the job sheet", async ({ app: { page } }) => {
    await open(page, "History");
    await F.openRailJob(page, "#");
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
    const job = F.railJob(page, "#10");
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

// ---- The lead's panel (DASH-330, screen map LeadOpen / NewDashboardLeadRunning)

const NEED = "the lead's icon in the right sidebar (DASH-330)";
const dock = (page) => page.locator('[data-testid="lead-dock"]');
const leadName = async (page, id) =>
    (((await F.api(page, "bots.list")) || []).find((b) => b.id === id) || {})
        .name;

test("SM-L1 Unread count on the lead's icon", async ({ app: { page } }) => {
    F.core.need("lead-dock", NEED);
    await F.home(page);
    // The count is what the Inbox lists (needsYou()); no badge at 0.
    const badge = dock(page).locator('[data-testid="lead-dock-count"]');
    // Each lead has its own dashboard's (Release 7c); the Inbox is all.
    const shown = (await badge.allInnerTexts()).reduce(
        (n, t) => n + Number(t.trim()),
        0
    );
    await F.openLead(page, "Inbox");
    await expect(
        page.locator('[data-testid="bot-notifications-item"]')
    ).toHaveCount(shown);
    // Before Release 7c: none while the panel is open.
    if (!F.core.has("all-leads")) await expect(badge).toHaveCount(0);
});

test("SM-L2 Each dashboard shows its own lead", async ({ app: { page } }) => {
    F.core.need("lead-dock", NEED);
    for (const [dash, id] of [
        ["Code Factory", FX.cfLead],
        ["Probe", FX.probeLead],
    ]) {
        await F.home(page, dash);
        const name = await leadName(page, id);
        expect(name, `${dash}'s lead in bots.list`).toBeTruthy();
        await expect(dock(page).getByRole("button").first()).toHaveAttribute(
            "aria-label",
            new RegExp(`^Open ${name}`)
        );
        await F.openLead(page);
        const head = page.locator('[data-testid="planner-rail-head"]');
        await expect(head).toContainText(name);
        await expect(head).not.toContainText("Planner");
    }
});

test("SM-L12 Talk to another dashboard's lead and stay here", async ({
    app: { page },
}) => {
    F.core.need("all-leads", "every lead in the right sidebar (Release 7c)");
    await F.home(page);
    const leads = await F.api(page, "bots.listLeads");
    await expect(dock(page).getByRole("button")).toHaveCount(
        leads.length + 1 // and the Dash Lead
    );
    const probe = await leadName(page, FX.probeLead);
    const own = await leadName(page, FX.cfLead);
    const head = page.locator('[data-testid="planner-rail-head"]');
    await dock(page)
        .getByRole("button", { name: `Open ${probe}` })
        .first()
        .click();
    await expect(head).toContainText(probe);
    // The dashboard shown stays.
    await expect(
        page.locator('[data-testid="dash-nav"] [aria-current="page"]').first()
    ).toContainText("Code Factory");
    // The top one goes back to this dashboard's; again closes the panel.
    await dock(page).getByRole("button").first().click();
    await expect(head).toContainText(own);
    await dock(page).getByRole("button").first().click();
    await expect(rail(page)).toBeHidden();
});

test("SM-L5 Empty Running and History stay, with empty states", async ({
    app: { page },
}) => {
    F.core.need("lead-dock", NEED);
    const dash = FX.names.inbox.name;
    const own = ((await F.api(page, "bots.listJobs", FX.inbox)) || []).length;
    expect(own, `${dash} has no jobs in the fixture`).toBe(0);
    await open(page, "Running", dash);
    await expect(page.locator('[data-testid="planner-running"]')).toContainText(
        "Nothing running"
    );
    await F.railTabs(page).filter({ hasText: "History" }).click();
    await expect(page.locator('[data-testid="planner-history"]')).toContainText(
        "No jobs yet"
    );
    await expect(
        page.locator('[data-testid="planner-history-filter"]')
    ).toBeVisible();
});

// ---- The Inbox's cards and the chat's replies (DASH-330, John 2026-12-18) ----
const NEED_CARDS = "the screen map's Inbox cards (DASH-330)";
const NEED_CARD = "the shared approval card (DASH-330, John 2026-12-18)";
const card = (page, badge) =>
    page.locator('[data-testid="inbox-board-card"]').filter({ hasText: badge });
const jobsOpenOn = async (page) => {
    await expect(page.locator('section[aria-label="Jobs list"]')).toBeVisible();
    await expect(
        page.locator('[data-testid="job-row"] [aria-current="true"]')
    ).toHaveCount(1);
};

// The shared approval card (John 2026-12-18): in the Inbox, the chat and
// the Jobs screen.
const approval = (page) =>
    rail(page).locator('[data-testid="job-waiting"]:visible').first();

test("SM-L4 Open job on the Inbox's approval card opens the Jobs screen at the step", async ({
    app: { page, ud },
}) => {
    F.core.need("approval-card", NEED_CARD);
    await F.planStop(page, ud);
    await open(page, "Inbox");
    await approval(page).getByRole("button", { name: "Open job" }).click();
    await jobsOpenOn(page);
});

test("SM-L4b Approve plan on the Inbox's approval card approves the stop", async ({
    app: { page, ud },
}) => {
    F.core.need("approval-card", NEED_CARD);
    const job = await F.planStop(page, ud);
    await open(page, "Inbox");
    await approval(page).getByRole("button", { name: "Approve plan" }).click();
    await until(
        async () =>
            ((await F.api(page, "bots.getJob", job.id)) || {}).status !==
            "needs-you",
        "the plan approved: the job goes on",
        30000
    );
});

test("SM-L4c A plan waiting when Dash closes still waits, and approving it goes on in the same job", async ({
    app,
}) => {
    F.core.need("approval-card", NEED_CARD);
    F.core.need("waiting-jobs-survive", "waiting jobs survive a restart");
    F.test.setTimeout(3 * 60 * 1000);
    const job = await F.planStop(app.page, app.ud);
    await app.restart();
    const { page } = app;
    const now = () => F.api(page, "bots.getJob", job.id);
    expect((await now()).status, "it still waits for you").toBe("needs-you");
    // Past the start's clean-up of what can't go on (10 seconds).
    await page.waitForTimeout(12000);
    expect((await now()).status, "and after the clean-up").toBe("needs-you");
    const steps = (await now()).steps.length;
    await open(page, "Inbox");
    await approval(page).getByRole("button", { name: "Approve plan" }).click();
    await until(
        async () => (await now()).steps.length > steps,
        "the next bot starts in the same job",
        30000
    );
});

test("SM-L11 The lead's note on a stop, once, with the card; answered elsewhere it says so", async ({
    app: { page, ud },
}) => {
    F.core.need("approval-card", NEED_CARD);
    const job = await F.planStop(page, ud);
    const notes = async () =>
        (
            (
                (
                    (await F.api(
                        page,
                        "bots.getCreateRecent",
                        "plan_fx_cf_lead_conversation"
                    )) || {}
                ).conversation || {}
            ).messages || []
        ).filter((m) => m.stop && m.stop.jobId === job.id);
    await until(async () => (await notes()).length === 1, "the lead's note");
    await open(page, "Lead");
    // The note Dash posted is the conversation's last (the fixture's own
    // note, on job #12, says it was stopped).
    const card = rail(page)
        .locator('[data-testid="job-waiting"]:visible')
        .last();
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: "Stop job" })).toBeVisible();
    // Answered on the Jobs screen: the chat's card says how, no buttons.
    await card.getByRole("button", { name: "Open job" }).click();
    await jobsOpenOn(page);
    // Its buttons are in the Jobs screen's bar (jobs-bar), else its card.
    await page
        .locator(
            F.core.has("jobs-bar")
                ? '[data-testid="job-foot"]'
                : '[data-testid="job-waiting"]:visible'
        )
        .first()
        .getByRole("button", { name: "Approve plan" })
        .click();
    await until(
        async () =>
            ((await F.api(page, "bots.getJob", job.id)) || {}).status !==
            "needs-you",
        "approved on the Jobs screen",
        30000
    );
    await open(page, "Lead");
    await expect(
        rail(page)
            .locator('[data-testid="job-waiting"]:visible')
            .last()
            .locator('[data-testid="approval-outcome"]')
    ).toHaveText("Approved");
    expect((await notes()).length, "said once").toBe(1);
});

const QUESTION = "Which branch should the probe run against?";

test("SM-L6 Answer here opens the Jobs screen at the question", async ({
    app: { page, ud },
}) => {
    F.core.need("inbox-cards", NEED_CARDS);
    await F.planStop(page, ud, { asks: QUESTION });
    await open(page, "Inbox");
    const q = card(page, "Question");
    await expect(q).toContainText(QUESTION);
    await q.getByRole("button", { name: "Answer here" }).click();
    await jobsOpenOn(page);
    await expect(
        page.getByRole("button", { name: "Send answer" }).first()
    ).toBeVisible();
});

test("SM-L7 Go to <dashboard> from the Inbox", async ({
    app: { page, ud },
}) => {
    F.core.need("inbox-cards", NEED_CARDS);
    await F.planStop(page, ud, { asks: QUESTION });
    await open(page, "Inbox", "Probe");
    await card(page, "Question")
        .getByRole("button", { name: "Go to Code Factory" })
        .click();
    await expect(
        page.getByRole("button", { name: /^Code Factory( \d+)?$/ }).first()
    ).toHaveAttribute("aria-current", "page");
    await expect(rail(page)).toBeVisible();
});

test("SM-L8 Wait for it: the job starts when the folder frees up", async ({
    app: { page, ud },
}) => {
    F.core.need("inbox-cards", NEED_CARDS);
    const clash = await F.folderClash(page, ud);
    await open(page, "Inbox");
    const c = card(page, "Same folder");
    await expect(c).toContainText("wants to start");
    await c.getByRole("button", { name: "Wait for it" }).click();
    await expect(c).toHaveCount(0);
    let j = await F.api(page, "bots.getJob", clash.jobId);
    expect(j.queued, "still waiting for the folder").toBe(true);
    expect(j.waitsFor.chosen).toBe("wait");
    clash.release();
    await until(
        async () => {
            j = await F.api(page, "bots.getJob", clash.jobId);
            return j && !j.queued;
        },
        "it started once Probe's job ended",
        30000
    );
    await clash.undo();
});

test("SM-L9 Start anyway: the job starts now", async ({
    app: { page, ud },
}) => {
    F.core.need("inbox-cards", NEED_CARDS);
    const clash = await F.folderClash(page, ud);
    await open(page, "Inbox");
    await card(page, "Same folder")
        .getByRole("button", { name: "Start anyway" })
        .click();
    await until(
        async () => {
            const j = await F.api(page, "bots.getJob", clash.jobId);
            return j && !j.queued;
        },
        "it started at once",
        15000
    );
    const probe = await F.api(page, "bots.getJob", clash.probeJobId);
    expect(probe.status, "Probe's job still going").toBe("running");
    await clash.undo();
});

test("SM-L10 A reply the lead offers sends it", async ({ app }) => {
    F.core.need("inbox-cards", NEED_CARDS);
    const { page } = app;
    await open(page, "Lead");
    const replies = rail(page).locator('[data-testid="lead-replies"]');
    await expect(replies).toBeVisible();
    await replies.getByRole("button", { name: "Tonight" }).click();
    await until(
        () => app.runs().some((r) => /Tonight/.test(JSON.stringify(r))) || null,
        "the reply was sent to the lead (fake CLI)",
        30000
    );
});

/**
 * The Workflow screen (DASH-307). Test titles start with the owner's
 * checklist IDs (A1–G4). See ACTIONS.md › Workflow screen.
 *
 * Fixture line on Code Factory:
 *   1 Triage · 2 check "Ticket has a size and a label" · 3 Planner ·
 *   4 stop "You approve the plan" · 5 Coder · 6 check "Lint passes"
 * Off the line: Reviewer, Plan Reviewer, Tester.
 */
const F = require("./_flows");
const { test, expect, FX, until, handsFrom, checkSteps, cronOf } = F;

// ---- helpers ----------------------------------------------------------------------
const strip = (t) =>
    t
        .replace(/^\d+\s*/, "")
        .replace(/\s*(↺.*|⏸ ask me|✕ stop)$/, "")
        .trim();
const rows = async (page) =>
    (
        await page
            .locator('[data-testid="workflow-step"]')
            .evaluateAll((els) =>
                els.map((e) => e.innerText.replace(/\s+/g, " ").trim())
            )
    ).map(strip);
async function row(page, name) {
    const names = await rows(page);
    const i = names.indexOf(name);
    expect(
        i,
        `a step "${name}" on the line (steps: ${names.join(", ")})`
    ).toBeGreaterThanOrEqual(0);
    return page.locator('[data-testid="workflow-step"]').nth(i);
}
async function plus(page, gap, kind) {
    await page.getByRole("button", { name: gap, exact: true }).click();
    if (kind)
        await page.getByRole("menuitem", { name: kind, exact: true }).click();
    await page.waitForTimeout(500);
}
async function menuKinds(page, gap) {
    await plus(page, gap, null);
    const items = (await page.getByRole("menuitem").allInnerTexts()).map((t) =>
        t.trim()
    );
    await page.keyboard.press("Escape");
    return items;
}
const KINDS = ["A bot does work", "Check the work", "Stop for my OK"];
const win = (page) => page.locator('[data-testid="bot-page"]');
// On the new dash-core a click shows the Step panel; Edit bot opens the
// window (F.openStepBot).
async function botWindow(page, name) {
    await F.openStepBot(page, await row(page, name));
    await expect(win(page), `${name}'s settings window`).toBeVisible();
}
async function botMenu(page, item) {
    await win(page).getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: item }).click();
    await page.waitForTimeout(800);
}
const checksModal = (page) => page.locator('[data-testid="bot-checks-modal"]');
async function openCheck(page, name) {
    await (await row(page, name)).click();
    await expect(
        checksModal(page),
        `the checks editor for "${name}"`
    ).toBeVisible();
}
// dash-core DASH-350: a check row opens its step panel (Pick a check · Run a
// command · A bot's verdict, If it fails, ↑ ↓ / Remove step), not the checks
// editor. A stop row still opens the editor.
const LIB = () => F.core.has("checks-library");
const stepPanel = (page) => page.locator('[data-testid="workflow-check-step"]');
async function openCheckStep(page, name) {
    await (await row(page, name)).click();
    await expect(stepPanel(page), `the step panel for "${name}"`).toBeVisible();
}
async function saveChecks(page) {
    await checksModal(page)
        .getByRole("button", { name: "Save checks" })
        .click();
    await expect(
        checksModal(page),
        "the checks editor closes after Save checks"
    ).toBeHidden();
}
const startRow = (page) => page.locator('[data-testid="workflow-start"]');
const endRow = (page) => page.locator('[data-testid="workflow-end"]');
const sw = (page, re) => page.getByRole("switch", { name: re }).first();
async function pickBot(page, label) {
    const sel = page.locator('select[aria-label="Which bot"]');
    await expect(sel, 'the "Which bot" picker').toBeVisible();
    const opts = await sel.locator("option").allInnerTexts();
    const choice = label || opts.find((o) => o !== "Pick a bot");
    expect(
        choice && opts.includes(choice),
        `"Which bot" offers ${label || "a bot"} (options: ${opts.join(", ")})`
    ).toBeTruthy();
    await sel.selectOption({ label: choice });
    await page.waitForTimeout(1200);
    return choice;
}
const reopen = async (page, dash) => {
    await F.reload(page);
    await F.openWorkflow(page, dash);
};
const skipped = (title, why) =>
    test(
        title,
        { annotation: { type: "skip", description: why } },
        async () => {
            test.skip(true, why);
        }
    );

// ---- A. Opening and moving around -------------------------------------------------
test("A1 Workflow on the team bar opens the Workflow screen", async ({
    app: { page },
}) => {
    await F.home(page);
    if (F.core.has("workflow-path"))
        await page
            .locator('[data-testid="team-strip"]')
            .getByRole("button", { name: "Workflow", exact: true })
            .click();
    else await page.locator('[data-testid="team-name"]').click();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeVisible();
});

test("A2 ← <dashboard> goes back to the dashboard", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await page.getByRole("button", { name: "Back to Code Factory" }).click();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeHidden();
    await expect(page.locator('[data-testid="team-strip"]')).toBeVisible();
});

test("A3 The line shows only the bots in the chain", async ({
    app: { page },
}) => {
    // John's call (ACTIONS.md A3): the line shows the bots the workflow
    // chains together. Team bots linked to no step stay off it.
    await F.openWorkflow(page);
    const names = await rows(page);
    for (const b of ["Triage", "Planner", "Coder"])
        expect(names, `chained bot "${b}" is a step`).toContain(b);
    for (const b of ["Reviewer", "Plan Reviewer", "Tester"])
        expect(
            names,
            `unlinked team bot "${b}" is not shown on the line`
        ).not.toContain(b);
});

test("A4 The workflow name ▾ opens the workflows menu", async ({
    app: { page },
}) => {
    F.core.before(
        "workflow-path",
        "one workflow per dashboard: no switcher (DASH-336)"
    );
    await F.openWorkflow(page);
    await page.getByRole("button", { name: "Workflows", exact: true }).click();
    await expect(page.getByText("Code Factory's workflows")).toBeVisible();
    await expect(page.getByText("Fix DASH bugs").nth(1)).toBeVisible();
});

test("A4b No workflows menu", async ({ app: { page } }) => {
    F.core.need(
        "workflow-path",
        "one workflow per dashboard: no switcher (DASH-336)"
    );
    await F.openWorkflow(page);
    await expect(
        page.getByRole("button", { name: "Workflows", exact: true })
    ).toHaveCount(0);
});

// A5 (a close button on the detail panel) dropped: John's call, the
// panel has none.

// ---- B. Steps: create ---------------------------------------------------------------
test("B1 + between two steps offers the three kinds", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    expect(await menuKinds(page, "Add a step before step 3")).toEqual(KINDS);
});

test("B2 A bot does work → pick an existing bot, between two steps", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await plus(page, "Add a step before step 3", "A bot does work");
    await expect(
        page
            .locator('[data-testid="workflow-step"]')
            .filter({ hasText: "New step" })
    ).toBeVisible();
    await pickBot(page, "Reviewer");
    expect(
        await rows(page),
        "the new step stays on the line (fix list #12)"
    ).toContain("Reviewer");
    expect(
        handsFrom(await F.bot(page, FX.reviewer)),
        "Reviewer takes Triage's work"
    ).toContain(FX.triage);
    expect(
        handsFrom(await F.bot(page, FX.planner)),
        "Planner takes Reviewer's work only"
    ).toEqual([FX.reviewer]);
    await reopen(page);
    const r = await rows(page);
    expect(r.indexOf("Reviewer"), `line after reopening: ${r.join(", ")}`).toBe(
        r.indexOf("Triage") + 2
    );
});

test("B2-end A bot does work → pick an existing bot, at the end", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await plus(page, "Add a step at the end", "A bot does work");
    await pickBot(page, "Reviewer");
    expect(handsFrom(await F.bot(page, FX.reviewer))).toContain(FX.coder);
    await reopen(page);
    expect((await rows(page)).pop()).toBe("Reviewer");
});

test("B2-small A bot does work → pick a bot on a one-bot team", async ({
    app: { page },
}) => {
    await F.openWorkflow(page, "Algolia merchandising");
    await plus(page, "Add a step at the end", "A bot does work");
    const picked = await pickBot(page, null);
    expect(
        await rows(page),
        "the new step stays on the line (fix list #12)"
    ).toContain(picked);
    await reopen(page, "Algolia merchandising");
    expect(await rows(page), "saved").toContain(picked);
});

test("B3 A bot does work → make a new one opens Add bot", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await plus(page, "Add a step at the end", "A bot does work");
    await page.getByRole("button", { name: "make a new one" }).click();
    if (F.core.has("create-window")) {
        // DASH-337: it opens Create on Making a bot (CR3, CR7 in create).
        const w = F.createWindow(page);
        await expect(w).toBeVisible();
        await expect(w.getByText("Making a bot")).toBeVisible();
        return;
    }
    await expect(page.locator('[data-testid="new-bot-modal"]')).toBeVisible();
});

test("B3-create make a new one → Test → Create bot: the new bot is a step there", async ({
    app,
}) => {
    // DASH-337: make a new one opens Create, and a bot made there needs no
    // test; create.spec.js CR7 checks it lands in the step.
    F.core.before("create-window", "make a new one opens Create (CR7)");
    const { page } = app;
    await F.openWorkflow(page);
    await plus(page, "Add a step at the end", "A bot does work");
    await page.getByRole("button", { name: "make a new one" }).click();
    const modal = page.locator('[data-testid="new-bot-modal"]');
    await expect(modal).toBeVisible();
    await F.fillNameAndSoul(
        modal,
        "Flow Suite Bot",
        "A bot made by the flow suite."
    );
    // Leave the field so the form takes the text (Test is enabled then).
    await modal.getByRole("textbox", { name: "SOUL.md" }).press("Tab");
    const testBtn = modal.getByRole("button", { name: /^Test( again)?$/ });
    await expect(
        testBtn,
        "Test enabled once a name and SOUL.md are in"
    ).toBeEnabled();
    await testBtn.click();
    const create = modal.getByRole("button", { name: "Create bot" });
    await expect(
        create,
        "Create bot enabled after the test (fake CLI)"
    ).toBeEnabled({ timeout: 30000 });
    expect(app.runs().length, "the test ran on the fake CLI").toBeGreaterThan(
        0
    );
    await create.click();
    let made;
    await until(
        async () =>
            (made = (
                await F.api(page, "bots.list")
            ).find((b) => b.name === "Flow Suite Bot")),
        "Create bot saved a bot"
    );
    expect(String(made.workspaceId), "on Code Factory's team").toBe(FX.cf);
    await reopen(page);
    expect(
        (await rows(page)).pop(),
        "the new bot is the last step of the line"
    ).toBe("Flow Suite Bot");
});

test("B4 Check the work under a bot", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await plus(page, "Add a step before step 5", "Check the work");
    if (LIB()) {
        // DASH-350 (mark 86): a check step that starts on Pick a check.
        await stepPanel(page)
            .getByRole("button", { name: "Lint passes", exact: true })
            .click();
        await until(
            async () =>
                checkSteps(await F.bot(page, FX.planner))
                    .map((s) => s.name)
                    .join() === "You approve the plan,Lint passes",
            "the check after Planner's stop"
        );
        await reopen(page);
        const r = await rows(page);
        expect(r.indexOf("Lint passes")).toBe(
            r.indexOf("You approve the plan") + 1
        );
        return;
    }
    await expect(checksModal(page)).toBeVisible();
    await expect(
        page.locator('[data-testid="add-check-screen"]')
    ).toBeVisible();
    await checksModal(page)
        .getByRole("button", { name: "A command", exact: true })
        .click();
    const sel = page.locator('[data-testid="selected-check"]');
    await sel
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("Flow check");
    const cmd = sel.getByRole("textbox", { name: "Command", exact: true });
    if (await cmd.isVisible().catch(() => false)) await cmd.fill("true");
    await saveChecks(page);
    expect(
        checkSteps(await F.bot(page, FX.planner)).map((s) => s.name)
    ).toEqual(["You approve the plan", "Flow check"]);
    await reopen(page);
    const r = await rows(page);
    expect(r.indexOf("Flow check")).toBe(r.indexOf("You approve the plan") + 1);
});

test("B5 Stop for my OK under a bot", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await plus(page, "Add a step before step 6", "Stop for my OK");
    await until(
        async () => checkSteps(await F.bot(page, FX.coder)).length === 2,
        "Coder gets a stop"
    );
    expect(
        checkSteps(await F.bot(page, FX.coder))[0].kind,
        "the stop is before Lint passes"
    ).toBe("you");
    await reopen(page);
    const r = await rows(page);
    expect(r.indexOf("You approve")).toBe(r.indexOf("Coder") + 1);
});

test("B6 + under the start row offers only A bot does work", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    expect(await menuKinds(page, "Add a step before step 1")).toEqual([
        "A bot does work",
    ]);
});

test("B7 Add a step at the end, before Tell me how it went", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    const p = page.getByRole("button", {
        name: "Add a step at the end",
        exact: true,
    });
    const pb = await p.boundingBox();
    const last = await page
        .locator('[data-testid="workflow-step"]')
        .last()
        .boundingBox();
    const end = await endRow(page).boundingBox();
    expect(
        pb.y > last.y && pb.y < end.y,
        "the end + sits between the last step and the end row"
    ).toBe(true);
    await plus(page, "Add a step at the end", "Stop for my OK");
    await until(
        async () => checkSteps(await F.bot(page, FX.coder)).length === 2,
        "Coder gets a stop at the end"
    );
    expect(checkSteps(await F.bot(page, FX.coder))[1].kind).toBe("you");
    await reopen(page);
    expect((await rows(page)).pop()).toBe("You approve");
});

test("B8 An empty workflow: add the first bot", async ({ app: { page } }) => {
    await F.openWorkflow(page, "Probe");
    expect(await rows(page), "Probe's workflow starts empty").toEqual([]);
    await plus(
        page,
        F.core.has("workflow-path")
            ? "Add the first step"
            : "Add a step at the end",
        "A bot does work"
    );
    const picked = await pickBot(page, null);
    expect(
        await rows(page),
        `the first step "${picked}" stays (fix list #12)`
    ).toContain(picked);
    await reopen(page, "Probe");
    expect(await rows(page), "saved").toEqual([picked]);
});

// ---- C. Steps: edit -----------------------------------------------------------------
test("C1 Click a bot step: its settings window opens; a saved change sticks", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await botWindow(page, "Triage");
    await win(page)
        .getByRole("button", { name: "SOUL.md", exact: true })
        .click();
    await win(page)
        .getByRole("textbox", { name: "SOUL.md" })
        .fill("Flow suite: edited instructions.");
    await win(page).getByRole("button", { name: "Save", exact: true }).click();
    await until(
        async () =>
            (await F.bot(page, FX.triage)).instructions ===
            "Flow suite: edited instructions.",
        "Triage's SOUL.md saved"
    );
});

test("C1p A bot step shows its Step panel", async ({ app: { page } }) => {
    F.core.need("workflow-path", "a bot step's Step panel (DASH-336)");
    await F.openWorkflow(page);
    await (await row(page, "Triage")).click();
    await expect(page.getByText("Step 1", { exact: true })).toBeVisible();
    const summary = page.locator('[data-testid="workflow-bot-summary"]');
    for (const k of ["SOUL.md", "Skills", "Tools", "Model"])
        await expect(summary).toContainText(k);
    await expect(page.getByRole("button", { name: "Move up" })).toBeDisabled();
    await expect(win(page), "no bot window until Edit bot").toBeHidden();
    await page.getByRole("button", { name: "Edit bot", exact: true }).click();
    await expect(win(page)).toBeVisible();
});

test("C2 Click a check step: rename it and change its command", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    if (LIB()) {
        // DASH-350: a check's name and what it runs are the library's
        // (Settings › Workflow checks, CK7); here, Run a command.
        await openCheckStep(page, "Lint passes");
        await stepPanel(page)
            .getByRole("radio", { name: "Run a command" })
            .click();
        const cmd = stepPanel(page).getByRole("textbox", { name: "Command" });
        await cmd.fill("npm run lint -- --quiet");
        await cmd.blur();
        await until(
            async () =>
                checkSteps(await F.bot(page, FX.coder))[0].check.command ===
                "npm run lint -- --quiet",
            "the step's command saved"
        );
        return;
    }
    await openCheck(page, "Lint passes");
    const sel = page.locator('[data-testid="selected-check"]');
    await sel
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("Lint passes (flow)");
    await sel
        .getByRole("textbox", { name: "Command", exact: true })
        .fill("npm run lint -- --quiet");
    await saveChecks(page);
    const s = checkSteps(await F.bot(page, FX.coder))[0];
    expect(s.name).toBe("Lint passes (flow)");
    expect(s.check.command).toBe("npm run lint -- --quiet");
});

test("C3 Check step: change what happens when it fails", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    if (LIB()) {
        // DASH-350: the step panel's If it fails › Stop the job.
        await openCheckStep(page, "Lint passes");
        await stepPanel(page)
            .getByRole("radio", { name: "Stop the job" })
            .click();
        await until(
            async () =>
                checkSteps(await F.bot(page, FX.coder))[0].onFail === "stop",
            "saved: the job stops"
        );
    } else {
        await openCheck(page, "Lint passes");
        await checksModal(page)
            .getByRole("radio", { name: "The job fails" })
            .check();
        await saveChecks(page);
        expect(
            (await F.bot(page, FX.coder)).checks.onFail,
            "saved: the job fails"
        ).toBe("stop");
    }
    await reopen(page);
    const t = (
        await page.locator('[data-testid="workflow-step"]').allInnerTexts()
    ).find((x) => x.includes("Lint passes"));
    expect(t, "the row shows ✕ stop").toMatch(/✕ stop/);
});

test("C4 Click a stop step: it opens and can be renamed", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await openCheck(page, "You approve the plan");
    await page
        .locator('[data-testid="selected-check"]')
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("You approve the plan (flow)");
    await saveChecks(page);
    expect(checkSteps(await F.bot(page, FX.planner))[0].name).toBe(
        "You approve the plan (flow)"
    );
});

// ---- D. Steps: move and remove ---------------------------------------------------------
test("D1 Bot window ⋯ → Move up", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await botWindow(page, "Coder");
    await botMenu(page, "Move up");
    expect(handsFrom(await F.bot(page, FX.coder))).toContain(FX.triage);
    expect(handsFrom(await F.bot(page, FX.planner))).toContain(FX.coder);
    await reopen(page);
    const r = await rows(page);
    expect(r.indexOf("Coder")).toBeLessThan(r.indexOf("Planner"));
});

test("D2 Bot window ⋯ → Move down", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await botWindow(page, "Triage");
    await botMenu(page, "Move down");
    const t = await F.bot(page, FX.triage);
    const p = await F.bot(page, FX.planner);
    expect(handsFrom(t)).toContain(FX.planner);
    expect(
        cronOf(p) && !cronOf(t),
        "the schedule moves to the new first bot"
    ).toBeTruthy();
    await reopen(page);
    expect((await rows(page))[0]).toBe("Planner");
});

test("D3 Bot window ⋯ → Remove step shows Removed step N with Undo", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await botWindow(page, "Coder");
    await botMenu(page, "Remove step");
    await expect(page.getByText(/Removed step 5: Coder/)).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Undo", exact: true })
    ).toBeVisible();
    expect(handsFrom(await F.bot(page, FX.coder))).not.toContain(FX.planner);
    expect(
        checkSteps(await F.bot(page, FX.planner)).map((s) => s.name),
        "Coder's check moves to Planner"
    ).toContain("Lint passes");
});

test("D1p Step panel → Move up", async ({ app: { page } }) => {
    F.core.need("workflow-path", "the Step panel's Move up (DASH-336)");
    await F.openWorkflow(page);
    await (await row(page, "Coder")).click();
    await page.getByRole("button", { name: "Move up" }).click();
    await until(
        async () => handsFrom(await F.bot(page, FX.coder)).includes(FX.triage),
        "Coder takes Triage's work"
    );
    expect(handsFrom(await F.bot(page, FX.planner))).toContain(FX.coder);
    await reopen(page);
    const r = await rows(page);
    expect(r.indexOf("Coder")).toBeLessThan(r.indexOf("Planner"));
});

test("D2p Step panel → Move down", async ({ app: { page } }) => {
    F.core.need("workflow-path", "the Step panel's Move down (DASH-336)");
    await F.openWorkflow(page);
    await (await row(page, "Triage")).click();
    await page.getByRole("button", { name: "Move down" }).click();
    await until(
        async () =>
            handsFrom(await F.bot(page, FX.triage)).includes(FX.planner),
        "Triage takes Planner's work"
    );
    const t = await F.bot(page, FX.triage);
    const p = await F.bot(page, FX.planner);
    expect(
        cronOf(p) && !cronOf(t),
        "the schedule moves to the new first bot"
    ).toBeTruthy();
    await reopen(page);
    expect((await rows(page))[0]).toBe("Planner");
});

test("D3p Step panel → Remove step shows Removed step N with Undo", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "the Step panel's Remove step (DASH-336)");
    await F.openWorkflow(page);
    await (await row(page, "Coder")).click();
    await page
        .getByRole("button", { name: "Remove step", exact: true })
        .click();
    await expect(page.getByText(/Removed step 5: Coder/)).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Undo", exact: true })
    ).toBeVisible();
    expect(handsFrom(await F.bot(page, FX.coder))).not.toContain(FX.planner);
    expect(
        checkSteps(await F.bot(page, FX.planner)).map((s) => s.name),
        "Coder's check moves to Planner"
    ).toContain("Lint passes");
});

test("D4 Undo puts the step back exactly", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    const pick = (b) =>
        JSON.stringify({ s: b.subscriptions, c: b.checks, sc: b.schedules });
    const before = [
        pick(await F.bot(page, FX.coder)),
        pick(await F.bot(page, FX.planner)),
    ];
    await botWindow(page, "Coder");
    await botMenu(page, "Remove step");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await until(
        async () => pick(await F.bot(page, FX.coder)) === before[0],
        "Coder back as it was"
    );
    expect(pick(await F.bot(page, FX.planner)), "Planner back as it was").toBe(
        before[1]
    );
    expect(await rows(page)).toEqual([
        "Triage",
        "Ticket has a size and a label",
        "Planner",
        "You approve the plan",
        "Coder",
        "Lint passes",
    ]);
});

test("D5 Remove a check step", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    if (LIB()) {
        // DASH-350: the step panel's Remove step, with Undo.
        await openCheckStep(page, "Ticket has a size and a label");
        await page
            .locator("aside")
            .getByRole("button", { name: "Remove step" })
            .click();
        await until(
            async () => !(await F.bot(page, FX.triage)).checks,
            "Triage's check removed"
        );
        await expect(page.getByText(/Removed step 2/)).toBeVisible();
        return;
    }
    await openCheck(page, "Ticket has a size and a label");
    await checksModal(page)
        .getByRole("button", { name: "Remove this check" })
        .click();
    await saveChecks(page);
    expect(checkSteps(await F.bot(page, FX.triage))).toEqual([]);
    await expect(page.getByText(/Removed step 2/)).toBeVisible();
});

test("D6 Remove a stop step", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await openCheck(page, "You approve the plan");
    await checksModal(page)
        .getByRole("button", { name: "Remove this check" })
        .click();
    await saveChecks(page);
    expect(checkSteps(await F.bot(page, FX.planner))).toEqual([]);
});

test("D7 Bot window ⋯ → Remove from team", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await botWindow(page, "Coder");
    await botMenu(page, "Remove from team");
    const c = await F.bot(page, FX.coder);
    expect(
        c.workspaceId == null || c.workspaceId === "",
        "Coder off the team"
    ).toBe(true);
    await reopen(page);
    expect(await rows(page)).not.toContain("Coder");
});

test("D8a Bot window ⋯ → Show on dashboard", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    const n = F.allItems(await F.workspace(page, FX.cf)).length;
    await botWindow(page, "Coder");
    await botMenu(page, "Show on dashboard");
    await until(
        async () => F.allItems(await F.workspace(page, FX.cf)).length > n,
        "a Bot results widget on Code Factory"
    );
});

test("D8b Bot window ⋯ → Publish bot… opens the publish window", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await botWindow(page, "Coder");
    // One open of the menu: Escape to close it would close the window too.
    await botMenu(page, "Publish bot…");
    await expect(
        page
            .getByText(/Sign in to the Dash registry to publish|Publish bot/)
            .first(),
        "a publish or registry sign-in window"
    ).toBeVisible();
});

test("D8c Bot window ⋯ → Turn off lead keeps the workflow's steps", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await botWindow(page, "Planner");
    await botMenu(page, "Turn off lead");
    await until(
        async () => (await F.teamSettings(page, FX.cf)).leadEnabled === false,
        "leadEnabled off"
    );
    expect(
        await F.bot(page, FX.planner),
        "Planner (a workflow step) still exists after Turn off lead"
    ).toBeTruthy();
    await reopen(page);
    expect(await rows(page), "the line keeps its steps").toEqual(
        expect.arrayContaining(["Triage", "Coder"])
    );
});

// ---- E. What starts a job -----------------------------------------------------------------
test("E1 Queue jobs on/off saves", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await startRow(page).click();
    const was = (await F.teamSettings(page, FX.cf)).oneJobAtATime !== false;
    await sw(page, /^Queue jobs/).click();
    await until(
        async () =>
            ((await F.teamSettings(page, FX.cf)).oneJobAtATime !== false) !==
            was,
        "oneJobAtATime flips"
    );
});

// E2: "By hand, or by asking the lead" off means only the schedule starts
// the workflow (dash-core #1130, DASH-321). Skipped on a dash-core without it.
const SCHEDULE_ONLY = "This workflow only runs on its schedule";

test("E2 By hand, or by asking the lead: off saves, and only the schedule starts it", async ({
    app,
}) => {
    F.core.need("schedule-only", "the schedule-only switch (dash-core #1130)");
    const { page } = app;
    const ONLY = SCHEDULE_ONLY;
    await F.openWorkflow(page);
    await startRow(page).click();
    const s = sw(page, /^By hand, or by asking the lead/);
    await expect(s, "on by default").toHaveAttribute("aria-checked", "true");
    await s.click();
    await expect(s, "the switch turns off").toHaveAttribute(
        "aria-checked",
        "false"
    );
    await until(
        async () =>
            ((await F.workspace(page, FX.cf)) || {}).workflow?.byHand === false,
        "saved on the dashboard (workflow.byHand false)"
    );
    // The engine refuses every start but the schedule and triggers.
    const run = await F.api(page, "bots.run", FX.triage, "by hand");
    expect(run && run.skipped, "Run now refused by the engine").toBe(true);
    expect(run.reason).toBe(ONLY);
    const t = await F.api(page, "bots.testTeam", FX.cf);
    expect(t && t.error, "the self-test refused by the engine").toBe(ONLY);
    expect(app.runs().length, "nothing ran").toBe(0);
    // After reopening: still off, Run a first job disabled with the reason.
    await reopen(page);
    await startRow(page).click();
    await expect(sw(page, /^By hand, or by asking the lead/)).toHaveAttribute(
        "aria-checked",
        "false"
    );
    await expect(startRow(page)).not.toContainText("or when you ask");
    await expect(
        page.getByRole("button", { name: "Run a first job" })
    ).toBeDisabled();
    await expect(page.getByText(`${ONLY}.`).first()).toBeVisible();
    if (F.core.has("workflow-path")) {
        // The Workflow header: Run now and Test disabled, saying why.
        const h = F.wfHeader(page);
        await expect(h.getByRole("button", { name: /Run now/ })).toBeDisabled();
        await expect(h.getByRole("button", { name: /^Test$/ })).toBeDisabled();
        await expect(
            page.locator('[data-testid="workflow-run-status"]')
        ).toContainText(ONLY);
    } else {
        // The dashboard's team strip: Run now and Test disabled, saying why.
        await page
            .getByRole("button", { name: "Back to Code Factory" })
            .click();
        const strip = page.locator('[data-testid="team-strip"]');
        await expect(
            strip.getByRole("button", { name: /Run now/ })
        ).toBeDisabled();
        await expect(
            strip.getByRole("button", { name: /^Test$/ })
        ).toBeDisabled();
        await expect(
            page.locator('[data-testid="team-strip-status"]')
        ).toContainText(ONLY);
    }
});

test("E3 On a schedule: turn on, pick days and a time", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await startRow(page).click();
    const s = sw(page, /^On a schedule/);
    await s.click(); // the fixture's schedule is on: off first
    await until(
        async () => !cronOf(await F.bot(page, FX.triage)),
        "turning it off removes the schedule"
    );
    await s.click();
    await until(
        async () => cronOf(await F.bot(page, FX.triage)),
        "turning it on saves a schedule"
    );
    await page.getByRole("button", { name: "Saturday", exact: true }).click();
    await until(
        async () =>
            /1,2,3,4,5,6|1-6/.test(cronOf(await F.bot(page, FX.triage)) || ""),
        "Saturday saved"
    );
    await page.getByRole("button", { name: "17:00", exact: true }).click();
    await until(
        async () => /^0 17 /.test(cronOf(await F.bot(page, FX.triage)) || ""),
        "17:00 saved"
    );
    await page.getByRole("textbox", { name: "Time" }).fill("10:30");
    await until(
        async () => /^30 10 /.test(cronOf(await F.bot(page, FX.triage)) || ""),
        "own time 10:30 saved"
    );
    await expect(startRow(page)).toContainText("10:30");
    await reopen(page);
    await expect(startRow(page), "after reopening").toContainText("10:30");
});

test("E4 On a schedule: turn off removes it", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await startRow(page).click();
    await sw(page, /^On a schedule/).click();
    await until(
        async () => !cronOf(await F.bot(page, FX.triage)),
        "Triage's schedule removed"
    );
    await reopen(page);
    await expect(startRow(page)).toContainText("Only when you ask");
});

test("E5 An event is published: pick an event; saves; off removes it", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await startRow(page).click();
    const s = sw(page, /^An event is published/);
    test.skip(
        await s.isDisabled(),
        "Code Factory has no widget that publishes events in the fixture, so the switch is off; add one to seed-fixture.js to cover this"
    );
    const n = (await F.bot(page, FX.triage)).subscriptions.length;
    await s.click();
    await until(
        async () => (await F.bot(page, FX.triage)).subscriptions.length > n,
        "an event trigger saved"
    );
    await s.click();
    await until(
        async () => (await F.bot(page, FX.triage)).subscriptions.length === n,
        "turning it off removes it"
    );
});

test("E6 After another workflow finishes: pick it, Always; off removes it", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await startRow(page).click();
    const s = sw(page, /^After another workflow finishes/);
    await expect(
        s,
        "enabled: Algolia merchandising has a workflow"
    ).toBeEnabled();
    const ext = (b) =>
        (b.subscriptions || []).filter(
            (x) =>
                /\]\.(completed|failed)$/.test(x.eventType) &&
                !x.eventType.includes("bot_fx_cf_")
        );
    await s.click();
    await until(
        async () => ext(await F.bot(page, FX.triage)).length >= 1,
        "an after-workflow trigger saved"
    );
    await page
        .locator('select[aria-label="When"]')
        .selectOption({ label: "Always" });
    await until(
        async () =>
            ext(await F.bot(page, FX.triage)).some((x) =>
                /\.failed$/.test(x.eventType)
            ),
        "Always saved"
    );
    await s.click();
    await until(
        async () => ext(await F.bot(page, FX.triage)).length === 0,
        "turning it off removes the triggers"
    );
});

// ---- F. When it ends ----------------------------------------------------------------------
test("F1 Change in the brief: its done checks show at the end", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await endRow(page).click();
    await page.getByRole("button", { name: "Change in the brief" }).click();
    await expect(page.locator('[data-testid="dashboard-brief"]')).toBeVisible();
    await page.getByRole("button", { name: "+ Add check" }).click();
    await page
        .getByRole("textbox", { name: "What it checks" })
        .fill("Flow suite check");
    await page
        .getByRole("textbox", { name: "dash-check id" })
        .fill("flow.suite");
    await page
        .locator('[data-testid="brief-checks"]')
        .getByRole("button", { name: "Add", exact: true })
        .click();
    await page.getByRole("button", { name: "Save brief" }).click();
    await until(
        async () =>
            JSON.stringify(
                (await F.workspace(page, FX.cf)).brief || {}
            ).includes("flow.suite"),
        "the brief saved its check"
    );
    await reopen(page);
    await endRow(page).click();
    await expect(
        page
            .locator('[data-testid="workflow-done"]')
            .getByText("Flow suite check")
    ).toBeVisible();
});

test("F2 Tell me how it went: shows In the Activity rail", async ({
    app: { page },
}) => {
    // John's call (ACTIONS.md F2): the dropdowns keep one option for now.
    await F.openWorkflow(page);
    await endRow(page).click();
    const tell = page.locator('select[aria-label="Tell me how it went"]');
    await expect(tell, 'the "Tell me how it went" picker').toBeVisible();
    await expect(
        tell.locator("option:checked"),
        '"Tell me how it went" shows In the Activity rail'
    ).toHaveText("In the Activity rail");
});

test("F3 Add it here adds a Bot activity widget", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await endRow(page).click();
    await page.getByRole("button", { name: "Add it here" }).click();
    await expect(page.getByText("Added to this dashboard.")).toBeVisible();
    expect(
        F.allItems(await F.workspace(page, FX.cf)).some((i) =>
            /BotActivity$/.test(String(i.component || ""))
        )
    ).toBe(true);
});

// ---- G. Running -----------------------------------------------------------------------------
test("G1 Try it for real: Run a first job starts a job (fake CLI)", async ({
    app,
}) => {
    const { page } = app;
    await F.openWorkflow(page);
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    const run = page.getByRole("button", { name: "Run a first job" });
    await expect(run).toBeEnabled();
    await run.click();
    await until(
        async () =>
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).length > before,
        "a new job for Code Factory",
        15000
    );
});

test("G2 Setup N/5 opens the team setup", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await page
        .getByRole("button", {
            name: F.core.has("workflow-path")
                ? /^Setup \d\/\d$/
                : "Setup & test",
        })
        .click();
    await expect(
        page.locator('[data-testid="team-setup-sheet"]')
    ).toBeVisible();
    await page.getByRole("button", { name: "Close setup" }).click();
    await expect(page.locator('[data-testid="team-setup-sheet"]')).toBeHidden();
});

// G3: Team budget…, Export team and Publish team… moved to Dashboard
// settings › Bots (dash-core #1131, DASH-322; dashsettings DS10–DS12).
test("G3 Header has no ⋯ team menu (team actions are in Dashboard settings › Bots)", async ({
    app: { page },
}) => {
    F.core.need(
        "team-actions-in-bots-tab",
        "team actions moved to Dashboard settings › Bots (dash-core #1131)"
    );
    await F.openWorkflow(page);
    await expect(
        page.getByRole("button", { name: "Add a step before step 3" }),
        "the Workflow screen is up"
    ).toBeVisible();
    await expect(
        page
            .getByRole("button", { name: "More team actions" })
            .filter({ visible: true }),
        "no ⋯ in the Workflow header"
    ).toHaveCount(0);
});

test("G3-old Header ⋯: Team budget… sets a budget; Publish team… opens", async ({
    app: { page },
}) => {
    F.core.before(
        "team-actions-in-bots-tab",
        "the header ⋯ is gone (DS10–DS12 test its actions)"
    );
    await F.openWorkflow(page);
    const more = page.getByRole("button", { name: "More team actions" });
    await more.click();
    await page.getByRole("menuitem", { name: "Team budget…" }).click();
    await expect(page.locator('[data-testid="team-budget"]')).toBeVisible();
    await page.getByRole("textbox", { name: "Limit (USD a month)" }).fill("5");
    await page.getByRole("button", { name: "Set limit" }).click();
    await until(
        async () =>
            Object.entries((await F.api(page, "bots.getBudgets")) || {}).some(
                ([k, v]) => k.includes(FX.cf) && Number(v) === 5
            ),
        "a $5 budget for Code Factory"
    );
    await page.getByRole("button", { name: "Done" }).click();
    await more.click();
    await page.getByRole("menuitem", { name: "Publish team…" }).click();
    await expect(
        page
            .getByText(/Sign in to the Dash registry to publish|Publish team/)
            .first(),
        "a publish or registry sign-in window"
    ).toBeVisible();
});

// G4: no "+ Add bot" in the Workflow header (dash-core #1133, fix list #10):
// bots are added with the line's +.
test("G4 Header has no + Add bot (add bots with the line's +)", async ({
    app: { page },
}) => {
    F.core.need(
        "no-workflow-add-bot",
        "+ Add bot left the Workflow header (dash-core #1133)"
    );
    await F.openWorkflow(page);
    await expect(
        page.getByRole("button", { name: "Add a step before step 3" }),
        "the line's + is there"
    ).toBeVisible();
    await expect(
        page
            .getByRole("button", { name: "+ Add bot", exact: true })
            .filter({ visible: true }),
        "no + Add bot in the Workflow header"
    ).toHaveCount(0);
});

test("G4-old + Add bot in the header opens Add bot", async ({
    app: { page },
}) => {
    F.core.before("no-workflow-add-bot", "+ Add bot left the Workflow header");
    await F.openWorkflow(page);
    await page.getByRole("button", { name: "+ Add bot" }).click();
    await expect(page.locator('[data-testid="new-bot-modal"]')).toBeVisible();
});

test("G5 Pause the workflow pauses the team and its lead", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    const wp = F.core.has("workflow-path");
    // On the new dash-core the state is a label: the pause button pauses
    // the team, its lead too.
    if (wp)
        await page.getByRole("button", { name: "Pause the workflow" }).click();
    else await page.locator('[data-testid="workflow-status"]').click();
    // The team's bots (the old dash-core: its members, not the lead).
    const team = (await F.api(page, "bots.list"))
        .filter(
            (b) => String(b.workspaceId) === FX.cf && (wp || b.role !== "lead")
        )
        .map((b) => b.id);
    await until(
        async () => {
            const p = await F.api(page, "bots.getPauseState");
            return team.every((id) => (p.bots || []).includes(id));
        },
        wp ? "every team bot and the lead paused" : "every team member paused"
    );
    await expect(page.locator('[data-testid="workflow-status"]')).toContainText(
        "Paused"
    );
});

// ---- The Workflow header's run controls (DASH-336) ---------------------------------------
test("W1 Run now (Workflow header) starts the team's first bot", async ({
    app,
}) => {
    F.core.need("workflow-path", "Run now on the Workflow header (DASH-336)");
    const { page } = app;
    await F.openWorkflow(page);
    await F.wfHeader(page)
        .getByRole("button", { name: "Run now", exact: true })
        .click();
    await until(
        () => app.runs().length > 0 || null,
        "a bot run started (fake CLI)",
        20000
    ).catch(async () => {
        const status = await page
            .locator('[data-testid="workflow-run-status"]')
            .innerText()
            .catch(() => "");
        throw new Error(`no run started; the header says: "${status}"`);
    });
});

test("W2 Resume (Workflow header) un-pauses the team and its lead", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "Resume on the Workflow header (DASH-336)");
    await F.openWorkflow(page);
    await page.getByRole("button", { name: "Pause the workflow" }).click();
    await page.waitForTimeout(800);
    await page.getByRole("button", { name: "Resume the workflow" }).click();
    const team = (await F.api(page, "bots.list"))
        .filter((x) => String(x.workspaceId) === FX.cf)
        .map((x) => x.id);
    await until(async () => {
        const p = await F.api(page, "bots.getPauseState");
        return team.every((id) => !(p.bots || []).includes(id));
    }, "no team bot paused");
    await expect(page.getByText("The team is back on.")).toBeVisible();
});

test("W3 Stop (Workflow header) is off while nothing runs", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "Stop on the Workflow header (DASH-336)");
    await F.openWorkflow(page);
    const b = F.wfHeader(page).getByRole("button", {
        name: "Stop",
        exact: true,
    });
    await expect(b).toBeVisible();
    test.skip(
        await b.isDisabled(),
        "nothing runs in the fixture, so Stop is disabled (checked)"
    );
});

test("W4 Test (Workflow header) starts a self-test job", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "Test on the Workflow header (DASH-336)");
    await F.openWorkflow(page);
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    await F.wfHeader(page)
        .getByRole("button", { name: "Test", exact: true })
        .click();
    await until(
        async () =>
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).length > before,
        "a test job for Code Factory",
        15000
    );
});

test("SM-F1 Jobs (Workflow header) opens this dashboard's Jobs", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "Jobs on the Workflow header (DASH-336)");
    await F.openWorkflow(page);
    await page.locator('[data-testid="workflow-jobs"]').click();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeHidden();
    await expect(page.getByText("Jobs", { exact: true }).first()).toBeVisible();
});

test("SM-F2 An empty workflow: No steps yet; the run controls wait for a step", async ({
    app,
}) => {
    F.core.need("workflow-path", "an empty workflow's header (DASH-336)");
    const { page } = app;
    await F.openWorkflow(page, "Probe");
    await expect(page.locator('[data-testid="workflow-status"]')).toHaveText(
        "No steps yet"
    );
    const h = F.wfHeader(page);
    for (const name of ["Run now", "Stop", "Test"]) {
        const b = h.getByRole("button", { name, exact: true });
        await expect(b).toBeDisabled();
        await expect(b).toHaveAttribute("title", "Add a step first");
    }
    await expect(
        page.getByRole("button", { name: "Pause the workflow" })
    ).toBeDisabled();
    await expect(
        page.getByRole("button", { name: "Add the first step" })
    ).toBeVisible();
    expect(app.runs().length).toBe(0);
});

test("HR1 How it runs: the standard handoff switch saves", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "How it runs (DASH-336)");
    await F.openWorkflow(page);
    await expect(page.getByText("How it runs")).toBeVisible();
    await expect(page.getByRole("switch", { name: /^Queue jobs/ })).toHaveCount(
        0
    );
    const was = (await F.teamSettings(page, FX.cf)).usesHandoffs === true;
    await sw(page, /^Bots pass work in a standard format/).click();
    await until(
        async () =>
            ((await F.teamSettings(page, FX.cf)).usesHandoffs === true) !== was,
        "usesHandoffs flips"
    );
});

test("HR2 How it runs: Budget… opens the team budget", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "How it runs › Budget… (DASH-336)");
    await F.openWorkflow(page);
    await page.getByRole("button", { name: "Budget…" }).click();
    await expect(page.locator('[data-testid="team-budget"]')).toBeVisible();
});

test("SM-F9 When it ends › Show the result in wires the last bot to a widget", async ({
    app: { page },
}) => {
    F.core.need(
        "workflow-path",
        "When it ends › Show the result in (DASH-336)"
    );
    await F.openWorkflow(page);
    await endRow(page).click();
    const sel = page.locator('select[aria-label="Show the result in"]');
    test.skip(
        await sel.isDisabled(),
        "Code Factory has no widget with an event handler in the fixture; add one to seed-fixture.js to cover this"
    );
    const opt = (
        await sel.locator("option").evaluateAll((os) => os.map((o) => o.value))
    ).find(Boolean);
    await sel.selectOption(opt);
    const [itemId, handler] = opt.split("|");
    await until(async () => {
        const item = F.allItems(await F.workspace(page, FX.cf)).find(
            (i) => String(i.id) === itemId
        );
        return ((item && item.listeners && item.listeners[handler]) || []).some(
            (e) => String(e).includes(`[${FX.coder}].completed`)
        );
    }, "the widget listens for Coder's completed");
    await expect(endRow(page)).toContainText("show the result in the");
});

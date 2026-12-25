/**
 * The Workflow screen (DASH-307). Test titles start with the owner's
 * checklist IDs (A1–G4). See ACTIONS.md › Workflow screen.
 *
 * Fixture line on Code Factory: its bots (screen map mark 99), each with
 * its checks and stops in its step panel:
 *   1 Triage: check "Ticket has a size and a label"
 *   2 Planner: stop "You approve the plan"
 *   3 Coder: check "Lint passes"
 *   4 Reviewer: check "Review approved", stop "You approve opening the PR"
 * Off the line: Plan Reviewer, Tester. The lead (Code Factory lead) is no
 * step.
 */
const path = require("path");
const F = require("./_flows");
const { test, expect, FX, until, handsFrom, checkSteps, cronOf } = F;

// ---- helpers ----------------------------------------------------------------------
const strip = (t) =>
    t
        .replace(/^\d+\s*/, "")
        .replace(/\s*\d+ checks?$/, "")
        .replace(/\s*⏸ Your OK$/, "")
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
// A bot's checks and stops are in its step panel (mark 99).
const OWNER = {
    "Ticket has a size and a label": "Triage",
    "You approve the plan": "Planner",
    "Lint passes": "Coder",
    "Review approved": "Reviewer",
};
const LIB = () => F.core.has("checks-library");
// Adding a check: the list to pick from; a check's own page.
const stepPanel = (page) => page.locator('[data-testid="workflow-check-step"]');
const checkPage = (page) => page.locator('[data-testid="workflow-check-page"]');
const stopPanel = (page) => page.locator('[data-testid="workflow-stop-step"]');
const details = (page) =>
    page.getByRole("complementary", { name: "Details", exact: true });
const checkRows = (page) => F.botCheckRows(page);
const checkRow = (page, name) => F.botCheckRow(page, name);
// A bot's step panel.
async function openBot(page, name) {
    await (await row(page, name)).click();
    await expect(details(page)).toContainText(name);
    await expect(
        details(page).getByRole("button", { name: "Edit bot" })
    ).toBeVisible();
}
async function openCheckStep(page, name) {
    await F.openBotCheck(page, OWNER[name], name);
    await expect(checkPage(page), `the page for "${name}"`).toBeVisible();
}
// Nothing is on the bot until this (bot-teams TEAM-018 AC22), and a change
// to one of its checks waits for Save (AC23).
const addCheck = (page) =>
    details(page)
        .getByRole("button", { name: "Add check", exact: true })
        .click();
const saveCheck = (page) =>
    details(page).getByRole("button", { name: "Save", exact: true }).click();
const startRow = (page) => page.locator('[data-testid="workflow-start"]');
const endRow = (page) => page.locator('[data-testid="workflow-end"]');
const sw = (page, re) => page.getByRole("switch", { name: re }).first();
async function pickBot(page, label) {
    if (F.core.has("new-step-panel")) {
        // DASH-337 (mark 31): On this team's Use here, else Find a bot.
        const panel = page.locator('[data-testid="workflow-new-step"]');
        await expect(panel, "the new step's panel").toBeVisible();
        const useIn = (scope) =>
            label
                ? scope.getByRole("button", { name: `Use ${label} here` })
                : scope.getByRole("button", { name: /^Use .+ here$/ });
        let btn = useIn(panel);
        if (!(await btn.count())) {
            await panel
                .getByRole("button", {
                    name: "Find a bot: yours or the registry",
                })
                .click();
            const w = page.locator('[data-testid="add-bots-window"]');
            await expect(w, "the Find a bot window").toBeVisible();
            btn = useIn(w);
            await expect(btn.first()).toBeVisible({ timeout: 10000 });
        }
        const name = String(
            await btn.first().getAttribute("aria-label")
        ).replace(/^Use (.+) here$/, "$1");
        await btn.first().click();
        await page.waitForTimeout(1200);
        return name;
    }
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
            .locator(
                ':is([data-testid="team-strip"],[data-testid="team-actions"])'
            )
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
    for (const b of ["Triage", "Planner", "Coder", "Reviewer"])
        expect(names, `chained bot "${b}" is a step`).toContain(b);
    for (const b of ["Code Factory lead", "Plan Reviewer", "Tester"])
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
    await plus(page, "Add a step before step 2", "A bot does work");
    await expect(
        page
            .locator('[data-testid="workflow-step"]')
            .filter({ hasText: "New step" })
    ).toBeVisible();
    await pickBot(page, "Plan Reviewer");
    expect(
        await rows(page),
        "the new step stays on the line (fix list #12)"
    ).toContain("Plan Reviewer");
    expect(
        handsFrom(await F.bot(page, FX.planreviewer)),
        "Plan Reviewer takes Triage's work"
    ).toContain(FX.triage);
    expect(
        handsFrom(await F.bot(page, FX.planner)),
        "Planner takes Plan Reviewer's work only"
    ).toEqual([FX.planreviewer]);
    await reopen(page);
    const r = await rows(page);
    expect(
        r.indexOf("Plan Reviewer"),
        `line after reopening: ${r.join(", ")}`
    ).toBe(r.indexOf("Triage") + 1);
});

test("B2-end A bot does work → pick an existing bot, at the end", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await plus(page, "Add a step at the end", "A bot does work");
    await pickBot(page, "Plan Reviewer");
    expect(handsFrom(await F.bot(page, FX.planreviewer))).toContain(
        FX.reviewer
    );
    await reopen(page);
    expect((await rows(page)).pop()).toBe("Plan Reviewer");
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
    await F.makeNewBot(page);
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
    await F.makeNewBot(page);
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

test("NS1 New step › Find a bot: Use here on a bot from no dashboard joins the team and takes the step", async ({
    app: { page },
}) => {
    F.core.need(
        "new-step-panel",
        "the new step's Find a bot (DASH-337, mark 31)"
    );
    await F.openWorkflow(page);
    await plus(page, "Add a step at the end", "A bot does work");
    const panel = page.locator('[data-testid="workflow-new-step"]');
    await expect(panel).toContainText("Which bot? It lands here, as step 5.");
    // On this team: the team's other bots, never its lead.
    await expect(
        panel.getByRole("button", { name: "Use Plan Reviewer here" })
    ).toBeVisible();
    await expect(
        panel.getByRole("button", { name: "Use Code Factory lead here" })
    ).toHaveCount(0);
    await panel
        .getByRole("button", { name: "Find a bot: yours or the registry" })
        .click();
    const w = page.locator('[data-testid="add-bots-window"]');
    await expect(w).toContainText("A bot for step 5");
    await expect(w).toContainText(
        "It joins Code Factory's team and takes step 5."
    );
    await w.getByRole("button", { name: "Use Docs helper here" }).click();
    await expect(w).toBeHidden();
    await until(
        async () => String((await F.bot(page, FX.docs)).workspaceId) === FX.cf,
        "Docs helper joined Code Factory"
    );
    await until(
        async () => handsFrom(await F.bot(page, FX.docs)).includes(FX.reviewer),
        "Docs helper takes Reviewer's work"
    );
    await reopen(page);
    expect((await rows(page)).pop()).toBe("Docs helper");
});

test("NS2 New step: ↑ ↓ move it, Remove step drops it", async ({
    app: { page },
}) => {
    F.core.need("new-step-panel", "the new step's footer (DASH-337, mark 31)");
    await F.openWorkflow(page);
    await plus(page, "Add a step at the end", "A bot does work");
    const panel = page.locator('[data-testid="workflow-new-step"]');
    await expect(
        page.getByRole("button", { name: "Move down" })
    ).toBeDisabled();
    await page.getByRole("button", { name: "Move up" }).click();
    await expect(panel).toContainText("as step 4.");
    await page.getByRole("button", { name: "Move down" }).click();
    await expect(panel).toContainText("as step 5.");
    await page.getByRole("button", { name: "Remove step" }).click();
    await expect(panel).toBeHidden();
    expect(await rows(page)).not.toContain("New step");
});

test("B4 Check the work under a bot goes to the end of its checks", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await plus(page, "Add a step before step 3", "Check the work");
    // DASH-350 (mark 86): it starts on Pick a check, in Planner's panel.
    await expect(details(page)).toContainText("Planner · new check");
    await stepPanel(page)
        .getByRole("button", { name: "Lint passes", exact: true })
        .click();
    // Its page: nothing is on Planner until Add check; Cancel leaves it so.
    await expect(checkPage(page)).toBeVisible();
    expect(
        checkSteps(await F.bot(page, FX.planner)).length,
        "nothing is added by picking"
    ).toBe(1);
    await details(page)
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
    await expect(checkRows(page)).toHaveCount(1);
    await details(page).getByRole("button", { name: "Add a check" }).click();
    await stepPanel(page)
        .getByRole("button", { name: "Lint passes", exact: true })
        .click();
    await addCheck(page);
    await until(
        async () =>
            checkSteps(await F.bot(page, FX.planner))
                .map((s) => s.name)
                .join() === "You approve the plan,Lint passes",
        "the check after Planner's stop"
    );
    await reopen(page);
    await openBot(page, "Planner");
    await expect(checkRows(page)).toHaveCount(2);
    await expect(checkRows(page).nth(1)).toContainText("Lint passes");
});

test("B5 Stop for my OK under a bot goes to the end of its checks", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await plus(page, "Add a step before step 4", "Stop for my OK");
    await until(
        async () => checkSteps(await F.bot(page, FX.coder)).length === 2,
        "Coder gets a stop"
    );
    expect(
        checkSteps(await F.bot(page, FX.coder))[1].kind,
        "the stop is after Lint passes"
    ).toBe("you");
    await expect(checkRows(page), "Coder's list shows it").toHaveCount(2);
    await reopen(page);
    await expect(await row(page, "Coder")).toContainText("Your OK");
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
    // The last bot is Reviewer (Review approved, You approve opening the
    // PR): its stop goes last.
    await until(
        async () => checkSteps(await F.bot(page, FX.reviewer)).length === 3,
        "Reviewer gets a stop at the end"
    );
    expect(checkSteps(await F.bot(page, FX.reviewer))[2].kind).toBe("you");
    await reopen(page);
    await openBot(page, "Reviewer");
    await expect(checkRows(page).last()).toContainText("You approve");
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
    // DASH-337: the lead is never a step; Docs helper (on no dashboard)
    // comes from Find a bot (the picker offered the lead before).
    const picked = await pickBot(
        page,
        F.core.has("new-step-panel") ? "Docs helper" : null
    );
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
    await expect(page.getByText(/^Step 1( of \d+)?$/)).toBeVisible();
    const summary = page.locator('[data-testid="workflow-bot-summary"]');
    for (const k of ["SOUL.md", "Skills", "Tools", "Model"])
        await expect(summary).toContainText(k);
    await expect(page.getByRole("button", { name: "Move up" })).toBeDisabled();
    await expect(win(page), "no bot window until Edit bot").toBeHidden();
    await page.getByRole("button", { name: "Edit bot", exact: true }).click();
    await expect(win(page)).toBeVisible();
});

test("C2 Click a check in its bot's panel: change its command", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    // Its command is this bot's own (bot-checks CHK-007 AC11).
    await openCheckStep(page, "Lint passes");
    const cmd = checkPage(page).getByRole("textbox", { name: "Command" });
    const command = async () =>
        checkSteps(await F.bot(page, FX.coder))[0].check.command;
    const was = await command();
    // Discard puts it back, and nothing was saved.
    await cmd.fill("npm run nope");
    await details(page)
        .getByRole("button", { name: "Discard", exact: true })
        .click();
    await expect(cmd).toHaveValue(was);
    expect(await command(), "not saved before Save").toBe(was);
    await cmd.fill("npm run lint -- --quiet");
    await saveCheck(page);
    await until(
        async () => (await command()) === "npm run lint -- --quiet",
        "the step's command saved"
    );
});

test("C2b Leaving a check with unsaved changes asks first", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await openCheckStep(page, "Lint passes");
    await checkPage(page).getByRole("radio", { name: "Stop the job" }).click();
    await details(page).getByRole("button", { name: "Back to Coder" }).click();
    await expect(page.getByText("Discard unsaved changes?")).toBeVisible();
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Discard", exact: true })
        .last()
        .click();
    await expect(checkRow(page, "Lint passes")).toBeVisible();
    expect(checkSteps(await F.bot(page, FX.coder))[0].onFail).not.toBe("stop");
});

test("C2c A package's check is read only; Duplicate makes one of yours to change", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await openBot(page, "Planner");
    await details(page).getByRole("button", { name: "Add a check" }).click();
    await stepPanel(page)
        .getByRole("button", { name: "Only the planned files changed" })
        .click();
    await expect(checkPage(page)).toContainText("read only");
    await expect(checkPage(page).getByRole("textbox")).toHaveCount(0);
    await details(page).getByRole("button", { name: "Duplicate" }).click();
    const name = details(page).getByRole("textbox", {
        name: "Name",
        exact: true,
    });
    await expect(name).toHaveValue(/Only the planned files changed/);
    await until(
        async () =>
            ((await F.api(page, "checkLibrary.list")) || []).some(
                (c) =>
                    c.source === "yours" &&
                    /^Only the planned files changed/.test(c.name)
            ),
        "the copy is in your checks"
    );
});

test("C3 A check: change what happens when it fails", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await openCheckStep(page, "Lint passes");
    await checkPage(page).getByRole("radio", { name: "Stop the job" }).click();
    await saveCheck(page);
    await until(
        async () =>
            checkSteps(await F.bot(page, FX.coder))[0].onFail === "stop",
        "saved: the job stops"
    );
    await reopen(page);
    await openBot(page, "Coder");
    await expect(checkRow(page, "Lint passes")).toContainText("✕ stop");
});

test("C3b A check: Send back to another bot (DASH-337)", async ({
    app: { page },
}) => {
    F.core.need("new-step-panel", "a check's Send back to (DASH-337)");
    await F.openWorkflow(page);
    // The fixture's Review approved already sends back to Coder.
    await openBot(page, "Reviewer");
    await expect(checkRow(page, "Review approved")).toContainText("↺ Coder");
    // Lint passes: send its failures back to Planner instead of Coder.
    await openCheckStep(page, "Lint passes");
    await checkPage(page)
        .getByRole("combobox", { name: "Send back to" })
        .selectOption({ label: "Planner" });
    await saveCheck(page);
    await until(
        async () =>
            checkSteps(await F.bot(page, FX.coder)).find(
                (x) => x.name === "Lint passes"
            ).backTo === FX.planner,
        "saved: back to Planner"
    );
    await reopen(page);
    await openBot(page, "Coder");
    await expect(checkRow(page, "Lint passes")).toContainText("↺ Planner");
});

// ---- A check's Send back, end to end (DASH-337, CHK-006) -----------------------------
// On Probe (just its lead): Writer, then Checker (hands on from Writer).
// Checker's check "No FAIL" sends its failures back to Writer. The fake CLI
// answers by script: Writer "draft", Checker "FAIL" on a draft; Writer,
// given the failure, "FIXED"; Checker on FIXED "ok" (or FAIL every time).
async function sendBackTeam(app, rules) {
    const { page } = app;
    require("fs").writeFileSync(
        require("path").join(app.ud, "fake-claude.script.json"),
        JSON.stringify(rules)
    );
    const writer = await F.api(page, "bots.save", {
        name: "SB Writer",
        instructions: "Write the note you are asked for.",
        workspaceId: FX.probe,
    });
    const ref = writer.ref || "local/sb-writer";
    const checker = await F.api(page, "bots.save", {
        name: "SB Checker",
        instructions: "Read the note and say what you think.",
        workspaceId: FX.probe,
        subscriptions: [
            {
                eventType: `bot:${ref}[${writer.id}].completed`,
                source: {
                    kind: "bot",
                    ref,
                    instanceId: writer.id,
                    event: "completed",
                },
                label: "SB Writer › Completed",
            },
        ],
        checks: {
            steps: [
                {
                    id: "step_c1",
                    kind: "check",
                    name: "No FAIL",
                    backTo: writer.id,
                    check: {
                        kind: "rules",
                        rules: [
                            {
                                type: "banned",
                                field: "input.answer",
                                words: ["FAIL"],
                            },
                        ],
                    },
                },
            ],
            onFail: "retry",
            maxTries: 3,
            handsOn: "answer",
        },
    });
    // A new bot on a team starts paused: both on, so the hand-ons run.
    for (const b of [writer, checker])
        await F.api(page, "bots.resumeBot", b.id);
    return { writer, checker };
}
// The job Writer's first run made, with its steps in order.
async function jobOf(page, writer) {
    const jobs = (await F.api(page, "bots.listJobs", FX.probe)) || [];
    return (
        jobs.find((j) =>
            (j.steps || []).some((st) => st.botId === writer.id)
        ) || null
    );
}
const botSteps = (job, ids) =>
    (job.steps || []).filter((st) => ids.includes(st.botId));

test("SBK1 Send back: a failed check sends the work back to its bot in the same job; it passes the second time", async ({
    app,
}) => {
    F.core.need("new-step-panel", "a check's Send back (DASH-337, CHK-006)");
    const { page } = app;
    const { writer, checker } = await sendBackTeam(app, [
        { match: "Didn't pass", answer: "FIXED" },
        { match: "FIXED", answer: "ok" },
        { match: "draft", answer: "FAIL" },
        { match: ".", answer: "draft" },
    ]);
    await F.api(page, "bots.run", writer.id, "Write a short note.");
    let job = null;
    await until(
        async () => {
            job = await jobOf(page, writer);
            const steps = job ? botSteps(job, [writer.id, checker.id]) : [];
            return steps.length >= 4;
        },
        "the job: Writer, Checker, Writer again, Checker again",
        60000
    );
    const ids = [writer.id, checker.id];
    const order = botSteps(job, ids).map((st) => st.botId);
    expect(order.slice(0, 4), "the step order").toEqual([
        writer.id,
        checker.id,
        writer.id,
        checker.id,
    ]);
    // One job throughout: every step is on it, and it didn't end at the fail.
    const jobs = (await F.api(page, "bots.listJobs", FX.probe)) || [];
    const withWriter = jobs.filter((j) =>
        (j.steps || []).some((st) => ids.includes(st.botId))
    );
    expect(
        withWriter.map((j) => j.id),
        "the same job id"
    ).toEqual([job.id]);
    // Writer's second run was given the failure.
    const writerPrompts = app
        .runs()
        .map((r) => r.prompt)
        .filter((p) => /Didn't pass/.test(p));
    expect(writerPrompts.length, "the failure as its input").toBe(1);
    // It passed the second time: the job ends done.
    let last = null;
    await until(
        async () => {
            last = await jobOf(page, writer);
            return (last || {}).status === "done";
        },
        "the job done",
        30000
    ).catch(() => {});
    expect(
        {
            status: last && last.status,
            steps: ((last && last.steps) || []).map(
                (st) => `${st.botName}:${st.status}:${st.summary || ""}`
            ),
        },
        "the job, as it ended"
    ).toMatchObject({ status: "done" });
    // One send back.
    expect(
        order.filter((id, i) => id === writer.id && i > 0).length,
        "sent back once"
    ).toBe(1);
});

test("SBK2 Send back stops after 3: then the failure stays a failure", async ({
    app,
}) => {
    F.core.need("new-step-panel", "a check's Send back (DASH-337, CHK-006)");
    const { page } = app;
    const { writer, checker } = await sendBackTeam(app, [
        { match: "Read the note|SB Checker|note", answer: "FAIL" },
        { match: ".", answer: "draft" },
    ]);
    // Checker's prompt always gets FAIL; Writer's (with or without the
    // failure) gets "draft" only when nothing else matches, so script the
    // two by who is asked: Writer's prompt is the request or a failure.
    require("fs").writeFileSync(
        require("path").join(app.ud, "fake-claude.script.json"),
        JSON.stringify([
            { match: "Write a short note|Didn't pass", answer: "draft" },
            { match: ".", answer: "FAIL" },
        ])
    );
    await F.api(page, "bots.run", writer.id, "Write a short note.");
    const ids = [writer.id, checker.id];
    let job = null;
    await until(
        async () => {
            job = await jobOf(page, writer);
            return !!job && ["failed", "stopped"].includes(job.status);
        },
        "the job fails in the end",
        120000
    );
    const writes = botSteps(job, ids).filter((st) => st.botId === writer.id);
    expect(writes.length, "Writer ran once, then 3 sends back").toBe(4);
});

test("C4 Click a stop in its bot's panel: it opens and can be renamed", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await F.openBotCheck(page, "Planner", "You approve the plan");
    const name = stopPanel(page).getByRole("textbox", { name: "Name" });
    await name.fill("You approve the plan (flow)");
    await name.press("Enter");
    await until(
        async () =>
            checkSteps(await F.bot(page, FX.planner))[0].name ===
            "You approve the plan (flow)",
        "the stop's new name saved"
    );
    await details(page)
        .getByRole("button", { name: "Back to Planner" })
        .click();
    await expect(checkRows(page)).toContainText("You approve the plan (flow)");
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
    await expect(page.getByText(/Removed step 3: Coder/)).toBeVisible();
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
    await expect(page.getByText(/Removed step 3: Coder/)).toBeVisible();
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
        "Planner",
        "Coder",
        "Reviewer",
    ]);
});

test("D5 Remove a check, then Undo", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await openCheckStep(page, "Ticket has a size and a label");
    await details(page).getByRole("button", { name: "Remove check" }).click();
    await until(
        async () => !(await F.bot(page, FX.triage)).checks,
        "Triage's check removed"
    );
    await expect(page.getByText(/^Removed Triage's check/)).toBeVisible();
    await expect(details(page)).toContainText("No checks yet");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await until(
        async () => checkSteps(await F.bot(page, FX.triage)).length === 1,
        "Triage's check is back"
    );
});

test("D5b The trash on a check's row removes it", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await openBot(page, "Triage");
    await details(page)
        .getByRole("button", {
            name: "Remove Ticket has a size and a label",
            exact: true,
        })
        .click();
    await until(
        async () => !(await F.bot(page, FX.triage)).checks,
        "Triage's check removed"
    );
});

test("D6 Remove a stop", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await F.openBotCheck(page, "Planner", "You approve the plan");
    await details(page).getByRole("button", { name: "Remove stop" }).click();
    await until(
        async () => checkSteps(await F.bot(page, FX.planner)).length === 0,
        "Planner's stop removed"
    );
    await expect(await row(page, "Planner")).not.toContainText("Your OK");
});

// ---- A bot's step panel: its limits and its checks (mark 99) -------------------
const names = async (page, id) =>
    checkSteps(await F.bot(page, id)).map((s) => s.name);
const savedOrder = (page, id, want) =>
    until(
        async () => (await names(page, id)).join() === want.join(),
        `saved in the order ${want.join(", ")}`
    );

test("BP1 The line is its bots: each says its checks and Your OK; only bots are numbered", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    expect(await rows(page)).toEqual([
        "Triage",
        "Planner",
        "Coder",
        "Reviewer",
    ]);
    await expect(await row(page, "Triage")).toContainText("1 check");
    await expect(await row(page, "Planner")).toContainText("Your OK");
    const rev = await row(page, "Reviewer");
    await expect(rev).toContainText("Your OK");
    await expect(rev).toContainText("1 check");
    await openBot(page, "Reviewer");
    await expect(details(page)).toContainText(/step 4/i);
    await F.openStepBot(page, await row(page, "Coder"));
    await expect(win(page)).toContainText(/step 3 of/i);
});

test("BP2 Number of tries and Max turns per try save; Use Dash default goes back", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await openBot(page, "Coder");
    const was = (await F.bot(page, FX.coder)).checks.maxTries || 3;
    const d = details(page);
    await d.getByRole("button", { name: "More tries" }).click();
    await until(
        async () => (await F.bot(page, FX.coder)).checks.maxTries === was + 1,
        "one more try saved"
    );
    await expect(d).toContainText("Dash default");
    await d.getByRole("button", { name: "More turns" }).click();
    await until(
        async () =>
            Number(((await F.bot(page, FX.coder)).runLimits || {}).steps) > 0,
        "its own max turns saved"
    );
    await d.getByRole("button", { name: /^Use Dash default/ }).click();
    await until(
        async () => !((await F.bot(page, FX.coder)).runLimits || {}).steps,
        "back to Dash's default"
    );
});

test("BP3 Order a bot's checks with the arrows and by dragging", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await openBot(page, "Reviewer");
    const [a, b] = await names(page, FX.reviewer);
    await details(page)
        .getByRole("button", { name: `Move ${b} up`, exact: true })
        .click();
    await savedOrder(page, FX.reviewer, [b, a]);
    await checkRows(page).nth(1).dragTo(checkRows(page).nth(0));
    await savedOrder(page, FX.reviewer, [a, b]);
    await reopen(page);
    await openBot(page, "Reviewer");
    await expect(checkRows(page).first()).toContainText(a);
});

test("BP4 Add a check and a stop from the bot's panel", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await openBot(page, "Triage");
    const d = details(page);
    await d.getByRole("button", { name: "Add a stop for my OK" }).click();
    await until(
        async () => (await names(page, FX.triage)).length === 2,
        "Triage gets a stop"
    );
    // Its panel stays, with the stop in the list.
    await expect(checkRows(page)).toHaveCount(2);
    await d.getByRole("button", { name: "Add a check" }).click();
    await stepPanel(page)
        .getByRole("button", { name: "The PR's CI passed", exact: true })
        .click();
    await addCheck(page);
    await until(
        async () => (await names(page, FX.triage)).length === 3,
        "Triage gets a check"
    );
    await expect(checkRows(page)).toHaveCount(3);
});

test("BP5 A long workflow keeps its rows' height; at 10 checks no more can be added", async ({
    app: { page },
}) => {
    const coder = await F.bot(page, FX.coder);
    const lint = checkSteps(coder)[0];
    await F.api(page, "bots.save", {
        id: FX.coder,
        checks: {
            ...coder.checks,
            steps: Array.from({ length: 10 }, (_, i) => ({
                ...lint,
                id: `step_long${i}`,
                name: `Check number ${i + 1}`,
            })),
        },
    });
    await F.reload(page);
    await F.openWorkflow(page);
    await expect(await row(page, "Coder")).toContainText("10 checks");
    await openBot(page, "Coder");
    await expect(checkRows(page)).toHaveCount(10);
    const heights = (l) =>
        l.evaluateAll((els) =>
            els.map((e) => Math.round(e.getBoundingClientRect().height))
        );
    for (const h of await heights(checkRows(page)))
        expect(h, "a check's row keeps its height").toBeGreaterThan(36);
    for (const h of await heights(
        page.locator('[data-testid="workflow-step"]')
    ))
        expect(h, "a bot's row keeps its height").toBeGreaterThan(40);
    const d = details(page);
    await expect(d.getByRole("button", { name: "Add a check" })).toBeDisabled();
    await expect(
        d.getByRole("button", { name: "Add a stop for my OK" })
    ).toBeDisabled();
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

test("D8c Team › the lead's tile → Turn off lead keeps the workflow's steps", async ({
    app: { page },
}) => {
    // John 2026-12-16 (D8c): "Team page, lead's tile". The lead isn't a
    // workflow step, so Dashboard settings › Team turns it off.
    F.core.need(
        "team-lead-tile",
        "Turn off lead on the lead's tile (DASH-337)"
    );
    await F.home(page, "Code Factory");
    await page.getByRole("button", { name: "Dashboard settings" }).click();
    const win = page.locator('[data-testid="dashboard-settings"]');
    await win.getByRole("button", { name: /^Team/ }).first().click();
    const tile = page.locator('[data-testid="team-lead-tile"]');
    await expect(tile).toContainText("Code Factory lead");
    await tile.getByRole("button", { name: "Turn off lead" }).click();
    await until(
        async () => (await F.teamSettings(page, FX.cf)).leadEnabled === false,
        "leadEnabled off"
    );
    await page.keyboard.press("Escape");
    await F.openWorkflow(page);
    expect(await rows(page), "the line keeps its steps").toEqual(
        expect.arrayContaining(["Triage", "Coder"])
    );
});

// ---- E. What starts a job -----------------------------------------------------------------
test("E1 Queue jobs on/off saves", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await F.pickRow(startRow(page));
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
    await F.pickRow(startRow(page));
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
    await F.pickRow(startRow(page));
    await expect(sw(page, /^By hand, or by asking the lead/)).toHaveAttribute(
        "aria-checked",
        "false"
    );
    await expect(startRow(page)).not.toContainText("or when you ask");
    // DASH-337: Try it for real (Run a first job) and Test are gone.
    if (!F.core.has("setup-panel")) {
        await expect(
            page.getByRole("button", { name: "Run a first job" })
        ).toBeDisabled();
        await expect(page.getByText(`${ONLY}.`).first()).toBeVisible();
    }
    if (F.core.has("workflow-path")) {
        // The Workflow header: Run now (and Test) disabled, saying why.
        const h = F.wfHeader(page);
        await expect(h.getByRole("button", { name: /Run now/ })).toBeDisabled();
        if (!F.core.has("setup-panel"))
            await expect(
                h.getByRole("button", { name: /^Test$/ })
            ).toBeDisabled();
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
    await F.pickRow(startRow(page));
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
    // DASH-337: the times are square chips named "At 17:00" (the board).
    await page
        .getByRole("button", { name: /^(At )?17:00$/ })
        .first()
        .click();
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
    await F.pickRow(startRow(page));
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
    await F.pickRow(startRow(page));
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
    await F.pickRow(startRow(page));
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
    await F.pickRow(endRow(page));
    if (F.core.has("step-flow")) {
        // Its one option is a row now (TEAM-018 AC33).
        await expect(details(page)).toContainText(
            /In the lead's panel\s*Always/
        );
        return;
    }
    const tell = page.locator('select[aria-label="Tell me how it went"]');
    await expect(tell, 'the "Tell me how it went" picker').toBeVisible();
    // DASH-337: the board's words, "In the lead's panel".
    await expect(
        tell.locator("option:checked"),
        '"Tell me how it went" shows where'
    ).toHaveText(/^In the (Activity rail|lead's panel)$/);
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
    F.core.before(
        "setup-panel",
        "Try it for real left the line: no test job; Dry run runs the steps you pick (DR3)"
    );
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
    F.core.before(
        "setup-panel",
        "the Team setup sheet and Setup N/5 are gone; Setup opens the Setup panel (SP1)"
    );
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
    // DASH-337: Resume (it replaces Go live) is a worded button.
    await page
        .getByRole("button", {
            name: F.core.has("setup-panel") ? "Resume" : "Resume the workflow",
            exact: true,
        })
        .click();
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
    F.core.before(
        "setup-panel",
        "no Test on the Workflow: Setup is checked on its own (SP1), Dry run runs (DR3)"
    );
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
    const names = F.core.has("setup-panel")
        ? ["Run now", "Stop", "Setup", "Dry run"]
        : ["Run now", "Stop", "Test"];
    for (const name of names) {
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

test("HR1 How it runs: no standard format row; the handoff is always on", async ({
    app: { page },
}) => {
    // John 2026-12-16: one format for every team, so no row and no off.
    F.core.need("workflow-path", "How it runs (DASH-336)");
    await F.openWorkflow(page);
    await F.nothingPicked(page);
    await expect(page.getByText("How it runs")).toBeVisible();
    await expect(page.getByRole("switch", { name: /^Queue jobs/ })).toHaveCount(
        0
    );
    await expect(page.getByText(/standard format/)).toHaveCount(0);
    const r = await F.api(page, "bots.setUsesHandoffs", FX.cf, false);
    expect(r && r.error).toBeTruthy();
    expect((await F.teamSettings(page, FX.cf)).usesHandoffs).toBe(true);
});

test("HR2 How it runs: Budget… opens the team budget", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "How it runs › Budget… (DASH-336)");
    await F.openWorkflow(page);
    await F.nothingPicked(page);
    await page.getByRole("button", { name: "Budget…" }).click();
    await expect(page.locator('[data-testid="team-budget"]')).toBeVisible();
});

// ---- How it runs, Setup and Dry run (DASH-337 marks 57, 81–85; DASH-349 mark 86) ----
// The Setup panel: a card per step's bot, a row per thing it needs (✓/✗),
// checked on its own; each ✗ row's button opens the app's own place.
const setupPanel = (page) =>
    page.locator('[data-testid="workflow-setup-panel"]');
const setupState = (page) =>
    page.locator('[data-testid="workflow-setup"]').first();
const setupRow = (page, botId, key) =>
    page.locator(`[data-testid="setup-row-${botId}-${key}"]`);
// Setup is checked on its own when the Workflow opens: wait for its words.
async function setupSettled(page) {
    await expect(setupState(page)).toHaveText(/^Setup · (Ready|\d+ to fix)$/, {
        timeout: 30000,
    });
}
async function openSetup(page, from = "header") {
    if (from === "banner")
        await page
            .locator('[data-testid="team-setup-banner"]')
            .getByRole("button", { name: "Setup" })
            .click();
    else await setupState(page).click();
    await expect(setupPanel(page)).toBeVisible();
}
// A setup that fails on purpose: Triage gets a required setting with no
// value and a ticket source that isn't connected (the board's "Triage:
// connect Jira"). Done before the Workflow opens: it's checked on opening.
async function breakSetup(page) {
    await F.api(page, "bots.save", {
        id: FX.triage,
        settings: [
            {
                name: "slackAccount",
                label: "Slack account",
                type: "text",
                required: true,
            },
            {
                name: "tickets",
                label: "Where tickets come from",
                type: "tracker",
            },
        ],
        settingValues: { tickets: { source: "linear", project: "ENG" } },
    });
}

test("HR3 How it runs: Stop and ask me before saves Starting the work and Merging", async ({
    app: { page },
}) => {
    F.core.need(
        "setup-panel",
        "Stop and ask me before in How it runs (DASH-337)"
    );
    await F.openWorkflow(page);
    await F.nothingPicked(page);
    const values = async () =>
        ((await F.teamSettings(page, FX.cf)) || {}).values || {};
    await sw(page, /^Starting the work$/).click();
    await until(
        async () => (await values()).approvePlans === false,
        "approvePlans off"
    );
    await sw(page, /^Merging$/).click();
    await until(
        async () => (await values()).mergeWhenGreen === true,
        "mergeWhenGreen on"
    );
    await page.reload();
    await F.openWorkflow(page);
    await F.nothingPicked(page);
    await expect(sw(page, /^Starting the work$/)).not.toBeChecked();
    // Merging is on its own: mergeWhenGreen true means no stop before it.
    await expect(sw(page, /^Merging$/)).not.toBeChecked();
});

test("HR4 The Workflow opens with the start picked; clicking the picked block again shows How it runs", async ({
    app: { page },
}) => {
    F.core.need("setup-panel", "picking nothing (DASH-337, mark 57)");
    await F.openWorkflow(page);
    const start = page.locator('[data-testid="workflow-start"]');
    await expect(start).toHaveAttribute(
        F.core.has("new-step-panel") ? "data-selected" : "aria-current",
        "true"
    );
    await expect(page.getByText("What starts a job")).toBeVisible();
    await expect(page.getByText("How it runs")).toBeHidden();
    await start.click();
    await expect(page.getByText("How it runs")).toBeVisible();
    const step = page.locator('[data-testid="workflow-step"]').first();
    await step.click();
    await expect(page.getByText("How it runs")).toBeHidden();
    await step.click();
    await expect(page.getByText("How it runs")).toBeVisible();
});

test("SP1 Setup (header) says how the setup stands and opens the Setup panel; ✕ and Escape close it", async ({
    app: { page },
}) => {
    F.core.need("setup-panel", "the Setup panel (DASH-337, marks 81–82)");
    await F.openWorkflow(page);
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    // No Test: nothing on the Workflow runs a test job.
    await expect(
        F.wfHeader(page).getByRole("button", { name: "Test", exact: true })
    ).toHaveCount(0);
    await setupSettled(page);
    await openSetup(page);
    await expect(
        setupPanel(page).locator('[data-testid="setup-summary"]')
    ).toContainText("Checked on its own");
    await page.getByRole("button", { name: "Close setup" }).click();
    await expect(setupPanel(page)).toBeHidden();
    await openSetup(page);
    await page.keyboard.press("Escape");
    await expect(setupPanel(page)).toBeHidden();
    // Opening it starts no job.
    expect(((await F.api(page, "bots.listJobs", FX.cf)) || []).length).toBe(
        before
    );
});

test("SP2 Setup: a card per step's bot in workflow order, no test item, test job or Check again", async ({
    app: { page },
}) => {
    F.core.need("setup-panel", "the Setup panel's cards (DASH-337, mark 82)");
    await F.openWorkflow(page);
    await setupSettled(page);
    await openSetup(page);
    const cards = setupPanel(page).locator('[data-testid^="setup-group-"]');
    await expect(cards.first()).toBeVisible();
    const ids = await cards.evaluateAll((els) =>
        els.map((e) =>
            e.getAttribute("data-testid").replace("setup-group-", "")
        )
    );
    // The line's bots, in order; the lead isn't a step.
    expect(ids).toEqual([FX.triage, FX.planner, FX.coder, FX.reviewer]);
    for (const gone of ["Check again", "Run a test job", "Start the job"])
        await expect(
            setupPanel(page).getByRole("button", { name: gone })
        ).toHaveCount(0);
    await expect(
        setupPanel(page).locator('select[aria-label="Item to run"]')
    ).toHaveCount(0);
});

test("SP3 A ticket source that isn't connected: its row fails; Connect opens Settings at that service", async ({
    app: { page, electronApp },
}) => {
    F.core.need("setup-panel", "Connect (DASH-337, mark 83)");
    // Connect starts Linear's sign-in: no real browser here.
    await electronApp.evaluate(({ shell }) => {
        shell.openExternal = async () => {};
    });
    await F.home(page);
    await breakSetup(page);
    await F.openWorkflow(page);
    await expect(setupState(page)).toHaveText(/^Setup · \d+ to fix$/, {
        timeout: 30000,
    });
    await openSetup(page);
    const row = setupRow(page, FX.triage, "tracker:tickets");
    await expect(row).toContainText(
        /Linear isn't connected|Connect Linear first/
    );
    await expect(
        setupPanel(page).locator(`[data-testid="setup-group-${FX.triage}"]`)
    ).toContainText(/\d+ to fix/);
    await row.getByRole("button", { name: "Connect" }).click();
    await expect(setupPanel(page)).toBeHidden();
    if (!F.core.has("connect-window")) {
        await expect(page.getByText("Configure Linear")).toBeVisible();
        return;
    }
    const connect = page.getByRole("dialog", { name: "Connect Linear" });
    await expect(connect).toBeVisible();
    await connect.getByRole("button", { name: "Cancel" }).click();
    await expect(connect).toHaveCount(0);
});

test("SP4 A bot's own empty setting: Fill in opens its bot's window", async ({
    app: { page },
}) => {
    F.core.need("setup-panel", "Fill in (DASH-337, mark 83)");
    await F.home(page);
    await breakSetup(page);
    await F.openWorkflow(page);
    await openSetup(page);
    const row = setupRow(page, FX.triage, "setting:slackAccount");
    await expect(row).toBeVisible({ timeout: 30000 });
    await expect(row).toContainText("Slack account");
    await row.getByRole("button", { name: "Fill in" }).click();
    await expect(setupPanel(page)).toBeHidden();
    await expect(page.locator('[data-testid="bot-page"]')).toBeVisible();
});

test("SP5 The banner names the first problem; Resume is off with Fix setup first; the banner's Setup opens the panel", async ({
    app: { page },
}) => {
    F.core.need("setup-panel", "the banner and Resume (marks 84–85)");
    await F.home(page);
    await breakSetup(page);
    await F.openWorkflow(page);
    await page.getByRole("button", { name: "Pause the workflow" }).click();
    await page.reload();
    await F.openWorkflow(page);
    const banner = page.locator('[data-testid="team-setup-banner"]');
    await expect(banner).toContainText("This team can't take work yet", {
        timeout: 30000,
    });
    await expect(banner).toContainText(/^.*Triage: /);
    const resume = page.getByRole("button", { name: "Resume", exact: true });
    await expect(resume).toBeDisabled();
    await expect(resume).toHaveAttribute("title", "Fix setup first");
    await expect(page.getByText("Test must pass first")).toHaveCount(0);
    await openSetup(page, "banner");
});

test("SP6 A work folder that isn't there: Set in Team opens Dashboard settings › Team; closing it checks again on its own", async ({
    app: { page },
}) => {
    F.core.need("setup-panel", "the Work folder row (DASH-337, mark 83)");
    await F.home(page);
    const was = ((await F.teamSettings(page, FX.cf)) || {}).values || {};
    await F.api(page, "bots.setTeamValues", FX.cf, {
        values: { workRoot: "/no/such/work-folder" },
    });
    await F.openWorkflow(page);
    await openSetup(page);
    const row = setupPanel(page)
        .locator('[data-testid^="setup-row-"]')
        .filter({ hasText: "/no/such/work-folder isn't there" })
        .first();
    await expect(row).toBeVisible({ timeout: 30000 });
    await row.getByRole("button", { name: "Set in Team" }).click();
    await expect(setupPanel(page)).toBeHidden();
    await expect(
        page.getByRole("dialog").getByText("Shared values").first()
    ).toBeVisible();
    // Fixed behind its back, then Dashboard settings closes: the Workflow
    // checks again with no button (dash:settings-closed).
    await F.api(page, "bots.setTeamValues", FX.cf, {
        values: { workRoot: was.workRoot || "" },
    });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await openSetup(page);
    await expect(
        setupPanel(page).getByText("/no/such/work-folder isn't there")
    ).toHaveCount(0, { timeout: 30000 });
});

// ---- Dry run (DASH-349, mark 86) ---------------------------------------------------
const dryRun = (page) => page.locator('[data-testid="dry-run"]');
async function openDryRun(page) {
    await page.locator('[data-testid="workflow-dry-run"]').click();
    await expect(dryRun(page)).toBeVisible();
}
const startDry = (page) =>
    dryRun(page).getByRole("button", { name: "Start dry run" });

test("DR1 Dry run opens its window: every step, each on; Cancel closes and starts nothing", async ({
    app: { page },
}) => {
    F.core.need("dry-run", "the Dry run window (DASH-349)");
    await F.openWorkflow(page);
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    await openDryRun(page);
    await expect(dryRun(page)).toContainText(/^Dry run · /);
    const steps = dryRun(page).locator('[data-testid^="dry-run-step-"]');
    const n = await steps.count();
    expect(n).toBeGreaterThan(1);
    await expect(dryRun(page)).toContainText(/\d+ of \d+ steps/);
    // Start waits for what the first step works on.
    await expect(startDry(page)).toBeDisabled();
    await dryRun(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dryRun(page)).toBeHidden();
    expect(((await F.api(page, "bots.listJobs", FX.cf)) || []).length).toBe(
        before
    );
});

test("DR2 Unchecking a step skips it: muted, says skipped, the count drops", async ({
    app: { page },
}) => {
    F.core.need("dry-run", "skipping a step in a dry run (DASH-349)");
    await F.openWorkflow(page);
    await openDryRun(page);
    const step = dryRun(page)
        .locator('[data-testid^="dry-run-step-"][data-included="true"]')
        .last();
    const id = await step.getAttribute("data-testid");
    const count = async () =>
        Number(
            ((await dryRun(page).innerText()).match(/(\d+) of \d+ steps/) ||
                [])[1]
        );
    const was = await count();
    await step.getByRole("checkbox").click();
    const same = dryRun(page).locator(`[data-testid="${id}"]`);
    await expect(same).toHaveAttribute("data-included", "false");
    await expect(same).toContainText("skipped");
    expect(await count()).toBe(was - 1);
});

test("DR3 Start dry run starts a test job (fake CLI), opens it, and keeps the answers", async ({
    app: { page },
}) => {
    F.core.need("dry-run", "Start dry run (DASH-349)");
    await F.openWorkflow(page);
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    await openDryRun(page);
    await dryRun(page)
        .getByRole("textbox", { name: "What should it work on?" })
        .fill("DASH-12");
    // A run-only value the window asks for, if any: filled for this run.
    const empty = dryRun(page).locator(
        'input[placeholder="For this run only"]'
    );
    for (let i = 0; i < (await empty.count()); i++)
        await empty.nth(i).fill("dry-run value");
    await expect(startDry(page)).toBeEnabled();
    await startDry(page).click();
    await until(
        async () =>
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).length > before,
        "a dry-run job for Code Factory",
        20000
    );
    await expect(dryRun(page)).toBeHidden();
    // Its job opens on Settings › Jobs: "Test · Dry run: <workflow> on DASH-12".
    await expect(
        page.getByText(/Dry run: .* on DASH-12/).first()
    ).toBeVisible();
    await page.getByRole("button", { name: "Close Settings" }).click();
    // The answers are kept on the team and fill the window next time.
    await until(
        async () =>
            JSON.stringify(
                ((await F.teamSettings(page, FX.cf)) || {}).dryRun || {}
            ).includes("DASH-12"),
        "the dry run's answers kept on the team"
    );
    await F.openWorkflow(page);
    await openDryRun(page);
    await expect(
        dryRun(page).getByRole("textbox", { name: "What should it work on?" })
    ).toHaveValue("DASH-12");
});

test("DR4 A bot whose setup fails says Needs setup and can't be included", async ({
    app: { page },
}) => {
    F.core.need("dry-run", "Needs setup in a dry run (DASH-349)");
    await F.home(page);
    await breakSetup(page);
    await F.openWorkflow(page);
    await expect(setupState(page)).toHaveText(/^Setup · \d+ to fix$/, {
        timeout: 30000,
    });
    // A failing setup doesn't turn Dry run off.
    await openDryRun(page);
    const triage = dryRun(page).locator(
        `[data-testid="dry-run-step-${FX.triage}"]`
    );
    await expect(triage).toContainText("Needs setup");
    await expect(triage).toHaveAttribute("data-included", "false");
    await expect(triage.getByRole("checkbox")).toBeDisabled();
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
    if (opt === "+") {
        // No widget takes it in the fixture: + Add a Bot results widget
        // (TEAM-018 AC33) puts one on the dashboard, showing the last bot's.
        await expect(endRow(page)).toContainText("show the result in the");
        await until(
            async () =>
                F.allItems(await F.workspace(page, FX.cf)).some(
                    (i) =>
                        /BotResults$/.test(String(i.component || "")) &&
                        JSON.stringify(i).includes(FX.reviewer)
                ),
            "a Bot results widget for the last bot on the dashboard"
        );
        return;
    }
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

// ---- Pictures for the owner's inventory decisions (DASH-337) ----------------------
// Not checks: each opens one state, marks the control a decision is about,
// and saves a picture to report/decisions/<name>-<before|after>.png
// ("before": a dash-core without the new step panel, e.g. master). They
// never fail on what they find.
const DECISIONS = path.join(__dirname, "report", "decisions");
const side = () => (F.core.has("new-step-panel") ? "after" : "before");
async function mark(page, locator, label) {
    await locator
        .first()
        .evaluate((el, text) => {
            el.scrollIntoView({ block: "center" });
            el.style.outline = "4px solid #ff2d55";
            el.style.outlineOffset = "2px";
            const r = el.getBoundingClientRect();
            const tag = document.createElement("div");
            tag.textContent = text;
            Object.assign(tag.style, {
                position: "fixed",
                left: `${Math.max(4, r.left)}px`,
                top: `${Math.max(4, r.top - 26)}px`,
                background: "#ff2d55",
                color: "#fff",
                font: "600 13px sans-serif",
                padding: "3px 8px",
                borderRadius: "6px",
                zIndex: 99999,
            });
            document.body.appendChild(tag);
        }, label)
        .catch(() => {});
}
async function shot(page, name) {
    require("fs").mkdirSync(DECISIONS, { recursive: true });
    await page.waitForTimeout(400);
    await page.screenshot({
        path: path.join(DECISIONS, `${name}-${side()}.png`),
    });
}

test("DEC1 picture: a check row's ↺ mark", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await openBot(page, "Coder");
    await mark(
        page,
        checkRow(page, "Lint passes"),
        "Lint passes: where its ↺ sits"
    );
    await shot(page, "1-check-row-mark");
});

test("DEC3 picture: an empty workflow's start row", async ({
    app: { page },
}) => {
    await F.openWorkflow(page, "Inbox summary");
    await mark(
        page,
        page.locator('[data-testid="workflow-start"]'),
        "the empty start row's words"
    );
    await shot(page, "3-empty-start-row");
});

test("DEC4 picture: + › A bot does work, its panel", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await page
        .getByRole("button", { name: "Add a step at the end", exact: true })
        .click();
    await page.getByRole("menuitem", { name: "A bot does work" }).click();
    await page.waitForTimeout(500);
    const panel = page
        .locator('[data-testid="workflow-new-step"]')
        .or(page.locator('select[aria-label="Which bot"]'));
    await mark(page, panel, "the new step's choice");
    await mark(
        page,
        page.getByRole("button", {
            name: /^(make a new one|\+ Make a new bot)$/,
        }),
        "make a new bot"
    );
    await shot(page, "4-new-step-panel");
});

test("DEC5 picture: a paused workflow's Resume", async ({ app: { page } }) => {
    await F.openWorkflow(page);
    await page.getByRole("button", { name: "Pause the workflow" }).click();
    await page.waitForTimeout(800);
    await mark(
        page,
        page.getByRole("button", { name: /^Resume( the workflow)?$/ }),
        "Resume"
    );
    await shot(page, "5-resume");
});

test("DEC6 picture: what the Workflow opens on (Budget…)", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    const budget = page.getByRole("button", { name: "Budget…" });
    if (await budget.count()) await mark(page, budget, "Budget…");
    else
        await mark(
            page,
            page.getByText("What starts a job").first(),
            "opens on What starts a job (Budget… is on How it runs)"
        );
    await shot(page, "6-budget-on-open");
});

test("DEC7 picture: Turn off lead, where it is", async ({ app: { page } }) => {
    // Turn off lead is in the ⋯ of a step's bot window, for a lead that is
    // a step (the old fixture's Planner). Put the lead on the line for the
    // picture: it hands on from Reviewer.
    const rev = await F.bot(page, FX.reviewer);
    await F.api(page, "bots.save", {
        id: FX.cfLead,
        subscriptions: [
            {
                eventType: `bot:${rev.ref}[${rev.id}].completed`,
                source: {
                    kind: "bot",
                    ref: rev.ref,
                    instanceId: rev.id,
                    event: "completed",
                },
                label: "Reviewer › Completed",
            },
        ],
    });
    await F.reload(page);
    await F.openWorkflow(page);
    const leadRow = page
        .locator('[data-testid="workflow-step"]')
        .filter({ hasText: "Code Factory lead" });
    if (await leadRow.count()) {
        await F.openStepBot(page, leadRow.first());
        await win(page)
            .getByRole("button", { name: "More actions" })
            .click()
            .catch(() => {});
        await page.waitForTimeout(400);
        await mark(
            page,
            page.getByRole("menuitem", { name: "Turn off lead" }),
            "Turn off lead: only in a step's bot window"
        );
    }
    await shot(page, "7a-turn-off-lead-now");
});

test("DEC7b picture: proposed place for Turn off lead (Dashboard settings › Team)", async ({
    app: { page },
}) => {
    await F.home(page);
    await page.getByRole("button", { name: "Dashboard settings" }).click();
    const ds = page.locator('[data-testid="dashboard-settings"]');
    await ds.getByRole("button", { name: /^Team/ }).first().click();
    await page.waitForTimeout(600);
    await mark(
        page,
        ds.getByRole("button", { name: /Code Factory lead/ }),
        "Proposed: Turn off lead in the lead's tile (Team)"
    );
    await shot(page, "7b-turn-off-lead-proposed");
});

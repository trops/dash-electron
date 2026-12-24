/**
 * The workflow checks library (dash-core DASH-350, screen map marks 81–89):
 * Settings › What you build › Workflow checks, Create › Check and its ways,
 * and a Workflow check step's Pick a check and + New check. See ACTIONS.md ›
 * Workflow checks. "It worked" = what Dash saved, read back through
 * window.mainApi (checkLibrary.list, bots.get).
 *
 * No model is reached: Describe it's Dash Lead runs on the fake CLI, which
 * answers its prompt with a canned check (e2e/helpers/fake-claude-cli.js).
 */
const F = require("./_flows");
const { test, expect, FX, until, createWindow } = F;

const NEED = "the workflow checks library";
// until(), then the value it waited for.
async function got(fn, what, timeout) {
    await until(fn, what, timeout);
    return fn();
}
const win = (page) => createWindow(page);
const lib = (page) => F.api(page, "checkLibrary.list");
const byName = async (page, name) =>
    ((await lib(page)) || []).find((c) => c.name === name) || null;
const pageEl = (page) => page.locator('[data-testid="checks-page"]');
const detail = (page) => page.locator('[data-testid="check-detail"]');
const footerSave = (page) =>
    page
        .locator('[data-testid="settings-footer-actions"]')
        .getByRole("button", { name: /^Save$/ });

async function openChecks(page) {
    await F.home(page);
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await page
        .locator('nav[aria-label="Settings sections"]')
        .getByRole("button", { name: /^Workflow checks/ })
        .first()
        .click();
    await expect(pageEl(page)).toBeVisible();
}
async function newFromSettings(page) {
    await openChecks(page);
    await pageEl(page)
        .getByRole("button", { name: "New check" })
        .first()
        .click();
    await expect(win(page)).toBeVisible();
    await expect(
        win(page).getByText("How do you want to make the check?")
    ).toBeVisible();
}
const way = (page, name) =>
    win(page)
        .getByRole("button", { name: new RegExp(`^${name}`) })
        .first()
        .click();
const saveCheck = (page) =>
    win(page).getByRole("button", { name: "Save check" }).click();
async function done(page, name) {
    await expect(win(page).getByText(`${name} is saved`)).toBeVisible({
        timeout: 15000,
    });
    await win(page).getByRole("button", { name: "Done" }).click();
    await expect(win(page)).toHaveCount(0);
}
const details = (page) =>
    page.getByRole("complementary", { name: "Details", exact: true });
const addCheck = (page) =>
    details(page)
        .getByRole("button", { name: "Add check", exact: true })
        .click();
const saveStep = (page) =>
    details(page).getByRole("button", { name: "Save", exact: true }).click();
// The Workflow: + before step 3 › Check the work (after Planner).
async function newCheckStep(page) {
    await F.openWorkflow(page);
    await page
        .getByRole("button", { name: "Add a step before step 3", exact: true })
        .click();
    await page
        .getByRole("menuitem", { name: "Check the work", exact: true })
        .click();
    await expect(
        page.locator('[data-testid="workflow-check-step"]')
    ).toBeVisible();
}
const plannerSteps = async (page) =>
    F.checkSteps(await F.bot(page, FX.planner));

test.beforeEach(() => F.core.need("checks-library", NEED));

// ---- Settings › Workflow checks ------------------------------------------------
test("CK1 The page lists Your checks, From packages and Built in; the bots' own checks are under Your checks, with where they're used", async ({
    app: { page },
}) => {
    await openChecks(page);
    await expect(
        pageEl(page).locator('[data-testid="check-group"]')
    ).toHaveText(["Your checks", "From packages", "Built in"]);
    // First load: Coder's "Lint passes" is one of yours, in 1 step.
    const lint = await byName(page, "Lint passes");
    expect(lint && lint.source).toBe("yours");
    expect(lint.used.map((u) => u.botId)).toEqual([FX.coder]);
    await pageEl(page).getByText("Lint passes", { exact: true }).click();
    await expect(
        detail(page).locator('[data-testid="check-used-row"]')
    ).toContainText("Code Factory");
    // A built-in can't be changed: Edit and the trash are there, off.
    await pageEl(page).getByText("The PR's CI passed", { exact: true }).click();
    await expect(
        detail(page).getByRole("button", { name: /^Edit/ })
    ).toBeDisabled();
    await expect(
        detail(page).getByRole("button", { name: "Delete check" })
    ).toBeDisabled();
});

test("CK2 + New check › Run a command › Save check: a check that exists without any workflow", async ({
    app: { page },
}) => {
    await newFromSettings(page);
    await way(page, "Run a command");
    await win(page).getByRole("textbox", { name: "Name" }).fill("Build passes");
    await win(page).getByLabel("Command").first().fill("npm run build");
    await saveCheck(page);
    await done(page, "Build passes");
    const c = await got(
        () => byName(page, "Build passes"),
        "the check in the library"
    );
    expect(c.kind).toBe("command");
    expect(c.check.command).toBe("npm run build");
    expect(c.used).toEqual([]);
    await expect(
        pageEl(page).getByText("Build passes", { exact: true })
    ).toBeVisible();
});

test("CK3 Write it yourself (Rules) › Save check", async ({
    app: { page },
}) => {
    await newFromSettings(page);
    await way(page, "Write it yourself");
    await win(page)
        .getByRole("textbox", { name: "Name" })
        .fill("Has an answer");
    await win(page)
        .getByRole("textbox", { name: "What it checks" })
        .fill("The bot answered.");
    await saveCheck(page);
    await done(page, "Has an answer");
    const c = await got(() => byName(page, "Has an answer"), "the check");
    expect(c.kind).toBe("rules");
    expect(c.what).toBe("The bot answered.");
});

test("CK4 A bot's verdict › Save check: a bot judges it", async ({
    app: { page },
}) => {
    await newFromSettings(page);
    await way(page, "A bot's verdict");
    await win(page)
        .getByRole("textbox", { name: "Name" })
        .fill("Plan is sound");
    await win(page)
        .getByRole("combobox", { name: "Which bot judges" })
        .selectOption({ label: "Plan Reviewer" });
    await win(page)
        .getByRole("textbox", { name: "What it judges" })
        .fill("Is the plan sound? Fail it if a file has no test.");
    await saveCheck(page);
    await done(page, "Plan is sound");
    const c = await got(() => byName(page, "Plan is sound"), "the check");
    expect(c.kind).toBe("bot");
    expect(c.check.botId).toBe(FX.planreviewer);
});

test("CK5 Copy one you have: the copy is its own check", async ({
    app: { page },
}) => {
    await newFromSettings(page);
    await way(page, "Copy one you have");
    await win(page).getByRole("button", { name: "Copy Lint passes" }).click();
    await done(page, "Lint passes (copy)");
    const copy = await got(
        () => byName(page, "Lint passes (copy)"),
        "the copy"
    );
    const orig = await byName(page, "Lint passes");
    expect(copy.id).not.toBe(orig.id);
    expect(copy.used).toEqual([]);
});

test("CK6 Describe it: the Dash Lead writes it once (fake CLI), Here's what it will run, Save check", async ({
    app,
}) => {
    const { page } = app;
    await newFromSettings(page);
    await way(page, "Describe it");
    await expect(
        win(page).getByText("What should the check make sure of?")
    ).toBeVisible();
    await win(page)
        .getByRole("button", {
            name: "The plan lists the files it will change, each with a test",
        })
        .click();
    const card = win(page).locator('[data-testid="check-will-run"]');
    await expect(card).toBeVisible({ timeout: 60000 });
    await expect(card).toContainText("Files that need no test");
    expect(
        app.runs().some((r) => /Write ONE Dash workflow check/.test(r.prompt))
    ).toBe(true);
    await saveCheck(page);
    await done(page, "Plan lists files and their tests");
    const c = await got(
        () => byName(page, "Plan lists files and their tests"),
        "the check"
    );
    expect(c.kind).toBe("script");
});

test("CK7 Edit ▾ › Edit it yourself, then Save: the change is kept", async ({
    app: { page },
}) => {
    await openChecks(page);
    await pageEl(page).getByText("Lint passes", { exact: true }).click();
    await detail(page).getByRole("button", { name: "Edit ▾" }).click();
    await page.getByText("Edit it yourself", { exact: true }).click();
    await detail(page)
        .getByRole("textbox", { name: "Command" })
        .fill("npm run lint -- --max-warnings 0");
    await footerSave(page).click();
    const c = await got(async () => {
        const x = await byName(page, "Lint passes");
        return x && /max-warnings/.test(x.check.command) ? x : null;
    }, "the change saved");
    // A saved change reaches its step.
    const coder = await F.bot(page, FX.coder);
    expect(F.checkSteps(coder)[0].check.command).toBe(c.check.command);
});

test("CK8 Change with AI… opens Create on Describe it, for changing it", async ({
    app: { page },
}) => {
    await openChecks(page);
    await pageEl(page).getByText("Lint passes", { exact: true }).click();
    await detail(page).getByRole("button", { name: "Edit ▾" }).click();
    await page.getByText("Change with AI…", { exact: true }).click();
    await expect(win(page)).toBeVisible();
    await expect(win(page).locator('[data-testid="check-for"]')).toContainText(
        'changing "Lint passes"'
    );
});

test("CK9 Delete asks first, names the steps that lose it, and takes it off them", async ({
    app: { page },
}) => {
    await openChecks(page);
    await pageEl(page).getByText("Lint passes", { exact: true }).click();
    await detail(page).getByRole("button", { name: "Delete check" }).click();
    await expect(
        page.getByText(/Those steps will have no check until you pick another/)
    ).toBeVisible();
    await expect(
        page.getByText(/^It's on 1 workflow step: .*checks Coder/)
    ).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await until(async () => !(await byName(page, "Lint passes")), "gone");
    const coder = await F.bot(page, FX.coder);
    expect(F.checkSteps(coder).map((s) => s.name)).not.toContain("Lint passes");
});

// ---- The Workflow's check step -------------------------------------------------
test("CK10 + › Check the work starts on Pick a check; picking one puts it on the step", async ({
    app: { page },
}) => {
    await newCheckStep(page);
    const picker = page.locator('[data-testid="check-picker"]');
    await expect(
        picker.locator('[data-testid="check-picker-group"]')
    ).toHaveCount(3);
    await picker
        .getByRole("button", { name: "The PR's CI passed", exact: true })
        .click();
    await addCheck(page);
    const steps = await got(async () => {
        const s = await plannerSteps(page);
        return s.find((x) => x.libraryId === "builtin:pr-ci") ? s : null;
    }, "the check on Planner's step");
    // Last in Planner's list, after its stop (DASH-337).
    const last = steps[steps.length - 1];
    expect(last.libraryId).toBe("builtin:pr-ci");
    expect(last.check.kind).toBe("pr-ci");
});

test("CK11 The step's + New check makes one in Create, For: the step, and it lands on the step", async ({
    app: { page },
}) => {
    await newCheckStep(page);
    await page
        .locator("aside")
        .getByRole("button", { name: "New check" })
        .click();
    await expect(win(page)).toBeVisible();
    await expect(win(page).locator('[data-testid="check-for"]')).toContainText(
        "Planner's checks"
    );
    await way(page, "Run a command");
    await win(page).getByRole("textbox", { name: "Name" }).fill("Typecheck");
    await win(page).getByLabel("Command").first().fill("npm run typecheck");
    await saveCheck(page);
    await done(page, "Typecheck");
    // Its page is open in the Workflow, to add it from.
    await addCheck(page);
    const c = await got(() => byName(page, "Typecheck"), "in the library");
    await until(
        async () =>
            (await plannerSteps(page)).some((s) => s.libraryId === c.id),
        "the new check on Planner's step"
    );
});

// ---- A workflow from the registry brings its checks ------------------------
test("CK12 Installing a workflow puts its checks under Your checks, came with it", async ({
    app: { page },
}) => {
    // Its team file, as a registry install hands it over (TEAM-007): one
    // bot with a check of its publisher's own.
    const manifest = {
        schemaVersion: 1,
        type: "bot-team",
        name: "Release notes",
        description: "",
        version: "1.0.0",
        members: [
            {
                role: "writer",
                embedded: {
                    type: "bot",
                    name: "Writer",
                    instructions: "Write the release notes. (Fixture bot.)",
                    schedules: [],
                    providers: [],
                    publishes: [],
                    checks: {
                        steps: [
                            {
                                id: "step_c1",
                                kind: "check",
                                name: "Notes mention every PR",
                                libraryId: "chk_publisher1",
                                check: {
                                    kind: "command",
                                    command: "npm run notes:check",
                                },
                            },
                        ],
                        onFail: "retry",
                        maxTries: 3,
                        handsOn: "answer",
                    },
                },
            },
        ],
        wiring: [],
        triggers: [],
        listeners: [],
        resultWidgets: [],
        checks: [
            {
                ref: "chk_publisher1",
                name: "Notes mention every PR",
                what: "Every merged PR has a line in the notes.",
                kind: "command",
                check: { kind: "command", command: "npm run notes:check" },
                inputs: [],
            },
        ],
    };
    // The library is open (its store is made on the first list).
    await lib(page);
    const r = await F.api(page, "bots.installTeam", FX.probe, manifest);
    expect(r && r.error).toBeFalsy();
    const c = await got(
        () => byName(page, "Notes mention every PR"),
        "the check in the library"
    );
    expect(c.came && c.came.workflow).toBe("Release notes");
    expect(c.used.length).toBe(1);
    await openChecks(page);
    await expect(
        pageEl(page).getByText("came with Release notes").first()
    ).toBeVisible();
});

test("CK13 A check from the registry: the way lists check packages with Install", async ({
    app: { page },
}) => {
    await newFromSettings(page);
    await way(page, "A check from the registry");
    await expect(
        win(page)
            .getByRole("searchbox", { name: "Search check packages" })
            .or(
                win(page).getByRole("textbox", {
                    name: "Search check packages",
                })
            )
    ).toBeVisible();
    // The fixture has no registry: the list says so, nothing is installed.
    await expect(
        win(page).getByText(/No check packages match|Looking…/)
    ).toBeVisible();
});

// ---- Keep going and Is one of (the boards' If it fails and Matches) --------
test("CK14 If it fails › Keep going: saved on the step, the line says so", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await F.openBotCheck(page, "Coder", "Lint passes");
    const panel = page.locator('[data-testid="workflow-check-page"]');
    await expect(panel).toBeVisible();
    await panel.getByRole("radio", { name: "Keep going" }).click();
    await saveStep(page);
    await until(
        async () =>
            F.checkSteps(await F.bot(page, FX.coder))[0].onFail === "keep",
        "Keep going saved on Coder's check"
    );
    await expect(F.botCheckRow(page, "Lint passes")).toContainText(
        "keep going"
    );
});

test("CK15 Write it yourself starts with the board's rules: Matches is one of S, M, L", async ({
    app: { page },
}) => {
    await newFromSettings(page);
    await way(page, "Write it yourself");
    await expect(
        win(page).getByText("input.answer equals one of S, M, L")
    ).toBeVisible();
    await saveCheck(page);
    await done(page, "Ticket has a size");
    const c = await got(() => byName(page, "Ticket has a size"), "the check");
    const one = c.check.rules.find((r) => r.type === "equals");
    expect(one.values).toEqual(["S", "M", "L"]);
});

test("CK16 Send back › To another bot of the team: saved as the step's backTo", async ({
    app: { page },
}) => {
    await F.openWorkflow(page);
    await F.openBotCheck(page, "Coder", "Lint passes");
    const panel = page.locator('[data-testid="workflow-check-page"]');
    await expect(panel).toBeVisible();
    await panel
        .getByRole("combobox", { name: "Send back to" })
        .selectOption({ label: "Triage" });
    await saveStep(page);
    await until(
        async () =>
            F.checkSteps(await F.bot(page, FX.coder))[0].backTo === FX.triage,
        "Lint passes sends back to Triage"
    );
});

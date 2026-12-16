/**
 * The Create window (dash-core DASH-337, lead-workspace release 8, screen
 * map marks 64–76): one window for making a dashboard, bot, widget, theme
 * or skill, opened by every "make something" door. See ACTIONS.md › Create
 * window. "It worked" = what Dash saved, read back through window.mainApi.
 *
 * Nothing here sends anything to a model: Ask AI is opened, never asked.
 * Hermetic app on the seed fixture (_flows.js); the fake Claude CLI counts
 * runs, so "nothing sent" is app.runs() unchanged.
 */
const F = require("./_flows");
const { test, expect, FX, until, createWindow } = F;

const NEED = "every make-something door opens the Create window";
const win = (page) => createWindow(page);
// Create's title bar ("Create", then "Making a bot"…).
const title = (page) => win(page).getByRole("heading", { level: 2 }).first();
const card = (page, name) =>
    win(page).getByRole("button", { name: new RegExp(`^${name}`) });
const closeCreate = (page) =>
    win(page).getByRole("button", { name: "Close", exact: true }).first();

async function openPlus(page) {
    await F.home(page);
    await page.getByRole("button", { name: "Make something" }).click();
    await expect(win(page)).toBeVisible();
}
async function openKind(page, kind) {
    await openPlus(page);
    await win(page)
        .locator('[data-testid="create-kinds"]')
        .getByRole("button", { name: new RegExp(`^${kind}`) })
        .click();
    await expect(title(page)).toHaveText(
        new RegExp(`^Making an? ${kind}`, "i")
    );
}
async function stepDoor(page) {
    await F.openWorkflow(page);
    await page
        .getByRole("button", { name: "Add a step at the end", exact: true })
        .click();
    await page
        .getByRole("menuitem", { name: "A bot does work", exact: true })
        .click();
    await F.makeNewBot(page);
    await expect(win(page)).toBeVisible();
}

test.beforeEach(() => F.core.need("create-window", NEED));

// ---- the doors -------------------------------------------------------------
test("CR1 The + beside Dash opens Create on the five kinds, with no lead tabs, Pause all, lead picker or Recents", async ({
    app,
}) => {
    const { page } = app;
    const runs = app.runs().length;
    await openPlus(page);
    await expect(title(page)).toHaveText("Create");
    await expect(
        win(page).locator('[data-testid="create-kinds"]').getByRole("button")
    ).toHaveCount(F.core.has("checks-library") ? 6 : 5);
    for (const gone of ["Pause all", "Recents", "Inbox", "Running", "History"])
        await expect(win(page).getByText(gone, { exact: true })).toHaveCount(0);
    await expect(win(page).getByText("A change", { exact: true })).toHaveCount(
        0
    );
    expect(app.runs().length, "nothing sent").toBe(runs);
});

test("CR2 New dashboard opens Create on Making a dashboard and its ways", async ({
    app: { page },
}) => {
    await F.home(page);
    await page
        .getByRole("button", { name: /^New dashboard/ })
        .first()
        .click();
    await expect(title(page)).toHaveText("Making a dashboard");
    await expect(
        win(page).getByText("How do you want to make the dashboard?")
    ).toBeVisible();
    await expect(
        page.locator(
            '[data-testid="planner-rail"] [data-testid="lead-workspace"]'
        )
    ).toHaveCount(0);
});

test("CR3 A Workflow step's make a new one opens Create on Making a bot, going on Code Factory", async ({
    app: { page },
}) => {
    await stepDoor(page);
    await expect(title(page)).toHaveText("Making a bot");
    await expect(
        win(page).locator('[data-testid="make-goes-on"]')
    ).toContainText("Code Factory");
});

test("CR4 Settings › Bots & teams › New bot opens Create over Settings; ✕ leaves Settings open", async ({
    app: { page },
}) => {
    await F.home(page);
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await page
        .getByRole("button", { name: /^Bots & teams/ })
        .first()
        .click();
    await page
        .getByRole("button", { name: /New bot/ })
        .first()
        .click();
    await expect(title(page)).toHaveText("Making a bot");
    await closeCreate(page).click();
    await expect(win(page)).toHaveCount(0);
    await expect(
        page.getByRole("button", { name: /New bot/ }).first(),
        "Settings is still there"
    ).toBeVisible();
});

test("CR5 Layout editor › empty cell › Build with AI opens Create at Making a widget › Ask AI for that cell, with no lead picker", async ({
    app,
}) => {
    const { page } = app;
    const runs = app.runs().length;
    await F.home(page);
    await page
        .getByRole("button", { name: "Edit layout", exact: true })
        .click();
    await page
        .getByRole("button", { name: "Build with AI", exact: true })
        .first()
        .click();
    await expect(title(page)).toHaveText("Making a widget");
    await expect(
        win(page).locator('[data-testid="workspace-about"]')
    ).toContainText(/Code Factory — the empty cell in row \d+, column \d+/);
    await expect(
        win(page).getByText("What should go in this cell?")
    ).toBeVisible();
    // No lead picker or conversations column, no way back to other ways.
    await expect(
        win(page).getByRole("button", { name: "Conversations and leads" })
    ).toHaveCount(0);
    await expect(win(page).getByText("← Back")).toHaveCount(0);
    await closeCreate(page).click();
    await expect(
        page.getByRole("toolbar", { name: "Layout editing" }),
        "the editor stays open behind it"
    ).toBeVisible();
    expect(app.runs().length, "nothing sent").toBe(runs);
});

// ---- each kind's ways --------------------------------------------------------
for (const [kind, dimmed] of [
    ["Dashboard", []],
    ["Bot", []],
    ["Widget", ["Copy one of your widgets"]],
    ["Theme", ["A theme file"]],
    ["Skill", ["A skill from the registry", "Copy one of your skills"]],
]) {
    test(`CR6 ${kind}: Ask AI · Easiest, then registry, copy, blank, file; ways Dash doesn't have are dimmed`, async ({
        app,
    }) => {
        const { page } = app;
        const runs = app.runs().length;
        await openKind(page, kind);
        await expect(win(page).getByText("Easiest")).toBeVisible();
        await expect(win(page).getByText("Or start from")).toBeVisible();
        for (const d of dimmed)
            await expect(card(page, d)).toHaveAttribute(
                "aria-disabled",
                "true"
            );
        await expect(win(page).getByText("Not in Dash today")).toHaveCount(
            dimmed.length
        );
        // Ask AI opens the conversation; nothing is sent until Ask.
        await win(page).getByText("Easiest").click();
        await expect(
            win(page).locator('[data-testid="lead-workspace"]')
        ).toBeVisible();
        await expect(
            win(page).getByRole("complementary", { name: "Outputs" })
        ).toBeVisible();
        expect(app.runs().length, "nothing sent").toBe(runs);
    });
}

// ---- making ----------------------------------------------------------------
test("CR7 A blank bot from a Workflow step: Create bot with no test, the made screen, Done, and the bot is that step", async ({
    app: { page },
}) => {
    await stepDoor(page);
    await card(page, "A blank bot").click();
    const form = win(page).locator('[data-testid="new-bot-modal"]');
    await expect(form).toBeVisible();
    await F.fillNameAndSoul(form, "Create Flow Bot", "Made by the flow suite.");
    await form.getByRole("textbox", { name: "SOUL.md" }).press("Tab");
    // No forced test (John, 2026-12-15).
    await form.getByRole("button", { name: "Create bot" }).click();
    await expect(win(page).getByText("Create Flow Bot is made")).toBeVisible();
    await win(page).getByRole("button", { name: "Done", exact: true }).click();
    await expect(win(page)).toHaveCount(0);
    let b;
    await until(
        async () =>
            (b = (await F.api(page, "bots.list")).find(
                (x) => x.name === "Create Flow Bot"
            )),
        "the bot is saved"
    );
    expect(String(b.workspaceId)).toBe(FX.cf);
    await expect(
        page
            .locator('[data-testid="workflow-step"]')
            .filter({ hasText: "Create Flow Bot" }),
        "it's a step where make a new one was picked"
    ).toHaveCount(1);
    await expect(page.getByText(/Create Flow Bot is step \d+\./)).toBeVisible();
    // Saved: still a step after a reload.
    await F.reload(page);
    await F.openWorkflow(page);
    await expect(
        page
            .locator('[data-testid="workflow-step"]')
            .filter({ hasText: "Create Flow Bot" })
    ).toHaveCount(1);
});

test("CR8 Copy a dashboard brings its bots, their roles, its workflow and its name", async ({
    app: { page },
}) => {
    await F.home(page);
    await page
        .getByRole("button", { name: /^New dashboard/ })
        .first()
        .click();
    await card(page, "Copy one of your dashboards").click();
    await win(page)
        .locator('[data-testid="create-copy-row"]')
        .getByText("Code Factory", { exact: true })
        .click();
    await expect(win(page).getByText(/^Bots \(7\)$/)).toBeVisible();
    await expect(win(page).getByText(/^Fix DASH bugs — 4 steps/)).toBeVisible();
    await win(page)
        .getByRole("button", { name: "Copy Code Factory", exact: true })
        .last()
        .click();
    await expect(
        win(page).getByText("Code Factory (Copy) is made")
    ).toBeVisible({ timeout: 20000 });
    let copy;
    await until(
        async () =>
            (copy = (await F.workspaces(page)).find(
                (w) => w.name === "Code Factory (Copy)"
            )),
        "the copy is saved"
    );
    const team = (await F.api(page, "bots.list")).filter(
        (b) => String(b.workspaceId) === String(copy.id)
    );
    expect(team.map((b) => b.name).sort()).toEqual([
        "Code Factory lead",
        "Coder",
        "Plan Reviewer",
        "Planner",
        "Reviewer",
        "Tester",
        "Triage",
    ]);
    const by = (n) => team.find((b) => b.name === n);
    expect(by("Code Factory lead").role, "the lead stays the lead").toBe(
        "lead"
    );
    // The workflow points at the copies, never the originals.
    expect(F.handsFrom(await F.bot(page, by("Planner").id))).toContain(
        by("Triage").id
    );
    expect(F.handsFrom(await F.bot(page, by("Coder").id))).toContain(
        by("Planner").id
    );
    expect(
        F.handsFrom(await F.bot(page, by("Coder").id)).some((id) =>
            [FX.planner, FX.triage].includes(id)
        )
    ).toBe(false);
    expect((await F.teamSettings(page, copy.id)).workflowName).toBe(
        "Fix DASH bugs"
    );
    // The original's team is untouched.
    expect((await F.bot(page, FX.coder)).workspaceId + "").toBe(FX.cf);
});

test("CR9 A blank dashboard asks for its Name, then makes it", async ({
    app: { page },
}) => {
    await F.home(page);
    await page
        .getByRole("button", { name: /^New dashboard/ })
        .first()
        .click();
    await card(page, "A blank dashboard").click();
    await expect(
        win(page).getByRole("button", { name: "Create dashboard" })
    ).toBeDisabled();
    await win(page)
        .getByRole("textbox", { name: "Dashboard name" })
        .fill("Flow Kitchen");
    await win(page).getByRole("button", { name: "Create dashboard" }).click();
    await expect(win(page).getByText("Flow Kitchen is made")).toBeVisible();
    await until(
        async () =>
            (await F.workspaces(page)).some((w) => w.name === "Flow Kitchen"),
        "the dashboard is saved with that name"
    );
});

// ---- Close cancels -----------------------------------------------------------
test("CR10 Close cancels: a blank bot closed with a name asks, and no bot is saved", async ({
    app: { page },
}) => {
    await stepDoor(page);
    await card(page, "A blank bot").click();
    const form = win(page).locator('[data-testid="new-bot-modal"]');
    await form
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("Half a Create bot");
    await form
        .getByRole("button", { name: "Close", exact: true })
        .first()
        .click();
    await expect(page.getByText("Close without creating it?")).toBeVisible();
    await page
        .getByRole("button", { name: "Close", exact: true })
        .last()
        .click();
    await expect(win(page)).toHaveCount(0);
    expect(
        (await F.api(page, "bots.list")).some(
            (b) => b.name === "Half a Create bot"
        )
    ).toBe(false);
    // Nothing joined the workflow.
    await expect(
        page
            .locator('[data-testid="workflow-step"]')
            .filter({ hasText: "Half a Create bot" })
    ).toHaveCount(0);
});

test("CR11 Close cancels: a blank dashboard with a name typed, closed, makes nothing", async ({
    app: { page },
}) => {
    await F.home(page);
    const before = (await F.workspaces(page)).length;
    await page
        .getByRole("button", { name: /^New dashboard/ })
        .first()
        .click();
    await card(page, "A blank dashboard").click();
    await win(page)
        .getByRole("textbox", { name: "Dashboard name" })
        .fill("Never made");
    await closeCreate(page).click();
    await expect(win(page)).toHaveCount(0);
    expect((await F.workspaces(page)).length).toBe(before);
});

test("CR12 Registry install, a file import, the Widget Builder's install", async () => {
    test.skip(
        true,
        "needs stubs for the registry, the OS file pickers and the builder's compile; dash-core's CreateWindow.test.js covers them"
    );
});

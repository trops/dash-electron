/**
 * The bot settings window, opened the way a user does: a bot step on the
 * Workflow (Coder). Page edits wait for the footer Save (bots.save); the
 * spending caps, Pause, Turn on, Run and Delete save at once.
 * See ACTIONS.md › Bot settings window.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

const win = (page) => page.locator('[data-testid="bot-page"]');
async function open(page, name = "Coder", item = null) {
    await F.openWorkflow(page);
    // A click shows the Step panel; Edit bot opens the window.
    await F.openStepBot(
        page,
        page
            .locator('[data-testid="workflow-step"]')
            .filter({ hasText: new RegExp(`^\\s*\\d+\\s*${name}\\s*$`) })
            .first()
    );
    if (item)
        await win(page)
            .getByRole("button", { name: item, exact: true })
            .first()
            .click();
}
const save = (page) =>
    win(page).getByRole("button", { name: "Save", exact: true }).click();
const coder = (page) => F.bot(page, FX.coder);
// DASH-338: When it runs is only in the window of a bot that's a step in
// no workflow. Such a bot, made through the app's API on Code Factory and
// opened the way Dashboard settings › Team does (dash:open-bot).
const OFF_LINE = "Flow Reporter";
async function openOffLine(page, item = null, { events = false } = {}) {
    await F.home(page);
    // Its event's widget (Open tickets) must be on Code Factory.
    if (events) await F.seedCodeFactoryWidgets(page);
    let b = (await F.api(page, "bots.list")).find((x) => x.name === OFF_LINE);
    if (!b)
        b = await F.api(page, "bots.save", {
            name: OFF_LINE,
            instructions: "Reports on the team's jobs.",
            workspaceId: FX.cf,
            // One widget event (never a bot's), so "While it's paused"
            // shows (BS14) and the bot stays off the line.
            subscriptions: !events
                ? []
                : [
                      {
                          eventType:
                              "fixture.jira.OpenTickets[2].ticketSelected",
                          source: {
                              kind: "widget",
                              ref: "fixture.jira.OpenTickets",
                              instanceId: "2",
                              event: "ticketSelected",
                              workspaceId: String(FX.cf),
                          },
                          label: "Code Factory › Open tickets › ticketSelected",
                      },
                  ],
        });
    await F.reload(page);
    await F.openWorkflow(page);
    await page.evaluate(
        (id) =>
            window.dispatchEvent(
                new CustomEvent("dash:open-bot", {
                    detail: { botId: id, tab: "settings" },
                })
            ),
        b.id
    );
    await expect(win(page)).toBeVisible();
    if (item)
        await win(page)
            .getByRole("button", { name: item, exact: true })
            .first()
            .click();
    return b.id;
}
// Any bot's window, opened the way Dashboard settings › Team does.
async function openBot(page, id, item = null) {
    await F.openWorkflow(page);
    await page.evaluate(
        (botId) =>
            window.dispatchEvent(
                new CustomEvent("dash:open-bot", {
                    detail: { botId, tab: "settings" },
                })
            ),
        id
    );
    await expect(win(page)).toBeVisible();
    if (item)
        await win(page)
            .getByRole("button", { name: item, exact: true })
            .first()
            .click();
}
// The bot BS12–BS15 set When it runs on: Coder before DASH-338, a bot in
// no workflow after it.
async function openWhenItRuns(page, opts = {}) {
    // John, 2026-12-17 (C3): no bot but a lead has When it runs, and its
    // page is held only for its team tasks; a bot's own starts aren't set
    // in the bot window any more.
    F.core.before(
        "no-own-starts",
        "When it runs left the bot window (John 2026-12-17, C3): a bot runs as a workflow step, a check's verdict, or when asked"
    );
    if (!F.core.has("bot-window-teams")) {
        await open(page, "Coder", "When it runs");
        return FX.coder;
    }
    return openOffLine(page, "When it runs", opts);
}

test("BS1 Name and SOUL.md", async ({ app: { page } }) => {
    await open(page, "Coder", "SOUL.md");
    await win(page)
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("Coder 2");
    await win(page)
        .getByRole("textbox", { name: "SOUL.md" })
        .fill("Flow suite instructions.");
    await save(page);
    await until(
        async () => (await coder(page)).name === "Coder 2",
        "name saved"
    );
    expect((await coder(page)).instructions).toBe("Flow suite instructions.");
});

test("BS2 Attach a skill", async ({ app: { page } }) => {
    await open(page, "Coder", "Skills");
    await win(page)
        .getByRole("checkbox", { name: "Attach jira-labels" })
        .check();
    await save(page);
    await until(
        async () => ((await coder(page)).skills || []).includes("jira-labels"),
        "skill attached"
    );
});

test("BS3 Always load a skill", async ({ app: { page } }) => {
    await open(page, "Coder", "Skills");
    const row = win(page).locator('[data-testid="skill-jira-labels"]');
    await row.getByRole("checkbox", { name: "Attach jira-labels" }).check();
    await row.getByRole("switch", { name: "Always load" }).click();
    await save(page);
    await until(
        async () =>
            ((await coder(page)).alwaysSkills || []).includes("jira-labels"),
        "alwaysSkills saved"
    );
});

test("BS4 Approval policy", async ({ app: { page } }) => {
    await open(page, "Coder", "Tools and permissions");
    await win(page)
        .getByRole("button", { name: "Don't ask", exact: true })
        .click();
    await save(page);
    await until(
        async () => (await coder(page)).approvalPolicy === "allow",
        "approvalPolicy allow"
    );
});

test("BS5 Built-in tools", async ({ app: { page } }) => {
    await open(page, "Coder", "Tools and permissions");
    await win(page)
        .getByRole("radiogroup", { name: "Built-in tools" })
        .getByRole("radio", { name: /^All/ })
        .click();
    await save(page);
    await until(
        async () => (await coder(page)).builtinTools !== "read-only",
        "builtinTools changed from read-only"
    );
});

test("BS6 Strict: only what's listed", async ({ app: { page } }) => {
    await open(page, "Coder", "Tools and permissions");
    const sw = win(page).getByRole("switch", { name: /^Strict/ });
    const was = (await sw.getAttribute("aria-checked")) === "true";
    await sw.click();
    await save(page);
    await until(
        async () => (await coder(page)).strict === !was,
        `strict saved as ${!was}`
    );
});

test("BS7 Folders", async () => {
    test.skip(
        true,
        "Choose a folder… opens the OS folder picker (mainApi.flows.pickFolder); needs a dialog stub"
    );
});

test("BS8 Commands: runs without asking", async ({ app: { page } }) => {
    await open(page, "Coder", "Commands");
    await win(page)
        .getByRole("textbox", { name: "Add a command to Runs without asking" })
        .fill("npm test");
    await win(page)
        .getByRole("button", { name: "Add to Runs without asking" })
        .click();
    await save(page);
    await until(
        async () =>
            ((await coder(page)).commands.allowed || []).includes("npm test"),
        "commands.allowed"
    );
});

test("BS9 Commands: never runs", async ({ app: { page } }) => {
    await open(page, "Coder", "Commands");
    await win(page)
        .getByRole("textbox", { name: /^Add a command to Never runs/ })
        .fill("rm -rf");
    await win(page)
        .getByRole("button", { name: /^Add to Never runs/ })
        .click();
    await save(page);
    await until(
        async () =>
            ((await coder(page)).commands.blocked || []).includes("rm -rf"),
        "commands.blocked"
    );
});

test("BS10 Model: how much it thinks", async ({ app: { page } }) => {
    await open(page, "Coder", "Model");
    const s = win(page).getByRole("combobox", { name: "How much it thinks" });
    const v = await s
        .locator("option")
        .evaluateAll(
            (os) =>
                (os.find((o) => !o.selected && !o.disabled && o.value) || {})
                    .value
        );
    await s.selectOption(v);
    await save(page);
    await until(async () => (await coder(page)).style === v, `style ${v}`);
});

test("BS11 Model: cost per run", async ({ app: { page } }) => {
    await open(page, "Coder", "Model");
    await win(page)
        .getByRole("button", { name: /^More: model source/ })
        .click();
    await win(page).getByRole("textbox", { name: "Cost per run" }).fill("2");
    await save(page);
    await until(
        async () => Number((await coder(page)).runLimits?.costPerRun) === 2,
        "runLimits.costPerRun 2"
    );
});

test("BS12 When it runs: schedule", async ({ app: { page } }) => {
    const id = await openWhenItRuns(page);
    const runs = () => F.bot(page, id);
    await win(page)
        .getByRole("combobox", { name: "Runs", exact: true })
        .selectOption({ label: "Every day" });
    await save(page);
    await until(
        async () => ((await runs()).schedules || []).some((s) => s.cron),
        "a schedule saved"
    );
});

test("BS13 When it runs: add a trigger", async ({ app: { page } }) => {
    const id = await openWhenItRuns(page);
    const runs = () => F.bot(page, id);
    const n = ((await runs()).subscriptions || []).length;
    const s = win(page).getByRole("combobox", { name: "Runs when…" });
    const v = await s
        .locator("option")
        .evaluateAll(
            (os) => (os.find((o) => !o.disabled && o.value) || {}).value
        );
    test.skip(!v, "no event to trigger on");
    await s.selectOption(v);
    await win(page).getByRole("button", { name: "Add trigger" }).click();
    await save(page);
    await until(
        async () => ((await runs()).subscriptions || []).length === n + 1,
        "a trigger saved"
    );
});

test("BS14 When it runs: while paused", async ({ app: { page } }) => {
    const id = await openWhenItRuns(page, { events: true });
    const runs = () => F.bot(page, id);
    await win(page)
        .getByRole("combobox", { name: "While it's paused" })
        .selectOption("drop");
    await save(page);
    await until(
        async () => (await runs()).whilePaused === "drop",
        "whilePaused drop"
    );
});

test("BS15 When it runs: a result", async ({ app: { page } }) => {
    const id = await openWhenItRuns(page);
    const runs = () => F.bot(page, id);
    await win(page)
        .getByRole("textbox", { name: "Result", exact: true })
        .fill("summary");
    await win(page)
        .getByRole("textbox", { name: "What it holds" })
        .fill("What it changed");
    await win(page).getByRole("button", { name: "Add result" }).click();
    await save(page);
    await until(
        async () => ((await runs()).publishes || []).length > 0,
        "publishes saved"
    );
});

test("BS16 Spending cap: an amount a day, week or month, saved at once", async ({
    app: { page },
}) => {
    // DASH-324: No cap, or a cap — an amount and Day / Week / Month.
    F.core.need(
        "spending-cap-period",
        "a cap a day, week or month (dash-core #1134)"
    );
    await open(page, "Coder", "Spending");
    const cap = async () =>
        ((await F.api(page, "bots.getBudgets")) || {})[`bot:${FX.coder}`];
    const is = (amount, period) => async () => {
        const c = await cap();
        return !!c && c.amount === amount && c.period === period;
    };
    await win(page).getByRole("button", { name: "A cap", exact: true }).click();
    await until(is(5, "month"), "a $5 a month cap");
    const amount = win(page).getByRole("textbox", { name: "Cap amount" });
    await amount.fill("30");
    await amount.press("Enter");
    await until(is(30, "month"), "$30 a month");
    const period = win(page).getByRole("combobox", { name: "Cap period" });
    await period.selectOption("week");
    await until(is(30, "week"), "$30 a week");
    await expect(
        win(page).getByRole("button", { name: "$30 a week", exact: true })
    ).toBeVisible();
    await amount.fill("2.50");
    await amount.press("Enter");
    await period.selectOption("day");
    await until(is(2.5, "day"), "$2.50 a day");
    await expect(
        win(page).getByRole("button", { name: "$2.50 a day", exact: true })
    ).toBeVisible();
    await win(page)
        .getByRole("button", { name: "No cap", exact: true })
        .click();
    await until(async () => (await cap()) === undefined, "no cap");
});

test("BS16-old Spending cap: a $N a month preset saves at once", async ({
    app: { page },
}) => {
    F.core.before(
        "spending-cap-period",
        "the $N a month presets became a cap a day, week or month (DASH-324)"
    );
    await open(page, "Coder", "Spending");
    await win(page)
        .getByRole("button", { name: /^\$\d+ a month/ })
        .first()
        .click();
    await until(
        async () =>
            Number((await F.api(page, "bots.getBudgets"))[`bot:${FX.coder}`]) >
            0,
        "a bot budget"
    );
});

test("BS17 Discard drops edits", async ({ app: { page } }) => {
    await open(page, "Coder", "SOUL.md");
    const was = (await coder(page)).instructions;
    await win(page).getByRole("textbox", { name: "SOUL.md" }).fill("not kept");
    await win(page)
        .getByRole("button", { name: "Discard", exact: true })
        .click();
    await expect(
        win(page).locator('[data-testid="bot-page-changes"]')
    ).toContainText("No unsaved changes");
    expect((await coder(page)).instructions).toBe(was);
});

test("BS18 Close with changes asks first", async ({ app: { page } }) => {
    await open(page, "Coder", "SOUL.md");
    const was = (await coder(page)).instructions;
    await win(page).getByRole("textbox", { name: "SOUL.md" }).fill("not kept");
    await win(page)
        .getByRole("button", { name: "Close", exact: true })
        .first()
        .click();
    await expect(page.getByText("Discard unsaved changes?")).toBeVisible();
    await page
        .getByRole("button", { name: "Discard", exact: true })
        .last()
        .click();
    expect((await coder(page)).instructions).toBe(was);
});

test("BS19 Pause and Turn on save at once", async ({ app: { page } }) => {
    // DASH-338 (John, 2026-12-16): no Pause / Turn on in the bot window;
    // pausing is on the Workflow (and the lead). The Workflow header's
    // pause and resume pause and turn on Coder with its team.
    if (F.core.has("bot-window-teams")) {
        await open(page, "Coder");
        await expect(
            win(page).getByRole("button", { name: "Pause", exact: true })
        ).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(win(page)).toBeHidden();
        await page.getByRole("button", { name: "Pause the workflow" }).click();
    } else {
        await open(page, "Coder");
        await win(page)
            .getByRole("button", { name: "Pause", exact: true })
            .click();
    }
    await until(
        async () =>
            ((await F.api(page, "bots.getPauseState")).bots || []).includes(
                FX.coder
            ),
        "Coder paused"
    );
    if (F.core.has("bot-window-teams"))
        // "Resume the workflow", a worded "Resume" since DASH-337.
        await page
            .getByRole("button", { name: /^Resume( the workflow)?$/ })
            .click();
    else
        await win(page)
            .getByRole("button", { name: "Turn on", exact: true })
            .click();
    await until(
        async () =>
            !((await F.api(page, "bots.getPauseState")).bots || []).includes(
                FX.coder
            ),
        "Coder on again"
    );
});

test("BS20 Run now runs the bot (fake CLI)", async ({ app }) => {
    // DASH-338 (John, 2026-12-16): no Run now in the bot window; a job is
    // started from the Workflow header's Run now.
    if (F.core.has("bot-window-teams")) {
        await open(app.page, "Coder");
        await expect(
            win(app.page).getByRole("button", { name: "Run now", exact: true })
        ).toHaveCount(0);
        await app.page.keyboard.press("Escape");
        await expect(win(app.page)).toBeHidden();
        await F.wfHeader(app.page)
            .getByRole("button", { name: "Run now", exact: true })
            .click();
    } else {
        await open(app.page, "Coder");
        await win(app.page)
            .getByRole("button", { name: "Run now", exact: true })
            .click();
    }
    await until(
        () => app.runs().length > 0 || null,
        "a run on the fake CLI",
        20000
    );
});

test("BS21 Duplicate opens Add bot with a copy", async ({ app: { page } }) => {
    await open(page, "Coder");
    await win(page)
        .getByRole("button", { name: "Duplicate", exact: true })
        .click();
    const m = page.locator('[data-testid="new-bot-modal"]');
    await expect(m).toBeVisible();
    await expect(
        m.getByRole("textbox", { name: "Name", exact: true })
    ).toHaveValue(/Coder/);
});

test("BS22 Delete bot", async ({ app: { page } }) => {
    await F.home(page);
    const made = await F.api(page, "bots.save", {
        name: "Delete Me",
        instructions: "x",
        workspaceId: FX.cf,
    });
    await F.reload(page);
    await F.openWorkflow(page);
    await page.evaluate(
        (id) =>
            window.dispatchEvent(
                new CustomEvent("dash:open-bot", {
                    detail: { botId: id, tab: "settings" },
                })
            ),
        made.id
    );
    await expect(win(page)).toBeVisible();
    await win(page)
        .getByRole("button", { name: /^Delete bot/ })
        .click();
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Delete", exact: true })
        .click();
    await until(
        async () =>
            !(await F.api(page, "bots.list")).some((b) => b.id === made.id),
        "the bot is gone"
    );
});

test("BS23 Find a setting filters the menu", async ({ app: { page } }) => {
    await open(page, "Coder");
    await win(page)
        .getByRole("textbox", { name: "Find a setting" })
        .or(win(page).getByRole("searchbox", { name: "Find a setting" }))
        .first()
        .fill("cost");
    await expect(
        win(page).getByRole("button", { name: "Model", exact: true })
    ).toBeVisible();
    await expect(
        win(page).getByRole("button", { name: "Skills", exact: true })
    ).toBeHidden();
});

for (const [i, item] of [
    "Activity",
    "Spending",
    "Used in",
    "SOUL.md",
    "Skills",
    "Tools and permissions",
    "Commands",
    "Model",
    "Log",
    "When it runs",
    "Setup and teardown",
    "Its own settings",
].entries()) {
    test(`BS24.${i + 1} Page opens: ${item}`, async ({ app: { page } }) => {
        if (item === "When it runs" && F.core.has("no-own-starts")) {
            // C3 (John 2026-12-17): only a lead keeps it, held for its team
            // tasks.
            await openBot(page, FX.cfLead, item);
            await expect(
                win(page).getByTestId("mcp-task-settings")
            ).toBeVisible();
            return;
        }
        if (item === "When it runs" && F.core.has("bot-window-teams")) {
            // DASH-338: a bot in no workflow keeps it (see SM-B0).
            await openOffLine(page, item);
            await expect(
                win(page).getByRole("button", { name: item, exact: true })
            ).toHaveAttribute("aria-current", "page");
            return;
        }
        await open(page, "Coder", item);
        await expect(
            win(page).getByRole("button", { name: item, exact: true }).first()
        ).toHaveAttribute("aria-current", "page");
    });
}

// ---- Bot window (DASH-338): screen map Bot Window, Bot Used In, Bot
// Unsaved Change. See ACTIONS.md › Bot window (DASH-338).

test("SM-B0 When it runs: not on a workflow step's window", async ({
    app: { page },
}) => {
    F.core.need(
        "bot-window-teams",
        "When it runs leaves a step's window in DASH-338"
    );
    await open(page, "Coder");
    // The board's two groups and nothing more for a step's bot.
    await expect(
        win(page).getByRole("button", { name: "When it runs", exact: true })
    ).toHaveCount(0);
    await expect(win(page).getByText("More", { exact: true })).toHaveCount(0);
    // C3 (John 2026-12-17): a bot in no workflow has none either; before
    // that it kept it under More.
    await F.reload(page);
    await openOffLine(page);
    const runs = win(page).getByRole("button", {
        name: "When it runs",
        exact: true,
    });
    if (F.core.has("no-own-starts")) await expect(runs).toHaveCount(0);
    else await expect(runs).toBeVisible();
});

test("SM-B0b The title: its place and how you talk to it", async ({
    app: { page },
}) => {
    F.core.need("bot-window-teams", "the board's title is DASH-338's");
    await open(page, "Coder");
    const status = win(page).locator('[data-testid="bot-page-status"]');
    await expect(status).toHaveText(
        /^Step \d+ of .+ · you talk to it through /
    );
    await expect(status).not.toContainText("Idle");
    // Each page shows What this is, and no When you'd change it (board).
    await expect(win(page).getByText("What this is")).toBeVisible();
    await expect(win(page).getByText("When you'd change it")).toHaveCount(0);
});

test("SM-B1 Used in › Open", async ({ app: { page } }) => {
    F.core.need("bot-window-teams", "Used in's rows and Open are DASH-338's");
    await open(page, "Coder", "Used in");
    const row = win(page).locator('[data-testid="used-in-row"]');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(/Code Factory · step \d+ of /);
    await win(page)
        .getByRole("button", { name: "Open Coder on Code Factory" })
        .click();
    // Its workflow is behind the window: Open closes it and shows it.
    await expect(win(page)).toBeHidden();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeVisible();
});

test("SM-B1b Used in for a bot in no workflow", async ({ app: { page } }) => {
    F.core.need("bot-window-teams", "Used in's rows are DASH-338's");
    await openOffLine(page, "Used in");
    const row = win(page).locator('[data-testid="used-in-row"]');
    await expect(row).toContainText("Code Factory · not in the workflow");
    await expect(row).toContainText("Run by the lead");
    await expect(
        win(page).getByRole("button", {
            name: `Open ${OFF_LINE} on Code Factory`,
        })
    ).toBeEnabled();
});

test("SM-B2 Shared folder warning on Used in", async ({ app: { page } }) => {
    F.core.need("bot-window-teams", "Used in's warning is DASH-338's");
    // A bot is on one team (bot.workspaceId) until DASH-347, so no bot can
    // share a folder across teams yet: the one-team case shows no warning.
    await open(page, "Coder", "Used in");
    await expect(
        win(page).locator('[data-testid="used-in-row"]').first()
    ).toBeVisible();
    await expect(
        win(page).locator('[data-testid="used-in-shared-folder"]')
    ).toHaveCount(0);
});

test("SM-B3 Save a bot: one bot, never a copy", async ({ app: { page } }) => {
    F.core.need("bot-window-teams", "the many-teams note is DASH-338's");
    const before = (await F.api(page, "bots.list")).length;
    await open(page, "Coder", "SOUL.md");
    await win(page)
        .getByRole("textbox", { name: "SOUL.md" })
        .fill("Saved from the bot window.");
    // On one team: the footer counts the change, with no "on N teams" note
    // (that shows once a bot can be on two teams, DASH-347).
    await expect(
        win(page).locator('[data-testid="bot-page-changes"]')
    ).toHaveText(/1 unsaved change/);
    await expect(
        win(page).locator('[data-testid="bot-page-many-teams"]')
    ).toHaveCount(0);
    await save(page);
    await until(
        async () =>
            (await coder(page)).instructions === "Saved from the bot window.",
        "SOUL.md saved"
    );
    const all = await F.api(page, "bots.list");
    expect(all.length).toBe(before);
    expect(all.filter((b) => b.name === "Coder").length).toBe(1);
});

test("SM-B5 Built-in rules every bot follows", async ({ app: { page } }) => {
    await open(page, "Coder", "SOUL.md");
    const box = win(page).locator('[data-testid="builtin-instructions"]');
    await expect(box).toBeVisible();
    await expect(box.getByText(/can't edit them/)).toHaveCount(0);
    await win(page)
        .getByRole("button", { name: /Built-in rules every bot follows/ })
        .click();
    // Read-only: the rules show, with nothing to edit in them.
    await expect(box.getByText(/can't edit them/)).toBeVisible();
    await expect(box.getByRole("textbox")).toHaveCount(0);
});

test("SM-B6 Log › Kind", async ({ app: { page } }) => {
    await open(page, "Coder", "Log");
    await win(page).getByRole("button", { name: /^Kind/ }).first().click();
    const menu = page.getByRole("dialog", { name: "Kind filter" });
    await expect(menu).toBeVisible();
    const first = menu.getByRole("checkbox").first();
    await first.check();
    await expect(
        win(page)
            .getByRole("button", { name: /^Kind: / })
            .first()
    ).toBeVisible();
});

// ---- Pictures for John (DASH-338, the held lead page): not an action. ----
// The lead's When it runs page with its three team task settings outlined,
// and the same settings drawn as a "Team tasks" section on Dashboard
// settings › Team. Saved to e2e/flows/report/ (the flows artifact).
test("PIC-B1 team tasks: on the lead's page, and drawn on Team", async ({
    app: { page },
}) => {
    F.core.need("no-own-starts", "the held lead page is DASH-338's");
    const fs = require("fs");
    const path = require("path");
    const S = require("../inventory/screens");
    const out = path.join(__dirname, "report");
    fs.mkdirSync(out, { recursive: true });
    const NAMES = [
        "Takes tasks via MCP",
        "Ask for a passphrase first",
        "Wait for approvals up to",
    ];
    const outline = (root) =>
        page.evaluate(
            ({ sel, names }) => {
                const box = document.querySelector(sel);
                if (!box) return 0;
                let n = 0;
                for (const name of names) {
                    const hit = [...box.querySelectorAll("*")].find(
                        (el) =>
                            el.childElementCount === 0 &&
                            el.textContent.trim() === name
                    );
                    if (!hit) continue;
                    // The row: the nearest box holding this setting's
                    // control (its switch or its choices).
                    let row = hit;
                    while (
                        row.parentElement &&
                        row.parentElement !== box &&
                        !row.querySelector(
                            '[role="switch"], [role="radiogroup"], input[type="checkbox"], button'
                        )
                    )
                        row = row.parentElement;
                    row.style.outline = "3px solid #ef4444";
                    row.style.outlineOffset = "-3px";
                    row.style.borderRadius = "6px";
                    n++;
                }
                return n;
            },
            { sel: root, names: NAMES }
        );
    // 1. The lead's window on When it runs. "Ask" and "Wait" show only
    // while Takes tasks via MCP is on: turn it on for the picture (not
    // saved).
    await openBot(page, FX.cfLead, "When it runs");
    const tasks = win(page).getByTestId("mcp-task-settings");
    await expect(tasks).toBeVisible();
    if (!(await tasks.getByText("Wait for approvals up to").isVisible()))
        await tasks
            .getByRole("switch", { name: "Takes tasks via MCP" })
            .or(tasks.getByLabel("Takes tasks via MCP"))
            .first()
            .click();
    await expect(tasks.getByText("Wait for approvals up to")).toBeVisible();
    await tasks.scrollIntoViewIfNeeded();
    await outline('[data-testid="mcp-task-settings"]');
    const html = await tasks.evaluate((el) => el.outerHTML);
    await page.screenshot({ path: path.join(out, "team-tasks.png") });
    // 2. The same section drawn at the foot of Dashboard settings › Team
    // (a copy of the markup: a picture, nothing works or saves there).
    // Drop the picture's change (Discard), then close the window.
    await win(page)
        .getByRole("button", { name: "Discard", exact: true })
        .click();
    await win(page).getByRole("button", { name: "Close" }).last().click();
    const leave = page.getByRole("button", { name: "Discard", exact: true });
    if (
        await win(page)
            .isVisible()
            .catch(() => false)
    )
        await leave
            .last()
            .click()
            .catch(() => {});
    await expect(win(page)).toBeHidden();
    await S.dashSettings(page, "Team", "Code Factory");
    const team = page.locator('[data-testid="team-page"]');
    await expect(team).toBeVisible();
    await team.evaluate((el, h) => {
        const wrap = document.createElement("div");
        wrap.setAttribute("data-testid", "team-tasks-drawn");
        wrap.innerHTML = h;
        el.appendChild(wrap);
        wrap.scrollIntoView({ block: "center" });
    }, html);
    await outline('[data-testid="team-tasks-drawn"]');
    await page.waitForTimeout(400);
    await page.screenshot({
        path: path.join(out, "team-tasks-on-team-page.png"),
    });
});

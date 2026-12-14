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
    await open(page, "Coder", "When it runs");
    await win(page)
        .getByRole("combobox", { name: "Runs", exact: true })
        .selectOption({ label: "Every day" });
    await save(page);
    await until(
        async () => ((await coder(page)).schedules || []).some((s) => s.cron),
        "a schedule saved"
    );
});

test("BS13 When it runs: add a trigger", async ({ app: { page } }) => {
    await open(page, "Coder", "When it runs");
    const n = (await coder(page)).subscriptions.length;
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
        async () => (await coder(page)).subscriptions.length === n + 1,
        "a trigger saved"
    );
});

test("BS14 When it runs: while paused", async ({ app: { page } }) => {
    await open(page, "Coder", "When it runs");
    await win(page)
        .getByRole("combobox", { name: "While it's paused" })
        .selectOption("drop");
    await save(page);
    await until(
        async () => (await coder(page)).whilePaused === "drop",
        "whilePaused drop"
    );
});

test("BS15 When it runs: a result", async ({ app: { page } }) => {
    await open(page, "Coder", "When it runs");
    await win(page)
        .getByRole("textbox", { name: "Result", exact: true })
        .fill("summary");
    await win(page)
        .getByRole("textbox", { name: "What it holds" })
        .fill("What it changed");
    await win(page).getByRole("button", { name: "Add result" }).click();
    await save(page);
    await until(
        async () => ((await coder(page)).publishes || []).length > 0,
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
    await open(page, "Coder");
    await win(page).getByRole("button", { name: "Pause", exact: true }).click();
    await until(
        async () =>
            ((await F.api(page, "bots.getPauseState")).bots || []).includes(
                FX.coder
            ),
        "Coder paused"
    );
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
    await open(app.page, "Coder");
    await win(app.page)
        .getByRole("button", { name: "Run now", exact: true })
        .click();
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
        await open(page, "Coder", item);
        await expect(
            win(page).getByRole("button", { name: item, exact: true }).first()
        ).toHaveAttribute("aria-current", "page");
    });
}

/**
 * The bot settings window, opened the way a user does: a bot step on the
 * Workflow (Coder). Page edits wait for the footer Save (bots.save); the
 * spending caps, Pause, Turn on, Run and Delete save at once.
 * See ACTIONS.md › Bot settings window.
 */
const path = require("path");
const F = require("./_flows");
const { test, expect, FX, until } = F;
const { stubMcpServer } = require("../helpers/mock-mcp-transport");

const win = (page) => page.locator('[data-testid="bot-page"]');
async function open(page, name = "Coder", item = null) {
    await F.openWorkflow(page);
    // A click shows the Step panel; Edit bot opens the window.
    await F.openStepBot(
        page,
        page
            .locator('[data-testid="workflow-step"]')
            .filter({
                hasText: new RegExp(`^\\s*\\d+\\s*${name}(\\s|⏸|\\d|$)`),
            })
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

test("BS1a Avatar and its color", async ({ app: { page } }) => {
    F.core.need("all-leads", "avatars (app-navigation NAV-014)");
    // Every lead starts with one of its own.
    const leads = (await F.api(page, "bots.list")).filter(
        (b) => b.role === "lead"
    );
    expect(leads.every((b) => b.avatar)).toBe(true);
    expect(new Set(leads.map((b) => b.avatar)).size).toBe(leads.length);
    await open(page, "Coder", "SOUL.md");
    const pick = (name) =>
        win(page)
            .getByRole("radio", { name, exact: true })
            .check({ force: true });
    await pick("Ghost");
    await pick("Red");
    await save(page);
    await until(
        async () => (await coder(page)).avatar === "ghost",
        "avatar saved"
    );
    expect((await coder(page)).avatarColor).toBe("red");
    await expect(
        win(page).locator('[data-character="ghost"][data-color="red"]').first()
    ).toBeVisible();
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

test("BS6 Strict", async ({ app: { page } }) => {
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

// The fixture has two GitHub accounts, trops and trops-reviewer.
test("BS28 One connection of each type", async ({
    app: { page, electronApp },
}) => {
    F.core.need(
        "one-provider-per-type",
        "a second connection of a type can't be ticked (DASH-353)"
    );
    const {
        plainKeychainIfMissing,
        seedProviders,
    } = require("../helpers/seed-fixture");
    await plainKeychainIfMissing(electronApp);
    await seedProviders(page);
    const before = (await coder(page)).mcpServers || [];
    await F.api(page, "bots.save", { id: FX.coder, mcpServers: [] });
    await F.reload(page);
    await open(page, "Coder", "Tools and permissions");
    const row = (name) =>
        win(page).locator(`[data-testid="service-${name}"]`).first();
    const box = (name) => row(name).getByRole("checkbox").first();
    await expect(box("trops-reviewer")).toBeEnabled();
    await box("trops").click();
    await expect(box("trops-reviewer")).toBeDisabled();
    await expect(row("trops-reviewer")).toContainText("Already uses Trops");
    // Another type isn't touched.
    await expect(box("personal")).toBeEnabled();
    await row("trops-reviewer").scrollIntoViewIfNeeded();
    await page.screenshot({
        path: path.join(__dirname, "report", "one-provider-per-type.png"),
    });
    await save(page);
    await until(
        async () => (await coder(page)).mcpServers.join() === "trops",
        "mcpServers is trops only"
    );

    // One saved with two (an older bot): both ticked, the second not used.
    await F.api(page, "bots.save", {
        id: FX.coder,
        mcpServers: ["trops", "trops-reviewer"],
    });
    await F.reload(page);
    await open(page, "Coder", "Tools and permissions");
    await expect(row("trops-reviewer")).toContainText(
        "Not used: already uses Trops"
    );
    await page.screenshot({
        path: path.join(__dirname, "report", "one-provider-per-type-two.png"),
    });
    await box("trops-reviewer").click();
    await save(page);
    await until(
        async () => (await coder(page)).mcpServers.join() === "trops",
        "the second one was unticked"
    );
    await F.api(page, "bots.save", { id: FX.coder, mcpServers: before });
});

test("BS29 Connect an app from a bot's tools: that bot has it ticked", async ({
    app: { page, electronApp },
}) => {
    F.core.need("connect-window", "the connect window (DASH-351)");
    const { plainKeychainIfMissing } = require("../helpers/seed-fixture");
    await plainKeychainIfMissing(electronApp);
    await stubMcpServer(electronApp, {
        match: { commandIncludes: "server-brave-search" },
        tools: [{ name: "search_web", inputSchema: { type: "object" } }],
        callResults: {},
    });
    await open(page, "Coder", "Tools and permissions");
    await win(page).getByPlaceholder("Find a service").fill("brave");
    await win(page)
        .getByRole("button", { name: "Connect Brave Search" })
        .click();
    const dialog = page.getByRole("dialog", { name: "Connect Brave Search" });
    await dialog.locator('input[type="password"]').first().fill("fixture-key");
    await dialog.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 15000 });
    await save(page);
    await until(
        async () =>
            ((await coder(page)).mcpServers || []).includes("Brave Search"),
        "Coder uses Brave Search"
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
    if (F.core.has("provider-profiles")) {
        const pick = async (name, option) => {
            await win(page).getByRole("button", { name, exact: true }).click();
            await page
                .getByRole("listbox")
                .last()
                .getByRole("option", { name: option })
                .click();
        };
        await pick("How much it thinks", /^High/);
        await pick("Answer length", /^Short/);
        await save(page);
        await until(async () => {
            const b = await coder(page);
            return b.thinking === "high" && b.answerLength === "short";
        }, "its thinking and answer length");
        return;
    }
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
    // In the bot window's title bar, for this one bot. A dash-core between
    // DASH-338 (2026-12-16) and 2026-12-27 has them only on the Workflow,
    // for the whole team.
    const inWindow =
        !F.core.has("bot-window-teams") || F.core.has("bot-window-pause");
    const paused = async () =>
        (await F.api(page, "bots.getPauseState")).bots || [];
    const before = await paused();
    await open(page, "Coder");
    if (inWindow) {
        await win(page)
            .getByRole("button", { name: "Pause", exact: true })
            .click();
    } else {
        await expect(
            win(page).getByRole("button", { name: "Pause", exact: true })
        ).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(win(page)).toBeHidden();
        await page.getByRole("button", { name: "Pause the workflow" }).click();
    }
    await until(
        async () => (await paused()).includes(FX.coder),
        "Coder paused"
    );
    // Only this bot: the rest of its team is as it was.
    if (inWindow)
        expect((await paused()).filter((id) => id !== FX.coder).sort()).toEqual(
            before.filter((id) => id !== FX.coder).sort()
        );
    if (inWindow)
        await win(page)
            .getByRole("button", { name: "Turn on", exact: true })
            .click();
    // "Resume the workflow", a worded "Resume" since DASH-337.
    else
        await page
            .getByRole("button", { name: /^Resume( the workflow)?$/ })
            .click();
    await until(
        async () => !(await paused()).includes(FX.coder),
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
    "Results it reports",
    "Setup and teardown",
    "Its own settings",
].entries()) {
    test(`BS24.${i + 1} Page opens: ${item}`, async ({ app: { page } }) => {
        if (item === "When it runs" && F.core.has("no-own-starts")) {
            // C3 (John 2026-12-17): no bot has it, a lead neither.
            await openBot(page, FX.cfLead);
            await expect(
                win(page).getByRole("button", { name: item, exact: true })
            ).toHaveCount(0);
            return;
        }
        if (item === "Results it reports")
            F.core.need("no-own-starts", "its own page since DASH-338");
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
    // "On" goes with its Pause (John, 2026-12-27).
    await expect(status).toHaveText(
        F.core.has("bot-window-pause")
            ? /^On · Step \d+ of .+ · you talk to it through /
            : /^Step \d+ of .+ · you talk to it through /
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

test("SM-B7 Results it reports: add a result; Wiring lists it, Shows offers its bot", async ({
    app: { page },
}) => {
    F.core.need(
        "no-own-starts",
        "Results it reports is its own bot window page (John 2026-12-17, DASH-338)"
    );
    // Mail summarizer (Inbox summary's Bot results widget shows its result).
    await openBot(page, FX.mail, "Results it reports");
    await win(page)
        .getByRole("textbox", { name: "Result", exact: true })
        .fill("Flow results");
    await win(page)
        .getByRole("textbox", { name: "What it holds" })
        .fill("What the flow found");
    await win(page).getByRole("button", { name: "Add result" }).click();
    await save(page);
    await until(
        async () =>
            ((await F.bot(page, FX.mail)).publishes || []).some(
                (p) => p.label === "Flow results"
            ),
        "the result saved to publishes"
    );
    // Wiring: the result is one of Mail summarizer's events.
    await F.reload(page);
    await F.home(page, "Inbox summary");
    await page.getByRole("button", { name: "Dashboard settings" }).click();
    const m = page.locator('[data-testid="dashboard-settings"]');
    await m
        .getByRole("button", { name: /^Wiring/ })
        .first()
        .click();
    await m.locator('[data-testid="listeners-page"]').waitFor();
    await expect(
        (
            await F.wiringEvents(m, "Mail summarizer")
        ).filter({
            hasText: /result\.flowResults|Flow results/i,
        })
    ).toHaveCount(1);
    // A widget's Shows offers Mail summarizer's result (Shows names a bot's
    // result, its Completed, not each named result).
    await page.keyboard.press("Escape");
    await F.reload(page);
    await F.home(page, "Inbox summary");
    const frame = page
        .locator('[data-testid="widget-frame"]')
        .filter({
            has: page.getByRole("button", {
                name: "Unread email summary widget menu",
            }),
        })
        .first();
    await frame.hover();
    await frame.getByRole("button", { name: /widget menu$/i }).click();
    await page
        .getByRole("menuitem", { name: /^Settings/ })
        .first()
        .click();
    await expect(
        page
            .getByRole("combobox", { name: "Shows" })
            .locator("option", { hasText: "Mail summarizer's result" })
    ).toHaveCount(1);
});

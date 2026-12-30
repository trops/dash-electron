/**
 * A step that opens in the Workflow (bot-teams TEAM-018 AC28–AC33) and where
 * Dash's messages go (app-navigation AC22). See ACTIONS.md › Steps that open.
 * Messages go to a stand-in chat app (helpers/fake-chat-mcp.cjs).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const F = require("./_flows");
const { plainKeychainIfMissing } = require("../helpers/seed-fixture");
const { test, expect, FX, until } = F;

const need = () =>
    F.core.need("step-flow", "a step that opens (TEAM-018 AC28)");
const step = (page, name) =>
    page
        .locator('[data-testid="workflow-step"]')
        .filter({ hasText: name })
        .first();
const block = (page, name) =>
    page
        .locator('[data-testid="workflow-step-block"]')
        .filter({ has: page.locator('[data-testid="workflow-step"]') })
        .filter({ hasText: name })
        .first();
const flow = (page) => page.locator('[data-testid="workflow-step-flow"]');
const details = (page) =>
    page.getByRole("complementary", { name: "Details", exact: true });
const card = (page, side) => page.locator(`[data-testid="workflow-${side}"]`);
const add = async (page, side, what) => {
    const c = card(page, side);
    await c
        .getByRole("button", { name: /^Add to On (success|failure)$/ })
        .click();
    await c.getByRole("button", { name: what }).click();
};
const prefs = (page) => F.api(page, "notifications.getPreferences");
const after = async (page, id) => (await F.bot(page, id)).after || {};

// The stand-in chat, connected; `sent()` reads what it got.
async function chat(electronApp, page) {
    // CI has no keychain, and a connection is saved encrypted.
    await plainKeychainIfMissing(electronApp);
    const file = path.join(
        fs.mkdtempSync(path.join(os.tmpdir(), "dash-chat-")),
        "sent.jsonl"
    );
    const saved = await F.api(
        page,
        "providers.saveProvider",
        F.APP_ID,
        "Test Chat",
        "test-chat",
        {},
        "mcp",
        {
            transport: "stdio",
            command: process.execPath,
            args: [path.join(__dirname, "../helpers/fake-chat-mcp.cjs"), file],
        },
        ["list_channels", "send_message", "read_thread"]
    );
    expect(saved && saved.error ? saved : null, "Test Chat saved").toBeNull();
    const listed = await F.api(page, "bots.listToolSources", null);
    expect(
        listed.map((s) => s.name),
        "the connections Dash offers"
    ).toContain("Test Chat");
    const sent = () =>
        fs.existsSync(file)
            ? fs.readFileSync(file, "utf8").trim().split("\n").map(JSON.parse)
            : [];
    // Someone's reply in the thread of the n-th message (from 1).
    sent.reply = (n, user, text) =>
        fs.appendFileSync(
            `${file}.replies`,
            `${JSON.stringify({
                ts: `${n}.${Date.now()}`,
                thread_ts: `${n}.0`,
                user,
                real_name: user,
                text,
            })}\n`
        );
    return sent;
}
async function addWay(page, channel) {
    const w = page.locator('[data-testid="add-way"]');
    await expect(w).toBeVisible();
    await w.locator("select").selectOption({ label: "Test Chat" });
    const who = w.getByRole("textbox", { name: /Channel/ });
    await expect(who).toBeVisible({ timeout: 20000 });
    await who.fill(channel);
    await w.getByRole("button", { name: "Add", exact: true }).click();
    return w;
}

test("SF1 A step opens with everything that happens in it", async ({
    app: { page },
}) => {
    need();
    await F.openWorkflow(page);
    await step(page, "Coder").click();
    for (const t of ["Does the work", "Lint passes", "If it fails"])
        await expect(flow(page)).toContainText(t);
    for (const t of ["On success", "On failure"])
        await expect(flow(page)).toContainText(t);
    // One at a time; again closes it.
    await step(page, "Triage").click();
    await expect(flow(page)).toHaveCount(1);
    await expect(block(page, "Triage")).toContainText("Does the work");
    await step(page, "Triage").click();
    await expect(flow(page)).toHaveCount(0);
});

test("SF2 A line of the open step shows its part at the right", async ({
    app: { page },
}) => {
    need();
    await F.openWorkflow(page);
    await step(page, "Coder").click();
    await flow(page)
        .getByRole("button", { name: /^On failure/ })
        .click();
    await expect(card(page, "fail")).toHaveAttribute("data-on", "true");
    await flow(page)
        .getByRole("button", { name: /^Lint passes/ })
        .click();
    await expect(
        page.locator('[data-testid="workflow-check-page"]')
    ).toBeVisible();
});

test("SF3 ‹ › go to the previous and next step", async ({ app: { page } }) => {
    need();
    await F.openWorkflow(page);
    await step(page, "Triage").click();
    const d = details(page);
    const back = d.getByRole("button", { name: /^Previous step/ });
    const next = d.getByRole("button", { name: /^Next step/ });
    await expect(back).toBeDisabled();
    await expect(d).toContainText(/Step 1 of \d/i);
    await next.click();
    await expect(d).toContainText(/Step 2 of \d/i);
    await expect(d).toContainText("Planner");
    await back.click();
    await expect(d).toContainText("Triage");
});

test("SF4 On failure: a message, and the lead", async ({ app: { page } }) => {
    need();
    await F.openWorkflow(page);
    await step(page, "Coder").click();
    await add(page, "fail", /^Send me a message/);
    await add(page, "fail", /^Tell the lead/);
    await until(
        async () =>
            ((await after(page, FX.coder)).fail || [])
                .map((a) => a.do)
                .sort()
                .join() === "lead,message",
        "both saved on Coder"
    );
    await expect(flow(page)).toContainText("Messages me (This Mac)");
    await expect(flow(page)).toContainText("Tells the lead");
    await card(page, "fail")
        .getByRole("button", { name: /^Remove.*lead/i })
        .click();
    await until(
        async () => ((await after(page, FX.coder)).fail || []).length === 1,
        "Tell the lead is off Coder"
    );
});

test("SF5 + Add new: a test message first, then it's ticked", async ({
    app: { electronApp, page },
}) => {
    need();
    const sent = await chat(electronApp, page);
    await F.openWorkflow(page);
    await step(page, "Coder").click();
    await add(page, "fail", /^Send me a message/);
    await card(page, "fail").getByRole("button", { name: "+ Add new" }).click();
    // A channel it can't reach: says why, adds nothing.
    const w = await addWay(page, "bad");
    await expect(w).toContainText("channel_not_found", { timeout: 20000 });
    expect((await prefs(page)).ways).toHaveLength(1);
    await w.getByRole("textbox", { name: /Channel/ }).fill("C-me");
    await w.getByRole("button", { name: "Add", exact: true }).click();
    await expect(w).toBeHidden({ timeout: 20000 });
    expect(sent().map((m) => m.channel_id)).toEqual(["C-me"]);
    const way = (await prefs(page)).ways.find((x) => x.kind === "connection");
    await until(
        async () =>
            (
                ((await after(page, FX.coder)).fail || [])[0]?.ways || []
            ).join() === `mac,${way.id}`,
        "both places saved"
    );
    await expect(flow(page)).toContainText("Messages me (This Mac, Test Chat)");
});

test("SF6 + Connect an app opens Connections and comes back", async ({
    app: { page },
}) => {
    need();
    await F.openWorkflow(page);
    await step(page, "Coder").click();
    await add(page, "fail", /^Send me a message/);
    await card(page, "fail").getByRole("button", { name: "+ Add new" }).click();
    await page.getByRole("button", { name: "+ Connect an app" }).click();
    const c = page.locator('[data-testid="connections-window"]');
    await expect(c).toContainText("Connections");
    await c.getByRole("button", { name: "Done", exact: true }).click();
    await expect(c).toBeHidden();
    await page
        .locator('[data-testid="add-way"]')
        .getByRole("button", { name: "Cancel" })
        .click();
    await expect(details(page)).toContainText("Coder");
});

test("SF7 If it fails: each choice says what it does", async ({
    app: { page },
}) => {
    need();
    await F.openWorkflow(page);
    await F.openBotCheck(page, "Coder", "Lint passes");
    const d = details(page);
    for (const [pick, says] of [
        ["Send back", /is told what failed and tries again/],
        ["Ask me", /The job waits for you/],
        ["Keep going", /as if it had passed/],
        ["Stop the job", /The job ends here/],
    ]) {
        await d.getByRole("radio", { name: pick, exact: true }).click();
        await expect(d).toContainText(says);
    }
});

test("SF8 Ask me in: where a stop asks", async ({
    app: { electronApp, page },
}) => {
    need();
    await chat(electronApp, page);
    await F.openWorkflow(page);
    await step(page, "Planner").click();
    await flow(page)
        .getByRole("button", { name: /^You approve the plan/ })
        .click();
    const d = details(page);
    await expect(d).toContainText("Ask me in");
    await d.getByRole("button", { name: "+ Add new" }).click();
    await addWay(page, "C-me");
    await until(async () => {
        const you = F.checkSteps(await F.bot(page, FX.planner)).find(
            (s) => s.kind === "you"
        );
        return (you.askIn || []).length === 2;
    }, "the stop asks in both");
});

test("SF9 Workflow complete: On success, On failure › + Add", async ({
    app: { page },
}) => {
    need();
    await F.openWorkflow(page);
    const row = page.locator('[data-testid="workflow-end"]');
    await expect(row).toContainText("Workflow complete");
    await F.pickRow(row);
    const saved = async () =>
        ((await F.teamSettings(page, FX.cf)) || {}).endActions;
    const fail = card(page, "end-fail");
    await expect(fail).toContainText("No actions");
    await add(page, "end-fail", /^Send me a message/);
    await until(
        async () => (await saved())?.fail?.[0]?.do === "message",
        "a message on failure saved"
    );
    await expect(row).toContainText("Messages me on failure");
    await expect(fail).toContainText("Send it to");
    await fail
        .getByRole("button", { name: "Remove Send me a message" })
        .click();
    await until(async () => (await saved()) === null, "taken off");
    await expect(fail).toContainText("No actions");
});

test("SF10 Settings › Notifications: where, what and when", async ({
    app: { electronApp, page },
}) => {
    need();
    await chat(electronApp, page);
    await F.openWorkflow(page);
    await F.pickRow(page.locator('[data-testid="workflow-end"]'));
    await details(page)
        .getByRole("button", { name: "Change", exact: true })
        .click();
    const s = page.getByRole("dialog").last();
    await s.getByRole("button", { name: /Add a way/ }).click();
    await expect(await addWay(page, "C-me")).toBeHidden({ timeout: 20000 });
    await s.getByRole("switch", { name: "A job finishes" }).click();
    await s.getByRole("switch", { name: "Only during set hours" }).click();
    await expect(s).toContainText(
        "then comes as one message at 9:00 AM, weekdays only"
    );
    await s
        .locator('[data-testid="settings-footer-actions"]')
        .getByRole("button", { name: "Save", exact: true })
        .click();
    await until(async () => {
        const p = await prefs(page);
        return p.when.finished && p.hours.on && p.ways.length === 2;
    }, "saved");
});

test("SF11 Approve by replying: on, and whose replies count", async ({
    app: { electronApp, page },
}) => {
    need();
    F.core.need("answer-by-reply", "answering by a reply (NAV AC22a)");
    const sent = await chat(electronApp, page);
    await F.openWorkflow(page);
    await F.pickRow(page.locator('[data-testid="workflow-end"]'));
    await details(page)
        .getByRole("button", { name: "Change", exact: true })
        .click();
    const s = page.getByRole("dialog").last();
    await s.getByRole("button", { name: /Add a way/ }).click();
    await expect(await addWay(page, "C-me")).toBeHidden({ timeout: 20000 });
    const sw = s.getByRole("switch", {
        name: "Approve by replying in Test Chat",
    });
    await expect(sw).not.toBeChecked();
    await sw.click();
    await s
        .locator('[data-testid="settings-footer-actions"]')
        .getByRole("button", { name: "Save", exact: true })
        .click();
    await expect(s).toContainText("Almost on: Dash sent a message to C-me.", {
        timeout: 20000,
    });
    expect(sent()[1].text).toContain("Is this you?");
    const user = async () =>
        (await prefs(page)).ways.find((w) => w.kind !== "mac").replies.user;
    expect(await user()).toBeNull();
    sent.reply(2, "Sam", "ok");
    // Dash looks about every 15 seconds.
    await expect(s).toContainText("Only replies from Sam count.", {
        timeout: 40000,
    });
    expect((await user()).id).toBe("Sam");
    expect(sent()[2]).toMatchObject({ thread_ts: "2.0" });
});

test("SF12 A stop: Must be approved in Dash", async ({ app: { page } }) => {
    need();
    F.core.need("answer-by-reply", "a stop kept to Dash (AC31a)");
    await F.openWorkflow(page);
    await step(page, "Planner").click();
    await flow(page)
        .getByRole("button", { name: /^You approve the plan/ })
        .click();
    const sw = details(page).getByRole("switch", {
        name: "Must be approved in Dash",
    });
    await expect(sw).not.toBeChecked();
    await sw.click();
    await until(
        async () =>
            F.checkSteps(await F.bot(page, FX.planner)).find(
                (x) => x.kind === "you"
            ).dashOnly === true,
        "saved on the stop"
    );
});

// TEAM-018 AC35-AC37: a helper bot (named jobs, no AI) and its steps.
const withHelper = (page) =>
    F.api(page, "bots.save", {
        name: "Tickets",
        workspaceId: FX.cf,
        enabled: true,
        icon: "ticket",
        jobs: [
            {
                id: "move",
                name: "Move the ticket to…",
                says: "Moves the ticket to {with.status}",
                params: [
                    {
                        key: "status",
                        label: "Status",
                        options: ["In Progress", "Done"],
                    },
                ],
                steps: [
                    { name: "move", run: "true", note: "Moves the ticket" },
                ],
            },
        ],
    });
const jobSteps = async (page, id) =>
    (await F.api(page, "bots.list")).filter(
        (b) => b.doesJob && b.doesJob.bot === id
    );

test("SF13 A helper's job as a step: its job, status and On failure", async ({
    app: { page },
}) => {
    F.core.need("helper-steps", "helper bots (TEAM-018 AC36)");
    const helper = await withHelper(page);
    await F.openWorkflow(page);
    await page
        .getByRole("button", { name: "Add a step at the end", exact: true })
        .click();
    await page.getByRole("menuitem", { name: "A bot does work" }).click();
    await page
        .locator('[data-testid="workflow-new-step"]')
        .getByRole("button", { name: "Use Tickets here" })
        .click();
    await until(
        async () => (await jobSteps(page, helper.id)).length === 1,
        "a step of its own on the line"
    );
    await expect(step(page, "Tickets")).toContainText("No AI");
    await page
        .getByLabel("Status", { exact: true })
        .selectOption({ label: "Done" });
    await until(
        async () =>
            (await jobSteps(page, helper.id))[0].doesJob.with.status === "Done",
        "the status is saved"
    );
    await expect(step(page, "Tickets")).toContainText(
        "Moves the ticket to Done"
    );
    await page.getByLabel("If it fails").selectOption({ label: "Carry on" });
    await until(
        async () =>
            (await jobSteps(page, helper.id))[0].doesJob.ifFails === "continue",
        "Carry on is saved"
    );
});

test("SF14 Edit bot on a helper's step opens What it does", async ({
    app: { page },
}) => {
    F.core.need("helper-steps", "helper bots (TEAM-018 AC35)");
    await withHelper(page);
    await F.openWorkflow(page);
    await page
        .getByRole("button", { name: "Add a step at the end", exact: true })
        .click();
    await page.getByRole("menuitem", { name: "A bot does work" }).click();
    await page
        .locator('[data-testid="workflow-new-step"]')
        .getByRole("button", { name: "Use Tickets here" })
        .click();
    await page.getByRole("button", { name: "Edit bot", exact: true }).click();
    const w = page.locator('[data-testid="bot-page"]');
    await expect(w.getByTestId("helper-job-move")).toContainText(
        "Move the ticket to…"
    );
    await expect(
        w.getByText("Moves the ticket", { exact: true }),
        "its steps in words"
    ).toBeVisible();
    await expect(w.getByTestId("bot-page-status")).toContainText("No AI");
});

test("SF15 A step's sentence is written in its panel", async ({
    app: { page },
}) => {
    F.core.need("helper-steps", "a sentence on each step (TEAM-018 AC37)");
    await F.openWorkflow(page);
    await step(page, "Triage").click();
    const box = page.getByLabel("What this step does, in one sentence");
    await box.fill("Reads the ticket first");
    await box.blur();
    await until(
        async () =>
            (await F.bot(page, FX.triage)).says === "Reads the ticket first",
        "saved on the bot"
    );
    await expect(step(page, "Triage")).toContainText("Reads the ticket first");
});

// ---- making a No AI bot (TEAM-018 AC38-AC40) -------------------------------
const create = (page) => F.createWindow(page);
async function noAiDoor(page) {
    await F.openWorkflow(page);
    await page
        .getByRole("button", { name: "Add a step at the end", exact: true })
        .click();
    await page
        .getByRole("menuitem", { name: "A bot does work", exact: true })
        .click();
    await F.makeNewBot(page);
    await create(page)
        .getByRole("button", { name: /^No AI/ })
        .click();
}
const saved = async (page, name) =>
    (await F.api(page, "bots.list")).find((b) => b.name === name && b.jobs);

test("SF16 A No AI bot from its steps: a connection, a step, its blanks, and it's on the line", async ({
    app: { page, electronApp },
}) => {
    F.core.need("no-ai-bot", "making a No AI bot (TEAM-018 AC38)");
    const sent = await chat(electronApp, page);
    await noAiDoor(page);
    const w = create(page);
    await w.getByRole("button", { name: /^Pick the steps yourself/ }).click();
    await w.getByLabel("Name", { exact: true }).fill("Announcer");
    await w.getByLabel("Its first job").fill("Say it's done");
    await w.getByLabel("Works with").selectOption({ label: "Test Chat" });
    await w.getByRole("button", { name: "Add a step" }).click();
    await w
        .getByRole("group", { name: "Changes something" })
        .getByRole("button", { name: /^Add Send/ })
        .click();
    await expect(
        w.getByRole("button", { name: "Save bot" }),
        "off until its blanks are filled"
    ).toBeDisabled();
    await w
        .getByLabel("Channel id comes from")
        .selectOption({ label: "Chosen in the workflow" });
    await w.getByLabel("Channel id choices").fill("C1, C2");
    await w
        .getByLabel("Text comes from")
        .selectOption({ label: "From the job" });
    await w
        .getByLabel("Text", { exact: true })
        .selectOption({ label: "The ticket's title" });
    await w.getByRole("button", { name: "Save bot" }).click();
    await expect(w.getByText("Announcer is made")).toBeVisible();
    await w.getByRole("button", { name: "Done", exact: true }).click();
    const bot = await saved(page, "Announcer");
    expect(bot.mcpServers).toEqual(["Test Chat"]);
    expect(bot.jobs[0].params).toEqual([
        { key: "channel_id", label: "Channel id", options: ["C1", "C2"] },
    ]);
    expect(bot.jobs[0].steps[0]).toMatchObject({
        tool: "Test Chat › send_message",
        args: { channel_id: "{with.channel_id}", text: "{item.title}" },
    });
    await until(
        async () => (await jobSteps(page, bot.id)).length === 1,
        "it's the step that asked for it"
    );
    await expect(step(page, "Announcer")).toContainText("No AI");
    expect(sent(), "making it sends nothing").toHaveLength(0);
});

test("SF17 Describe it, read it, test it: a change waits for Do it for real", async ({
    app: { page, electronApp },
}) => {
    F.core.need("no-ai-bot", "testing a job (TEAM-018 AC40)");
    const sent = await chat(electronApp, page);
    await noAiDoor(page);
    const w = create(page);
    await w.getByRole("button", { name: /^Describe it/ }).click();
    await w.getByLabel("Describe the bot").fill("Post the ticket's title");
    await w.getByRole("button", { name: "Write the steps" }).click();
    await expect(w.getByText("Here's what it will do")).toBeVisible({
        timeout: 30000,
    });
    await expect(w.getByText("Changes something")).toBeVisible();
    await w.getByRole("button", { name: "Test it" }).click();
    await w.getByLabel("The ticket's title").fill("Fix the door");
    await w.getByRole("button", { name: "Test it" }).click();
    const real = w.getByRole("button", { name: /^Do it for real/ });
    await expect(real).toBeVisible({ timeout: 20000 });
    await expect(w.getByTestId("tried-1")).toContainText("Fix the door");
    expect(sent(), "nothing sent yet").toHaveLength(0);
    await real.click();
    await expect(w.getByText("Done for real")).toBeVisible({ timeout: 20000 });
    expect(sent()).toEqual([{ channel_id: "C1", text: "Fix the door" }]);
    await w.getByRole("button", { name: "Save bot" }).click();
    await expect(w.getByText("Poster is made")).toBeVisible();
    expect((await saved(page, "Poster")).jobs[0].id).toBe("post");
    expect(sent(), "saving it sends nothing more").toHaveLength(1);
});

test("SF18 Work that needs AI each time is said, and goes to Uses AI with the same words", async ({
    app: { page },
}) => {
    F.core.need("no-ai-bot", "making a No AI bot (TEAM-018 AC38)");
    await noAiDoor(page);
    const w = create(page);
    await w.getByRole("button", { name: /^Describe it/ }).click();
    await w.getByLabel("Describe the bot").fill("Read it and decide");
    await w.getByRole("button", { name: "Write the steps" }).click();
    await w
        .getByRole("button", { name: "Make it with AI" })
        .click({ timeout: 30000 });
    await expect(w.locator('[data-testid="lead-workspace"]')).toBeVisible();
    await expect(
        w.locator("textarea").filter({ hasText: "Read it and decide" })
    ).toBeVisible();
});

test("SF19 A job's steps on the bot's page: edited without code, then as code", async ({
    app: { page },
}) => {
    F.core.need("no-ai-bot", "a job's steps without code (TEAM-018 AC39)");
    const helper = await withHelper(page);
    await F.openWorkflow(page);
    await page
        .getByRole("button", { name: "Add a step at the end", exact: true })
        .click();
    await page.getByRole("menuitem", { name: "A bot does work" }).click();
    await page
        .locator('[data-testid="workflow-new-step"]')
        .getByRole("button", { name: "Use Tickets here" })
        .click();
    await page.getByRole("button", { name: "Edit bot", exact: true }).click();
    const w = page.locator('[data-testid="bot-page"]');
    await w.getByRole("button", { name: /^Edit Move the ticket/ }).click();
    await w.getByRole("button", { name: /^Step 1:/ }).click();
    await w.getByLabel("Command", { exact: true }).fill("echo moved");
    await w.getByLabel("If it fails").selectOption({ label: "Carry on" });
    await w.getByRole("button", { name: "Add a step" }).click();
    await w.getByRole("button", { name: "Add Run a command" }).click();
    await w.getByLabel("Command", { exact: true }).fill("echo done");
    await w.getByRole("button", { name: "Edit as code" }).click();
    await expect(w.getByLabel("Its steps")).toHaveValue(/echo moved/);
    await w.getByRole("button", { name: "Save", exact: true }).click();
    await until(
        async () => (await F.bot(page, helper.id)).jobs[0].steps.length === 2,
        "the job is saved"
    );
    const { steps } = (await F.bot(page, helper.id)).jobs[0];
    expect(steps[0]).toEqual({
        name: "move",
        run: "echo moved",
        note: "Moves the ticket",
        ifFails: "continue",
    });
    expect(steps[1].run).toBe("echo done");
});

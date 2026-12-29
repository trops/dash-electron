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

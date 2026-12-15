/**
 * Add bot (NewBotModal) and Add bot via the lead. See ACTIONS.md › Add bot.
 * The Test a new bot needs before Create runs on the fake Claude CLI.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

const modal = (page) => page.locator('[data-testid="new-bot-modal"]');
// + Add bot left the dashboard (DASH-329): a user adds a bot with the
// Workflow's + › A bot does work › make a new one (the bot lands at that
// step on Create bot). CB2 (the command bar) still opens it over the
// dashboard.
async function open(page) {
    if (F.core.has("workflow-path")) {
        await F.openWorkflow(page);
        await page
            .getByRole("button", { name: "Add a step at the end", exact: true })
            .click();
        await page
            .getByRole("menuitem", { name: "A bot does work", exact: true })
            .click();
        await page.getByRole("button", { name: "make a new one" }).click();
        // DASH-337: it opens the Create window; its blank bot is the form.
        if (F.core.has("create-window"))
            await F.createWindow(page)
                .getByRole("button", { name: /^A blank bot/ })
                .click();
    } else {
        await F.home(page);
        await page
            .locator('[data-testid="team-strip"]')
            .getByRole("button", { name: "+ Add bot" })
            .click();
    }
    await expect(modal(page)).toBeVisible();
}
async function fillAndTest(page, name) {
    await F.fillNameAndSoul(modal(page), name, "Made by the flow suite.");
    // Leave the field so the form takes the text before testing.
    await modal(page).getByRole("textbox", { name: "SOUL.md" }).press("Tab");
    await modal(page)
        .getByRole("button", { name: /^Test( again)?$/ })
        .click();
    await expect(
        modal(page).getByRole("button", { name: "Create bot" })
    ).toBeEnabled({ timeout: 30000 });
}

test("AB1 make a new one opens Add bot", async ({ app: { page } }) => {
    await open(page);
});

test("AB2 A template fills the form", async ({ app: { page } }) => {
    await open(page);
    await modal(page)
        .locator('[data-testid="bot-templates"]')
        .getByRole("button", { name: /^Writes docs/ })
        .click();
    await expect(
        modal(page).getByRole("textbox", { name: "Name", exact: true })
    ).not.toHaveValue("");
});

test("AB3 Every step opens", async ({ app: { page } }) => {
    await open(page);
    for (const [label, key] of [
        ["Skills", "skills"],
        ["Tools and permissions", "tools"],
        ["Commands", "cmds"],
        ["Model", "model"],
        ["Name and SOUL.md", "soul"],
    ]) {
        await modal(page)
            .getByRole("button", { name: new RegExp(`^${label}`) })
            .first()
            .click();
        await expect(
            modal(page).locator(`[data-testid="new-bot-step-${key}"]`),
            label
        ).toBeVisible();
    }
});

test("AB4 Test, then Create bot", async ({ app }) => {
    const { page } = app;
    await open(page);
    await fillAndTest(page, "Flow Bot");
    expect(app.runs().length, "the test ran on the fake CLI").toBeGreaterThan(
        0
    );
    await modal(page).getByRole("button", { name: "Create bot" }).click();
    let b;
    await until(
        async () =>
            (b = (
                await F.api(page, "bots.list")
            ).find((x) => x.name === "Flow Bot")),
        "the bot is saved"
    );
    const full = await F.bot(page, b.id);
    expect(String(full.workspaceId)).toBe(FX.cf);
    expect(full.instructions).toBe("Made by the flow suite.");
    if (F.core.has("create-window")) {
        // DASH-337: Create's made screen, then Done (no window opens).
        await expect(
            F.createWindow(page).getByText("Flow Bot is made")
        ).toBeVisible();
        await F.createWindow(page)
            .getByRole("button", { name: "Done", exact: true })
            .click();
    } else
        await expect(
            page.locator('[data-testid="bot-page"]'),
            "its window opens"
        ).toBeVisible();
    if (F.core.has("workflow-path"))
        await expect(
            page
                .locator('[data-testid="workflow-step"]')
                .filter({ hasText: "Flow Bot" }),
            "the new bot is a step where make a new one was picked"
        ).toHaveCount(1);
});

test("AB5 Show its results on the dashboard", async ({ app: { page } }) => {
    await open(page);
    await expect(
        modal(page).getByRole("checkbox", { name: /^Show its results on/ })
    ).toBeChecked();
    await fillAndTest(page, "Flow Bot");
    await modal(page).getByRole("button", { name: "Create bot" }).click();
    await until(
        async () =>
            F.allItems(await F.workspace(page, FX.cf)).some(
                (i) => i.type === "widget"
            ),
        "a results widget on Code Factory"
    );
});

test("AB6 Close with edits asks and keeps the form in Recent", async ({
    app: { page },
}) => {
    await open(page);
    const before = ((await F.api(page, "bots.listCreateRecent")) || []).length;
    await modal(page)
        .getByRole("textbox", { name: "Name", exact: true })
        .fill("Half a bot");
    await modal(page)
        .getByRole("button", { name: "Close", exact: true })
        .first()
        .click();
    await expect(page.getByText("Close without creating it?")).toBeVisible();
    await page
        .getByRole("button", { name: "Close", exact: true })
        .last()
        .click();
    await expect(modal(page)).toBeHidden();
    expect(
        (await F.api(page, "bots.list")).some((b) => b.name === "Half a bot")
    ).toBe(false);
    await until(
        async () =>
            ((await F.api(page, "bots.listCreateRecent")) || []).length >
            before,
        "the form kept in Recent"
    );
});

test("AB7 Let Planner walk me through it opens the lead", async ({
    app: { page },
}) => {
    F.core.before(
        "create-window",
        "Let Planner walk me through it is gone; Ask AI is a way in Create (DASH-337, mark 70)"
    );
    await open(page);
    await modal(page)
        .getByRole("button", { name: /walk me through it/ })
        .click();
    await expect(page.locator('[data-testid="planner-rail"]')).toBeVisible();
});

test("AB8 Via the lead: answer its questions, Create <Name>", async () => {
    test.skip(
        true,
        "needs scripted lead answers (question cards, a bot draft) from the fake CLI; not written yet"
    );
});

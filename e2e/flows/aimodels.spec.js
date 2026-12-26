/**
 * Settings › the window and menu, and Settings › AI models (DASH-343, the
 * screen map's Settings boards). See ACTIONS.md › "Settings › the window
 * and menu (DASH-343)" and "Settings › AI models (DASH-343)".
 *
 * Every saved result is read back through window.mainApi. Nothing reaches
 * a model: ANTHROPIC_BASE_URL points nowhere and the key typed here is a
 * made-up test value.
 */
const F = require("./_flows");
const {
    plainKeychainIfMissing,
    seedProviders,
} = require("../helpers/seed-fixture");
const { test, expect, until } = F;

const nav = (page) => page.locator('nav[aria-label="Settings sections"]');
const item = (page, name) =>
    nav(page)
        .getByRole("button", { name: new RegExp(`^${name}`) })
        .first();
async function open(page, name) {
    await F.home(page);
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await expect(nav(page)).toBeVisible();
    if (name) await item(page, name).click();
}
const footer = (page) =>
    page.locator('[data-testid="settings-footer-actions"]');
const save = (page) =>
    footer(page).getByRole("button", { name: "Save", exact: true });
const settings = async (page) =>
    ((await F.api(page, "bots.getSettings")) || {}).ai || {};
// A model picker (dash-react's SelectInput with descriptions: a button
// and a listbox): opens it and picks the first option matching `re`.
async function pickModel(page, button, re) {
    await button.click();
    await page
        .getByRole("listbox")
        .last()
        .getByRole("option", { name: re })
        .first()
        .click();
}
// A made-up key (never a real one); the app only stores it.
const TEST_KEY = "sk-ant-e2e-not-a-real-key-0000";
async function saveTestKey(page, electronApp) {
    // Linux CI has no keychain: the app couldn't seal the key.
    await plainKeychainIfMissing(electronApp);
    await page
        .getByLabel("Anthropic API key", { exact: true })
        .first()
        .fill(TEST_KEY);
    await page.getByRole("button", { name: "Save key" }).click();
    await expect(page.getByText("Key saved").first()).toBeVisible();
}

test.beforeEach(() => {
    F.core.need("ai-models-board", "Settings window and AI models (DASH-343)");
});

test("SM-S1 The menu's groups and their order; Spending and Activity log open their views", async ({
    app: { page },
}) => {
    await open(page);
    for (const g of [
        "Capabilities",
        "What you build",
        "What's happening",
        "How Dash behaves",
    ])
        await expect(nav(page).getByText(g, { exact: true })).toBeVisible();
    // Every page, top to bottom, in the owner's order (2026-12-26).
    const tops = [];
    for (const name of [
        "AI models",
        "Connections",
        "Skills",
        "Dashboards",
        "Bots & teams",
        "Widgets",
        "Themes",
        "Workflow checks",
        "Jobs",
        "Issues",
        "Spending",
        "Activity log",
        "Permissions & approvals",
        "Notifications",
        "Account & app",
        "Profiles",
    ])
        tops.push((await item(page, name).boundingBox()).y);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    await expect(nav(page).getByText("What bots can use")).toHaveCount(0);
    // Spending opens Bots & teams on its Spending view, marked in the menu.
    await item(page, "Spending").click();
    await expect(item(page, "Spending")).toHaveAttribute(
        "aria-current",
        "page"
    );
    await expect(
        page.getByRole("heading", { name: "Spending", level: 1 })
    ).toBeVisible();
    await item(page, "Activity log").click();
    await expect(item(page, "Activity log")).toHaveAttribute(
        "aria-current",
        "page"
    );
    await expect(
        page.getByRole("heading", { name: "Activity log", level: 1 })
    ).toBeVisible();
    // Bots & teams itself opens the page, not the last view.
    await item(page, "Bots & teams").click();
    await expect(item(page, "Bots & teams")).toHaveAttribute(
        "aria-current",
        "page"
    );
    await expect(
        page.getByRole("heading", { name: "Activity log", level: 1 })
    ).toHaveCount(0);
});

test("SM-S2 Search settings sits at the top of the menu", async ({
    app: { page },
}) => {
    await open(page);
    const search = page
        .getByRole("textbox", { name: "Search settings" })
        .or(page.getByRole("searchbox", { name: "Search settings" }))
        .first();
    await search.fill("audit");
    await page.keyboard.press("Enter");
    await expect(item(page, "Activity log")).toHaveAttribute(
        "aria-current",
        "page"
    );
});

test("SM-M3 Save key, then Replace key › Cancel", async ({
    app: { page, electronApp },
}) => {
    await open(page, "AI models");
    await saveTestKey(page, electronApp);
    await until(
        async () =>
            JSON.stringify(
                await F.api(page, "providers.listProviders", F.APP_ID)
            ).includes("Anthropic (AI Assistant)"),
        "the key's provider saved"
    );
    await F.reload(page);
    await open(page, "AI models");
    await expect(page.getByText("Key saved").first()).toBeVisible();
    await page.getByRole("button", { name: "Replace key" }).first().click();
    await expect(page.getByLabel("New key", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByText("Key saved").first()).toBeVisible();
});

test("SM-M1 Run AI with your API key: the dialog names the connector bots; SM-M2 cheaper defaults", async ({
    app: { page, electronApp },
}) => {
    // The fixture's accounts, Gmail (Claude) among them (Mail summarizer's
    // LLM connector), saved through the running app.
    await plainKeychainIfMissing(electronApp);
    await seedProviders(page);
    await open(page, "AI models");
    await saveTestKey(page, electronApp);
    await page.getByRole("radio", { name: /Anthropic API key/ }).click();
    const dlg = page.getByRole("dialog").last();
    await expect(dlg.getByText("Run AI with your API key?")).toBeVisible();
    // 42: Mail summarizer uses the Gmail (Claude) connector.
    await expect(
        dlg.getByText(/An API key has no LLM connectors\. Mail summarizer/)
    ).toBeVisible();
    await expect(dlg.getByText(/uses Gmail \(Claude\)/)).toBeVisible();
    const cheaper = dlg.getByRole("checkbox", {
        name: /Use cheaper defaults/,
    });
    const offered = (await cheaper.count()) > 0;
    if (offered && !(await cheaper.isChecked())) await cheaper.check();
    await dlg.getByRole("button", { name: "Use my API key" }).click();
    await until(
        async () => (await settings(page)).backend === "api",
        "backend is the API key"
    );
    if (offered) {
        const ai = await settings(page);
        expect(JSON.stringify(ai.defaults && ai.defaults.bots)).toMatch(
            /haiku|fast/i
        );
    }
});

test("SM-M4 Run AI with your subscription", async ({
    app: { page, electronApp },
}) => {
    await open(page, "AI models");
    await saveTestKey(page, electronApp);
    await page.getByRole("radio", { name: /Anthropic API key/ }).click();
    await page
        .getByRole("dialog")
        .last()
        .getByRole("button", { name: "Use my API key" })
        .click();
    await until(
        async () => (await settings(page)).backend === "api",
        "on the API key"
    );
    await page.getByRole("radio", { name: /Your Claude subscription/ }).click();
    await until(
        async () => (await settings(page)).backend === "subscription",
        "back on the subscription"
    );
});

test("SM-M5 Default models: a job's model and style, Save", async ({
    app: { page },
}) => {
    await open(page, "AI models");
    await pickModel(
        page,
        page.getByRole("button", { name: "Create · Scout model" }),
        /Sonnet/
    );
    await page
        .getByRole("combobox", { name: "Create · Scout style" })
        .selectOption("thorough");
    await save(page).click();
    await until(async () => {
        const d = ((await settings(page)).defaults || {}).scout || {};
        return /sonnet/i.test(d.model || "") && d.style === "thorough";
    }, "Scout's model and style saved");
});

test("SM-M7 Bot models: tick bots, Model for the selected bots, Apply", async ({
    app: { page },
}) => {
    await open(page, "AI models");
    await page
        .getByRole("button", { name: /^Review all \d+ bots/ })
        .first()
        .click();
    const list = page.locator('[data-testid="bot-models"]');
    await expect(
        list.getByRole("heading", { name: "Bot models", level: 1 })
    ).toBeVisible();
    // The board's picker is always there, greyed until a bot is ticked.
    const bulk = list.getByRole("button", {
        name: "Model for the selected bots",
    });
    await expect(bulk).toBeDisabled();
    const rows = list.locator('[data-testid^="bot-models-row-"]');
    const first = rows.first();
    const id = (await first.getAttribute("data-testid")).replace(
        "bot-models-row-",
        ""
    );
    await first.getByRole("checkbox").first().check();
    await expect(bulk).toBeEnabled();
    await pickModel(page, bulk, /Haiku/);
    await list.getByRole("button", { name: "Apply to 1" }).click();
    await until(
        async () =>
            /haiku/i.test(((await F.api(page, "bots.get", id)) || {}).model),
        "the bot's model saved"
    );
    await list.getByRole("button", { name: "‹ AI models" }).click();
    await expect(
        page.getByRole("heading", { name: "AI models", level: 1 })
    ).toBeVisible();
});

test("SM-M8 Spending limits: All AI together, Save", async ({
    app: { page },
}) => {
    await open(page, "AI models");
    await page
        .getByRole("textbox", { name: /^All AI together/ })
        .or(page.getByRole("spinbutton", { name: /^All AI together/ }))
        .first()
        .fill("42");
    await save(page).click();
    // All AI together is the global budget (bots.setBudget), read back in
    // the spending summary.
    await until(
        async () =>
            ((await F.api(page, "bots.spendingSummary")) || {}).overall
                ?.budget === 42,
        "the budget saved"
    );
});

test("SM-M9 Run limits: Steps per run, Save", async ({ app: { page } }) => {
    await open(page, "AI models");
    await page
        .getByRole("textbox", { name: /^Steps per run · bots and leads/ })
        .or(
            page.getByRole("spinbutton", {
                name: /^Steps per run · bots and leads/,
            })
        )
        .first()
        .fill("13");
    await save(page).click();
    await until(
        async () => (await settings(page)).limits.steps === 13,
        "steps per run saved"
    );
});

test("SM-M10 Discard: nothing saved", async ({ app: { page } }) => {
    await open(page, "AI models");
    const before = JSON.stringify(await settings(page));
    await page
        .getByRole("textbox", { name: /^Time per run/ })
        .or(page.getByRole("spinbutton", { name: /^Time per run/ }))
        .first()
        .fill("33");
    await footer(page)
        .getByRole("button", { name: "Discard", exact: true })
        .click();
    await page.waitForTimeout(500);
    expect(JSON.stringify(await settings(page))).toBe(before);
});

test("SM-M6 Check now", async () => {
    test.skip(
        true,
        "Check now asks Anthropic for the model list (network); no stub yet"
    );
});

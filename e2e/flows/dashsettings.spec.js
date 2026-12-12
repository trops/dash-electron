/**
 * Dashboard settings (the ⚙ on a dashboard). The brief lives on the
 * Workflow (workflow F1); wiring is the Listeners page.
 * See ACTIONS.md › Dashboard settings.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

const WIDGETS = "Code Factory (Dash widgets)";
const modal = (page) => page.locator('[data-testid="dashboard-settings"]');
async function open(page, item, dash = WIDGETS) {
    await F.home(page, dash);
    await page.getByRole("button", { name: "Dashboard settings" }).click();
    await expect(modal(page)).toBeVisible();
    if (item)
        await modal(page)
            .getByRole("button", { name: new RegExp(`^${item}`) })
            .first()
            .click();
}
const save = (page) =>
    modal(page).getByRole("button", { name: "Save", exact: true }).click();

const PAGES = [
    "Providers",
    "Listeners",
    "Notifications",
    "Widgets",
    "Permissions",
    "Bots",
    "Dependencies",
];
for (const [i, p] of PAGES.entries()) {
    test(`DS1.${i + 1} Page opens: ${p}`, async ({ app: { page } }) => {
        await open(page, p);
        await expect(
            modal(page).locator(
                `[data-testid="dashboard-settings-${p.toLowerCase()}"]`
            )
        ).toBeVisible();
    });
}

test("DS2 Listeners: wire a widget to an event", async ({ app: { page } }) => {
    await open(page, "Listeners");
    const box = modal(page)
        .getByRole("checkbox", { name: / listens to / })
        .first();
    test.skip(
        !(await box.isVisible().catch(() => false)),
        "the fixture's widgets publish no events to listen to"
    );
    const before = JSON.stringify(
        F.allItems(await F.workspace(page, FX.widgets)).map((i) => i.listeners)
    );
    await box.click();
    await save(page);
    await until(
        async () =>
            JSON.stringify(
                F.allItems(await F.workspace(page, FX.widgets)).map(
                    (i) => i.listeners
                )
            ) !== before,
        "a listener saved"
    );
});

test("DS3 Listeners: the workflow starts on an event", async ({
    app: { page },
}) => {
    await open(page, "Listeners", "Code Factory");
    const box = modal(page)
        .getByRole("checkbox", { name: / starts on / })
        .first();
    test.skip(
        !(await box.isVisible().catch(() => false)),
        "Code Factory has no widget events in the fixture"
    );
    const n = (await F.bot(page, FX.triage)).subscriptions.length;
    await box.click();
    await save(page);
    await until(
        async () => (await F.bot(page, FX.triage)).subscriptions.length > n,
        "a trigger on the first bot"
    );
});

test("DS4 Notifications: a widget's switch", async ({ app: { page } }) => {
    await open(page, "Notifications");
    const sw = modal(page).getByRole("switch").first();
    test.skip(
        !(await sw.isVisible().catch(() => false)),
        "the fixture's widgets declare no notifications"
    );
    const was = await sw.getAttribute("aria-checked");
    await sw.click();
    await expect(sw).not.toHaveAttribute("aria-checked", was);
    await F.reload(page);
    await open(page, "Notifications");
    await expect(
        modal(page).getByRole("switch").first(),
        "kept after reload"
    ).not.toHaveAttribute("aria-checked", was);
});

test("DS5 Widgets: change a widget's setting", async ({ app: { page } }) => {
    await open(page, "Widgets");
    const field = modal(page)
        .locator('[data-testid="dashboard-settings-widgets"]')
        .locator("input[type=text], input:not([type]), textarea, select")
        .first();
    test.skip(
        !(await field.isVisible().catch(() => false)),
        "the fixture's widgets have no settings here"
    );
    const before = JSON.stringify(
        F.allItems(await F.workspace(page, FX.widgets)).map((i) => i.userPrefs)
    );
    if ((await field.evaluate((e) => e.tagName)) === "SELECT") {
        const v = await field
            .locator("option")
            .evaluateAll(
                (os) => (os.find((o) => !o.disabled && !o.selected) || {}).value
            );
        await field.selectOption(v);
    } else {
        await field.fill("flow suite");
        await field.blur();
    }
    await save(page);
    await until(
        async () =>
            JSON.stringify(
                F.allItems(await F.workspace(page, FX.widgets)).map(
                    (i) => i.userPrefs
                )
            ) !== before,
        "userPrefs saved"
    );
});

test("DS6 Permissions: allow / revoke", async () => {
    test.skip(true, "the fixture's widgets declare no MCP tools");
});

// ---- Bots page ----------------------------------------------------------------------
const botsPage = (page) =>
    modal(page).locator('[data-testid="dashboard-settings-bots"]');
const botWin = (page) => page.locator('[data-testid="bot-page"]');
const closeBotWin = (page) =>
    botWin(page)
        .getByRole("button", { name: "Close", exact: true })
        .first()
        .click();

// DS7: "Open workflow" (was "Open in Bots view", dash-core #1132, DASH-323)
// opens only the Workflow screen. It first opens a bot the way the Bot
// monitor / a bot widget's "Open in Bots view" does (the
// dash:open-bots-view event): the old button then reopened that bot's
// window over the Workflow screen (the stray bot window).
test("DS7 Bots › Open workflow shows the workflow, no stray bot window", async ({
    app: { page },
}) => {
    F.core.need(
        "bots-tab-rows-open",
        '"Open workflow" and the stray-window fix (dash-core #1132)'
    );
    await F.home(page, "Code Factory");
    await page.evaluate(
        ({ ws, bot }) =>
            window.dispatchEvent(
                new CustomEvent("dash:open-bots-view", {
                    detail: { workspaceId: ws, botId: bot, tab: "settings" },
                })
            ),
        { ws: FX.cf, bot: FX.coder }
    );
    await expect(
        botWin(page),
        "the Bot monitor opens Coder's window"
    ).toBeVisible();
    await closeBotWin(page);
    await expect(botWin(page)).toBeHidden();
    const back = page.getByRole("button", { name: "Back to Code Factory" });
    if (await back.isVisible().catch(() => false)) await back.click();
    await page.getByRole("button", { name: "Dashboard settings" }).click();
    await modal(page).getByRole("button", { name: /^Bots/ }).first().click();
    await botsPage(page)
        .getByRole("button", { name: "Open workflow", exact: true })
        .click();
    await expect(modal(page)).toBeHidden();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(
        botWin(page),
        "only the workflow, no bot window (fix list #5)"
    ).toBeHidden();
});

test("DS7-old Bots › Open in Bots view shows the team", async ({
    app: { page },
}) => {
    F.core.before(
        "bots-tab-rows-open",
        '"Open in Bots view" is "Open workflow"'
    );
    await open(page, "Bots", "Code Factory");
    await modal(page)
        .getByRole("button", { name: "Open in Bots view" })
        .first()
        .click();
    await expect(modal(page)).toBeHidden();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeVisible();
    await expect(
        botWin(page),
        "only the team, no bot window (fix list #5)"
    ).toBeHidden();
});

// DS10–DS12: the team's actions, moved here from the Workflow header's ⋯
// (dash-core #1131, DASH-322).
test("DS10 Bots › Team budget… sets a budget", async ({ app: { page } }) => {
    F.core.need(
        "team-actions-in-bots-tab",
        "team actions in Dashboard settings › Bots (dash-core #1131)"
    );
    await open(page, "Bots", "Code Factory");
    await botsPage(page)
        .getByRole("button", { name: "Team budget…", exact: true })
        .click();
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
});

test("DS11 Bots › Publish team… opens the publish window", async ({
    app: { page },
}) => {
    F.core.need(
        "team-actions-in-bots-tab",
        "team actions in Dashboard settings › Bots (dash-core #1131)"
    );
    await open(page, "Bots", "Code Factory");
    await botsPage(page)
        .getByRole("button", { name: "Publish team…", exact: true })
        .click();
    await expect(
        page
            .getByText(/Sign in to the Dash registry to publish|Publish team/)
            .first(),
        "a publish or registry sign-in window"
    ).toBeVisible();
});

test("DS12 Bots › Export team", async () => {
    test.skip(
        true,
        "opens the OS save dialog (main process); needs a dialog stub (e2e/helpers/file-dialog-override.js), not wired yet"
    );
});

// DS13: a row opens that bot's window over Dashboard settings (dash-core
// #1132, DASH-323): a click, Enter on a focused row, the lead's row too.
test("DS13 Bots › a row opens its bot window (click, Enter, the lead)", async ({
    app: { page },
}) => {
    F.core.need(
        "bots-tab-rows-open",
        "Bots rows open the bot window (dash-core #1132)"
    );
    await open(page, "Bots", "Code Factory");
    const rowOf = (name) =>
        botsPage(page).getByRole("button", {
            name: new RegExp(`^${name}\\b`),
        });
    // A click: Coder's window, on top of Dashboard settings.
    await rowOf("Coder").first().click();
    await expect(botWin(page), "Coder's window").toBeVisible();
    await expect(botWin(page)).toContainText("Coder");
    await closeBotWin(page);
    await expect(botWin(page)).toBeHidden();
    await expect(modal(page), "back on Dashboard settings").toBeVisible();
    // Enter on a focused row.
    await rowOf("Triage").first().focus();
    await page.keyboard.press("Enter");
    await expect(botWin(page), "Triage's window (Enter)").toBeVisible();
    await expect(botWin(page)).toContainText("Triage");
    await closeBotWin(page);
    await expect(botWin(page)).toBeHidden();
    // The lead's row.
    await rowOf("Planner").first().click();
    await expect(botWin(page), "the lead's window").toBeVisible();
    await expect(botWin(page)).toContainText("Planner");
});

test("DS8 Close with changes asks first", async ({ app: { page } }) => {
    await open(page, "Widgets");
    const field = modal(page)
        .locator('[data-testid="dashboard-settings-widgets"]')
        .locator("input[type=text], input:not([type]), textarea")
        .first();
    test.skip(
        !(await field.isVisible().catch(() => false)),
        "nothing to change on Widgets in the fixture"
    );
    await field.fill("unsaved");
    await field.blur();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Discard unsaved changes?")).toBeVisible();
});

test("DS9 Providers: pick a provider", async () => {
    test.skip(true, "the fixture's widgets need no provider");
});

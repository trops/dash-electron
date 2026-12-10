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

test("DS7 Bots › Open in Bots view shows the team", async ({
    app: { page },
}) => {
    await open(page, "Bots", "Code Factory");
    await modal(page)
        .getByRole("button", { name: "Open in Bots view" })
        .first()
        .click();
    await expect(modal(page)).toBeHidden();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeVisible();
    await expect(
        page.locator('[data-testid="bot-page"]'),
        "only the team, no bot window (fix list #5)"
    ).toBeHidden();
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

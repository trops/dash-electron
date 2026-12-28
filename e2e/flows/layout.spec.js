/**
 * The layout editor (restored in dash-core #1127). Edits are staged; only
 * header Save writes the dashboard. "It worked" = the stored dashboard
 * after Save. See ACTIONS.md › Layout editor.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

const WIDGETS = "Code Factory (Dash widgets)";
const bar = (page) => page.getByRole("toolbar", { name: "Layout editing" });
const btn = (page, name, exact = true) =>
    page.getByRole("button", { name, exact });
async function edit(page, dash = "Code Factory") {
    await F.home(page, dash);
    await btn(page, "Edit layout").click();
    await expect(bar(page)).toBeVisible();
}
async function save(page) {
    await bar(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(bar(page), "Save leaves edit mode").toBeHidden({
        timeout: 10000,
    });
}
const grid = async (page, id = FX.cf) => F.gridOf(await F.workspace(page, id));
const widgetsOf = (ws) =>
    (ws.pages && ws.pages.length
        ? ws.pages.flatMap((p) => p.layout || [])
        : ws.layout || []
    ).filter((i) => i.type === "widget");
const cells = (g) =>
    Object.keys(g).filter((k) => /^\d+\.\d+$/.test(k) && !g[k].hide);
// DASH-331 (screen map Layout Editor, marks 19–22): the title row is the
// edit bar (no + Row / + Column); the gutters keep the compact size picker
// (John 2026-12-18) with its old names; a card's merge pick is a checkbox
// ("Select <widget|cell N> for merge"). No Dashboard tab (General has it).
const BOARD = "layout-editor-board";
const board = () => F.core.has(BOARD);
// Adds a row: the gutter's "Add row below row 1" (both editors have it).
const addRow = (page) => btn(page, "Add row below row 1").click();
// Picks `label` in a named select (dash-react SelectInput: a native
// select, "Row 1 size", "Show", …).
async function pickSize(page, menu, label) {
    await page.getByRole("combobox", { name: menu }).selectOption({ label });
}

test("L1 + Row", async ({ app: { page } }) => {
    F.core.before(BOARD, "+ Row went with the Editing bar (DASH-331)");
    await edit(page);
    await bar(page).getByRole("button", { name: "+ Row" }).click();
    await save(page);
    expect((await grid(page)).rows).toBe(2);
});

test("L2 + Column", async ({ app: { page } }) => {
    F.core.before(BOARD, "+ Column went with the Editing bar (DASH-331)");
    await edit(page);
    await bar(page).getByRole("button", { name: "+ Column" }).click();
    await save(page);
    expect((await grid(page)).cols).toBe(2);
});

test("L3 Row gutter: add row below", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add row below row 1").click();
    await save(page);
    expect((await grid(page)).rows).toBe(2);
});

test("L4 Row gutter: delete row", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add row below row 1").click();
    await btn(page, "Delete row 2").click();
    await save(page);
    expect((await grid(page)).rows).toBe(1);
});

test("L5 Row sizing 2x", async ({ app: { page } }) => {
    await edit(page);
    await page.getByTitle("Row sizing (click to change)").first().click();
    // A picture of the open picker for the owner (DASH-331, kept compact
    // picker vs the board's menu); kept with the report.
    await page
        .screenshot({
            path: require("path").join(
                __dirname,
                "report",
                "layout-row-picker-open.png"
            ),
            clip: { x: 0, y: 60, width: 720, height: 520 },
        })
        .catch(() => {});
    await btn(page, "2x").click();
    await save(page);
    expect(String((await grid(page)).rowHeights?.["1"])).toBe("2");
});

test("L6 Row sizing S", async ({ app: { page } }) => {
    await edit(page);
    await page.getByTitle("Row sizing (click to change)").first().click();
    await btn(page, "S").click();
    await save(page);
    expect((await grid(page)).rowModes?.["1"]).toBe("shrink");
});

test("L7 Column gutter: add column after", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add column after column 1").click();
    await save(page);
    expect((await grid(page)).cols).toBe(2);
});

test("L8 Column gutter: delete column", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add column after column 1").click();
    await btn(page, "Delete column 2").click();
    await save(page);
    expect((await grid(page)).cols).toBe(1);
});

test("L9 Column sizing 1/3", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add column after column 1").click();
    await page.getByTitle("Column sizing (click to change)").first().click();
    await btn(page, "1/3").click();
    await save(page);
    expect((await grid(page)).colModes?.["1"]).toBe("1/3");
});

test("L10 Merge two cells", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add column after column 1").click();
    if (board()) {
        const pick = page.getByRole("checkbox", {
            name: /^Select .+ for merge$/,
        });
        await pick.nth(0).click();
        await pick.nth(1).click();
    } else {
        await btn(page, "Select cell for merge").first().click();
        await btn(page, "Select cell for merge").first().click();
    }
    await expect(
        page.getByText(/Merge \d+ selected cells/),
        "the Merge Cells confirm"
    ).toBeVisible();
    await page
        .getByRole("button", { name: "Merge", exact: true })
        .last()
        .click();
    await save(page);
    const g = await grid(page);
    expect(
        g["1.1"].span?.col,
        `1.1 spans two columns after Merge and Save (stored grid: ${JSON.stringify(
            g
        )})`
    ).toBe(2);
    expect(g["1.2"].hide).toBe(true);
});

const NEED_ROWS = "row controls in the cells' grid (dash-core US-012 AC4, AC5)";

test("L10b Rows taller than the window: every row's controls reachable", async ({
    app: { page },
}) => {
    F.core.need("row-controls-in-grid", NEED_ROWS);
    await edit(page);
    for (let i = 0; i < 4; i++) await addRow(page);
    const last = btn(page, "Delete row 5");
    // Reached the way a person does: with the wheel.
    await page.locator('[data-cell="1.1"]').hover();
    await expect(async () => {
        await page.mouse.wheel(0, 400);
        await expect(last).toBeInViewport({ ratio: 1, timeout: 300 });
    }).toPass({ timeout: 10000 });
    const cell = await page.locator('[data-cell="5.1"]').boundingBox();
    const ctl = await last.boundingBox();
    expect(ctl.y, "beside its own row").toBeGreaterThan(cell.y);
    expect(ctl.y + ctl.height).toBeLessThan(cell.y + cell.height);
    await last.click();
    await save(page);
    expect((await grid(page)).rows).toBe(4);
});

test("L10c Cells merged down every row: even space above and below", async ({
    app: { page },
}) => {
    F.core.need("row-controls-in-grid", NEED_ROWS);
    await edit(page);
    for (let i = 0; i < 4; i++) await addRow(page);
    const pick = page.getByRole("checkbox", { name: /^Select .+ for merge$/ });
    await expect(pick).toHaveCount(5);
    // Dash asks as soon as two are ticked: merge the next one in each time.
    for (let left = 4; left > 0; left--) {
        await pick.nth(0).click();
        await pick.nth(1).click();
        await page
            .getByRole("button", { name: "Merge", exact: true })
            .last()
            .click();
        await expect(page.getByText("Merge Cells")).toBeHidden();
        if (left > 1) await expect(pick).toHaveCount(left);
    }
    await save(page);
    const g = await grid(page);
    expect(g["1.1"].span?.row).toBe(5);
    expect(g.rows, "its rows stay, so it can be split").toBe(5);
    await expect(async () => {
        const [top, bottom] = await page
            .locator('[data-cell="1.1"]')
            .evaluate((el) => {
                const c = el.getBoundingClientRect();
                const box = el.parentElement.getBoundingClientRect();
                return [c.top - box.top, box.bottom - c.bottom];
            });
        expect(Math.abs(top - bottom)).toBeLessThanOrEqual(1);
    }).toPass({ timeout: 5000 });
});

test("L11 Card ⋮ › Split side by side", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Widget options").first().click();
    await page.getByRole("menuitem", { name: /^Split side by side/ }).click();
    await save(page);
    expect(cells(await grid(page)).length).toBeGreaterThan(1);
});

test("L12 Card ⋮ › Remove a widget", async ({ app: { page } }) => {
    await edit(page, WIDGETS);
    const n = widgetsOf(await F.workspace(page, FX.widgets)).length;
    await page
        .getByRole("button", { name: / options$/ })
        .first()
        .click();
    await page.getByRole("menuitem", { name: /^Remove/ }).click();
    await save(page);
    expect(widgetsOf(await F.workspace(page, FX.widgets)).length).toBe(n - 1);
});

test("L13 Card ⋮ › Move to page › + New page", async ({ app: { page } }) => {
    await edit(page, WIDGETS);
    await page
        .getByRole("button", { name: / options$/ })
        .first()
        .click();
    await page.getByRole("menuitem", { name: /^Move to page/ }).click();
    await page.getByRole("menuitem", { name: /New page/ }).click();
    await save(page);
    const ws = await F.workspace(page, FX.widgets);
    expect(ws.pages.length).toBe(2);
    expect(
        ws.pages[1].layout.some((i) => i.type === "widget"),
        "the widget is on the new page"
    ).toBe(true);
});

test("L14 Card ⋮ › Move to another cell", async ({ app: { page } }) => {
    await edit(page, WIDGETS);
    await addRow(page);
    const before = JSON.stringify(await grid(page, FX.widgets));
    await page
        .getByRole("button", { name: / options$/ })
        .first()
        .click();
    await page.getByRole("menuitem", { name: /^Move to another cell/ }).click();
    await btn(page, "Move here").first().click();
    await save(page);
    expect(
        JSON.stringify(await grid(page, FX.widgets)),
        "a widget changed cell"
    ).not.toBe(before);
});

test("L15 Card ⋮ › Edit in panel", async ({ app: { page } }) => {
    await edit(page, WIDGETS);
    await page
        .locator("[data-cell] button[aria-label$=' options']")
        .first()
        .click();
    await page.getByRole("menuitem", { name: /^Edit in panel/ }).click();
    await expect(page.getByRole("tab", { name: "Widget" })).toHaveAttribute(
        "aria-selected",
        "true"
    );
});

test("L15b Card ⋮ › View code", async ({ app: { page } }) => {
    await edit(page, WIDGETS);
    await page
        .locator("[data-cell] button[aria-label$=' options']")
        .first()
        .click();
    const items = (await page.getByRole("menuitem").allInnerTexts()).map((t) =>
        t.trim()
    );
    test.skip(
        !items.some((t) => /^View code/.test(t)),
        "View code is offered only for installed widgets, not Dash's built-in dash.* widgets (the fixture has only built-ins); seed an installed widget to cover it"
    );
    await page.getByRole("menuitem", { name: /^View code/ }).click();
});

// Swap for another widget (layout-builder-hybrid US-013). Code Factory with
// Open tickets (sends ticketSelected), Pull requests (listens to it) and Runs
// this week; Triage starts on ticketSelected with `trigger`.
async function openSwap(page, name, seed = {}) {
    F.core.need("swap-widget", "Swap for another widget (dash-core US-013)");
    await F.seedCodeFactoryWidgets(page, seed);
    await edit(page);
    // The widgets aren't installed: they show their component's name.
    await btn(page, new RegExp(`^${name}.* options$`, "i"), false).click();
    await page.getByRole("menuitem", { name: /^Swap for another/ }).click();
    const swap = page.locator('[data-testid="swap-widget"]');
    await expect(
        swap.getByText(new RegExp(`^Swap ${name}`, "i"))
    ).toBeVisible();
    await swap.getByText("Installed", { exact: true }).click();
    return swap;
}
const placed = async (page, id) =>
    (await F.workspace(page, FX.cf)).pages[0].layout.find((i) => i.id === id);
const TICKET = "fixture.jira.OpenTickets[2].ticketSelected";

test("L15c Card ⋮ › Swap for another widget keeps what fits", async ({
    app: { page },
}) => {
    F.core.need("swap-widget", "Swap for another widget (dash-core US-013)");
    await F.seedCodeFactoryWidgets(page);
    // Pull requests listens with a handler Bot results has too.
    const ws = await F.workspace(page, FX.cf);
    const wire = (layout) =>
        (layout || []).map((i) =>
            i.id === 3
                ? {
                      ...i,
                      eventHandlers: ["showResult"],
                      listeners: { showResult: [TICKET] },
                  }
                : i
        );
    await F.api(
        page,
        "workspace.saveWorkspaceForApplication",
        "@trops/dash-electron",
        {
            ...ws,
            layout: wire(ws.layout),
            pages: ws.pages.map((p) => ({ ...p, layout: wire(p.layout) })),
        }
    );
    await F.reload(page);
    await edit(page);
    await btn(page, /^Pull requests.* options$/i, false).click();
    await page.getByRole("menuitem", { name: /^Swap for another/ }).click();
    const swap = page.locator('[data-testid="swap-widget"]');
    await swap.getByText("Installed", { exact: true }).click();
    // The one that keeps it is first.
    const first = swap.locator("[data-widget-key]").first();
    await expect(first).toHaveAttribute(
        "data-widget-key",
        "dash.bots.BotResults"
    );
    await expect(first).toContainText("Keeps its listener");
    await first.click();
    await expect(page.locator('[data-testid="swap-notice"]')).toContainText(
        /Replaced Pull requests\. Its listener was kept\./i
    );
    await save(page);
    const now = await placed(page, 3);
    expect(now.component).toBe("dash.bots.BotResults");
    expect(now.listeners.showResult).toEqual([TICKET]);
});

test("L15d Swap for another widget › Undo", async ({ app: { page } }) => {
    const swap = await openSwap(page, "Open tickets");
    await swap.locator('[data-widget-key="dash.bots.BotActivity"]').click();
    const notice = page.locator('[data-testid="swap-notice"]');
    await expect(notice).toContainText(
        /Replaced Open tickets\. Its listener wasn't kept\./i
    );
    await expect(notice).toContainText("Not listening", { ignoreCase: true });
    await notice.getByRole("button", { name: "Undo" }).click();
    await expect(notice).toBeHidden();
    await save(page);
    expect((await placed(page, 2)).component).toBe("fixture.jira.OpenTickets");
    expect((await placed(page, 3)).listeners.showTicket).toEqual([TICKET]);
});

test("L15f Widget panel › Swap, then search the list", async ({
    app: { page },
}) => {
    F.core.need("swap-widget", "Swap for another widget (dash-core US-013)");
    await F.seedCodeFactoryWidgets(page);
    await edit(page);
    await btn(page, /^Open tickets.* options$/i, false).click();
    await page.getByRole("menuitem", { name: /^Edit in panel/ }).click();
    await page
        .getByRole("button", {
            name: /^Swap Open tickets.* for another widget$/i,
        })
        .click();
    const swap = page.locator('[data-testid="swap-widget"]');
    await swap.getByText("Installed", { exact: true }).click();
    await swap.getByPlaceholder("Search widgets...").fill("bot activity");
    await expect(swap.locator("[data-widget-key]")).toHaveCount(1);
    await swap.locator('[data-widget-key="dash.bots.BotActivity"]').click();
    await save(page);
    expect((await placed(page, 2)).component).toBe("dash.bots.BotActivity");
});

test("L15e Swap for another widget: bots that start on it follow on Save", async ({
    app: { page },
}) => {
    const swap = await openSwap(page, "Open tickets", { trigger: true });
    await swap.locator('[data-widget-key="dash.bots.BotActivity"]').click();
    const starts = async () =>
        ((await F.api(page, "bots.get", FX.triage)).subscriptions || []).map(
            (s) => s.eventType
        );
    expect(await starts(), "nothing changes until Save").toContain(TICKET);
    await save(page);
    expect((await placed(page, 2)).component).toBe("dash.bots.BotActivity");
    await until(
        async () =>
            (
                await starts()
            ).includes("dash.bots.BotActivity[2].ticketSelected"),
        "Triage starts on the new widget"
    );
});

test("L16 Empty cell › Add widget places one", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add widget").first().click();
    await expect(page.locator('[data-testid="empty-cell"]')).toBeVisible();
    const lib = page.locator('aside[aria-label="Edit dashboard"]');
    await lib
        .getByRole("button", { name: /Bot activity|Team|Start a job/ })
        .first()
        .click();
    await save(page);
    const g = await grid(page);
    expect(g["1.1"].component, "cell 1.1 holds the widget").toBeTruthy();
});

test("L17 Empty cell › Build with AI opens the lead for that cell", async ({
    app: { page },
}) => {
    await edit(page);
    await btn(page, "Build with AI").first().click();
    // DASH-337: Create at Making a widget › Ask AI (create.spec CR5).
    if (F.core.has("create-window"))
        await expect(
            F.createWindow(page).getByRole("textbox", { name: /^Ask / })
        ).toBeVisible();
    else
        await expect(
            page.getByRole("textbox", { name: /^Message/ }).first(),
            "the lead's message box"
        ).toBeVisible();
});

test("L18 Dashboard tab › name", async ({ app: { page } }) => {
    F.core.before(
        BOARD,
        "the Dashboard tab moved to Dashboard settings › General (SM-G*)"
    );
    await edit(page);
    await page.getByRole("tab", { name: "Dashboard" }).click();
    await page
        .getByRole("textbox", { name: "Dashboard name" })
        .fill("Code Factory 2");
    await save(page);
    expect((await F.workspace(page, FX.cf)).name).toBe("Code Factory 2");
});

test("L19 Dashboard tab › Folder", async () => {
    F.core.before(
        BOARD,
        "the Dashboard tab moved to Dashboard settings › General (SM-G*)"
    );
    test.skip(true, "the fixture has no folders to pick");
});

test("L20 Dashboard tab › Scrollable", async ({ app: { page } }) => {
    F.core.before(
        BOARD,
        "the Dashboard tab moved to Dashboard settings › General (SM-G*)"
    );
    await edit(page);
    await page.getByRole("tab", { name: "Dashboard" }).click();
    await page.getByRole("switch", { name: /Scrollable/ }).click();
    await save(page);
    const root = (await F.workspace(page, FX.cf)).layout.find(
        (i) => i.parent === 0
    );
    expect(root.scrollable).toBe(true);
});

test("L21 Dashboard tab › Pinned sidebar", async ({ app: { page } }) => {
    F.core.before(
        BOARD,
        "the Dashboard tab moved to Dashboard settings › General (SM-G*)"
    );
    await edit(page);
    await page.getByRole("tab", { name: "Dashboard" }).click();
    await page.getByRole("switch", { name: /Pinned sidebar/ }).click();
    await save(page);
    expect((await F.workspace(page, FX.cf)).sidebarEnabled).toBe(true);
});

test("L22 Theme tab › pick a theme", async ({ app: { page } }) => {
    await edit(page);
    await page.getByRole("tab", { name: "Theme" }).click();
    await page.getByRole("radio", { name: "Default 2" }).check();
    await save(page);
    expect((await F.workspace(page, FX.cf)).themeKey).toBe("theme-2");
});

test("L23 Add page", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add page").click();
    await save(page);
    expect((await F.workspace(page, FX.cf)).pages.length).toBe(2);
});

test("L24 Rename page", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add page").click();
    await page.getByText("Page 2", { exact: true }).first().dblclick();
    const input = page.locator("button.dr-tab input[type=text]");
    await expect(input, "the tab's name box").toBeVisible();
    await input.fill("Flow page");
    await input.press("Enter");
    await save(page);
    expect((await F.workspace(page, FX.cf)).pages.map((p) => p.name)).toContain(
        "Flow page"
    );
});

test("L25 Delete page", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add page").click();
    await save(page);
    await btn(page, "Edit layout").click();
    await page.locator('[aria-label="Delete Page 2"]').click({ force: true });
    await save(page);
    expect((await F.workspace(page, FX.cf)).pages.length).toBe(1);
});

test("L26 Cancel with changes asks, Discard keeps the stored dashboard", async ({
    app: { page },
}) => {
    await edit(page);
    const before = JSON.stringify(await grid(page));
    await addRow(page);
    await bar(page).getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Discard changes" }).click();
    await expect(bar(page)).toBeHidden();
    expect(JSON.stringify(await grid(page))).toBe(before);
});

// ---- DASH-331: the screen map's Layout Editor (ACTIONS.md › Layout editor)
const lib = (page) => page.locator('[data-testid="widget-library"]');
const countOf = async (page) => {
    // "15 widgets", or with a filter on "4 of 15 widgets".
    const t = await lib(page)
        .getByText(/^(\d+ of )?\d+ widgets?$/)
        .first()
        .innerText();
    return Number(t.split(" ")[0]);
};
const widgetAt = (g, cell) => g[cell] && g[cell].component;

test("SM-E1 Row gutter: add row above", async ({ app: { page } }) => {
    await edit(page, WIDGETS);
    const g0 = await grid(page, FX.widgets);
    await btn(page, "Add row above row 1").click();
    await save(page);
    const g = await grid(page, FX.widgets);
    expect(g.rows).toBe(g0.rows + 1);
    expect(widgetAt(g, "2.1"), "row 1's widget moved down one (to row 2)").toBe(
        widgetAt(g0, "1.1")
    );
});

test("SM-E2 Column gutter: add column before", async ({ app: { page } }) => {
    await edit(page, WIDGETS);
    const g0 = await grid(page, FX.widgets);
    await btn(page, "Add column before column 1").click();
    await save(page);
    const g = await grid(page, FX.widgets);
    expect(g.cols).toBe(g0.cols + 1);
    expect(
        widgetAt(g, "1.2"),
        "column 1's widget moved right one (to column 2)"
    ).toBe(widgetAt(g0, "1.1"));
});

// The board's column menu in words wasn't kept (John 2026-12-18): the
// compact picker stays, so this checks two of its choices on two columns.
test("SM-E3 Column sizes", async ({ app: { page } }) => {
    await edit(page);
    await btn(page, "Add column after column 1").click();
    const pick = page.getByTitle("Column sizing (click to change)");
    await pick.nth(0).click();
    await btn(page, "1/2").click();
    await pick.nth(1).click();
    await btn(page, "S").click();
    await save(page);
    const g = await grid(page);
    expect(g.colModes?.["1"]).toBe("1/2");
    expect(g.colModes?.["2"]).toBe("shrink");
});

test("SM-E4 Card ⋮ › Split top and bottom", async ({ app: { page } }) => {
    await edit(page);
    const g0 = await grid(page);
    await btn(page, "Widget options").first().click();
    await page.getByRole("menuitem", { name: /^Split top and bottom/ }).click();
    await save(page);
    const g = await grid(page);
    expect(g.rows, "the cell became two stacked cells").toBe(g0.rows + 1);
    expect(cells(g).length).toBeGreaterThan(cells(g0).length);
});

test("SM-E5 Add tab › Show", async ({ app: { page } }) => {
    F.core.need(BOARD, "the Add tab's Show filter (DASH-331)");
    await edit(page);
    const all = await countOf(page);
    expect(all, "the library lists widgets").toBeGreaterThan(0);
    await pickSize(page, "Show", "Mine");
    await until(async () => (await countOf(page)) < all, "Mine narrows it");
    await pickSize(page, "Show", "Built in");
    const builtIn = await countOf(page);
    expect(builtIn).toBeGreaterThan(0);
    expect(builtIn).toBeLessThanOrEqual(all);
});

test("SM-E6 Add tab › Packages, Connections, Events, Handlers", async ({
    app: { page },
}) => {
    F.core.need(BOARD, "the Add tab's four filters (DASH-331)");
    await edit(page);
    const all = await countOf(page);
    const narrowed = [];
    for (const [menu, option] of [
        ["Events", "Has Events"],
        ["Handlers", "Has Handlers"],
    ]) {
        await pickSize(page, menu, option);
        narrowed.push(await countOf(page));
    }
    // "Providers" before dash-core #1171.
    await page
        .getByRole("combobox", { name: /^(Connections|Providers)$/ })
        .selectOption("none");
    narrowed.push(await countOf(page));
    expect(narrowed.every((n) => n <= all)).toBe(true);
    expect(
        narrowed[narrowed.length - 1],
        `three filters on narrow the list (${all} → ${narrowed.join(" → ")})`
    ).toBeLessThan(all);
    // Packages lists the library's packages after All Packages.
    const packages = await page
        .getByRole("combobox", { name: "Packages" })
        .locator("option")
        .allInnerTexts();
    expect(packages, "All Packages, then the packages").toContain(
        "All Packages"
    );
    expect(packages.length).toBeGreaterThan(2);
});

test("SM-E7 Add tab › Show N more", async ({ app: { page } }) => {
    F.core.need(BOARD, "a group's Show N more (DASH-331)");
    await edit(page);
    const more = lib(page).getByRole("button", { name: /^Show \d+ more$/ });
    await expect(more.first()).toBeVisible();
    const n = Number((await more.first().innerText()).match(/\d+/)[0]);
    // Each widget row shows its package ("@dash/bots", …) under its name.
    const rows = () => lib(page).getByText(/^@/).count();
    const before = await rows();
    await more.first().click();
    await until(
        async () => (await rows()) === before + n,
        `the group lists its ${n} other widgets`
    );
});

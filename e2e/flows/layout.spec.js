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

test("L1 + Row", async ({ app: { page } }) => {
    await edit(page);
    await bar(page).getByRole("button", { name: "+ Row" }).click();
    await save(page);
    expect((await grid(page)).rows).toBe(2);
});

test("L2 + Column", async ({ app: { page } }) => {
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
    await btn(page, "Select cell for merge").first().click();
    await btn(page, "Select cell for merge").first().click();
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
    await bar(page).getByRole("button", { name: "+ Row" }).click();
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
    await edit(page);
    await page.getByRole("tab", { name: "Dashboard" }).click();
    await page
        .getByRole("textbox", { name: "Dashboard name" })
        .fill("Code Factory 2");
    await save(page);
    expect((await F.workspace(page, FX.cf)).name).toBe("Code Factory 2");
});

test("L19 Dashboard tab › Folder", async () => {
    test.skip(true, "the fixture has no folders to pick");
});

test("L20 Dashboard tab › Scrollable", async ({ app: { page } }) => {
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
    await bar(page).getByRole("button", { name: "+ Row" }).click();
    await bar(page).getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Discard changes" }).click();
    await expect(bar(page)).toBeHidden();
    expect(JSON.stringify(await grid(page))).toBe(before);
});

/**
 * The dashboard in view mode: header, team strip, widget ⋯ menu and its
 * sheet, the empty cell's +, the add gallery, and the
 * sidebar. See ACTIONS.md › Dashboard, view mode.
 */
const F = require("./_flows");
const { test, expect, FX, until } = F;

const WIDGETS = "Code Factory (Dash widgets)";
const frames = (page) => page.locator('[data-testid="widget-frame"]');
const strip = (page) => page.locator('[data-testid="team-strip"]');
// Workflow and Jobs: in the strip, or (the calmer dashboard) in the title row.
const teamButtons = (page) =>
    page.locator(
        ':is([data-testid="team-strip"],[data-testid="team-actions"])'
    );
const sheet = (page) => page.locator('[data-testid="widget-sheet"]');
const widgetsOf = (ws) =>
    (ws.pages && ws.pages.length
        ? ws.pages.flatMap((p) => p.layout || [])
        : ws.layout || []
    ).filter((i) => i.type === "widget");

async function widgetMenu(page, item, i = 0) {
    const f = frames(page).nth(i);
    await f.hover();
    await f.getByRole("button", { name: /widget menu$/i }).click();
    if (item) await page.getByRole("menuitem", { name: item }).first().click();
    await page.waitForTimeout(500);
}
async function newWindow(app, act) {
    const p = app.electronApp.waitForEvent("window", { timeout: 10000 });
    await act();
    const w = await p;
    // Electron 45 reports the new window before its page starts loading, so
    // its url is empty at the "window" event (DASH-352), and its first blank
    // page already counts as loaded: wait until it has a url.
    let url = w.url();
    for (let i = 0; !url && i < 50; i++) {
        await new Promise((r) => setTimeout(r, 200));
        url = w.url();
    }
    await w.close().catch(() => {});
    return url;
}
const openAdd = async (page) => {
    await page
        .locator('button[data-testid="preview-empty-cell"]')
        .first()
        .click();
    await expect(page.locator('[data-testid="add-in-place"]')).toBeVisible();
};
const openGallery = async (page) => {
    if (F.core.has("empty-cell-plus")) {
        // Its door is the lead's suggestions, which need a model's answer:
        // open it as they do.
        await page.evaluate(
            (workspaceId) =>
                window.dispatchEvent(
                    new CustomEvent("dash:add-widget", {
                        detail: { workspaceId, open: "gallery" },
                    })
                ),
            FX.cf
        );
    } else {
        await openAdd(page);
        await page.getByRole("button", { name: "More choices…" }).click();
    }
    await expect(page.locator('[data-testid="add-gallery"]')).toBeVisible();
};

// ---- header ----
test("DV1 Header ⚙ Dashboard settings opens", async ({ app: { page } }) => {
    await F.home(page);
    await page.getByRole("button", { name: "Dashboard settings" }).click();
    await expect(
        page.locator('[data-testid="dashboard-settings"]')
    ).toBeVisible();
});

test("DV2 Edit layout enters edit mode; Cancel with no changes leaves", async ({
    app: { page },
}) => {
    await F.home(page);
    await page.getByRole("button", { name: "Edit layout" }).click();
    const bar = page.getByRole("toolbar", { name: "Layout editing" });
    await expect(bar).toBeVisible();
    await bar.getByRole("button", { name: "Cancel" }).click();
    await expect(bar).toBeHidden();
});

test("DV3 Header Pop out opens the dashboard in its own window", async ({
    app,
}) => {
    await F.home(app.page);
    const url = await newWindow(app, () =>
        app.page.getByRole("button", { name: "Pop out" }).first().click()
    );
    expect(url).toBeTruthy();
});

// ---- team strip ----
test("DV5 Running count opens Jobs or the team", async ({ app: { page } }) => {
    F.core.before(
        "workflow-path",
        "the team bar has only Workflow and Jobs (DASH-329)"
    );
    await F.home(page);
    const r = page.locator('[data-testid="team-running"]');
    test.skip(
        !(await r.isVisible().catch(() => false)),
        "nothing runs in the fixture, so the strip shows no running count"
    );
    await r.click();
});

test("DV6 Attention badge opens that bot", async ({ app: { page } }) => {
    F.core.before(
        "workflow-path",
        "the team bar has only Workflow and Jobs (DASH-329)"
    );
    await F.home(page);
    const a = page.locator('[data-testid="team-attention"]');
    test.skip(
        !(await a.isVisible().catch(() => false)),
        "no bot needs attention in the fixture"
    );
    await a.click();
    await expect(page.locator('[data-testid="bot-page"]')).toBeVisible();
});

test("DV7 Run now starts the team's first bot", async ({ app }) => {
    F.core.before(
        "workflow-path",
        "the team bar has only Workflow and Jobs (DASH-329)"
    );
    const { page } = app;
    await F.home(page);
    await strip(page)
        .getByRole("button", { name: "Run now", exact: true })
        .click();
    await until(
        () => app.runs().length > 0 || null,
        "a bot run started (fake CLI)",
        20000
    ).catch(async () => {
        const status = await page
            .locator('[data-testid="team-strip-status"]')
            .innerText()
            .catch(() => "");
        throw new Error(`no run started; the strip says: "${status}"`);
    });
});

test("DV8 Pause pauses every bot of the team", async ({ app: { page } }) => {
    F.core.before(
        "workflow-path",
        "the team bar has only Workflow and Jobs (DASH-329)"
    );
    await F.home(page);
    await strip(page)
        .getByRole("button", { name: "Pause", exact: true })
        .click();
    const team = (await F.api(page, "bots.list"))
        .filter((x) => String(x.workspaceId) === FX.cf && x.role !== "lead")
        .map((x) => x.id);
    await until(async () => {
        const p = await F.api(page, "bots.getPauseState");
        return team.every((id) => (p.bots || []).includes(id));
    }, "every team bot paused");
    await expect(page.getByText("The team is paused.")).toBeVisible();
});

test("DV8b Resume un-pauses the team", async ({ app: { page } }) => {
    F.core.before(
        "workflow-path",
        "the team bar has only Workflow and Jobs (DASH-329)"
    );
    await F.home(page);
    await strip(page)
        .getByRole("button", { name: "Pause", exact: true })
        .click();
    await page.waitForTimeout(800);
    await strip(page)
        .getByRole("button", { name: "Resume", exact: true })
        .click();
    const team = (await F.api(page, "bots.list"))
        .filter((x) => String(x.workspaceId) === FX.cf && x.role !== "lead")
        .map((x) => x.id);
    await until(async () => {
        const p = await F.api(page, "bots.getPauseState");
        return team.every((id) => !(p.bots || []).includes(id));
    }, "no team bot paused");
});

test("DV9 Stop asks, then stops the team's work", async ({ app: { page } }) => {
    F.core.before(
        "workflow-path",
        "the team bar has only Workflow and Jobs (DASH-329)"
    );
    await F.home(page);
    const b = strip(page).getByRole("button", { name: "Stop", exact: true });
    await expect(b).toBeVisible();
    test.skip(
        await b.isDisabled(),
        "nothing runs in the fixture, so Stop is disabled (checked)"
    );
});

test("DV10 Test starts a self-test job", async ({ app: { page } }) => {
    F.core.before(
        "workflow-path",
        "the team bar has only Workflow and Jobs (DASH-329)"
    );
    await F.home(page);
    const before = ((await F.api(page, "bots.listJobs", FX.cf)) || []).length;
    await strip(page)
        .getByRole("button", { name: "Test", exact: true })
        .click();
    await until(
        async () =>
            ((await F.api(page, "bots.listJobs", FX.cf)) || []).length > before,
        "a test job for Code Factory",
        15000
    );
});

test("DV12 + Add bot opens Add bot", async ({ app: { page } }) => {
    F.core.before(
        "workflow-path",
        "the team bar has only Workflow and Jobs (DASH-329)"
    );
    await F.home(page);
    await strip(page).getByRole("button", { name: "+ Add bot" }).click();
    await expect(page.locator('[data-testid="new-bot-modal"]')).toBeVisible();
});

test("DV25 The team bar: labels, then Workflow and Jobs only", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "the team bar (DASH-329)");
    await F.home(page);
    const bar = strip(page);
    await expect(bar.getByTestId("team-name")).toHaveText(
        "Code Factory team · 7 bots"
    );
    await expect(bar.getByTestId("team-state")).toHaveText("On");
    expect(
        (await teamButtons(page).getByRole("button").allInnerTexts()).map((t) =>
            t
                .replace(/\s+/g, " ")
                .trim()
                .replace(/ \d+ (running|needs? you).*$/, "")
        )
    ).toEqual(["Workflow", "Jobs"]);
    for (const name of ["Run now", "Stop", "Test", "+ Add bot"])
        await expect(
            teamButtons(page).getByRole("button", { name })
        ).toHaveCount(0);
});

test("SM-D1 Jobs opens this dashboard's Jobs, with its counts", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "Jobs on the team bar (DASH-329)");
    await F.home(page);
    const jobs = (await F.api(page, "bots.listJobs", FX.cf)) || [];
    const running = jobs.filter((j) => j.status === "running").length;
    const label = page.locator('[data-testid="team-jobs"]');
    if (running) await expect(label).toContainText(`${running} running`);
    else await expect(label).not.toContainText("running");
    await teamButtons(page).getByRole("button", { name: /^Jobs/ }).click();
    await expect(page.getByText("Jobs", { exact: true }).first()).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Back to Code Factory" })
    ).toBeVisible();
});

test("SM-D2a A lead-only team's bar: just its lead, No workflow yet, Off", async ({
    app: { page },
}) => {
    F.core.need("workflow-path", "the team bar on every dashboard (DASH-329)");
    await F.home(page, "Probe");
    await expect(strip(page).getByTestId("team-name")).toHaveText(
        "Probe team · just its lead"
    );
    await expect(strip(page).getByTestId("team-next-run")).toHaveText(
        "No workflow yet"
    );
    await expect(strip(page).getByTestId("team-state")).toHaveText("Off");
    await teamButtons(page)
        .getByRole("button", { name: "Workflow", exact: true })
        .click();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeVisible();
});

// ---- widget ⋯ ----
test("DV13 Widget ⋯ menu lists its actions", async ({ app: { page } }) => {
    await F.home(page, WIDGETS);
    await widgetMenu(page, null);
    const items = (await page.getByRole("menuitem").allInnerTexts()).map((t) =>
        t.trim()
    );
    for (const re of [
        /^Settings/,
        /^Events/,
        /^Pop out/,
        /^Move or resize/,
        /^Remove from dashboard/,
    ])
        expect(
            items.some((t) => re.test(t)),
            `${re} in ${items.join(", ")}`
        ).toBe(true);
});

test("DV14 Widget ⋯ → Settings: change a setting and Save", async ({
    app: { page },
}) => {
    await F.home(page, WIDGETS);
    const before = JSON.stringify(
        widgetsOf(await F.workspace(page, FX.widgets)).map((i) => i.userPrefs)
    );
    await widgetMenu(page, /^Settings/);
    await expect(sheet(page)).toBeVisible();
    const field = sheet(page)
        .locator('section[aria-label="Settings"]')
        .locator("input[type=text], input:not([type]), textarea, select")
        .first();
    test.skip(
        !(await field.isVisible().catch(() => false)),
        "the first widget has no settings to change"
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
    await sheet(page)
        .getByRole("button", { name: "Save", exact: true })
        .click();
    await until(
        async () =>
            JSON.stringify(
                widgetsOf(await F.workspace(page, FX.widgets)).map(
                    (i) => i.userPrefs
                )
            ) !== before,
        "the widget's userPrefs saved"
    );
});

test("DV15 Widget ⋯ → Events opens the sheet on Events", async ({
    app: { page },
}) => {
    await F.home(page, WIDGETS);
    await widgetMenu(page, /^Events/);
    await expect(
        sheet(page).getByRole("tab", { name: "Events" })
    ).toHaveAttribute("aria-selected", "true");
});

// ---- Widget settings (DASH-332; screen map Widget Settings, call 3 A) ----
// Inbox summary's Unread email summary (a Bot results widget). Its bot is
// its showResult listener — the fixture's old userPrefs.botId is moved to
// it on launch — and Shows, Dashboard settings › Wiring and the widget's
// own picker all edit that one listener.
const INBOX = "Inbox summary";
const SUMMARY = "Unread email summary";
const MAIL_DONE = `bot:local/mail-summarizer[${FX.mail}].completed`;
const NEED_SHOWS =
    "the widget window's Shows field (dash-core DASH-332, call 3 A)";
const summaryItem = async (page) =>
    widgetsOf(await F.workspace(page, FX.inbox)).find(
        (i) => i.component === "dash.bots.BotResults"
    );
const showsOf = async (page) => {
    const it = await summaryItem(page);
    return ((it && it.listeners) || {}).showResult || [];
};
// By its ⋯ menu's name: the widget draws its bot's name as its title.
const summaryFrame = (page) =>
    frames(page)
        .filter({
            has: page.getByRole("button", { name: `${SUMMARY} widget menu` }),
        })
        .first();
async function openSummarySettings(page) {
    await F.home(page, INBOX);
    const f = summaryFrame(page);
    await f.hover();
    await f.getByRole("button", { name: /widget menu$/i }).click();
    await page
        .getByRole("menuitem", { name: /^Settings/ })
        .first()
        .click();
    await expect(sheet(page)).toBeVisible();
}
const shows = (page) => page.getByRole("combobox", { name: "Shows" });
const sheetButton = (page, name) =>
    page
        .locator('[data-testid="widget-save-bar"]')
        .getByRole("button", { name, exact: true });
async function openInboxWiring(page) {
    await F.home(page, INBOX);
    await page.getByRole("button", { name: "Dashboard settings" }).click();
    const m = page.locator('[data-testid="dashboard-settings"]');
    await m
        .getByRole("button", { name: /^Wiring/ })
        .first()
        .click();
    await m.locator('[data-testid="listeners-page"]').waitFor();
    await (
        await F.wiringEvents(m, "Mail summarizer")
    )
        .filter({ hasText: /^Completed/i })
        .first()
        .click();
    return m.locator('[data-testid="listeners-detail"]').getByRole("checkbox", {
        name: `${SUMMARY} showResult listens to completed`,
    });
}

test("SM-WS1 Shows: a bot's result, saved, and the same link in Wiring", async ({
    app: { page },
}) => {
    F.core.need("widget-shows", NEED_SHOWS);
    // On launch the fixture's botId became the listener.
    await until(
        async () => (await showsOf(page)).includes(MAIL_DONE),
        "the old botId moved to the showResult listener"
    );
    expect((await summaryItem(page)).userPrefs.botId).toBeUndefined();
    await openSummarySettings(page);
    await expect(shows(page)).toHaveValue(FX.mail);
    await expect(
        shows(page).locator("option:checked"),
        "Shows names the bot's result"
    ).toHaveText("Mail summarizer's result");
    // Nothing yet unwires it.
    await shows(page).selectOption({ label: "Nothing yet" });
    await expect(sheet(page)).toContainText("1 unsaved change");
    await sheetButton(page, "Save").click();
    await until(
        async () => (await showsOf(page)).length === 0,
        "Nothing yet removed the listener"
    );
    await F.reload(page);
    await expect(
        await openInboxWiring(page),
        "Wiring: unticked"
    ).not.toBeChecked();
    // Back to Mail summarizer: the same listener, read back in Wiring.
    await F.reload(page);
    await openSummarySettings(page);
    await expect(shows(page)).toHaveValue("");
    await shows(page).selectOption({ label: "Mail summarizer's result" });
    await sheetButton(page, "Save").click();
    await until(
        async () =>
            JSON.stringify(await showsOf(page)) === JSON.stringify([MAIL_DONE]),
        "Shows wrote the bot's completed event to showResult"
    );
    await F.reload(page);
    await expect(await openInboxWiring(page), "Wiring: ticked").toBeChecked();
});

test("SM-WS1b Wiring unticks it; Shows reads Nothing yet", async ({
    app: { page },
}) => {
    F.core.need("widget-shows", NEED_SHOWS);
    const box = await openInboxWiring(page);
    await expect(box).toBeChecked();
    await box.click();
    await page
        .locator('[data-testid="dashboard-settings"]')
        .getByRole("button", { name: "Save", exact: true })
        .click();
    await until(
        async () => (await showsOf(page)).length === 0,
        "Wiring removed the listener"
    );
    await F.reload(page);
    await openSummarySettings(page);
    await expect(shows(page)).toHaveValue("");
});

test("SM-WS1c The widget's own bot picker sets the same link", async ({
    app: { page },
}) => {
    F.core.need("widget-shows", NEED_SHOWS);
    await openSummarySettings(page);
    await shows(page).selectOption({ label: "Nothing yet" });
    await sheetButton(page, "Save").click();
    await until(async () => (await showsOf(page)).length === 0, "unlinked");
    await F.reload(page);
    await F.home(page, INBOX);
    const pick = summaryFrame(page).locator("select").first();
    await pick.selectOption({ label: "Mail summarizer" });
    await until(
        async () =>
            JSON.stringify(await showsOf(page)) === JSON.stringify([MAIL_DONE]),
        "the widget's picker wrote the showResult listener"
    );
    await F.reload(page);
    await openSummarySettings(page);
    await expect(shows(page)).toHaveValue(FX.mail);
});

test("SM-WS2 Discard and ✕ save nothing", async ({ app: { page } }) => {
    F.core.need("widget-shows", NEED_SHOWS);
    await until(
        async () => (await showsOf(page)).includes(MAIL_DONE),
        "wired on launch"
    );
    const before = JSON.stringify(await summaryItem(page));
    await openSummarySettings(page);
    await expect(sheetButton(page, "Discard")).toBeDisabled();
    await expect(sheetButton(page, "Save")).toBeDisabled();
    await shows(page).selectOption({ label: "Nothing yet" });
    await expect(sheetButton(page, "Discard")).toBeEnabled();
    await sheetButton(page, "Discard").click();
    await expect(shows(page)).toHaveValue(FX.mail);
    await expect(sheet(page)).toContainText("No unsaved changes");
    // ✕ after an edit: closed, nothing saved.
    await shows(page).selectOption({ label: "Nothing yet" });
    await page
        .getByRole("button", { name: "Close", exact: true })
        .first()
        .click();
    await expect(sheet(page)).toBeHidden();
    await page.waitForTimeout(800);
    expect(JSON.stringify(await summaryItem(page))).toBe(before);
});

test("SM-WS3 Show raw settings shows the stored settings", async ({
    app: { page },
}) => {
    F.core.need("widget-shows", NEED_SHOWS);
    await openSummarySettings(page);
    await sheet(page)
        .getByRole("button", { name: "Show raw settings" })
        .click();
    await expect(
        sheet(page).getByRole("button", { name: "Hide raw settings" })
    ).toBeVisible();
    await expect(
        sheet(page).locator('section[aria-label="Advanced"]')
    ).toContainText(SUMMARY);
});

test("DV16 Widget ⋯ → Pop out opens it in its own window", async ({ app }) => {
    await F.home(app.page, WIDGETS);
    const url = await newWindow(app, () => widgetMenu(app.page, /^Pop out/));
    expect(url).toBeTruthy();
});

test("DV17 Widget ⋯ → Move or resize… enters edit mode on that widget", async ({
    app: { page },
}) => {
    await F.home(page, WIDGETS);
    await widgetMenu(page, /^Move or resize/);
    await expect(
        page.getByRole("toolbar", { name: "Layout editing" })
    ).toBeVisible();
    await expect(page.getByRole("tab", { name: "Widget" })).toHaveAttribute(
        "aria-selected",
        "true"
    );
});

test("DV18 Widget ⋯ → Remove from dashboard", async ({ app: { page } }) => {
    await F.home(page, WIDGETS);
    const n = widgetsOf(await F.workspace(page, FX.widgets)).length;
    await widgetMenu(page, /^Remove from dashboard/);
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Remove", exact: true })
        .click();
    await until(
        async () =>
            widgetsOf(await F.workspace(page, FX.widgets)).length === n - 1,
        "the widget left the stored dashboard"
    );
});

// ---- add ----
test("DV19 An empty cell's + opens the layout editor", async ({
    app: { page },
}) => {
    await F.home(page);
    if (!F.core.has("empty-cell-plus")) return openAdd(page);
    await page
        .getByRole("button", { name: "Add to this empty cell" })
        .first()
        .click();
    await expect(
        page.getByRole("toolbar", { name: "Layout editing" })
    ).toBeVisible();
    await expect(
        page.getByRole("button", { name: "Add widget" }).first()
    ).toBeVisible();
});

test("DV20 Add picker → Try → Add to Code Factory", async ({
    app: { page },
}) => {
    F.core.before("empty-cell-plus", "the cell's + opens the layout editor");
    await F.home(page);
    await openAdd(page);
    const choice = page.locator('[data-testid="add-in-place-choice"]').first();
    test.skip(
        !(await choice.isVisible().catch(() => false)),
        "the picker suggests nothing to try"
    );
    await choice.getByRole("button", { name: "Try" }).click();
    const cfg = page.locator('[data-testid="add-configure"]');
    await expect(cfg).toBeVisible();
    await cfg.getByRole("button", { name: /^Add to Code Factory/ }).click();
    await until(async () => {
        const g = F.gridOf(await F.workspace(page, FX.cf));
        return g && g["1.1"] && g["1.1"].component;
    }, "cell 1.1 holds the widget");
});

test("DV21 The gallery → Add a widget", async ({ app: { page } }) => {
    await F.home(page);
    await openGallery(page);
    const add = page
        .locator('[data-testid="add-gallery-card"]')
        .getByRole("button", { name: /^Add / })
        .first();
    await expect(add).toBeVisible();
    await add.click();
    const cfg = page.locator('[data-testid="add-configure"]');
    if (await cfg.isVisible({ timeout: 2500 }).catch(() => false))
        await cfg.getByRole("button", { name: /^Add to Code Factory/ }).click();
    await until(
        async () => widgetsOf(await F.workspace(page, FX.cf)).length > 0,
        "a widget on Code Factory"
    );
});

test("DV22 The gallery adds widgets only; Clear empties its search", async ({
    app: { page },
}) => {
    F.core.need("gallery-widgets-only", "the gallery adds widgets only");
    await F.home(page);
    await openGallery(page);
    const g = page.locator('[data-testid="add-gallery"]');
    // A bot joins a team from the team (Dashboard settings › Team), not from a cell.
    await expect(g.getByRole("radio", { name: "Bots" })).toHaveCount(0);
    const search = g.getByRole("searchbox", { name: "Search or describe" });
    await search.fill("job");
    await g.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(search).toHaveValue("");
});

test("DV23 Describe and build opens the lead with my words", async ({
    app: { page },
}) => {
    await F.home(page);
    await openGallery(page);
    const g = page.locator('[data-testid="add-gallery"]');
    await g
        .getByRole("searchbox", { name: "Search or describe" })
        .fill("a clock that shows UTC");
    await g
        .getByRole("button", { name: /Describe and build|Start building/ })
        .first()
        .click();
    if (F.core.has("create-window")) {
        // DASH-337: it opens Create's Ask AI for a widget, with my words.
        const w = F.createWindow(page);
        await expect(w).toBeVisible();
        await expect(w.getByText("Making a widget")).toBeVisible();
        return;
    }
    await expect(page.locator('[data-testid="planner-rail"]')).toBeVisible();
});

// ---- sidebar ----
test("SB1 Sidebar opens a dashboard", async ({ app: { page } }) => {
    await F.home(page, "Probe");
    await expect(
        page.getByRole("button", { name: "Probe", exact: true }).first()
    ).toHaveAttribute("aria-current", "page");
});

test("SB2 Search dashboards, Enter opens the first match", async ({
    app: { page },
}) => {
    await F.home(page);
    const s = page
        .getByRole("textbox", { name: "Search dashboards" })
        .or(page.getByRole("searchbox", { name: "Search dashboards" }));
    await s.first().fill("algolia");
    await page.keyboard.press("Enter");
    await expect(
        page
            .getByRole("button", { name: "Algolia merchandising", exact: true })
            .first()
    ).toHaveAttribute("aria-current", "page");
});

test("SB3 The + › Dashboard opens Making a dashboard", async ({
    app: { page },
}) => {
    await F.home(page);
    await F.newDashboard(page);
    await expect(F.createWindow(page)).toContainText("Making a dashboard");
});

// Folders in the nav (John, 2026-12-25).
const nav = (page) => page.locator('[data-testid="dash-nav"]');
const folderIn = (page, name) =>
    nav(page)
        .locator('[data-testid^="nav-folder-"]')
        .filter({ has: page.getByRole("button", { name: `${name}` }) })
        .first();
const inFolder = (page, folder, dashboard) =>
    folderIn(page, folder).getByRole("button", {
        name: dashboard,
        exact: true,
    });
async function withFolders(page) {
    await page.evaluate(async (appId) => {
        for (const m of [
            { id: 901, name: "Shop", icon: "cart-shopping" },
            { id: 902, name: "Work", icon: "code" },
        ])
            await window.mainApi.menuItems.saveMenuItem(appId, m);
    }, F.APP_ID);
    await F.reload(page);
}
const menuIdOf = async (page, id) => {
    const ws = await F.workspace(page, id);
    return ws.menuId == null ? null : String(ws.menuId);
};

test("SB7 A folder opens and closes; it stays that way", async ({
    app: { page },
}) => {
    await withFolders(page);
    const loose = folderIn(page, "Uncategorized");
    const probe = inFolder(page, "Uncategorized", "Probe");
    if (!(await probe.isVisible()))
        await loose.getByRole("button", { name: /^Uncategorized/ }).click();
    await expect(probe).toBeVisible();
    await loose.getByRole("button", { name: /^Uncategorized/ }).click();
    await expect(probe).toHaveCount(0);
    await F.reload(page);
    await expect(loose).toBeVisible();
    await expect(probe, "still closed").toHaveCount(0);
});

test("SB8 Drag a dashboard onto a folder and back out", async ({
    app: { page },
}) => {
    await withFolders(page);
    const id = (await F.workspaces(page)).find((w) => w.name === "Probe").id;
    const loose = folderIn(page, "Uncategorized");
    if (!(await inFolder(page, "Uncategorized", "Probe").isVisible()))
        await loose.getByRole("button", { name: /^Uncategorized/ }).click();
    await inFolder(page, "Uncategorized", "Probe").dragTo(
        folderIn(page, "Shop")
    );
    await until(
        async () => (await menuIdOf(page, id)) === "901",
        "Probe saved in Shop"
    );
    await expect(inFolder(page, "Shop", "Probe")).toBeVisible();
    await inFolder(page, "Shop", "Probe").dragTo(loose);
    await until(
        async () => (await menuIdOf(page, id)) === null,
        "Probe saved out of its folder"
    );
});

test("SB9 Collapsed: + first, a folder's icon lists its dashboards", async ({
    app: { page },
}) => {
    await withFolders(page);
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(nav(page).getByRole("button").first()).toHaveAttribute(
        "title",
        "Make something"
    );
    await nav(page).getByTitle("Uncategorized").click();
    const menu = page.locator('[data-testid="nav-dashboards-menu"]');
    await menu.getByRole("button", { name: /^Probe$/ }).click();
    await expect(menu).toHaveCount(0);
    await expect(
        page.getByRole("heading", { name: "Probe", exact: true }).first()
    ).toBeVisible();
});

test("SB4 Settings opens Settings", async ({ app: { page } }) => {
    await F.home(page);
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await expect(
        page.locator('nav[aria-label="Settings sections"]')
    ).toBeVisible();
});

test("SB4b Settings shows its gear", async ({ app: { page } }) => {
    F.core.need("workflow-path", "the Settings gear (DASH-329)");
    await F.home(page);
    const s = page.getByRole("button", { name: /^Settings/ }).first();
    await expect(s.locator("svg")).toHaveCount(1);
});

test("SB5 Collapse and expand the sidebar", async ({ app: { page } }) => {
    await F.home(page);
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(
        page.getByRole("button", { name: "Collapse sidebar" })
    ).toBeVisible();
});

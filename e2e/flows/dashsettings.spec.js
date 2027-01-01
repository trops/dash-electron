/**
 * Dashboard settings (the ⚙ on a dashboard). The brief lives on the
 * Workflow (workflow F1); wiring is the Listeners page.
 * See ACTIONS.md › Dashboard settings.
 */
const fs = require("fs");
const path = require("path");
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

// DASH-334: the Bots page is Team, the menu's last page. DASH-333: General
// is first, Widgets second, Providers is shown as Connections and Listeners
// as Wiring (their test ids keep the keys providers / listeners).
const GENERAL = F.core.has("general-page");
const WIRING = GENERAL ? "Wiring" : "Listeners";
const KEYS = { Connections: "providers", Wiring: "listeners" };
const PAGES = GENERAL
    ? [
          "General",
          "Widgets",
          "Connections",
          "Wiring",
          "Notifications",
          "Permissions",
          "Dependencies",
          "Team",
      ]
    : F.core.has("team-page")
    ? [
          "Providers",
          "Listeners",
          "Notifications",
          "Widgets",
          "Permissions",
          "Dependencies",
          "Team",
      ]
    : [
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
                `[data-testid="dashboard-settings-${
                    KEYS[p] || p.toLowerCase()
                }"]`
            )
        ).toBeVisible();
    });
}

test("DS2 Listeners: wire a widget to an event", async ({ app: { page } }) => {
    await open(page, WIRING);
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
    await open(page, WIRING, "Code Factory");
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
    F.core.before(
        "team-page",
        "the Bots page is Dashboard settings › Team (DASH-334; see DS-T*)"
    );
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
        "team-page",
        "the Bots page is Dashboard settings › Team (DASH-334; see DS-T*)"
    );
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
    F.core.before(
        "team-page",
        "the Bots page is Dashboard settings › Team (DASH-334; see DS-T*)"
    );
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
    F.core.before(
        "team-page",
        "the Bots page is Dashboard settings › Team (DASH-334; see DS-T*)"
    );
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
    F.core.before(
        "team-page",
        "the Bots page is Dashboard settings › Team (DASH-334; see DS-T*)"
    );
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
    await rowOf("Code Factory lead").first().click();
    await expect(botWin(page), "the lead's window").toBeVisible();
    await expect(botWin(page)).toContainText("Code Factory lead");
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

// ---- Dashboard settings › Team (DASH-334; screen map marks 16, 30, 52–56)
// The Bots page is Team: Bots tiles (+ Add to team, Open workflow, a tile
// opens its bot window, setup dots), Shared values (W1), Team skills (add,
// tick on / off, remove), Budget (amount, Day / Week / Month, Each bot
// this period), Export team and Publish team…. Shared values and the
// budget wait for the window's Save; team skills apply right away.
const NEED_TEAM = "Dashboard settings › Team (dash-core DASH-334)";
const teamPage = (page) =>
    modal(page).locator('[data-testid="dashboard-settings-team"]');
const teamCard = (page, id) => teamPage(page).locator(`[data-testid="${id}"]`);
async function openTeam(page) {
    F.core.need("team-page", NEED_TEAM);
    await open(page, "Team", "Code Factory");
    await expect(teamPage(page)).toBeVisible();
}
const teamValues = (page, ws = FX.cf) => F.api(page, "bots.getTeamValues", ws);

test("DS-T1 Shared values: Work folder is saved by Save", async ({
    app: { page },
}) => {
    await openTeam(page);
    const field = teamPage(page).getByRole("textbox", { name: "Work folder" });
    const was = await field.inputValue();
    await field.fill(`${was}-t1`);
    await expect(modal(page)).toContainText("1 unsaved change");
    await save(page);
    await until(
        async () => (await teamValues(page)).values.workRoot === `${was}-t1`,
        "the new work folder saved"
    );
    await openTeam(page);
    await expect(
        teamPage(page).getByRole("textbox", { name: "Work folder" })
    ).toHaveValue(`${was}-t1`);
});

test("DS-T2 Shared values: another team in the same folder warns, Save still saves (W1)", async ({
    app: { page },
}) => {
    F.core.need("team-page", NEED_TEAM);
    await F.home(page, "Code Factory");
    const folder = (await teamValues(page)).values.workRoot;
    await F.api(page, "bots.setTeamValues", FX.probe, {
        declare: [{ name: "workRoot", label: "Work folder", type: "folder" }],
        values: { workRoot: folder },
    });
    await openTeam(page);
    await expect(
        teamPage(page).getByText(
            `Probe also works in ${folder}. If both teams run a job at the same time, they can overwrite each other's changes.`
        )
    ).toBeVisible();
    // A warning, never a block.
    await teamPage(page)
        .getByRole("textbox", { name: "Work folder" })
        .fill(folder + "/x");
    await save(page);
    await until(
        async () => (await teamValues(page)).values.workRoot === folder + "/x",
        "saved despite the warning"
    );
});

test("DS-T3 Shared values: Repos chips, Add and remove", async ({
    app: { page },
}) => {
    F.core.need("team-page", NEED_TEAM);
    await F.home(page, "Code Factory");
    await F.api(page, "bots.setTeamValues", FX.cf, {
        declare: [
            {
                name: "repos",
                label: "Repos",
                type: "table",
                columns: [{ name: "url", label: "URL", type: "text" }],
            },
        ],
        values: { repos: [{ key: "dash-core", url: "u1" }] },
    });
    await openTeam(page);
    await expect(
        teamPage(page).locator('[data-testid="team-setting-repos-chip"]')
    ).toHaveText(["dash-core"]);
    await teamPage(page).getByRole("button", { name: "Add to Repos" }).click();
    await teamPage(page)
        .getByRole("textbox", { name: "Repos row 2 key" })
        .fill("dash-react");
    await teamPage(page)
        .getByRole("button", { name: "Remove dash-core" })
        .click();
    await save(page);
    await until(
        async () =>
            JSON.stringify(
                ((await teamValues(page)).values.repos || []).map((r) => r.key)
            ) === JSON.stringify(["dash-react"]),
        "repos: dash-react only"
    );
});

test("DS-T4 Team skills: tick, Always load, untick (the Skills list, mark 80)", async ({
    app: { page },
}) => {
    await openTeam(page);
    const card = teamCard(page, "team-skills");
    const teamOf = async (name) => {
        const s = ((await F.api(page, "skills.list")) || []).find(
            (x) => x.name === name
        );
        return s
            ? (s.teams || []).find((t) => String(t.workspaceId) === FX.cf)
            : null;
    };
    await expect(card).toContainText("on this team");
    await card.getByLabel("Find a skill").fill("summaries");
    await card
        .getByRole("checkbox", { name: "Give summaries to the team" })
        .click();
    await until(
        async () => !!(await teamOf("summaries")),
        "summaries on the team"
    );
    await card.getByTestId("team-skill-summaries").getByRole("switch").click();
    await until(
        async () => (await teamOf("summaries")).always === true,
        "summaries Always load"
    );
    await card.getByTestId("team-skill-summaries").getByRole("switch").click();
    await until(
        async () => !(await teamOf("summaries")).always,
        "summaries not Always load"
    );
    await card
        .getByRole("checkbox", { name: "Give summaries to the team" })
        .click();
    await until(
        async () => !(await teamOf("summaries")),
        "summaries off the team"
    );
});

test("DS-T4b Team skills: + New skill opens Create on Making a skill", async ({
    app: { page },
}) => {
    await openTeam(page);
    await teamCard(page, "team-skills")
        .getByRole("button", { name: "+ New skill" })
        .click();
    await expect(F.createWindow(page)).toBeVisible();
    await expect(F.createWindow(page)).toContainText("Making a skill");
});

test("DS-T15 Shared values: add a value, edit it, remove it (77, 78)", async ({
    app: { page },
}) => {
    await openTeam(page);
    const card = teamCard(page, "team-shared");
    await card.getByRole("button", { name: "+ Add a shared value" }).click();
    const form = card.locator('[data-testid="shared-value-form"]');
    await form.getByRole("textbox", { name: "Name" }).fill("Email account");
    await expect(form).toContainText("Bots use it as {emailAccount}.");
    await form
        .getByRole("textbox", { name: "What it's for" })
        .fill("The inbox the bots read");
    await form.getByRole("button", { name: "Add", exact: true }).click();
    const declared = async () =>
        ((await teamValues(page)).declared || []).find(
            (s) => s.name === "emailAccount"
        );
    await until(async () => {
        const d = await declared();
        return d && d.type === "text" && d.required === true;
    }, "{emailAccount} declared");
    // Edit, in place: its kind; it keeps its name.
    await card.getByRole("button", { name: "Edit Email account" }).click();
    await form.getByRole("combobox", { name: "Kind" }).selectOption("folder");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await until(
        async () => ((await declared()) || {}).type === "folder",
        "{emailAccount} is a web address"
    );
    await card.getByRole("button", { name: "Remove Email account" }).click();
    await until(async () => !(await declared()), "{emailAccount} removed");
});

test("DS-T16 Shared values: a List's items are just their text, as chips", async ({
    app: { page },
}) => {
    await openTeam(page);
    const card = teamCard(page, "team-shared");
    await card.getByRole("button", { name: "+ Add a shared value" }).click();
    const form = card.locator('[data-testid="shared-value-form"]');
    await form.getByRole("textbox", { name: "Name" }).fill("Inboxes");
    await form.getByRole("combobox", { name: "Kind" }).selectOption("table");
    await form.getByRole("button", { name: "Add", exact: true }).click();
    await until(
        async () =>
            JSON.stringify(
                (
                    ((await teamValues(page)).declared || []).find(
                        (s) => s.name === "inboxes"
                    ) || {}
                ).columns
            ) === "[]",
        "{inboxes} declared with no columns"
    );
    for (const item of ["support@acme.com", "Billing team"]) {
        await card.getByRole("button", { name: "Add to Inboxes" }).click();
        const box = card.getByRole("textbox", { name: "New item in Inboxes" });
        await box.fill(item);
        await box.press("Enter");
    }
    // A chip opens nothing.
    await expect(
        card.getByRole("button", { name: "Change support@acme.com" })
    ).toHaveCount(0);
    await save(page);
    await until(
        async () =>
            JSON.stringify((await teamValues(page)).values.inboxes || []) ===
            JSON.stringify([
                { key: "support@acme.com" },
                { key: "Billing team" },
            ]),
        "inboxes: support@acme.com, Billing team"
    );
    await openTeam(page);
    await expect(
        teamCard(page, "team-shared").locator(
            '[data-testid="team-setting-inboxes-chip"]'
        )
    ).toHaveText(["support@acme.com", "Billing team"]);
});

test("DS-T17 Shared values: a team with none says so (79)", async ({
    app: { page },
}) => {
    F.core.need("team-page", NEED_TEAM);
    await open(page, "Team", "Probe");
    await expect(teamPage(page)).toContainText("No shared values yet.");
    await expect(
        teamPage(page).getByRole("button", { name: "Show how bots use it" })
    ).toBeDisabled();
});

test("DS-T5 Budget: the amount and Day / Week / Month are saved by Save", async ({
    app: { page },
}) => {
    await openTeam(page);
    const card = teamCard(page, "team-budget");
    await card.getByRole("textbox", { name: "Team budget" }).fill("12");
    await card.getByRole("radio", { name: "Week" }).click();
    await save(page);
    await until(async () => {
        const b = (await F.api(page, "bots.getBudgets")) || {};
        const v = b[`workflow:${FX.cf}/main`]; // the workflow's (John 2026-12-16)
        return v && v.amount === 12 && v.period === "week";
    }, "$12 a week for Code Factory");
});

test("DS-T18 Team tasks: Takes tasks via MCP, the passphrase and the wait are saved by Save (DASH-338)", async ({
    app: { page },
}) => {
    F.core.need(
        "no-own-starts",
        "Team tasks moved to Dashboard settings › Team (John 2026-12-17, DASH-338)"
    );
    await openTeam(page);
    const tasks = teamCard(page, "mcp-task-settings");
    await expect(tasks).toContainText("Team tasks");
    const settings = () => F.api(page, "bots.getTeamSettings", FX.cf);
    const was = !!((await settings()) || {}).takesMcpTasks;
    if (!was)
        await tasks
            .getByRole("switch", { name: "Takes tasks via MCP" })
            .click();
    await tasks
        .getByRole("switch", { name: "Ask for a passphrase first" })
        .click();
    await tasks.getByRole("radio", { name: "12 h" }).click();
    await expect(modal(page)).toContainText("unsaved change");
    await save(page);
    await until(async () => {
        const s = (await settings()) || {};
        const h = await F.api(page, "bots.getApprovalWaitHours", FX.cf);
        return s.takesMcpTasks && s.asksTaskPassphrase && Number(h) === 12;
    }, "the team's tasks settings saved");
});

test("DS-T18b Team tasks: on for all teams, this team can still be turned off, and stays off (DASH-373)", async ({
    app,
}) => {
    F.core.need("mcp-tools-grid", "A team's own MCP switches (DASH-373)");
    const TITLES = [
        "Takes tasks via MCP",
        "MCP clients can manage this team's bots",
    ];
    const sw = (name) =>
        teamCard(app.page, "mcp-task-settings").getByRole("switch", { name });
    // What an app connected over MCP gets: the teams it may give tasks.
    const takes = async () =>
        (await F.api(app.page, "bots.listMcpTaskTeams")).map((t) =>
            String(t.id)
        );
    const teamsOff = async () =>
        (await F.api(app.page, "bots.getMcpBotSettings")).teamsOff;
    await F.api(app.page, "bots.setTakesMcpBots", "*", true);
    const cf = String(FX.cf);
    const others = (await takes()).filter((id) => id !== cf);

    await openTeam(app.page);
    for (const name of TITLES) {
        await expect(sw(name)).toBeChecked();
        await expect(sw(name)).toBeEnabled();
        await sw(name).click();
    }
    await save(app.page);
    await until(
        async () =>
            !(await takes()).includes(cf) && (await teamsOff()).includes(cf),
        "this team is off"
    );
    expect(await takes(), "every other team stays on").toEqual(others);

    await app.restart();
    await openTeam(app.page);
    for (const name of TITLES) await expect(sw(name)).not.toBeChecked();
    // Turned on again by itself.
    await sw(TITLES[1]).click();
    await save(app.page);
    await until(async () => !(await teamsOff()).includes(cf), "bots on again");
    expect(await takes(), "tasks stay off").not.toContain(cf);
});

test("DS-T6 Budget: Each bot this period lists every bot for the picked period", async ({
    app: { page },
}) => {
    await openTeam(page);
    const card = teamCard(page, "team-budget");
    await card
        .getByRole("button", { name: "Show each bot's spending" })
        .click();
    const list = card.locator('[data-testid="team-budget-bots"]');
    for (const period of ["Day", "Week", "Month"]) {
        await card.getByRole("radio", { name: period }).click();
        await expect(list).toContainText("Triage");
        await expect(list).toContainText("Coder");
        // An amount for each bot, not "—" (bots.spendingForPeriod answers).
        await expect(list).not.toContainText("—");
        await expect(list).toContainText("$");
    }
});

test("DS-T7 Bots: Open workflow shows the workflow", async ({
    app: { page },
}) => {
    await openTeam(page);
    await teamCard(page, "team-bots")
        .getByRole("button", { name: "Open workflow", exact: true })
        .click();
    await expect(modal(page)).toBeHidden();
    await expect(page.locator('[data-testid="workflow-view"]')).toBeVisible();
    await expect(botWin(page)).toBeHidden();
});

test("DS-T8 Bots: a tile opens its bot window over Dashboard settings", async ({
    app: { page },
}) => {
    await openTeam(page);
    await teamCard(page, "team-bots")
        .getByText("Coder", { exact: true })
        .click();
    await expect(botWin(page)).toBeVisible();
    await expect(botWin(page)).toContainText("Coder");
    await closeBotWin(page);
    await expect(botWin(page)).toBeHidden();
    await expect(modal(page)).toBeVisible();
});

test("DS-T9 Bots: each tile has a setup dot with its reason on hover", async ({
    app: { page },
}) => {
    await openTeam(page);
    const dots = teamCard(page, "team-bots").locator(
        '[data-testid="bot-setup-dot"]'
    );
    await expect(dots.first()).toBeVisible();
    // "Paused": a paused bot that needs nothing (dash-core #1191).
    for (const t of await dots.evaluateAll((els) =>
        els.map((e) => e.getAttribute("title"))
    ))
        expect(t).toMatch(/^(Has what it needs|Paused|Needs something: .+)$/);
});

test("DS-T10 + Add to team: tick a bot, Add 1 to team", async ({
    app: { page },
}) => {
    await openTeam(page);
    await teamCard(page, "team-bots")
        .getByRole("button", { name: "+ Add to team" })
        .click();
    const win = page.locator('[data-testid="add-bots-window"]');
    await expect(win).toContainText("Add bots to Code Factory's team");
    await win.getByRole("checkbox", { name: "Add Docs helper" }).click();
    await expect(win).toContainText("1 ticked");
    await win.getByRole("button", { name: "Add 1 to team" }).click();
    await expect(win).toBeHidden();
    await until(
        async () => String((await F.bot(page, FX.docs)).workspaceId) === FX.cf,
        "Docs helper is on Code Factory's team"
    );
    await expect(teamCard(page, "team-bots")).toContainText("Docs helper");
});

test("DS-T11 + Add to team › Cancel adds nothing", async ({
    app: { page },
}) => {
    await openTeam(page);
    await teamCard(page, "team-bots")
        .getByRole("button", { name: "+ Add to team" })
        .click();
    const win = page.locator('[data-testid="add-bots-window"]');
    await win.getByRole("checkbox", { name: "Add Docs helper" }).click();
    await win.getByRole("button", { name: "Cancel" }).click();
    await expect(win).toBeHidden();
    expect((await F.bot(page, FX.docs)).workspaceId).toBeNull();
});

test("DS-T12 + Add to team › + Make a new bot opens Create on Making a bot", async ({
    app: { page },
}) => {
    await openTeam(page);
    await teamCard(page, "team-bots")
        .getByRole("button", { name: "+ Add to team" })
        .click();
    await page
        .locator('[data-testid="add-bots-window"]')
        .getByRole("button", { name: "+ Make a new bot" })
        .click();
    await expect(F.createWindow(page)).toBeVisible();
    await expect(F.createWindow(page)).toContainText("Making a bot");
    await expect(F.createWindow(page)).toContainText("Code Factory");
});

test("DS-T13 Publish team… opens the publish window", async ({
    app: { page },
}) => {
    await openTeam(page);
    await teamPage(page)
        .getByRole("button", { name: "Publish team…", exact: true })
        .click();
    await expect(
        page
            .getByText(/Sign in to the Dash registry to publish|Publish team/)
            .first(),
        "a publish or registry sign-in window"
    ).toBeVisible();
});

test("DS-T14 Export team", async () => {
    test.skip(
        true,
        "opens the OS save dialog (main process); needs a dialog stub (e2e/helpers/file-dialog-override.js), not wired yet"
    );
});

// ---- Dashboard settings › General (DASH-333; screen map mark 13)
// Name, Folder, Theme, and a Layout card with Scrollable and Pinned
// sidebar. Every change waits for the window's footer Save (Discard drops
// it). The ⚙ opens on General.
const NEED_GENERAL = "Dashboard settings › General (dash-core DASH-333)";
const generalPage = (page) =>
    modal(page).locator('[data-testid="dashboard-settings-general"]');
async function openGeneral(page, dash = "Code Factory") {
    F.core.need("general-page", NEED_GENERAL);
    await open(page, "General", dash);
    await expect(generalPage(page)).toBeVisible();
}
const g = (page) => ({
    name: generalPage(page).getByRole("textbox", { name: "Name" }),
    folder: generalPage(page).getByRole("combobox", { name: "Folder" }),
    theme: generalPage(page).getByRole("combobox", { name: "Theme" }),
    scrollable: generalPage(page).getByRole("switch", { name: "Scrollable" }),
    pinned: generalPage(page).getByRole("switch", { name: "Pinned sidebar" }),
});
const rootOf = (ws) =>
    ((ws.pages && ws.pages[0] && ws.pages[0].layout) || ws.layout || []).find(
        (i) => i && i.parent === 0
    );

test("SM-G1 The ⚙ opens Dashboard settings on General", async ({
    app: { page },
}) => {
    F.core.need("general-page", NEED_GENERAL);
    await open(page, null, "Code Factory");
    await expect(generalPage(page)).toBeVisible();
    await expect(g(page).name).toHaveValue("Code Factory");
});

test("SM-G2 Name: rename, Save", async ({ app: { page } }) => {
    await openGeneral(page);
    await g(page).name.fill("Code Factory 2");
    await save(page);
    await until(
        async () => (await F.workspace(page, FX.cf)).name === "Code Factory 2",
        "the dashboard renamed"
    );
    await expect(
        page
            .getByRole("button", { name: "Code Factory 2", exact: true })
            .first(),
        "the sidebar shows the new name"
    ).toBeVisible();
});

test("SM-G3 Folder: move it to a folder, Save", async ({ app: { page } }) => {
    F.core.need("general-page", NEED_GENERAL);
    await F.api(page, "menuItems.saveMenuItem", F.APP_ID, {
        id: 4242,
        name: "Flow folder",
        icon: "folder",
    });
    await F.reload(page);
    await openGeneral(page);
    await g(page).folder.selectOption({ label: "Flow folder" });
    await save(page);
    await until(
        async () => String((await F.workspace(page, FX.cf)).menuId) === "4242",
        "menuId is the folder's"
    );
});

test("SM-G4 Theme: pick a theme, Save", async ({ app: { page } }) => {
    await openGeneral(page);
    await expect(g(page).theme).toHaveValue("theme-1");
    await g(page).theme.selectOption({ label: "Default 2" });
    await save(page);
    await until(
        async () => (await F.workspace(page, FX.cf)).themeKey === "theme-2",
        "themeKey theme-2"
    );
});

test("SM-G5 Layout › Scrollable, Save", async ({ app: { page } }) => {
    await openGeneral(page);
    await expect(g(page).scrollable).toHaveAttribute("aria-checked", "false");
    await g(page).scrollable.click();
    await save(page);
    await until(
        async () => rootOf(await F.workspace(page, FX.cf)).scrollable === true,
        "the shown page's root layout is scrollable"
    );
});

test("SM-G6 Layout › Pinned sidebar, Save", async ({ app: { page } }) => {
    await openGeneral(page);
    await g(page).pinned.click();
    await save(page);
    await until(
        async () => (await F.workspace(page, FX.cf)).sidebarEnabled === true,
        "sidebarEnabled"
    );
});

test("SM-G7 Discard drops the change, nothing saved", async ({
    app: { page },
}) => {
    await openGeneral(page);
    await g(page).name.fill("Not saved");
    await g(page).pinned.click();
    await modal(page)
        .getByRole("button", { name: "Discard", exact: true })
        .click();
    await expect(g(page).name, "the field is back").toHaveValue("Code Factory");
    await page.waitForTimeout(800);
    const ws = await F.workspace(page, FX.cf);
    expect(ws.name).toBe("Code Factory");
    expect(!!ws.sidebarEnabled).toBe(false);
});

test("SM-G8 Close with a change asks first (DS8 on General)", async ({
    app: { page },
}) => {
    await openGeneral(page);
    await g(page).name.fill("Unsaved");
    await expect(
        modal(page).getByTestId("dashboard-settings-changes")
    ).toHaveText("1 unsaved change");
    // The window's ✕ (Escape takes the same path, but missed in 2 of 6 CI
    // runs: see the DASH-333 report).
    await modal(page)
        .getByRole("button", { name: "Close", exact: true })
        .click();
    await expect(page.getByText("Discard unsaved changes?")).toBeVisible();
});

// ---- Dashboard settings › Wiring (DASH-333; screen map mark 15)
const wiring = (page) =>
    modal(page).locator('[data-testid="dashboard-settings-listeners"]');
const eventsOf = (page, sender) =>
    F.wiringEvents(
        wiring(page).locator('[data-testid="listeners-events"]'),
        sender
    );

// Code Factory gets the stories' Open tickets, Pull requests (wired to
// ticketSelected) and Runs this week first (F.seedCodeFactoryWidgets).
async function openWiring(page) {
    F.core.need("general-page", NEED_GENERAL);
    await F.seedCodeFactoryWidgets(page);
    await open(page, WIRING, "Code Factory");
    await expect(wiring(page)).toBeVisible();
}
const tell = (page) => wiring(page).locator('[data-testid="listeners-detail"]');

test("SM-WR1 Wiring: pick an event, Tell these follows it", async ({
    app: { page },
}) => {
    await openWiring(page);
    const ticket = (await eventsOf(page, "Open tickets")).filter({
        hasText: /ticket ?selected/i,
    });
    await expect(ticket, "ticketSelected from Open tickets").toBeVisible();
    await ticket.click();
    await expect(
        tell(page).getByRole("checkbox", {
            name: "Pull requests showTicket listens to ticketSelected",
        }),
        "Pull requests, ticked as stored"
    ).toBeChecked();
    await (await eventsOf(page, "Pull requests"))
        .filter({ hasText: /pr ?selected/i })
        .click();
    // One sender is open at a time: Open tickets' event is put away.
    await expect(ticket).toHaveCount(0);
    // A widget isn't offered its own event: Pull requests isn't listed for
    // prSelected; Runs this week is, not ticked.
    await expect(
        tell(page).getByRole("checkbox", {
            name: /^Runs this week showTicket listens to prSelected$/i,
        }),
        "the other event's listeners, not ticked"
    ).not.toBeChecked();
});

test("SM-WR2 Wiring: send a bot's result to a widget", async ({
    app: { page },
}) => {
    await openWiring(page);
    const done = (await eventsOf(page, "Coder"))
        .filter({ hasText: /completed/i })
        .first();
    await expect(done, "a bot's Completed event").toBeVisible();
    await done.click();
    const box = tell(page)
        .getByRole("checkbox", { name: /^Runs this week .* listens to /i })
        .first();
    await box.click();
    await save(page);
    await until(
        async () =>
            F.allItems(await F.workspace(page, FX.cf)).some((i) =>
                Object.values(i.listeners || {})
                    .flat()
                    .some((e) => /completed$/i.test(String(e)))
            ),
        "Runs this week listens to the bot's completed event"
    );
});

// ---- Dashboard settings › Connections (DASH-335; screen map marks 33–37)
// The fixture's accounts are saved through the app (seedProviders); Code
// Factory's bots name the board's accounts; the GitHub server answers from
// a stand-in. Picks wait for the window's Save; a bot's own pick is kept on
// the dashboard (workspace.botAccounts), so its other teams keep theirs.
const {
    seedProviders: seedConnProviders,
    plainKeychainIfMissing: plainConnKeychain,
} = require("../helpers/seed-fixture");
const {
    stubMcpServer: stubConnServer,
} = require("../helpers/mock-mcp-transport");
const NEED_CONN = "Dashboard settings › Connections (dash-core DASH-335)";
const CONN_TOOLS = [
    { name: "get_file_contents", inputSchema: { type: "object" } },
    { name: "list_issues", inputSchema: { type: "object" } },
];
const conn = (page) =>
    modal(page).locator('[data-testid="dashboard-settings-providers"]');
async function openConnections(app, dash = "Code Factory") {
    F.core.need("connections-page", NEED_CONN);
    const { page } = app;
    await plainConnKeychain(app.electronApp);
    await seedConnProviders(page);
    await stubConnServer(app.electronApp, {
        match: { commandIncludes: "server-github" },
        tools: CONN_TOOLS,
        callResults: {},
    });
    for (const [id, patch] of [
        [FX.coder, { mcpServers: ["trops"] }],
        [FX.reviewer, { mcpServers: ["trops-reviewer"] }],
        [FX.triage, { mcpServers: ["databake"] }],
    ])
        await F.api(page, "bots.save", { id, ...patch });
    await F.reload(page);
    await open(page, "Connections", dash);
    await expect(conn(page)).toBeVisible();
}
const service = (page, type) =>
    conn(page).locator(`[data-testid="provider-type-${type}"]`);
// A plain dropdown, or since each connection says what it is under its name
// (John 2026-12-28), dash-react's custom one: a button and its listbox.
const picker = (page, name) =>
    conn(page)
        .getByRole("combobox", { name })
        .or(conn(page).getByRole("button", { name }))
        .first();
const dashAccountName = (label) => `${label} account for this dashboard`;
const dashAccount = (page, label) => picker(page, dashAccountName(label));
const isPlain = (menu) => menu.evaluate((el) => el.tagName === "SELECT");
async function choose(page, name, account) {
    const menu = picker(page, name);
    await expect(menu).toBeVisible();
    if (await isPlain(menu)) return menu.selectOption(account);
    await menu.click();
    await page
        .getByRole("listbox", { name })
        .getByRole("option", { name: new RegExp(`^${account}(?![\\w-])`) })
        .click();
}
async function expectPicked(page, name, account) {
    const menu = picker(page, name);
    await expect(menu).toBeVisible();
    if (await isPlain(menu)) await expect(menu).toHaveValue(account);
    // Its name is an element of its own, above what the connection is.
    else
        await expect(
            menu.getByText(
                account
                    ? new RegExp(`^${account}( \\(|$)`)
                    : /^(Same as dashboard|Dashboard default)/
            )
        ).toBeVisible();
}
// A bot picker that lists LLM connectors is dash-react's custom dropdown
// (its options have a description): a button, then a listbox of options.
const botMenu = (page, bot, label) =>
    conn(page).getByRole("button", { name: `${bot} ${label} account` });
async function pickFromMenu(page, bot, label, option) {
    await botMenu(page, bot, label).click();
    await page
        .getByRole("listbox", { name: `${bot} ${label} account` })
        .getByRole("option", {
            name: new RegExp(`^${option.replace(/[()]/g, "\\$&")}`),
        })
        .click();
}

test("SM-C1 Pick a service: its account, widgets and bots", async ({ app }) => {
    const { page } = app;
    await openConnections(app);
    await service(page, "jira").click();
    await expect(dashAccount(page, "Jira")).toBeVisible();
    await expect(botMenu(page, "Triage", "Jira")).toBeVisible();
    await service(page, "github").click();
    await expectPicked(page, dashAccountName("GitHub"), "trops");
    await expectPicked(page, "Coder GitHub account", "");
    await expectPicked(page, "Reviewer GitHub account", "trops-reviewer");
});

test("SM-C2 Default for this dashboard: an account, Save", async ({ app }) => {
    const { page } = app;
    await openConnections(app);
    await service(page, "github").click();
    await choose(page, dashAccountName("GitHub"), "trops-reviewer");
    await expect(
        conn(page)
            .getByText(
                /^(Same as dashboard|Dashboard default) \(trops-reviewer\)$/
            )
            .first(),
        "Coder follows the dashboard"
    ).toBeAttached();
    await save(page);
    await until(async () => {
        const ws = await F.workspace(page, FX.cf);
        return (ws.serviceAccounts || {}).github === "trops-reviewer";
    }, "Code Factory's GitHub account is trops-reviewer");
    const ws = await F.workspace(page, FX.cf);
    // Coder follows the dashboard; Reviewer keeps its own pick.
    expect((ws.botAccounts || {})[FX.coder]).toEqual({});
    expect((ws.botAccounts || {})[FX.reviewer]).toEqual({
        github: "trops-reviewer",
    });
});

test("SM-C3 A bot's own account, Save: this dashboard only", async ({
    app,
}) => {
    const { page } = app;
    await openConnections(app);
    await service(page, "github").click();
    await choose(page, "Coder GitHub account", "trops-reviewer");
    await save(page);
    await until(async () => {
        const ws = await F.workspace(page, FX.cf);
        return (
            ((ws.botAccounts || {})[FX.coder] || {}).github === "trops-reviewer"
        );
    }, "Coder's GitHub pick on Code Factory");
    // The bot itself, and its other teams, are unchanged.
    expect((await F.bot(page, FX.coder)).mcpServers).toEqual(["trops"]);
    const probe = await F.workspace(page, FX.probe);
    expect(((probe && probe.botAccounts) || {})[FX.coder]).toBeUndefined();
});

test("SM-C4 LLM connector for a bot; widgets never list one", async ({
    app,
}) => {
    const { page } = app;
    await openConnections(app);
    await service(page, "jira").click();
    await expect(
        conn(page)
            .locator('[data-testid="provider-row"]')
            .getByText("(Claude)"),
        "a widget's picker has no LLM connectors"
    ).toHaveCount(0);
    await botMenu(page, "Triage", "Jira").click();
    await expect(
        page
            .getByRole("listbox", { name: "Triage Jira account" })
            .getByRole("group", { name: "LLM connectors" })
            .getByRole("option", { name: /^Atlassian \(Claude\)/ })
    ).toHaveCount(1);
    await page.keyboard.press("Escape");
    await pickFromMenu(page, "Triage", "Jira", "Atlassian (Claude)");
    await save(page);
    await until(async () => {
        const ws = await F.workspace(page, FX.cf);
        return (
            ((ws.botAccounts || {})[FX.triage] || {}).jira ===
            "Atlassian (Claude)"
        );
    }, "Triage's Jira pick is the Atlassian connector");
});

test("SM-C5 On an API key: a connector can't be picked, one in use Won't run", async ({
    app,
}) => {
    const { page } = app;
    F.core.need("connections-page", NEED_CONN);
    await F.api(page, "bots.setSettings", { ai: { backend: "api" } });
    await openConnections(app, "Inbox summary");
    const row = conn(page)
        .locator('[data-testid="provider-bot-row"]')
        .filter({ hasText: "Mail summarizer" });
    await expect(row.getByText("Won't run")).toBeVisible();
    await pickFromMenu(page, "Mail summarizer", "Gmail", "personal");
    await expect(row.getByText("Won't run")).toHaveCount(0);
    // The connector stays listed, with why, but picking it isn't taken.
    await botMenu(page, "Mail summarizer", "Gmail").click();
    const opt = page
        .getByRole("listbox", { name: "Mail summarizer Gmail account" })
        .getByRole("option", { name: /^Gmail \(Claude\)/ });
    await expect(opt).toContainText(
        "Mail summarizer runs on an API key, which has no connectors"
    );
    await opt.click();
    await expect(botMenu(page, "Mail summarizer", "Gmail")).toContainText(
        "personal"
    );
    await expect(
        modal(page).getByTestId("dashboard-settings-changes")
    ).toHaveText("1 unsaved change");
});

async function openConnect(app) {
    const { page } = app;
    await openConnections(app);
    await service(page, "github").click();
    await conn(page)
        .getByRole("button", { name: "+ Connect a GitHub account" })
        .click();
    const setup = conn(page).locator('[data-testid="connect-account"]');
    await expect(setup).toBeVisible();
    return setup;
}

test("SM-C6 + Connect a <service> account opens its setup on the page", async ({
    app,
}) => {
    const setup = await openConnect(app);
    await expect(
        setup.getByRole("textbox", { name: /^(Connection|Provider) Name$/ })
    ).toBeVisible();
    await expect(
        setup.getByText("Personal Access Token").first()
    ).toBeVisible();
});

test("SM-C7 Connect: Configure, Next goes to Test & Tools", async ({ app }) => {
    const setup = await openConnect(app);
    await setup
        .getByRole("textbox", { name: /^(Connection|Provider) Name$/ })
        .fill("trops-flow");
    await setup.getByRole("button", { name: "Next", exact: true }).click();
    await expect(
        setup.getByRole("button", { name: "Fetch Tools" })
    ).toBeVisible();
});

test("SM-C8 Connect: Authorize", async () => {
    test.skip(
        true,
        "no catalog service in the fixture signs in on its own page without a real browser sign-in (mcp.authorize has no stub yet)"
    );
});

test("SM-C9 + SM-C10 Connect: Fetch Tools, Save MCP Server", async ({
    app,
}) => {
    const { page } = app;
    const setup = await openConnect(app);
    await setup
        .getByRole("textbox", { name: /^(Connection|Provider) Name$/ })
        .fill("trops-flow");
    await setup.getByRole("button", { name: "Next", exact: true }).click();
    await setup.getByRole("button", { name: "Fetch Tools" }).click();
    await expect(
        setup.getByRole("checkbox", { name: "list_issues" })
    ).toBeVisible({ timeout: 30000 });
    await setup.getByRole("button", { name: "Save MCP Server" }).click();
    await expect(setup).toHaveCount(0);
    await until(async () => {
        const r = await F.api(page, "providers.listProviders", F.APP_ID);
        const list = Array.isArray(r) ? r : (r && r.providers) || [];
        return list.some((p) => p.name === "trops-flow" && p.type === "github");
    }, "the new GitHub account is saved");
    // Pickable here at once.
    await choose(page, dashAccountName("GitHub"), "trops-flow");
    await expectPicked(page, dashAccountName("GitHub"), "trops-flow");
});

test("SM-C11 Connect: Cancel saves nothing", async ({ app }) => {
    const { page } = app;
    const setup = await openConnect(app);
    await setup.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(setup).toHaveCount(0);
    const r = await F.api(page, "providers.listProviders", F.APP_ID);
    const list = Array.isArray(r) ? r : (r && r.providers) || [];
    expect(
        list
            .filter((p) => p.type === "github")
            .map((p) => p.name)
            .sort()
    ).toEqual(["trops", "trops-reviewer"]);
});

test("SM-C13 A widget's tool is turned off: Turn it on", async ({ app }) => {
    F.core.need("connector-identity", "a widget's needed connector and tools");
    const { page } = app;
    // Open tickets, as Dash saves one it built: the tool it calls.
    const file = path.join(app.ud, "widgets/@trops/jira/package.json");
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    const servers = { jira: { tools: ["jira_search"] } };
    pkg.dash = {
        permissions: { mcpByComponent: { OpenTickets: { servers } } },
    };
    fs.writeFileSync(file, JSON.stringify(pkg, null, 2));
    await F.seedCodeFactoryWidgets(page);
    const ws = JSON.parse(
        JSON.stringify(await F.workspace(page, FX.cf)).replace(
            /fixture\.jira\.OpenTickets/g,
            "trops.jira.OpenTickets"
        )
    );
    await F.api(page, "workspace.saveWorkspaceForApplication", F.APP_ID, ws);
    const databake = async () => {
        const r = await F.api(page, "providers.listProviders", F.APP_ID);
        return r.providers.find((p) => p.name === "databake");
    };
    await plainConnKeychain(app.electronApp);
    await seedConnProviders(page);
    const p = await databake();
    await F.api(
        page,
        "providers.saveProvider",
        F.APP_ID,
        p.name,
        p.type,
        p.credentials,
        p.providerClass,
        p.mcpConfig,
        ["jira_get_issue"]
    );
    await F.reload(page);
    await open(page, "Connections", "Code Factory");
    await service(page, "jira").click();
    const off = conn(page).locator('[data-testid="connection-tool-off"]');
    await expect(off).toContainText("jira_search");
    await off.getByRole("button", { name: "Turn it on" }).click();
    await until(
        async () =>
            ((await databake()).allowedTools || []).includes("jira_search"),
        "databake allows jira_search"
    );
    expect((await databake()).allowedTools).toContain("jira_get_issue");
    await expect(conn(page)).toContainText("Tool turned on.");
});

const SLACK = "slack-mcp-server";
// Code Factory with Channel digest, built with Slack's MCP server, in its
// first cell; the fixture has no Slack connection.
async function openSlackWidget(app) {
    F.core.need("widget-connections", "a widget setting up its connections");
    const { page } = app;
    const file = path.join(app.ud, "widgets/@trops/slack/package.json");
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    pkg.dash = { connectors: { ChannelDigest: { slack: SLACK } } };
    fs.writeFileSync(file, JSON.stringify(pkg, null, 2));
    await plainConnKeychain(app.electronApp);
    await seedConnProviders(page);
    await stubConnServer(app.electronApp, {
        match: { commandIncludes: SLACK },
        tools: CONN_TOOLS,
        callResults: {},
    });
    await F.seedCodeFactoryWidgets(page);
    const ws = JSON.parse(
        JSON.stringify(await F.workspace(page, FX.cf)).replace(
            /fixture\.jira\.OpenTickets/g,
            "trops.slack.ChannelDigest"
        )
    );
    await F.api(page, "workspace.saveWorkspaceForApplication", F.APP_ID, ws);
    await F.reload(page);
    await F.home(page, "Code Factory");
}
const inWidget = (page) =>
    page
        .locator('[data-testid="widget-connections"]')
        .filter({ hasText: "This widget uses Slack" });
const slackPick = async (page) => {
    const item = F.allItems(await F.workspace(page, FX.cf)).find(
        (i) => i.component === "trops.slack.ChannelDigest"
    );
    return ((item && item.selectedProviders) || {}).slack;
};

test("SM-WS4 A widget's missing connection: Set up, in the widget", async ({
    app,
}) => {
    const { page } = app;
    await openSlackWidget(app);
    await expect(inWidget(page)).toContainText(SLACK);
    await inWidget(page).getByRole("button", { name: "Set up Slack" }).click();
    const win = page.getByRole("dialog", { name: "Connect Slack" });
    await win
        .locator('input[type="password"]')
        .first()
        .fill("xoxb-fixture-not-a-token");
    await win.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(win).toContainText("Slack is connected");
    await win.getByRole("button", { name: "Done", exact: true }).click();
    await expect(win).toBeHidden();
    await expect(inWidget(page)).toHaveCount(0);
    await until(
        async () => (await slackPick(page)) === "Slack",
        "the widget uses the new connection"
    );
});

test("SM-WS5 Two that fit: Choose one, in the widget", async ({ app }) => {
    const { page } = app;
    await openSlackWidget(app);
    for (const name of ["Work", "Home"])
        await F.api(
            page,
            "providers.saveProvider",
            F.APP_ID,
            name,
            "slack",
            { xoxbToken: "xoxb-fixture-not-a-token" },
            "mcp",
            { transport: "stdio", command: "npx", args: ["-y", SLACK] }
        );
    await F.reload(page);
    await F.home(page, "Code Factory");
    await expect(
        inWidget(page).getByRole("button", { name: "Set up Slack" })
    ).toHaveCount(0);
    await inWidget(page)
        .getByRole("button", { name: "Slack connection" })
        .click();
    await page.getByRole("option", { name: /^Home/ }).click();
    await expect(inWidget(page)).toHaveCount(0);
    await until(
        async () => (await slackPick(page)) === "Home",
        "the pick is saved"
    );
});

test("SM-C12 Connect from a Required row clears Required", async ({ app }) => {
    const { page } = app;
    await stubConnServer(app.electronApp, {
        match: { commandIncludes: "slack-mcp-server" },
        tools: CONN_TOOLS,
        callResults: {},
    });
    await openConnections(app);
    // Triage's package needs Slack; there's no Slack account yet.
    await service(page, "slack").click();
    const row = conn(page)
        .locator('[data-testid="provider-bot-row"]')
        .filter({ hasText: "Triage" });
    await expect(row.getByText("Required")).toBeVisible();
    await conn(page)
        .getByRole("button", { name: "+ Connect a Slack account" })
        .click();
    const setup = conn(page).locator('[data-testid="connect-account"]');
    await setup
        .getByRole("textbox", { name: /^(Connection|Provider) Name$/ })
        .fill("slack-flow");
    await setup
        .getByLabel("Bot Token (xoxb-)")
        .fill("xoxb-fixture-not-a-token");
    await setup.getByRole("button", { name: "Next", exact: true }).click();
    await setup.getByRole("button", { name: "Fetch Tools" }).click();
    await expect(
        setup.getByRole("checkbox", { name: "list_issues" })
    ).toBeVisible({ timeout: 30000 });
    await setup.getByRole("button", { name: "Save MCP Server" }).click();
    await expect(setup).toHaveCount(0);
    // It's the dashboard's Slack account now: Triage follows it.
    await expectPicked(page, dashAccountName("Slack"), "slack-flow");
    await expect(row.getByText("Required")).toHaveCount(0);
    await save(page);
    await until(async () => {
        const ws = await F.workspace(page, FX.cf);
        return (ws.serviceAccounts || {}).slack === "slack-flow";
    }, "Code Factory's Slack account is slack-flow");
});

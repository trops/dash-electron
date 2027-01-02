/**
 * The screens the "nothing removed" inventory visits, on the seed fixture.
 * Each `go` starts from a freshly reloaded window and only opens things:
 * it never presses Run, Test, Start, Send or Save.
 *
 * Add a screen here when a change adds one; its controls then join the
 * baseline (`npm run test:inventory -- --update`).
 */
const F = require("../flows/_flows");
const {
    openSettings: openSettingsWindow,
    settingsButton,
} = require("../helpers/open-settings");

const click = async (loc) => {
    await loc.first().click({ timeout: 8000 });
    await loc.page().waitForTimeout(500);
};
const role = (page, r, name, exact = true) =>
    page.getByRole(r, { name, exact });
const WIDGETS = "Code Factory (Dash widgets)";

async function openSettings(page, item) {
    await F.home(page);
    await openSettingsWindow(page);
    await page.waitForTimeout(500);
    if (item)
        await click(
            page
                .locator('nav[aria-label="Settings sections"]')
                .getByRole("button", { name: new RegExp(`^${item}`) })
        );
}
// Dashboard settings' menu labels (DASH-333: Providers is shown as
// Connections and Listeners as Wiring).
const DASH_PAGE_LABEL = (item) =>
    F.core.has("general-page")
        ? { Providers: "Connections", Listeners: "Wiring" }[item] || item
        : item;
async function dashSettings(page, item, dash = WIDGETS) {
    if (item) item = DASH_PAGE_LABEL(item);
    await F.home(page, dash);
    await click(role(page, "button", "Dashboard settings"));
    if (item)
        await click(
            page
                .locator('[data-testid="dashboard-settings"]')
                .getByRole("button", { name: new RegExp(`^${item}`) })
        );
}
// A widget's ⋯ › Settings (or Events) on a dashboard, by the widget's name
// (its frame's title); the first widget when no name is given.
async function widgetSettings(page, dash, name = null, item = /^Settings/) {
    await F.home(page, dash);
    const frames = page.locator('[data-testid="widget-frame"]');
    // By its ⋯ menu's name ("<name> widget menu"): a widget may draw a
    // title of its own (Bot results shows its bot's name).
    const f = name
        ? frames
              .filter({
                  has: page.getByRole("button", {
                      name: `${name} widget menu`,
                  }),
              })
              .first()
        : frames.first();
    await f.hover();
    await click(f.getByRole("button", { name: /widget menu$/i }));
    await click(page.getByRole("menuitem", { name: item }));
}
async function botPage(page, item) {
    await F.openWorkflow(page);
    await click(
        page
            .locator('[data-testid="workflow-step"]')
            .filter({ hasText: "Coder" })
    );
    // A bot step shows its Step panel; Edit bot opens the window (DASH-336).
    if (F.core.has("workflow-path"))
        await click(role(page, "button", "Edit bot"));
    if (item)
        await click(
            page
                .locator('[data-testid="bot-page"]')
                .getByRole("button", { name: item, exact: true })
        );
}
async function railTab(page, tab, dash) {
    await F.home(page, dash);
    // DASH-330: the lead's icon in the right sidebar (was the launcher).
    await click(
        page.locator(
            F.core.has("lead-dock")
                ? '[data-testid="lead-dock"] button'
                : '[data-testid="planner-launcher"] button'
        )
    );
    if (tab) await click(F.railTabs(page).filter({ hasText: tab }));
}
async function editMode(page, dash = "Code Factory") {
    await F.home(page, dash);
    await click(role(page, "button", "Edit layout"));
}

const SCREENS = [
    // What Dash opens on, and the account menu (DASH-374).
    ...(F.core.has("start-screen")
        ? [
              {
                  name: "home",
                  go: async (p) => {
                      await F.home(p);
                      await click(
                          p.getByRole("button", {
                              name: "Dash: all your dashboards",
                          })
                      );
                      await p
                          .locator('[data-testid="home-card"]')
                          .first()
                          .waitFor();
                  },
              },
              {
                  name: "account-menu",
                  go: async (p) => {
                      await F.home(p);
                      await settingsButton(p);
                  },
              },
          ]
        : []),
    // dashboard, view mode
    { name: "dashboard", go: (p) => F.home(p) },
    { name: "dashboard/widgets", go: (p) => F.home(p, WIDGETS) },
    { name: "dashboard/lead-only", go: (p) => F.home(p, "Probe") },
    {
        name: "dashboard/widget-menu",
        go: async (p) => {
            await F.home(p, WIDGETS);
            const f = p.locator('[data-testid="widget-frame"]').first();
            await f.hover();
            await click(f.getByRole("button", { name: /widget menu$/i }));
        },
    },
    {
        name: "dashboard/widget-sheet",
        go: async (p) => {
            await F.home(p, WIDGETS);
            const f = p.locator('[data-testid="widget-frame"]').first();
            await f.hover();
            await click(f.getByRole("button", { name: /widget menu$/i }));
            await click(p.getByRole("menuitem", { name: /^Settings/ }));
        },
    },
    {
        // A Bot results widget's window (DASH-332): Title and Shows.
        name: "dashboard/widget-sheet/results",
        go: (p) => widgetSettings(p, "Inbox summary", "Unread email summary"),
    },
    // dash-core #1165: an empty cell's + opens the layout editor; approved
    // removal, the whole screen.
    ...(F.core.has("empty-cell-plus")
        ? []
        : [
              {
                  name: "dashboard/add-picker",
                  go: async (p) => {
                      await F.home(p);
                      await click(
                          p.locator('button[data-testid="preview-empty-cell"]')
                      );
                  },
              },
          ]),
    {
        name: "dashboard/add-gallery",
        go: async (p) => {
            await F.home(p);
            if (F.core.has("empty-cell-plus")) {
                await p.evaluate(
                    (workspaceId) =>
                        window.dispatchEvent(
                            new CustomEvent("dash:add-widget", {
                                detail: { workspaceId, open: "gallery" },
                            })
                        ),
                    F.FX.cf
                );
                return;
            }
            await click(p.locator('button[data-testid="preview-empty-cell"]'));
            await click(role(p, "button", "More choices…"));
        },
    },
    // layout editor
    { name: "layout/edit", go: (p) => editMode(p) },
    { name: "layout/edit-widgets", go: (p) => editMode(p, WIDGETS) },
    // DASH-331: no Dashboard tab (its fields are in Dashboard settings ›
    // General); approved removal, the whole screen.
    ...(F.core.has("layout-editor-board")
        ? []
        : [
              {
                  name: "layout/dashboard-tab",
                  go: async (p) => {
                      await editMode(p);
                      await click(role(p, "tab", "Dashboard"));
                  },
              },
          ]),
    {
        name: "layout/theme-tab",
        go: async (p) => {
            await editMode(p);
            await click(role(p, "tab", "Theme"));
        },
    },
    {
        name: "layout/card-menu",
        go: async (p) => {
            await editMode(p, WIDGETS);
            await click(p.getByRole("button", { name: / options$/ }));
        },
    },
    {
        name: "layout/row-sizing",
        go: async (p) => {
            await editMode(p, WIDGETS);
            await click(p.getByTitle("Row sizing (click to change)"));
        },
    },
    // workflow
    // Its controls include How it runs' (nothing picked): Budget… is one
    // click deeper since the Workflow opens with the start picked.
    {
        name: "workflow",
        go: (p) => F.openWorkflow(p),
        also: [(p) => F.nothingPicked(p)],
    },
    // workflow/menu (the Workflows switcher) is gone: one workflow per
    // dashboard (DASH-336).
    {
        name: "workflow/start",
        go: async (p) => {
            await F.openWorkflow(p);
            await F.pickRow(p.locator('[data-testid="workflow-start"]'));
        },
    },
    // Nothing picked: How it runs (DASH-337 opens on the start).
    {
        name: "workflow/how-it-runs",
        go: async (p) => {
            await F.openWorkflow(p);
            await F.nothingPicked(p);
        },
    },
    {
        name: "workflow/step",
        go: async (p) => {
            await F.openWorkflow(p);
            await click(
                p
                    .locator('[data-testid="workflow-step"]')
                    .filter({ hasText: "Coder" })
            );
        },
    },
    {
        name: "workflow/empty",
        go: (p) => F.openWorkflow(p, "Probe"),
        also: [(p) => F.nothingPicked(p)],
    },
    {
        name: "workflow/plus",
        go: async (p) => {
            await F.openWorkflow(p);
            await click(role(p, "button", "Add a step before step 3"));
        }, // How it runs (Budget…), as the Workflow showed it before DASH-337.
        also: [(p) => F.nothingPicked(p)],
    },
    {
        name: "workflow/new-step",
        go: async (p) => {
            await F.openWorkflow(p);
            await click(role(p, "button", "Add a step at the end"));
            await click(role(p, "menuitem", "A bot does work"));
        },
    },
    {
        name: "workflow/end",
        go: async (p) => {
            await F.openWorkflow(p);
            await click(p.locator('[data-testid="workflow-end"]'));
        },
    },
    // workflow/more (the header ⋯) is gone: its actions are buttons on
    // dashsettings/Bots (dash-core #1131, DASH-322).
    {
        name: "workflow/checks",
        go: async (p) => {
            await F.openWorkflow(p);
            if (F.core.has("checks-library")) {
                // DASH-350: a check row opens its step panel (marks 86,
                // 87); Coder's checks editor opens as a job's "See its
                // checks" opens it (the app's own dash:open-bots-view).
                // Sent again if the window isn't up yet (the line may
                // still be loading its bots), then wait for it.
                const save = p.getByRole("button", { name: "Save checks" });
                for (let i = 0; i < 3; i++) {
                    await p.evaluate(
                        ([workspaceId, botId]) =>
                            window.dispatchEvent(
                                new CustomEvent("dash:open-bots-view", {
                                    detail: {
                                        workspaceId,
                                        botId,
                                        tab: "checks",
                                    },
                                })
                            ),
                        [F.FX.cf, F.FX.coder]
                    );
                    if (
                        await save
                            .first()
                            .waitFor({ state: "visible", timeout: 5000 })
                            .then(() => true)
                            .catch(() => false)
                    )
                        break;
                }
                await p.waitForTimeout(500);
                return;
            }
            await click(
                p
                    .locator('[data-testid="workflow-step"]')
                    .filter({ hasText: "Lint passes" })
            );
        }, // How it runs (Budget…), as the Workflow showed it before DASH-337:
        // the check's window closes first (Escape), then nothing is picked.
        also: [
            async (p) => {
                await p.keyboard.press("Escape");
                await p.waitForTimeout(300);
                await F.nothingPicked(p);
            },
        ],
    },
    // DASH-350 (marks 86, 87): a check step's panel.
    ...(F.core.has("checks-library")
        ? [
              {
                  name: "workflow/check-step",
                  go: async (p) => {
                      await F.openWorkflow(p);
                      await F.openBotCheck(p, "Coder", "Lint passes");
                  },
              },
          ]
        : []),
    {
        name: "workflow/brief",
        go: async (p) => {
            await F.openWorkflow(p);
            await F.pickRow(p.locator('[data-testid="workflow-brief-row"]'));
        },
    },
    // bot settings window, every page
    ...[
        "Activity",
        "Spending",
        "Used in",
        "SOUL.md",
        "Skills",
        "Tools and permissions",
        "Commands",
        "Model",
        "Log",
        // Only on a dash-core before DASH-338: no bot has it now. A schedule
        // is on the Workflow's start (workflow/start).
        ...(F.core.has("no-own-starts") ? [] : ["When it runs"]),
        "Results it reports",
        "Setup and teardown",
        "Its own settings",
    ].map((item) => ({
        name: `botsettings/${item}`,
        go: (p) => botPage(p, item),
    })),
    {
        name: "botsettings/menu",
        go: async (p) => {
            await botPage(p, null);
            await click(
                p
                    .locator('[data-testid="bot-page"]')
                    .getByRole("button", { name: "More actions" })
            );
        },
    },
    // add bot: opened with the command bar (as commandbar.spec.js does), so
    // the screen behind stays the dashboard (+ Add bot left the team bar,
    // DASH-329).
    ...[
        "Name and SOUL.md",
        "Skills",
        "Tools and permissions",
        "Commands",
        "Model",
    ].map((item) => ({
        name: `addbot/${item}`,
        go: async (p) => {
            await F.home(p);
            await p.keyboard.press(
                process.platform === "darwin" ? "Meta+k" : "Control+k"
            );
            await p.waitForTimeout(600);
            const bar = p.locator('[data-testid="command-bar"]');
            await bar
                .getByRole("textbox", { name: "Command" })
                .or(bar.getByRole("combobox", { name: "Command" }))
                .first()
                .fill("Add a bot");
            await click(
                bar
                    .locator("button[data-command-index]")
                    .filter({ hasText: "Add a bot to Code Factory" })
            );
            await click(
                p
                    .locator('[data-testid="new-bot-modal"]')
                    // A nav item's name starts with its label (then a hint).
                    .getByRole("button", { name: new RegExp(`^${item}`) })
            );
        },
    })),
    // the Create window (DASH-337): the kinds, each kind's ways, and the
    // blank bot form inside it. Only opens; nothing is made.
    {
        name: "create",
        go: async (p) => {
            await F.home(p);
            await click(role(p, "button", "Make something"));
        },
    },
    ...[
        "Dashboard",
        "Bot",
        "Widget",
        "Theme",
        "Skill",
        // DASH-350: the sixth kind.
        ...(F.core.has("checks-library") ? ["Check"] : []),
    ].map((kind) => ({
        name: `create/${kind.toLowerCase()}`,
        go: async (p) => {
            await F.home(p);
            await click(role(p, "button", "Make something"));
            await click(
                p
                    .locator('[data-testid="create-kinds"]')
                    .getByRole("button", { name: new RegExp(`^${kind}`) })
            );
        },
    })),
    {
        name: "create/blank-bot",
        go: async (p) => {
            await F.openWorkflow(p);
            await click(role(p, "button", "Add a step at the end"));
            await click(role(p, "menuitem", "A bot does work"));
            await F.makeNewBot(p);
            await click(
                p
                    .locator('[data-testid="create-window"]')
                    .getByRole("button", { name: /^A blank bot/ })
            );
        },
    },
    // team setup (from the Workflow header's Setup N/5, DASH-336; was
    // "teamsetup", from the team strip). DASH-337 retires it: the Workflow
    // header's Setup opens the Setup panel (workflow/setup-panel), and Dry
    // run (DASH-349) its window (workflow/dry-run).
    ...(F.core.has("setup-panel")
        ? [
              {
                  name: "workflow/setup-panel",
                  go: async (p) => {
                      await F.openWorkflow(p);
                      const b = p
                          .locator('[data-testid="workflow-setup"]')
                          .first();
                      await b
                          .filter({ hasText: /^Setup · (Ready|\d+ to fix)$/ })
                          .waitFor({ timeout: 30000 })
                          .catch(() => {});
                      await click(b);
                      await p
                          .locator('[data-testid="workflow-setup-panel"]')
                          .waitFor({ timeout: 20000 });
                  },
              },
              {
                  name: "workflow/dry-run",
                  go: async (p) => {
                      await F.openWorkflow(p);
                      await click(
                          p.locator('[data-testid="workflow-dry-run"]')
                      );
                      await p
                          .locator('[data-testid="dry-run"]')
                          .waitFor({ timeout: 20000 });
                  },
              },
          ]
        : [
              {
                  name: "workflow/setup",
                  go: async (p) => {
                      await F.openWorkflow(p);
                      await click(
                          p.getByRole("button", { name: /^Setup \d\/\d$/ })
                      );
                  },
              },
          ]),
    // command bar
    {
        name: "commandbar",
        go: async (p) => {
            await F.home(p);
            await p.keyboard.press(
                process.platform === "darwin" ? "Meta+k" : "Control+k"
            );
            await p.waitForTimeout(600);
        },
    },
    // planner rail and jobs
    { name: "rail/lead", go: (p) => railTab(p, "Lead") },
    { name: "rail/inbox", go: (p) => railTab(p, "Inbox") },
    { name: "rail/running", go: (p) => railTab(p, "Running") },
    { name: "rail/history", go: (p) => railTab(p, "History") },
    {
        name: "jobs/sheet",
        go: async (p) => {
            await railTab(p, "History");
            await click(p.locator('[data-testid="planner-job"]'));
        },
    },
    // dashboard settings, every page (DASH-334: Bots is Team, last)
    ...(F.core.has("team-page")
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
          ]
    ).map((item) => ({
        name: `dashsettings/${item}`,
        // DASH-333: Providers and Listeners are shown as Connections and
        // Wiring (dashSettings clicks the new label); the screen names stay,
        // so their baseline still applies.
        go: (p) =>
            item === "Team"
                ? dashSettings(p, item, "Code Factory")
                : dashSettings(p, item),
    })),
    // Dashboard settings › General (DASH-333, mark 13): the ⚙ opens on it.
    ...(F.core.has("general-page")
        ? [
              {
                  name: "dashsettings/General",
                  go: (p) => dashSettings(p, "General", "Code Factory"),
              },
          ]
        : []),
    // Dashboard settings › Team's + Add to team window (DASH-334, mark 30)
    ...(F.core.has("team-page")
        ? [
              {
                  name: "dashsettings/Team/add-bots",
                  go: async (p) => {
                      await dashSettings(p, "Team", "Code Factory");
                      await click(role(p, "button", "+ Add to team"));
                  },
              },
          ]
        : []),
    // settings, every page
    ...[
        // DASH-351: Connections replaces it.
        F.core.has("connect-window") ? "Connections" : "Providers & tools",
        "AI models",
        "Skills",
        "Bots & teams",
        "Widgets",
        "Themes",
        // DASH-350: after Themes.
        ...(F.core.has("checks-library") ? ["Workflow checks"] : []),
        "Permissions & approvals",
        "Notifications",
        "Account & app",
        "Dashboards",
        "Jobs",
        "Issues",
        "Profiles",
    ].map((item) => ({
        name: `settings/${item}`,
        go: (p) => openSettings(p, item),
    })),
    // DASH-372: its own page; on an older dash-core, part of Account & app.
    {
        name: "settings/MCP Server",
        go: (p) =>
            openSettings(
                p,
                F.core.has("mcp-page") ? "MCP Server" : "Account & app"
            ),
    },
];

module.exports = {
    SCREENS,
    click,
    role,
    WIDGETS,
    openSettings,
    dashSettings,
    widgetSettings,
    botPage,
    railTab,
    editMode,
};

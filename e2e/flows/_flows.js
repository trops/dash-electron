/**
 * Shared harness for the action flows (e2e/flows/*.spec.js).
 *
 * Every test gets a fresh app on the seed fixture (launchApp hermetic +
 * seed-fixture.js), acts like a user, and asserts the saved result: read
 * back through the app's own window.mainApi, or the UI after a reload.
 * Nothing is shared between tests, so nothing needs putting back.
 *
 * No test reaches a real model: bots run on e2e/helpers/fake-claude-cli.js
 * (the fixture points Dash at it), and ANTHROPIC_BASE_URL points nowhere.
 * Each run's prompt is logged to `<userData>/fake-claude.log` (`app.fakeLog`), so a test can assert that
 * a button really started a run (`await app.runs()`).
 */
const fs = require("fs");
const path = require("path");
const base = require("@playwright/test");
const { launchApp, closeApp } = require("../helpers/electron-app");
const { seedFixture, FX } = require("../helpers/seed-fixture");

const APP_ID = "@trops/dash-electron";
const DEV_URL = process.env.DASH_DEV_URL || "http://localhost:3100";
const SHOTS = path.join(__dirname, "report");
const VIEW = { width: 1440, height: 900 };

const test = base.test.extend({
    app: async ({}, use, testInfo) => {
        const { electronApp, window, tempUserData } = await launchApp({
            hermetic: true,
            seedUserData: seedFixture,
            env: {
                DASH_DEV_URL: DEV_URL,
                // Nothing listens here: an API-key run fails instead of
                // reaching Anthropic.
                ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
            },
        });
        await electronApp
            .evaluate(({ BrowserWindow }, v) => {
                const w = BrowserWindow.getAllWindows()[0];
                if (w) w.setSize(v.width, v.height);
            }, VIEW)
            .catch(() => {});
        const page = window;
        // The fixture's fake CLI logs every run here.
        const fakeLog = path.join(tempUserData, "fake-claude.log");
        const app = {
            electronApp,
            page,
            ud: tempUserData,
            fakeLog,
            runs: () =>
                fs.existsSync(fakeLog)
                    ? fs
                          .readFileSync(fakeLog, "utf8")
                          .split("\n")
                          .filter(Boolean)
                          .map((l) => JSON.parse(l))
                    : [],
        };
        try {
            await use(app);
        } finally {
            if (testInfo.status !== testInfo.expectedStatus) {
                fs.mkdirSync(SHOTS, { recursive: true });
                const file = path.join(
                    SHOTS,
                    `${path.basename(testInfo.file, ".spec.js")}-${
                        testInfo.title.split(" ")[0]
                    }.png`
                );
                await page.screenshot({ path: file }).catch(() => {});
                if (fs.existsSync(file))
                    testInfo.attachments.push({
                        name: "screenshot",
                        path: file,
                        contentType: "image/png",
                    });
            }
            await closeApp(electronApp, { tempUserData });
        }
    },
});
const { expect } = base;

// ---- the app's own API, read back from the page ---------------------------------
async function api(page, p, ...args) {
    return page.evaluate(
        async ({ p, args }) => {
            let o = window.mainApi;
            const parts = p.split(".");
            const fn = parts.pop();
            for (const x of parts) o = o && o[x];
            if (!o || typeof o[fn] !== "function")
                throw new Error(`mainApi.${p} doesn't exist`);
            return await o[fn](...args);
        },
        { p, args }
    );
}
const bot = (page, id) => api(page, "bots.get", id);
async function workspaces(page) {
    const r = await api(page, "workspace.listWorkspacesForApplication", APP_ID);
    return Array.isArray(r) ? r : (r && r.workspaces) || [];
}
async function workspace(page, id) {
    return (
        (await workspaces(page)).find((w) => String(w.id) === String(id)) ||
        null
    );
}
const teamSettings = (page, wsId) => api(page, "bots.getTeamSettings", wsId);
function allItems(ws) {
    const out = [...((ws && ws.layout) || [])];
    for (const p of (ws && ws.pages) || []) out.push(...(p.layout || []));
    return out;
}
function gridOf(ws, pageIdx = null) {
    const layout = pageIdx === null ? ws.layout : ws.pages[pageIdx].layout;
    const g = (layout || []).find(
        (i) => i.parent === 0 || i.component === "LayoutGridContainer"
    );
    return g ? g.grid : null;
}
// The bot ids a bot takes finished work from (its `completed` hand-ons).
function handsFrom(b) {
    return ((b && b.subscriptions) || [])
        .map(
            (s) =>
                (s.source && s.source.event === "completed"
                    ? s.source.instanceId
                    : null) ||
                (String(s.eventType).match(/\[([^\]]+)\]\.completed$/) || [])[1]
        )
        .filter(Boolean);
}
const checkSteps = (b) => (b && b.checks && b.checks.steps) || [];
const cronOf = (b) =>
    ((b.schedules || []).find((s) => s && s.cron) || {}).cron || null;

// Polls until fn() is truthy (saves are async). Fails with `what`.
async function until(fn, what, timeout = 8000) {
    await expect
        .poll(
            async () => {
                try {
                    return !!(await fn());
                } catch (_e) {
                    return false;
                }
            },
            { message: what, timeout }
        )
        .toBe(true);
}

// ---- UI steps ----------------------------------------------------------------------
async function closeRail(page) {
    const c = page.locator('[aria-label="Close the Planner"]');
    if (
        await c
            .first()
            .isVisible()
            .catch(() => false)
    )
        await c.first().click();
}
// A dashboard, opened from the sidebar, rail closed.
async function home(page, name = "Code Factory") {
    await closeRail(page);
    await page.getByRole("button", { name, exact: true }).first().click();
    await page.waitForTimeout(800);
    await page.keyboard.press("Escape");
}
// "Saved" means it's still there after leaving and coming back: reload.
async function reload(page) {
    await page.reload();
    await page.waitForSelector("#root > *", { timeout: 30000 });
    await page.waitForTimeout(1500);
}
async function openWorkflow(page, name = "Code Factory") {
    await home(page, name);
    const strip = page.locator('[data-testid="team-name"]');
    if (
        await strip
            .first()
            .isVisible({ timeout: 2500 })
            .catch(() => false)
    )
        await strip.first().click();
    else await page.locator('[data-testid="header-team"]').first().click();
    await expect(
        page.locator('[data-testid="workflow-view"]'),
        "the Workflow screen"
    ).toBeVisible();
    await page.waitForTimeout(500);
}

module.exports = {
    test,
    expect,
    FX,
    APP_ID,
    api,
    bot,
    workspaces,
    workspace,
    teamSettings,
    allItems,
    gridOf,
    handsFrom,
    checkSteps,
    cronOf,
    until,
    closeRail,
    home,
    reload,
    openWorkflow,
};

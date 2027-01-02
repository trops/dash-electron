/**
 * 13-profile-move.spec.js
 *
 * The start that moves today's profiles into their own folders (dash-core
 * dash-profiles PRD, US-6 step 4): a window says so, Dash restarts, and the
 * profile that was open has its dashboard and what Default shares. When it
 * can't be done, one window says so, and Dash opens as it was.
 */
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
    launchApp,
    launchElectron,
    closeApp,
} = require("../helpers/electron-app");

const ROOT = path.resolve(__dirname, "../..");
const ENV = { DASH_PROFILE_FOLDERS: "1", DASH_RESTART_CODE: "75" };
const APP = "Dashboard/@trops/dash-electron";

let app = null;
let root = null;
const put = (file, v) => {
    const at = path.join(root, file);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, typeof v === "string" ? v : JSON.stringify(v));
};

test.beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "dash-e2e-userdata-"));
    const dashboard = (id, name) => ({ id, name, layout: [], menuId: 1 });
    put(`${APP}/workspaces.json`, [dashboard(1, "Home"), dashboard(2, "Jobs")]);
    put(`${APP}/themes.json`, { sea: { id: "sea", name: "Sea" } });
    put(`${APP}/profiles.json`, {
        activeProfileId: "p-work",
        profiles: [
            { id: "default", name: "Default", items: { dashboards: ["1"] } },
            { id: "p-work", name: "Work", items: { dashboards: ["2"] } },
        ],
    });
    put("dash-onboarding.json", { onboarding: { completed: true } });
    put("Dashboard/settings.json", { checkForUpdatesOnLaunch: false });
});
test.afterEach(async () => {
    await closeApp(app, { tempUserData: root }).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
    app = null;
});

/** The start that only moves: its window, and how it ended. */
async function startMove() {
    app = await launchElectron(
        {
            args: [
                path.join(ROOT, "public/electron.js"),
                `--user-data-dir=${root}`,
            ],
            cwd: ROOT,
            env: {
                ...process.env,
                NODE_ENV: "development",
                DASH_E2E: "1",
                ...ENV,
            },
        },
        { tempUserData: root }
    );
    const proc = app.process();
    return proc.exitCode !== null
        ? Promise.resolve(proc.exitCode)
        : new Promise((resolve) => proc.once("exit", resolve));
}

async function dashboards() {
    await closeApp(app, { keepUserData: true }).catch(() => {});
    const started = await launchApp({ userData: root, env: ENV });
    app = started.electronApp;
    return started.window.evaluate(async () => {
        const { workspace } = window.mainApi;
        const r = await workspace.listWorkspacesForApplication(
            "@trops/dash-electron"
        );
        return r.workspaces.map((w) => w.name);
    });
}

test("each profile gets its folder, and Dash opens the one that was open", async () => {
    expect(await startMove()).toBe(75);
    expect(await dashboards()).toEqual(["Jobs"]);
    const mine = await app.evaluate(() => globalThis.__dashProfileHost.mine());
    expect(mine.borrowed.themes).toEqual([{ key: "sea", ownerId: "default" }]);
    const kept = fs.readdirSync(root).find((n) => /^Before profiles/.test(n));
    expect(fs.existsSync(path.join(root, kept, APP, "profiles.json"))).toBe(
        true
    );
});

test("it can't be done: one window says so, and Dash opens as it was", async () => {
    put("dash-bot-memory.json", "{ half");
    const ended = startMove();
    await expect.poll(() => app && app.windows().length).toBe(1);
    const [win] = app.windows();
    await expect(win.getByText("Your profiles couldn't be moved")).toBeVisible({
        timeout: 30000,
    });
    await win.getByRole("button", { name: "Open Dash" }).click();
    expect(await ended).toBe(75);
    fs.rmSync(path.join(root, "dash-bot-memory.json"));
    expect(await dashboards()).toEqual(["Jobs"]);
    expect(fs.existsSync(path.join(root, "Profiles"))).toBe(false);
    expect(fs.existsSync(path.join(root, APP, "profiles.json"))).toBe(true);
});

/**
 * 12-profile-sharing.spec.js
 *
 * What one profile lets the others use (dash-core dash-profiles PRD, US-6
 * step 3): only what's ticked is there, with its key; a change made where
 * it's used is the owner's too; a fresh profile sees none of it. Then a
 * profile is deleted: gone from the list, and its folder with it.
 */
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { launchApp, closeApp } = require("../helpers/electron-app");
const { plainKeychainIfMissing } = require("../helpers/seed-fixture");

const ENV = { DASH_PROFILE_FOLDERS: "1", DASH_RESTART_CODE: "75" };
const APP = "@trops/dash-electron";

let app = null;
let page = null;
let root = null;

test.afterEach(async () => {
    await closeApp(app, { tempUserData: root }).catch(() => {});
    if (root) fs.rmSync(root, { recursive: true, force: true });
    app = null;
    root = null;
});

async function open() {
    const started = await launchApp(
        root ? { userData: root, env: ENV } : { hermetic: true, env: ENV }
    );
    app = started.electronApp;
    page = started.window;
    root = started.tempUserData;
    await plainKeychainIfMissing(app);
}

const host = (method, ...args) =>
    app.evaluate(
        (_electron, [m, a]) => globalThis.__dashProfileHost[m](...a),
        [method, args]
    );

/** Something that restarts Dash, then Dash again. */
async function restartBy(method, ...args) {
    const proc = app.process();
    const ended = new Promise((resolve) => proc.once("exit", resolve));
    await app
        .evaluate(
            (_electron, [m, a]) => {
                setTimeout(() => globalThis.__dashProfileHost[m](...a), 50);
            },
            [method, args]
        )
        .catch(() => {});
    expect(await ended).toBe(75);
    await closeApp(app, { keepUserData: true }).catch(() => {});
    await open();
}
const openProfile = (id) => restartBy("switchTo", id);

/** Saves a connection with a key, and a theme, the way the page does. */
const save = (name, key) =>
    page.evaluate(
        async ([appId, n, k]) => {
            const { providers, themes } = window.mainApi;
            const res = await providers.saveProvider(appId, n, "algolia", {
                apiKey: k,
            });
            if (!res || res.error) throw new Error(`${n} wasn't saved`);
            await themes.saveThemeForApplication(appId, n, {
                id: n,
                name: n,
                primary: "blue",
            });
        },
        [APP, name, key]
    );

/** What this profile has, read as the page reads it. */
const has = () =>
    page.evaluate(async (appId) => {
        const { providers, themes } = window.mainApi;
        const list = (await providers.listProviders(appId)).providers || [];
        const keys = {};
        for (const { name } of list) {
            const r = await providers.getProvider(appId, name);
            keys[name] = (r.provider.credentials || {}).apiKey;
        }
        const t = (await themes.listThemesForApplication(appId)).themes || {};
        return { keys, themes: JSON.stringify(t) };
    }, APP);

const claudeDir = () =>
    app.evaluate(() => process.env.CLAUDE_CONFIG_DIR || null);

test("what's ticked is in the other profiles, live; a fresh one sees none of it", async () => {
    await open();
    const work = await host("create", { name: "Work", basedOnOpen: true });
    const anna = await host("create", { name: "Anna" });
    await save("Shared keys", "test-key-1");
    await save("Private keys", "test-key-2");
    await host("saveTicks", {
        connections: ["Shared keys"],
        themes: ["Shared keys"],
    });

    await openProfile(work.id);
    let here = await has();
    expect(here.keys).toEqual({ "Shared keys": "test-key-1" });
    expect(here.themes).toContain("Shared keys");
    expect(here.themes).not.toContain("Private keys");
    expect(await claudeDir()).toBeNull();
    await save("Shared keys", "test-key-3");
    await save("Made at work", "test-key-4");

    await openProfile(anna.id);
    here = await has();
    expect(here.keys).toEqual({});
    expect(here.themes).not.toContain("Shared keys");
    expect(await claudeDir()).toContain(anna.id);

    await openProfile("default");
    here = await has();
    expect(here.keys).toEqual({
        "Shared keys": "test-key-3",
        "Private keys": "test-key-2",
    });
    await host("saveTicks", {});

    await openProfile(work.id);
    expect((await has()).keys).toEqual({ "Made at work": "test-key-4" });

    // Deleted from inside it. The real Trash isn't for a test.
    const folder = path.join(root, "Profiles", work.id);
    expect(fs.existsSync(folder)).toBe(true);
    await restartBy("remove");
    const { activeId, profiles } = await host("list");
    expect(activeId).toBe("default");
    expect(profiles.map((p) => p.name)).toEqual(["Default", "Anna"]);
    await expect.poll(() => fs.existsSync(folder)).toBe(false);
});

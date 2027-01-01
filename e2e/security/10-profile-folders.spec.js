/**
 * 10-profile-folders.spec.js
 *
 * Pins that two profiles keep nothing in common on disk (dash-core
 * dash-profiles PRD, US-6 step 1): what one saves — in an electron-store
 * opened while Dash loads, one opened later, and the page's own storage —
 * isn't there in the other, and is still there on the way back.
 *
 * DASH_RESTART_CODE makes Dash exit instead of relaunching itself, so the
 * test can start it again and stay attached.
 */
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { launchApp, closeApp } = require("../helpers/electron-app");

const ENV = { DASH_PROFILE_FOLDERS: "1", DASH_RESTART_CODE: "75" };

let app = null;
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
    root = started.tempUserData;
    return started.window;
}

/** Saves `mark` everywhere this test looks. */
async function save(window, mark) {
    await window.evaluate(async (m) => {
        localStorage.setItem("profile-test", m);
        await window.mainApi.session.saveState([m], m);
    }, mark);
    await app.evaluate((_electron, m) => {
        const Store = globalThis.__e2eRequire("electron-store");
        new Store({ name: "dash-notifications" }).set("profileTest", m);
    }, mark);
}

/** What this profile has: where it's kept, and each place's mark. */
async function saved(window) {
    const page = await window.evaluate(async () => ({
        page: localStorage.getItem("profile-test"),
        session: (await window.mainApi.session.getState()) || null,
    }));
    const main = await app.evaluate(({ app: a }) => {
        const Store = globalThis.__e2eRequire("electron-store");
        return {
            folder: a.getPath("userData"),
            claude: process.env.CLAUDE_CONFIG_DIR || null,
            store:
                new Store({
                    name: "dash-notifications",
                }).get("profileTest") || null,
        };
    });
    return { ...page, ...main, session: JSON.stringify(page.session) };
}

async function switchTo(name) {
    const proc = app.process();
    const ended = new Promise((resolve) => proc.once("exit", resolve));
    await app
        .evaluate((_electron, n) => {
            const folders = globalThis.__e2eRequire("./lib/profileFolders.cjs");
            const found =
                folders.list().find((p) => p.name === n) || folders.create(n);
            // After this call has answered: the app closes under it.
            setTimeout(
                () => globalThis.__profileRestart.switchTo(found.id),
                50
            );
        }, name)
        .catch(() => {});
    expect(await ended).toBe(75);
    await closeApp(app, { keepUserData: true }).catch(() => {});
}

test("a profile sees none of another's data, and keeps its own", async () => {
    let window = await open();
    const usual = (await saved(window)).folder;
    await save(window, "from-default");
    await switchTo("Work");

    window = await open();
    const work = await saved(window);
    expect(path.dirname(work.folder)).toBe(path.join(usual, "Profiles"));
    expect(work.claude).toBe(path.join(work.folder, "claude-code"));
    expect(work.page).toBeNull();
    expect(work.store).toBeNull();
    expect(work.session).not.toContain("from-default");
    await save(window, "from-work");
    await switchTo("Default");

    window = await open();
    const back = await saved(window);
    expect(back.folder).toBe(usual);
    expect(back.page).toBe("from-default");
    expect(back.store).toBe("from-default");
    expect(back.session).toContain("from-default");
    expect(back.session).not.toContain("from-work");
    await switchTo("Work");

    window = await open();
    const again = await saved(window);
    expect(again.folder).toBe(work.folder);
    expect(again.page).toBe("from-work");
    expect(again.store).toBe("from-work");
    expect(again.session).toContain("from-work");
});

"use strict";

/**
 * profileFolders.test.js — one data folder per profile, and the restart
 * into another (dash-core dash-profiles PRD, US-6 step 1).
 */

const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("fs");
const os = require("os");
const path = require("path");
const folders = require("./lib/profileFolders.cjs");
const { createProfileRestart } = require("./lib/profileRestart.cjs");

let root;
const ON = () => ({ DASH_PROFILE_FOLDERS: "1" });

function fakeApp() {
    const app = new EventEmitter();
    app.userData = root;
    app.calls = [];
    app.getPath = () => app.userData;
    app.setPath = (_name, dir) => {
        app.userData = dir;
    };
    app.quit = () => app.calls.push("quit");
    app.relaunch = () => app.calls.push("relaunch");
    app.exit = (code) => app.calls.push(`exit ${code}`);
    return app;
}

const indexFile = () => path.join(root, folders.INDEX_FILE);

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "dash-profile-folders-"));
});
afterEach(() => {
    folders.openAtStart(fakeApp(), {});
    fs.rmSync(root, { recursive: true, force: true });
});

describe("profileFolders", () => {
    it("off: changes and writes nothing, even when a profile was chosen", () => {
        folders.openAtStart(fakeApp(), ON());
        folders.openNext(folders.create("Work").id);
        const before = fs.readFileSync(indexFile(), "utf8");

        const app = fakeApp();
        const env = { ANTHROPIC_API_KEY: "k" };
        assert.equal(folders.openAtStart(app, env), null);
        assert.equal(app.userData, root);
        assert.deepEqual(env, { ANTHROPIC_API_KEY: "k" });
        assert.equal(folders.current(), null);
        assert.throws(() => folders.create("Other"), /turned off/);
        assert.equal(fs.readFileSync(indexFile(), "utf8"), before);
    });

    it("first start: opens Default in the usual folder and writes nothing", () => {
        const app = fakeApp();
        const env = ON();
        const now = folders.openAtStart(app, env);
        assert.equal(now.id, "default");
        assert.equal(app.userData, root);
        assert.equal(env.CLAUDE_CONFIG_DIR, undefined);
        assert.deepEqual(fs.readdirSync(root), []);
    });

    it("opens the chosen profile in its own folder, then Default again", () => {
        folders.openAtStart(fakeApp(), ON());
        const work = folders.create("Work");
        assert.equal(folders.current().id, "default");
        folders.openNext(work.id);

        const app = fakeApp();
        folders.openAtStart(app, ON());
        assert.equal(app.userData, path.join(root, "Profiles", work.id));
        assert.deepEqual(
            folders.list().map((p) => [p.name, p.active]),
            [
                ["Default", false],
                ["Work", true],
            ]
        );
        folders.openNext("default");
        const back = fakeApp();
        folders.openAtStart(back, ON());
        assert.equal(back.userData, root);
    });

    it("a fresh profile has its own Claude sign-in and none of the computer's", () => {
        folders.openAtStart(fakeApp(), ON());
        const { id } = folders.create("Work");
        folders.openNext(id);
        const env = {
            ...ON(),
            ANTHROPIC_API_KEY: "a",
            ANTHROPIC_AUTH_TOKEN: "b",
            CLAUDE_CODE_OAUTH_TOKEN: "c",
            CLAUDE_CONFIG_DIR: "/somewhere/else",
        };
        const { dir } = folders.openAtStart(fakeApp(), env);
        assert.deepEqual(env, {
            ...ON(),
            CLAUDE_CONFIG_DIR: path.join(dir, "claude-code"),
        });
    });

    it("any other profile has the computer's Claude sign-in", () => {
        folders.openAtStart(fakeApp(), ON());
        folders.openNext(folders.create("Work", { basedOnOpen: true }).id);
        const env = { ...ON(), ANTHROPIC_API_KEY: "a" };
        folders.openAtStart(fakeApp(), env);
        assert.deepEqual(env, { ...ON(), ANTHROPIC_API_KEY: "a" });
    });

    it("renames the open profile only, Default too", () => {
        folders.openAtStart(fakeApp(), ON());
        const { id } = folders.create("Work");
        folders.rename("Home");
        assert.throws(() => folders.rename("work"), /already/);
        folders.openNext(id);
        folders.openAtStart(fakeApp(), ON());
        folders.rename("Office");
        assert.deepEqual(
            folders.list().map((p) => p.name),
            ["Home", "Office"]
        );
    });

    it("a deleted profile goes to the Trash once another one is open", async () => {
        folders.openAtStart(fakeApp(), ON());
        const { id } = folders.create("Work");
        folders.openNext(id);
        const app = fakeApp();
        folders.openAtStart(app, ON());
        createProfileRestart({ app, folders, env: {} }).switchTo("default", {
            remove: id,
        });
        // Cancelled, or cut off, before Dash closed: it's all still there.
        assert.equal(folders.list().length, 2);
        app.emit("will-quit");

        const next = fakeApp();
        assert.equal(folders.openAtStart(next, ON()).id, "default");
        assert.deepEqual(folders.list().length, 1);
        await assert.rejects(
            folders.finishDeleting(() => Promise.reject(new Error("no room")))
        );
        // Tried again the next time; hidden until then.
        folders.openAtStart(fakeApp(), ON());
        assert.equal(folders.list().length, 1);
        const trashed = [];
        const trash = async (dir) => trashed.push(dir);
        assert.equal(await folders.finishDeleting(trash), id);
        assert.deepEqual(trashed, [path.join(root, "Profiles", id)]);
        assert.equal(await folders.finishDeleting(trash), null);
        assert.deepEqual(
            JSON.parse(fs.readFileSync(indexFile(), "utf8")).profiles,
            []
        );
    });

    it("opens Default, and keeps the file, when the list can't be read", () => {
        fs.writeFileSync(indexFile(), "{ broken");
        const app = fakeApp();
        const now = folders.openAtStart(app, ON());
        assert.equal(app.userData, root);
        assert.match(now.problem, /can't be read/);
        assert.throws(() => folders.create("Work"));
        assert.equal(fs.readFileSync(indexFile(), "utf8"), "{ broken");
    });

    it("opens Default when the profile's folder is gone, never an empty one", () => {
        folders.openAtStart(fakeApp(), ON());
        const { id } = folders.create("Work");
        folders.openNext(id);
        fs.rmSync(path.join(root, "Profiles", id), { recursive: true });
        const app = fakeApp();
        assert.match(folders.openAtStart(app, ON()).problem, /missing/);
        assert.equal(app.userData, root);
        assert.equal(fs.existsSync(path.join(root, "Profiles", id)), false);
        assert.throws(() => folders.openNext(id), /isn't on this computer/);
    });

    it("never opens a folder outside Profiles", () => {
        for (const id of ["../elsewhere", "..", "a/b", "/tmp", ""]) {
            fs.writeFileSync(
                indexFile(),
                JSON.stringify({ active: id, profiles: [{ id, name: "x" }] })
            );
            const app = fakeApp();
            folders.openAtStart(app, ON());
            assert.equal(app.userData, root, id);
        }
    });

    it("refuses an empty name and one already used", () => {
        folders.openAtStart(fakeApp(), ON());
        folders.create("Work");
        for (const name of ["", "  ", "work", "Default"]) {
            assert.throws(() => folders.create(name), /name/);
        }
    });
});

describe("profileRestart", () => {
    function setUp(extra = {}) {
        const app = fakeApp();
        folders.openAtStart(app, ON());
        const work = folders.create("Work");
        const restart = createProfileRestart({
            app,
            folders,
            env: {},
            ...extra,
        });
        const next = () =>
            JSON.parse(fs.readFileSync(indexFile(), "utf8")).active;
        return { app, work, restart, next };
    }

    it("saves the choice and restarts only once Dash is closing", () => {
        const { app, work, restart, next } = setUp();
        assert.equal(restart.switchTo(work.id), true);
        assert.deepEqual(app.calls, ["quit"]);
        assert.equal(next(), "default");
        app.emit("will-quit");
        assert.deepEqual(app.calls, ["quit", "relaunch"]);
        assert.equal(next(), work.id);
    });

    it("runs after the handlers that save things on the way out", () => {
        const { app, work, restart } = setUp();
        app.on("will-quit", () => app.calls.push("saved"));
        restart.switchTo(work.id);
        app.emit("will-quit");
        assert.deepEqual(app.calls, ["quit", "saved", "relaunch"]);
    });

    it("a cancelled switch changes nothing, and a later quit stays quit", () => {
        const { app, work, restart, next } = setUp();
        restart.switchTo(work.id);
        restart.cancel();
        app.emit("will-quit");
        assert.deepEqual(app.calls, ["quit"]);
        assert.equal(next(), "default");
    });

    it("asks once, and restarts once, when switched twice", () => {
        const { app, work, restart } = setUp();
        restart.switchTo(work.id);
        restart.cancel();
        restart.switchTo(work.id);
        app.emit("will-quit");
        assert.deepEqual(app.calls, ["quit", "quit", "relaunch"]);
    });

    it("hands the next start the environment as it was, not the profile's", () => {
        folders.openAtStart(fakeApp(), ON());
        folders.openNext(folders.create("Work").id);
        const env = { ...ON(), ANTHROPIC_API_KEY: "a" };
        const app = fakeApp();
        folders.openAtStart(app, env);
        assert.ok(env.CLAUDE_CONFIG_DIR);
        let handedOn = null;
        app.relaunch = () => {
            handedOn = { ...env };
        };
        createProfileRestart({ app, folders, env }).switchTo("default");
        app.emit("will-quit");
        assert.deepEqual(handedOn, { ...ON(), ANTHROPIC_API_KEY: "a" });
    });

    it("does nothing for the open profile, and refuses an unknown one", () => {
        const { app, restart } = setUp();
        assert.equal(restart.switchTo("default"), false);
        assert.throws(() => restart.switchTo("nope"), /isn't on this/);
        assert.deepEqual(app.calls, []);
    });

    it("lets a waiting update do the restart", () => {
        const { app, work, restart, next } = setUp({
            updateReady: () => true,
            installUpdate: () => app.calls.push("update"),
        });
        restart.switchTo(work.id);
        app.emit("will-quit");
        assert.deepEqual(app.calls, ["update"]);
        assert.equal(next(), work.id);
    });

    it("from source, exits with the code that starts it again", () => {
        const { app, work, restart } = setUp({
            env: { DASH_RESTART_CODE: "75" },
        });
        restart.switchTo(work.id);
        app.emit("will-quit");
        assert.deepEqual(app.calls, ["quit", "exit 75"]);
    });

    it("comes back in the same profile when the choice can't be saved", () => {
        const errors = [];
        const { app, work, restart, next } = setUp({
            onError: (e) => errors.push(e.message),
        });
        restart.switchTo(work.id);
        fs.rmSync(path.join(root, "Profiles", work.id), { recursive: true });
        app.emit("will-quit");
        assert.equal(errors.length, 1);
        assert.deepEqual(app.calls, ["quit", "relaunch"]);
        assert.equal(next(), "default");
    });
});

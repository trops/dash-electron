"use strict";

/**
 * profileHost.test.js — what dash-core's pages can ask of the profiles, the
 * switch they follow, and dashboards copied between them (dash-core
 * dash-profiles PRD, US-6).
 */
const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const folders = require("./lib/profileFolders.cjs");
const { createProfileHost } = require("./lib/profileHost.cjs");
const { createProfileCopies } = require("./lib/profileCopies.cjs");
const { createProfileSwitch } = require("./lib/profileSwitch.cjs");
const { createCloseQuestions } = require("./lib/closeQuestions.cjs");

const APP_ID = "@trops/dash-electron";
let root;
let work;
let bots;
let did;
let host;
let core;
const put = (file, v) => {
    const at = path.join(root, file);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, JSON.stringify(v));
};
const start = () => {
    let dir = root;
    folders.openAtStart(
        { getPath: () => dir, setPath: (_n, d) => (dir = d) },
        { DASH_PROFILE_FOLDERS: "1" }
    );
};
const tick = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "dash-profile-host-"));
    start();
    work = folders.create("Work").id;
    did = [];
    // Bots at work until finish() or interruptAll().
    bots = {
        names: [],
        ends: [],
        listWorking: () => bots.names.map((name) => ({ id: name, name })),
        whenIdle: () =>
            bots.names.length
                ? new Promise((r) => bots.ends.push(r))
                : Promise.resolve(),
        finish() {
            bots.names = [];
            bots.ends.splice(0).forEach((r) => r());
        },
        async interruptAll() {
            did.push("stopped");
            bots.finish();
        },
    };
    const profileSwitch = createProfileSwitch({
        questions: createCloseQuestions({
            dialog: {
                showMessageBoxSync: () =>
                    assert.fail("the page asks, not this"),
            },
            botController: bots,
            getMainWindow: () => null,
            getWindows: () => [],
        }),
        folders,
        restart: {
            switchTo: (id, more) => did.push(["switch", id, more]),
            cancel: () => did.push("cancel"),
        },
        allowQuit: (yes) => did.push(`quit ${yes}`),
    });
    core = {};
    host = createProfileHost({
        folders,
        profileSwitch: () => profileSwitch,
        shell: () => ({
            showItemInFolder: (p) => did.push(["show", p]),
            trashItem: async (p) => did.push(["trash", p]),
        }),
        copies: createProfileCopies({
            folders,
            core: () => core,
            appId: APP_ID,
            getWindow: () => null,
        }),
    });
});
afterEach(() => {
    folders.openAtStart({ getPath: () => root }, {});
    fs.rmSync(root, { recursive: true, force: true });
});

describe("the host", () => {
    it("has every method dash-core calls", () => {
        assert.deepEqual(Object.keys(host).sort(), [
            "answerOffer",
            "beforeMove",
            "cancelSwitch",
            "copyDashboard",
            "create",
            "createForLoad",
            "deleteBeforeMove",
            "deletePreview",
            "duplicate",
            "heldLoad",
            "list",
            "loadDone",
            "mine",
            "offers",
            "remove",
            "rename",
            "restoreBeforeMove",
            "saveTicks",
            "showBeforeMove",
            "stopAndSwitch",
            "switchState",
            "switchTo",
        ]);
    });

    it("lists, makes and renames; an error is a message to show", async () => {
        const { id } = await host.create({ name: "New", basedOnOpen: true });
        await host.rename("Home");
        assert.deepEqual(await host.list(), {
            activeId: "default",
            profiles: [
                { id: "default", name: "Home", fresh: false },
                { id: work, name: "Work", fresh: true },
                { id, name: "New", fresh: false },
            ],
        });
        await assert.rejects(host.create({ name: " " }), /Give the profile/);
        assert.deepEqual(await host.deletePreview(), { loses: [] });
    });
});

describe("switching", () => {
    it("nothing running: goes at once, without a question", async () => {
        await host.switchTo(work);
        await tick();
        assert.deepEqual(did, ["quit true", ["switch", work, {}]]);
    });

    it("waits for the bots, says which, then goes", async () => {
        bots.names = ["Coder"];
        await host.switchTo(work);
        assert.deepEqual(await host.switchState(), {
            to: { id: work, name: "Work" },
            waitingFor: [{ name: "Coder" }],
        });
        assert.deepEqual(did, []);
        bots.finish();
        await tick();
        assert.deepEqual(did, ["quit true", ["switch", work, {}]]);
    });

    it("stop them: once, whenever it's asked", async () => {
        bots.names = ["Coder"];
        await host.switchTo(work);
        await host.stopAndSwitch();
        await tick();
        assert.deepEqual(did, ["stopped", "quit true", ["switch", work, {}]]);
    });

    it("cancel: the bots carry on, and nothing closes when they're done", async () => {
        bots.names = ["Coder"];
        await host.switchTo(work);
        await host.cancelSwitch();
        assert.equal(await host.switchState(), null);
        // The switch ended as Stop was pressed: nothing is stopped.
        await host.stopAndSwitch();
        bots.finish();
        await tick();
        assert.deepEqual(did, ["cancel", "quit false"]);
    });

    it("refuses an unknown profile, and deleting Default", async () => {
        await assert.rejects(host.switchTo("nope"), /isn't on this computer/);
        await assert.rejects(host.remove(), /can't be deleted/);
        folders.openNext(work);
        start();
        await host.remove();
        await tick();
        assert.deepEqual(did.at(-1), ["switch", "default", { remove: work }]);
    });
});

describe("the copy from before the move", () => {
    it("none: nothing to show; not from another profile", async () => {
        assert.equal(await host.beforeMove(), null);
        await assert.rejects(host.restoreBeforeMove(), /no copy/);
        folders.openNext(work);
        start();
        await assert.rejects(host.beforeMove(), /Open Default/);
    });

    it("shows it, puts it back with a restart, deletes it to the Trash", async () => {
        const name = "Before profiles 2027-01-02";
        put(`${name}/dash-bots.json`, { old: true });
        put("dash-bots.json", { old: false });
        put("profile-move.json", { done: true, copy: name });
        assert.equal((await host.beforeMove()).bytes, 12);
        await host.showBeforeMove();
        await host.deleteBeforeMove();
        assert.deepEqual(did, [
            ["show", path.join(root, name)],
            ["trash", path.join(root, name)],
        ]);
        await host.restoreBeforeMove();
        await tick();
        const [, id, { again, lastThing }] = did.at(-1);
        assert.deepEqual([id, again], ["default", true]);
        // Not before Dash closes.
        const state = () =>
            JSON.parse(
                fs.readFileSync(path.join(root, "profile-move.json"), "utf8")
            );
        assert.equal(state().done, true);
        lastThing();
        assert.equal(state().stage, "restore");
    });
});

describe("a dashboard copied to other profiles", () => {
    const ws = {
        id: 7,
        name: "Sales",
        menuId: 3,
        layout: [
            {
                component: "x.y.Z",
                userPrefs: { apiKey: "secret" },
                listeners: { done: "bot:local/a[bot_a].completed" },
            },
        ],
    };
    beforeEach(() => {
        put(`Dashboard/${APP_ID}/workspaces.json`, [ws, { id: 8 }]);
        put("dash-bots.json", {
            store: {
                bots: {
                    bot_l: {
                        id: "bot_l",
                        name: "Lead",
                        role: "lead",
                        workspaceId: "7",
                    },
                    bot_a: {
                        id: "bot_a",
                        name: "A",
                        teams: ["7", "8"],
                        session: { id: "private talk" },
                        chatSession: { id: "private talk" },
                        teamSessions: { 8: { session: "private talk" } },
                        mcpServers: ["Gone", "Here"],
                        toolSelections: { Gone: [], Here: ["t"] },
                        doesJob: [{ bot: "bot_h" }],
                    },
                    bot_h: { id: "bot_h", name: "Helper" },
                    bot_o: { id: "bot_o", name: "Other", teams: ["8"] },
                },
            },
        });
        core = {
            profileParts: {
                blankSecretsInDashboards: (list) => ({
                    workspaces: JSON.parse(
                        JSON.stringify(list).replace("secret", "")
                    ),
                }),
                portableSetupBot: ({ session, ...bot }) => bot,
            },
            widgetRegistry: { getWidgetRegistry: () => ({}) },
        };
    });

    it("without dash-core's own way to take keys out, nothing is copied", async () => {
        delete core.profileParts;
        await assert.rejects(
            host.copyDashboard({ dashboardId: 7, toIds: [work] }),
            /can't copy/
        );
        assert.ok(!fs.existsSync(path.join(root, "profile-copies")));
    });

    it("waits there, without keys, until that profile adds it", async () => {
        await host.copyDashboard({ dashboardId: "7", toIds: [work, work] });
        assert.deepEqual(await host.offers(), []);
        const [file] = fs.readdirSync(path.join(root, "profile-copies"));
        const text = fs.readFileSync(
            path.join(root, "profile-copies", file),
            "utf8"
        );
        assert.ok(!/secret|private talk/.test(text));

        folders.openNext(work);
        start();
        const [offer] = await host.offers();
        assert.equal(offer.fromName, "Default");
        assert.equal(offer.dashboard, "Sales");
        assert.deepEqual(offer.bots, ["Lead", "A", "Helper"]);

        const saved = { bots: [{ id: "bot_new", role: "lead" }], paused: [] };
        core.workspaceController = {
            saveWorkspaceForApplication: (_w, appId, page) => {
                assert.equal(appId, APP_ID);
                saved.page = page;
                saved.bots[0].workspaceId = String(page.id);
                return { success: true };
            },
        };
        core.providerController = {
            listProviders: () => ({ providers: [{ name: "Here" }] }),
        };
        core.botController = {
            list: () => saved.bots,
            save(bot, { keepId }) {
                assert.ok(keepId);
                // As a real one: who it needs has to be there.
                for (const { bot: id } of bot.doesJob || []) {
                    if (!saved.bots.some((b) => b.id === id)) {
                        throw new Error("no helper");
                    }
                }
                saved.bots = [
                    ...saved.bots.filter((b) => b.id !== bot.id),
                    bot,
                ];
                return bot;
            },
            pauseBot: (id) => saved.paused.push(id),
        };
        assert.deepEqual(await host.answerOffer(offer.id, true), {
            problems: [],
        });
        const [lead, helper, a] = saved.bots;
        assert.equal(lead.id, "bot_new");
        assert.equal(lead.name, "Lead");
        assert.equal(saved.paused.length, 3);
        assert.notEqual(saved.page.id, 7);
        assert.equal(saved.page.menuId, null);
        assert.match(saved.page.layout[0].listeners.done, new RegExp(a.id));
        assert.deepEqual(a.teams, [String(saved.page.id)]);
        assert.deepEqual(a.mcpServers, ["Here"]);
        assert.deepEqual(a.toolSelections, { Here: ["t"] });
        assert.equal(a.doesJob[0].bot, helper.id);
        assert.notEqual(a.id, "bot_a");
        assert.deepEqual(await host.offers(), []);
    });

    it("Not now: asked again the next time it opens", async () => {
        await host.copyDashboard({ dashboardId: 7, toIds: [work] });
        folders.openNext(work);
        start();
        const [{ id }] = await host.offers();
        await host.answerOffer(id, false);
        assert.deepEqual(await host.offers(), []);
        assert.equal(
            fs.readdirSync(path.join(root, "profile-copies")).length,
            1
        );
    });

    it("only from the open profile, to one that's there", async () => {
        await assert.rejects(host.copyDashboard({ dashboardId: 7, toIds: [] }));
        await assert.rejects(
            host.copyDashboard({ dashboardId: 7, toIds: ["default"] })
        );
        await assert.rejects(
            host.copyDashboard({ dashboardId: 99, toIds: [work] }),
            /isn't here/
        );
    });
});

describe("a profile made from a file", () => {
    it("holds the file until it's loaded, out of the page's list", async () => {
        put("dash-registry-auth.json", { token: "t" });
        put("dash-onboarding.json", { onboarding: { completed: true } });
        const { id } = await host.createForLoad({
            name: "From a file",
            held: "locked",
            withAccount: false,
        });
        const mine = await host.createForLoad({
            name: "Mine",
            held: "locked",
            withAccount: true,
        });
        const has = (p, f) => fs.existsSync(path.join(root, "Profiles", p, f));
        assert.equal(has(id, "dash-registry-auth.json"), false);
        assert.equal(has(mine.id, "dash-registry-auth.json"), true);
        // Welcome to Dash isn't shown again.
        assert.equal(has(id, "dash-onboarding.json"), true);
        assert.equal(await host.heldLoad(), null);
        folders.openNext(id);
        start();
        assert.equal(await host.heldLoad(), "locked");
        await host.loadDone();
        assert.equal(await host.heldLoad(), null);
        assert.equal(has(mine.id, "profile-load.json"), true);
    });

    it("leaves nothing behind when the name is taken", async () => {
        await assert.rejects(
            host.createForLoad({ name: "work", held: "x" }),
            /already a profile/
        );
        assert.equal((await host.list()).profiles.length, 2);
    });
});

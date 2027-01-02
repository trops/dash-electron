"use strict";

/**
 * profileMove.test.js — today's profiles each get a folder (dash-core
 * dash-profiles PRD, US-6 step 4). Made-up data only.
 */
const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const folders = require("./lib/profileFolders.cjs");
const mover = require("./lib/profileMove.cjs");
const { moveFirst } = require("./lib/profileMoveStart.cjs");

// Locks like the keychain: another key's text doesn't open.
const safeStorage = {
    encryptString: (s) => Buffer.from(`key1:${s}`),
    decryptString: (b) => {
        const s = b.toString();
        if (!s.startsWith("key1:")) throw new Error("wrong key");
        return s.slice(5);
    },
};
const seal = (v) =>
    "enc:v1:" + safeStorage.encryptString(JSON.stringify(v)).toString("base64");
const unseal = (t) =>
    JSON.parse(safeStorage.decryptString(Buffer.from(t.slice(7), "base64")));

const APP = "Dashboard/@trops/dash-electron";
let root;
const at = (...p) => path.join(root, ...p);
const put = (file, v) => {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), typeof v === "string" ? v : JSON.stringify(v));
};
const get = (...p) => JSON.parse(fs.readFileSync(at(...p), "utf8"));
const inWork = (f) => get("Profiles/p-work", f);
const has = (...p) => fs.existsSync(at(...p));

/**
 * Default: dashboard 1. Work: dashboard 2. Both: dashboard 3. Nobody: 4.
 * Studio: dashboard 5, and 2's helper is in nobody's list.
 */
function seed() {
    const ws = (id, over = {}) => ({
        id,
        name: `D${id}`,
        menuId: id === 2 ? 20 : 10,
        layout: [{ id: 1, uuid: `w${id}`, component: "Notes" }],
        ...over,
    });
    put(`${APP}/workspaces.json`, [ws(1), ws(2), ws(3), ws(4), ws(5)]);
    put(`${APP}/menuItems.json`, [
        { id: 10, name: "Home" },
        { id: 20, name: "Office" },
        null,
    ]);
    put(`${APP}/themes.json`, { t: { name: "T" } });
    put("skills/tidy/SKILL.md", "---\nname: tidy\n---\n");
    put("check-library.json", { checks: [] });
    put("dash-registry-auth.json", "locked");
    put(`${APP}/providers.json`, { Claude: { type: "anthropic" } });
    const items = (dashboards, bots) => ({
        dashboards,
        bots,
        folders: [],
        themes: [],
    });
    put(`${APP}/profiles.json`, {
        activeProfileId: "p-work",
        profiles: [
            {
                id: "default",
                name: "Default",
                // Lead 2 got ticked by opening dashboard 2 here once.
                items: items(["1", "3"], ["bot_l1", "bot_l3", "bot_l2"]),
            },
            {
                id: "p-work",
                name: "Work",
                items: items(["2", "3"], ["bot_l2", "bot_l3", "bot_m"]),
            },
            { id: "p-studio", name: "Studio", items: items(["5"], []) },
        ],
    });
    put(`${APP}/profileAutoSave.json`, {
        john: { "p-work": { mode: "daily" }, default: { mode: "off" } },
    });

    const lead = (d) => ({
        id: `bot_l${d}`,
        role: "lead",
        workspaceId: String(d),
        teams: [String(d)],
        session: { engine: "claude", state: { id: "s" } },
    });
    put("dash-bots.json", {
        store: {
            bots: {
                ...Object.fromEntries(
                    [1, 2, 3, 4, 5].map((d) => [`bot_l${d}`, lead(d)])
                ),
                // On a Default dashboard and a Work one.
                bot_m: {
                    id: "bot_m",
                    workspaceId: "1",
                    teams: ["1", "2"],
                    doesJob: [{ bot: "bot_help", job: "x" }],
                    teamSessions: { 1: {}, 2: {} },
                },
                bot_help: { id: "bot_help", workspaceId: null, teams: [] },
                bot_plan: { id: "bot_plan", system: "dash-team", teams: [] },
            },
            runs: {
                bot_l1: [{ startedAt: 1, output: seal("one") }],
                bot_l2: [
                    { startedAt: 2, output: seal("two"), goalId: "goal_2" },
                ],
                bot_m: [{ startedAt: 3 }, { startedAt: 4, goalId: "goal_2" }],
                bot_gone: [{ startedAt: 9 }],
            },
            results: { bot_l2: { answer: seal("r") } },
            teams: { 1: { leadEnabled: true }, 2: {}, 3: { lastTest: {} } },
            pausedQueue: seal({ bot_l2: { e: {} }, bot_l1: { e: {} } }),
            mcpTasks: seal([
                { id: "task_1", teamId: "1" },
                { id: "task_2", teamId: "2" },
            ]),
            settings: { keepAwake: true },
            pause: { global: false, bots: ["bot_l1"] },
        },
    });
    put("dash-bot-memory.json", {
        store: {
            scopes: {
                global: { a: { value: 1 } },
                "workspace:2": { b: { value: 2 } },
                "workspace:3": { c: { value: 3 } },
                "bot:bot_l2": { d: { value: 4 } },
            },
        },
    });
    put("dash-bot-budgets.json", {
        store: {
            budgets: { global: 5, "workspace:2": 2, "bot:bot_l1": 1 },
            spend: {
                "2027-01": { global: { usd: 3 }, "workspace:2": { usd: 1 } },
            },
        },
    });
    const talk = (id, botId, file) => ({
        id,
        conversation: {
            recipient: { botId },
            messages: [{ who: "me", pictures: file ? [{ file }] : [] }],
        },
    });
    put("dash-create-recent.json", {
        store: {
            entries: {
                plan_1: talk("plan_1", "bot_l1"),
                plan_2: talk("plan_2", "bot_l2", "pic_a"),
                plan_3: talk("plan_3", "bot_l3"),
                plan_x: talk("plan_x", "bot_deleted"),
            },
        },
    });
    put("bots/conversation-pictures/pic_a.json", { v: 1, sealed: seal("p") });
    put("dash-session.json", {
        recents: [],
        profiles: {
            default: { recents: [1] },
            "p-work": { recents: [2], sessionState: { activeTabId: 2 } },
        },
    });
    put("dash-scheduler.json", {
        tasks: {
            "w2:t": { widgetId: "w2", workspaceId: 2, enabled: true },
            "w3:t": { widgetId: "w3", workspaceId: 3, enabled: true },
        },
    });
    put("dash-notifications.json", {
        instances: { w1: {}, w2: {} },
        threads: [],
    });
    put("dash-issues.json", {
        v: 2,
        sealed: seal([
            { id: "i1", asset: { workspaceId: 1 } },
            { id: "i2", asset: { botId: "bot_l2" } },
        ]),
    });
    put("widgetMcpGrants.json", {
        Notes: {},
        "Notes#2:w2": {},
        bot_l2: { servers: { fs: { readPaths: [at("bots/bot_l2/files")] } } },
    });
    put("dash-onboarding.json", { onboarding: { completed: true } });
    put("Dashboard/settings.json", {
        theme: "t",
        userDataDirectory: "/elsewhere",
        mcpDashServer: { enabled: true, port: 1, token: "secret" },
    });
    for (const [g, d] of [
        ["goal_1", "1"],
        ["goal_2", "2"],
    ]) {
        put(`goals/${g}/goal.json`, {
            v: 1,
            sealed: seal({ id: g, workspaceId: d }),
        });
        put(`goals/${g}/tasks/t1.json`, { v: 1, sealed: seal({}) });
    }
    put("goals/goal_old/goal.json", {
        v: 1,
        sealed: "enc:v1:" + Buffer.from("other").toString("base64"),
    });
    put("jobs/job_2.json", {
        v: 1,
        sealed: seal({
            id: "job_2",
            workspaceId: "2",
            steps: [{ botId: "bot_m", runAt: 3, goalId: "goal_2" }],
        }),
    });
    put("jobs/logs/job_2/s1.jsonl", "line\n");
    put("jobs/numbers.json", { v: 1, last: { 1: 4, 2: 7, "": 1 } });
    put("bots/bot_l2/files/notes.txt", "hi");
    put("bots/audit.log", '{"id":1,"botId":"bot_l2"}\n{"id":2}\nnot json\n');
    put("Cache/big", "x");
}

const run = (over = {}) =>
    mover.move({
        root,
        safeStorage,
        version: "1",
        platform: "darwin",
        ...over,
    });
/** Every file and what's in it. */
function snapshot(dir = root, rel = "") {
    const out = {};
    for (const d of fs.readdirSync(path.join(dir, rel), {
        withFileTypes: true,
    })) {
        const p = path.join(rel, d.name);
        if (d.isDirectory()) Object.assign(out, snapshot(dir, p));
        else out[p] = fs.readFileSync(path.join(dir, p), "utf8");
    }
    return out;
}

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "dash-profile-move-"));
    seed();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("who gets what", () => {
    it("dashboards, and their folders, go where they were ticked", () => {
        assert.equal(run().problem, undefined);
        const ids = (l) => l.map((w) => w.id);
        assert.deepEqual(ids(get(APP, "workspaces.json")), [1, 3, 4]);
        assert.deepEqual(ids(inWork(`${APP}/workspaces.json`)), [2, 3]);
        assert.deepEqual(ids(inWork(`${APP}/menuItems.json`)), [10, 20]);
    });

    it("a bot goes with its dashboard, and brings who it needs", () => {
        run();
        assert.deepEqual(Object.keys(get("dash-bots.json").store.bots).sort(), [
            "bot_help",
            "bot_l1",
            "bot_l3",
            "bot_l4",
            "bot_m",
            "bot_plan",
        ]);
        const work = inWork("dash-bots.json").store;
        assert.deepEqual(Object.keys(work.bots).sort(), [
            "bot_help",
            "bot_l2",
            "bot_l3",
            "bot_m",
        ]);
        assert.deepEqual(work.bots.bot_m.teams, ["2"]);
        assert.equal(work.bots.bot_m.workspaceId, "2");
        assert.equal(work.bots.bot_l2.session, null);
    });

    it("copies arrive paused; what only moved keeps running", () => {
        run();
        assert.deepEqual(inWork("dash-bots.json").store.pause.bots.sort(), [
            "bot_help",
            "bot_l3",
            "bot_m",
        ]);
        assert.deepEqual(get("dash-bots.json").store.pause.bots, ["bot_l1"]);
        const { tasks } = inWork("dash-scheduler.json");
        assert.equal(tasks["w2:t"].enabled, true);
        assert.equal(tasks["w3:t"].enabled, false);
    });

    it("history is in one place: a job's runs stay with the job", () => {
        run();
        const starts = (s) =>
            Object.values(s.store.runs).flatMap((l) =>
                l.map((r) => r.startedAt)
            );
        assert.deepEqual(starts(inWork("dash-bots.json")).sort(), [2, 3, 4]);
        assert.deepEqual(starts(get("dash-bots.json")).sort(), [1, 9]);
        for (const f of [
            "jobs/job_2.json",
            "jobs/logs/job_2",
            "goals/goal_2",
        ]) {
            assert.ok(has("Profiles/p-work", f), f);
            assert.ok(!has(f), f);
        }
        assert.ok(has("goals/goal_1/tasks/t1.json"));
    });

    it("conversations: only with a lead that's in one other profile", () => {
        run();
        const ids = (r) => Object.keys(r.store.entries);
        assert.deepEqual(ids(inWork("dash-create-recent.json")), ["plan_2"]);
        assert.equal(ids(get("dash-create-recent.json")).length, 3);
        assert.ok(has("Profiles/p-work/bots/conversation-pictures/pic_a.json"));
        assert.ok(!has("bots/conversation-pictures/pic_a.json"));
    });

    it("memory, spending, issues, tasks and the queue", () => {
        run();
        assert.deepEqual(
            Object.keys(inWork("dash-bot-memory.json").store.scopes),
            ["workspace:2", "bot:bot_l2"]
        );
        const money = inWork("dash-bot-budgets.json").store;
        assert.deepEqual(money.budgets, { global: 5, "workspace:2": 2 });
        assert.deepEqual(Object.keys(money.spend["2027-01"]), ["workspace:2"]);
        const store = inWork("dash-bots.json").store;
        assert.deepEqual(Object.keys(unseal(store.pausedQueue)), ["bot_l2"]);
        assert.deepEqual(
            unseal(store.mcpTasks).map((t) => t.id),
            ["task_2"]
        );
        assert.deepEqual(
            unseal(inWork("dash-issues.json").sealed).map((i) => i.id),
            ["i2"]
        );
    });

    it("what won't open stays in Default", () => {
        const f = get("dash-bots.json");
        f.store.pausedQueue =
            "enc:v1:" + Buffer.from("other").toString("base64");
        put("dash-bots.json", f);
        assert.equal(run().ok, true);
        assert.ok(has("goals/goal_old/goal.json"));
        assert.equal(
            get("dash-bots.json").store.pausedQueue,
            f.store.pausedQueue
        );
        assert.equal(inWork("dash-bots.json").store.pausedQueue, undefined);
    });

    it("its own settings: no server, nobody else's folder", () => {
        run();
        const s = inWork("Dashboard/settings.json");
        assert.equal(s.theme, "t");
        assert.equal(s.userDataDirectory, undefined);
        assert.deepEqual(s.mcpDashServer, { enabled: false, port: 1 });
        assert.equal(inWork("dash-session.json").sessionState.activeTabId, 2);
        assert.ok(has("Profiles/p-work/dash-onboarding.json"));
        const grant = inWork("widgetMcpGrants.json").bot_l2.servers.fs;
        assert.deepEqual(grant.readPaths, [
            at("Profiles/p-work/bots/bot_l2/files"),
        ]);
        assert.ok(!has("Profiles/p-work", APP, "providers.json"));
    });

    it("everything shared is Default's, all ticked, and there when one opens", () => {
        run();
        const dir = { now: root };
        const app = {
            getPath: () => dir.now,
            setPath: (_n, d) => (dir.now = d),
        };
        const opened = folders.openAtStart(app, { DASH_PROFILE_FOLDERS: "1" });
        assert.equal(opened.id, "p-work");
        assert.equal(opened.problem, null);
        assert.ok(inWork(`${APP}/providers.json`).Claude);
        assert.ok(inWork(`${APP}/themes.json`).t);
        assert.ok(has("Profiles/p-work/skills/tidy/SKILL.md"));
        assert.ok(has("Profiles/p-work/check-library.json"));
        assert.ok(has("Profiles/p-work/dash-registry-auth.json"));
        assert.deepEqual(folders.mine().borrowed, {
            connections: [{ key: "Claude", ownerId: "default" }],
            skills: [{ key: "tidy", ownerId: "default" }],
            widgets: [],
            themes: [{ key: "t", ownerId: "default" }],
        });
        assert.deepEqual(
            folders.list().map((p) => p.name),
            ["Default", "Work", "Studio"]
        );
        folders.openAtStart(app, {});
    });
});

describe("nothing lost", () => {
    it("keeps a full copy, without caches", () => {
        const before = snapshot();
        delete before[path.join("Cache", "big")];
        const { copy } = run();
        assert.deepEqual(snapshot(at(copy)), before);
    });

    it("different counts: nothing changes, and it isn't tried again", () => {
        const before = snapshot();
        const files = require("./lib/profileMoveFiles.cjs");
        const real = files.writeProfile;
        files.writeProfile = (src, plan, own, p, to) => {
            const gone = real(src, plan, own, p, to);
            if (p === "p-work") {
                fs.rmSync(path.join(to, "jobs"), { recursive: true });
            }
            return gone;
        };
        let done;
        try {
            done = run();
        } finally {
            files.writeProfile = real;
        }
        assert.equal(done.ok, false);
        assert.match(done.problem, /jobs: 1 before, 0 after/);
        const after = snapshot();
        delete after[mover.STATE_FILE];
        assert.deepEqual(after, before);
        assert.equal(mover.needed(root, "1"), "old");
        assert.equal(mover.needed(root, "2"), "move");
    });

    it("a damaged file: stops before changing anything", () => {
        put("dash-bot-memory.json", "{ half");
        const done = run();
        assert.equal(done.ok, false);
        assert.ok(has(APP, "profiles.json"));
        assert.ok(!has("Profiles"));
    });

    it("cut off at any point of the change-over, it carries on", () => {
        const fresh = snapshot();
        run({ now: new Date("2027-01-02") });
        const want = snapshot();
        // Fail at the 1st, 2nd, 3rd … file operation until none is left.
        for (let stopAt = 1, cut = true; cut; stopAt++) {
            fs.rmSync(root, { recursive: true });
            for (const [f, text] of Object.entries(fresh)) put(f, text);
            const real = {
                renameSync: fs.renameSync,
                rmSync: fs.rmSync,
                writeFileSync: fs.writeFileSync,
            };
            let n = 0;
            const stop =
                (fn) =>
                (...a) => {
                    let swapping = false;
                    try {
                        swapping = get(mover.STATE_FILE).stage === "swap";
                    } catch (_e) {
                        // not there yet
                    }
                    if (swapping && ++n >= stopAt) throw new Error("power cut");
                    return fn(...a);
                };
            fs.renameSync = stop(real.renameSync);
            fs.rmSync = stop(real.rmSync);
            // Everything fails from there: nothing can be tidied up either.
            fs.writeFileSync = (...a) => {
                if (n >= stopAt) throw new Error("power cut");
                return real.writeFileSync(...a);
            };
            try {
                run({ now: new Date("2027-01-02") });
                cut = false;
            } catch (e) {
                assert.equal(e.message, "power cut");
            } finally {
                Object.assign(fs, real);
            }
            if (mover.needed(root, "1") === "finish") mover.finish(root);
            // Cut off after it was done: only the work folder was left.
            fs.rmSync(at(mover.WORK_DIR), { recursive: true, force: true });
            assert.deepEqual(snapshot(), want, `cut at ${stopAt}`);
        }
    });

    it("a change-over that fails is undone, and can be tried again", () => {
        const before = snapshot();
        const real = fs.renameSync;
        let failed = false;
        fs.renameSync = (from, to) => {
            if (!failed && String(to) === at("jobs/numbers.json")) {
                failed = true;
                throw new Error("disk full");
            }
            return real(from, to);
        };
        let done;
        try {
            done = run();
        } finally {
            fs.renameSync = real;
        }
        assert.equal(done.ok, false);
        assert.equal(done.problem, "disk full");
        const now = snapshot();
        for (const f of Object.keys(now)) {
            if (/^(Before profiles|Profiles set aside)/.test(f)) delete now[f];
        }
        delete now[mover.STATE_FILE];
        assert.deepEqual(now, before);
        assert.equal(mover.needed(root, "1"), "old");
        assert.equal(run().ok, true);
        assert.ok(has("Profiles/p-work/jobs/job_2.json"));
    });

    it("no profiles yet: everything stays, nothing is hidden", () => {
        fs.rmSync(at(APP, "profiles.json"));
        assert.equal(run().ok, true);
        assert.equal(get(APP, "workspaces.json").length, 5);
        assert.ok(!has("Profiles"));
        assert.equal(mover.needed(root, "1"), null);
    });
});

describe("the way back", () => {
    it("is Dash as it was; what was made since is set aside", () => {
        const before = snapshot();
        run();
        put("jobs/job_new.json", { later: true });
        const { at: when, bytes } = mover.copyInfo(root);
        assert.ok(bytes > 1000 && !isNaN(Date.parse(when)));
        // Written down as Dash closes; done as it starts.
        mover.goBackNext(root, new Date("2027-01-02"));
        assert.equal(mover.needed(root, "1"), "finish");
        assert.equal(mover.finish(root, "1").ok, true);
        const now = snapshot();
        const kept = (f) => /^(Before profiles|Profiles set aside)/.test(f);
        const rest = Object.fromEntries(
            Object.entries(now).filter(
                ([f]) => !kept(f) && f !== mover.STATE_FILE
            )
        );
        assert.deepEqual(rest, before);
        assert.ok(
            has("Profiles set aside 2027-01-02/default/jobs/job_new.json")
        );
        assert.ok(has("Profiles set aside 2027-01-02/p-work/dash-bots.json"));
        assert.equal(mover.needed(root, "1"), "old");
    });
});

describe("the start that moves", () => {
    /** Starts Dash; `press` is the button pressed each time it fails. */
    const start = (env, press = []) =>
        new Promise((resolve) => {
            const did = [];
            const shown = [];
            const first = moveFirst({
                app: {
                    getPath: () => root,
                    getVersion: () => "1",
                    whenReady: () => Promise.resolve(),
                    relaunch: () => did.push("relaunch"),
                    exit: (c) => {
                        did.push(`exit ${c}`);
                        resolve({ first, did, shown });
                    },
                },
                dialog: { showErrorBox: (t) => did.push(t) },
                env,
                safeStorage: () => safeStorage,
                openWindow: async () => ({
                    progress: async (part) => shown.push(part),
                    failed: async () => {
                        did.push("failed");
                        return press.shift()();
                    },
                }),
            });
            if (!first) resolve({ first, did, shown });
        });

    it("off: touches nothing", async () => {
        const before = snapshot();
        assert.equal((await start({})).first, false);
        assert.deepEqual(snapshot(), before);
    });

    it("no profiles to move: just opens, and never looks again", async () => {
        fs.rmSync(at(APP, "profiles.json"));
        const before = snapshot();
        const env = { DASH_PROFILE_FOLDERS: "1" };
        assert.equal((await start(env)).first, false);
        const after = snapshot();
        delete after[folders.INDEX_FILE];
        assert.deepEqual(after, before);
        assert.equal(mover.needed(root, "1"), null);
    });

    it("moves, says how far it is, and the next start just opens", async () => {
        const env = { DASH_PROFILE_FOLDERS: "1" };
        const { did, shown } = await start(env);
        assert.deepEqual(did, ["relaunch", "exit 0"]);
        assert.deepEqual(
            shown,
            [...shown].sort((a, b) => a - b)
        );
        assert.equal(shown[0], 0);
        assert.equal(shown.at(-1), 1);
        assert.equal((await start(env)).first, false);
        assert.ok(folders.isOn(env));
    });

    it("it fails, Open Dash: everything works as before", async () => {
        put("dash-bot-memory.json", "{ half");
        const env = { DASH_PROFILE_FOLDERS: "1" };
        const { did } = await start(env, [() => "open"]);
        assert.deepEqual(did, ["failed", "relaunch", "exit 0"]);
        assert.equal((await start(env)).first, false);
        assert.ok(!folders.isOn(env));
    });

    it("it fails, Try again: it's done once it can be", async () => {
        const memory = fs.readFileSync(at("dash-bot-memory.json"), "utf8");
        put("dash-bot-memory.json", "{ half");
        const env = { DASH_PROFILE_FOLDERS: "1" };
        const again = () => "again";
        const fixed = () => {
            put("dash-bot-memory.json", memory);
            return "again";
        };
        const { did } = await start(env, [again, fixed]);
        assert.deepEqual(did, ["failed", "failed", "relaunch", "exit 0"]);
        assert.ok(has("Profiles/p-work/dash-bots.json"));
    });
});

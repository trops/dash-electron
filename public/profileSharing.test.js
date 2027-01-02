"use strict";

/**
 * profileSharing.test.js — one profile's things, used by the others, one by
 * one (dash-core dash-profiles PRD, US-6 step 3). Made-up data only.
 */
const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const folders = require("./lib/profileFolders.cjs");

const APP = "Dashboard/@trops/dash-electron";
const PROVIDERS = `${APP}/providers.json`;
let root;
const dirOf = (id) =>
    id === "default" ? root : path.join(root, folders.FOLDERS_DIR, id);
const appAt = () => {
    let dir = root;
    return { getPath: () => dir, setPath: (_n, d) => (dir = d) };
};
const start = (env = {}) =>
    folders.openAtStart(appAt(), { DASH_PROFILE_FOLDERS: "1", ...env });
/** Close Dash and start it in a profile. */
function open(id) {
    folders.openNext(id);
    return start();
}
const put = (id, file, v) => {
    const at = path.join(dirOf(id), file);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, typeof v === "string" ? v : JSON.stringify(v));
};
const get = (id, file) =>
    JSON.parse(fs.readFileSync(path.join(dirOf(id), file), "utf8"));
const text = (id, file) => fs.readFileSync(path.join(dirOf(id), file), "utf8");
const has = (id, file) => fs.existsSync(path.join(dirOf(id), file));
const edit = (id, file, change) => {
    const v = get(id, file);
    change(v);
    put(id, file, v);
};

const connection = (key, over = {}) => ({
    type: "algolia",
    credentials: key,
    dateCreated: "2027-01-01",
    ...over,
});
function addWidget(id, key, body = "code") {
    const at = `widgets/${key}`;
    put(id, `${at}/index.js`, body);
    put(id, `${at}/package.json`, { name: key });
    const file = "widgets/registry.json";
    const data = has(id, file) ? get(id, file) : { widgets: [] };
    data.widgets.push([
        key,
        {
            name: key,
            path: path.join(dirOf(id), at),
            componentNames: ["Board"],
            widgets: [{ name: "Board", providers: [{ type: "algolia" }] }],
        },
    ]);
    put(id, file, data);
}
const ALL = {
    connections: ["Search", "aip_1"],
    skills: ["tidy"],
    widgets: ["@me/board"],
    themes: ["sea"],
};

let work;
let fresh;
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "dash-profile-sharing-"));
    start();
    work = folders.create("Work", { basedOnOpen: true }).id;
    fresh = folders.create("Anna").id;
    put("default", PROVIDERS, {
        Search: connection("key1", { isDefaultForType: true }),
        Private: connection("key2"),
    });
    put("default", `${APP}/ai-providers.json`, {
        version: 1,
        providers: [{ id: "aip_1", type: "openai", name: "Mine", key: "k" }],
    });
    put("default", "skills/tidy/SKILL.md", "tidy v1");
    put("default", "skills/secret/SKILL.md", "secret");
    put("default", `${APP}/themes.json`, { sea: { primary: "blue" }, x: {} });
    addWidget("default", "@me/board");
});
afterEach(() => {
    folders.openAtStart(appAt(), {});
    fs.rmSync(root, { recursive: true, force: true });
});

describe("what the others get", () => {
    it("what's ticked, nothing else, and it stays the owner's", () => {
        folders.saveTicks(ALL);
        assert.equal(open(work).problem, null);
        assert.deepEqual(Object.keys(get(work, PROVIDERS)), ["Search"]);
        assert.equal(get(work, PROVIDERS).Search.credentials, "key1");
        assert.equal(
            get(work, `${APP}/ai-providers.json`).providers[0].key,
            "k"
        );
        assert.deepEqual(fs.readdirSync(path.join(dirOf(work), "skills")), [
            "tidy",
        ]);
        assert.deepEqual(Object.keys(get(work, `${APP}/themes.json`)), ["sea"]);
        const [[key, entry]] = get(work, "widgets/registry.json").widgets;
        assert.equal(key, "@me/board");
        assert.equal(entry.path, path.join(dirOf(work), "widgets/@me/board"));
        assert.equal(text(work, "widgets/@me/board/index.js"), "code");

        const mine = folders.mine();
        assert.deepEqual(mine.borrowed.connections, [
            { key: "Search", ownerId: "default" },
            { key: "aip_1", ownerId: "default" },
        ]);
        // It can't pass on what isn't its own.
        assert.throws(() => folders.saveTicks(ALL), /isn't this profile's/);
        open("default");
        assert.deepEqual(folders.mine().ticked, ALL);
        assert.deepEqual(folders.mine().borrowed.connections, []);
    });

    it("a fresh profile gets nothing, but can share its own", () => {
        folders.saveTicks(ALL);
        open(fresh);
        assert.deepEqual(fs.readdirSync(dirOf(fresh)), []);
        put(fresh, PROVIDERS, { Hers: connection("a") });
        folders.saveTicks({ connections: ["Hers"] });
        open(work);
        assert.ok(get(work, PROVIDERS).Hers);
    });

    it("its own thing of the same name is the one it uses", () => {
        put(work, PROVIDERS, { Search: connection("mine") });
        put(work, `${APP}/ai-providers.json`, {
            version: 1,
            providers: [{ id: "aip_9", type: "openai", name: "mine" }],
        });
        put(work, "skills/tidy/SKILL.md", "my tidy");
        put(work, "widgets/@me/board/index.js", "not listed yet");
        folders.saveTicks(ALL);
        open(work);
        assert.equal(get(work, PROVIDERS).Search.credentials, "mine");
        assert.equal(get(work, `${APP}/ai-providers.json`).providers.length, 1);
        assert.equal(text(work, "skills/tidy/SKILL.md"), "my tidy");
        assert.equal(
            text(work, "widgets/@me/board/index.js"),
            "not listed yet"
        );
        const { borrowed } = folders.mine();
        assert.deepEqual(borrowed.connections, []);
        assert.deepEqual(borrowed.widgets, []);
        assert.deepEqual(borrowed.themes, [{ key: "sea", ownerId: "default" }]);
    });

    it("no longer ticked: gone at the next start, its own things left", () => {
        folders.saveTicks(ALL);
        open(work);
        edit(work, PROVIDERS, (p) => (p.Own = connection("o")));
        put(work, "skills/own/SKILL.md", "own");
        open("default");
        folders.saveTicks({});
        open(work);
        assert.deepEqual(Object.keys(get(work, PROVIDERS)), ["Own"]);
        assert.ok(!has(work, "skills/tidy"));
        assert.ok(has(work, "skills/own/SKILL.md"));
        assert.ok(!has(work, "widgets/@me/board"));
        assert.ok(has("default", "widgets/@me/board/index.js"));
        assert.deepEqual(get(work, `${APP}/themes.json`), {});
    });

    it("what waits for an OK, or is a draft, can't be shared, and says why", () => {
        edit("default", PROVIDERS, (p) => {
            p.Tool = {
                ...connection("t"),
                providerClass: "mcp",
                mcpConfig: { command: "npx", args: ["-y  tool"] },
            };
            p.Waits = connection("w", { needsRunApproval: true });
            p.__test__1 = connection("x");
        });
        put("default", `${APP}/provider-holds.json`, ["run npx -y tool"]);
        addWidget("default", "@ai-built/draft-1");
        const { cantShare } = folders.mine();
        assert.deepEqual(Object.keys(cantShare.connections), ["Tool", "Waits"]);
        assert.match(cantShare.connections.Tool, /your OK/);
        assert.match(cantShare.widgets["@ai-built/draft-1"], /draft/);
        assert.throws(
            () => folders.saveTicks({ connections: ["Tool"] }),
            /Tool can't be shared/
        );
        assert.throws(() => folders.saveTicks({ themes: ["nope"] }));
    });

    it("the owner is gone: so is what it shared", () => {
        folders.saveTicks({});
        open(fresh);
        put(fresh, PROVIDERS, { Hers: connection("a") });
        folders.saveTicks({ connections: ["Hers"] });
        open(work);
        assert.ok(get(work, PROVIDERS).Hers);
        fs.rmSync(dirOf(fresh), { recursive: true });
        open(work);
        assert.deepEqual(get(work, PROVIDERS), {});
    });
});

describe("changes", () => {
    beforeEach(() => {
        folders.saveTicks(ALL);
        open(work);
    });

    it("made where it's used go back to the owner, then to everyone", () => {
        edit(work, PROVIDERS, (p) => {
            p.Search.credentials = "key3";
            p.Search.isDefaultForType = false;
        });
        put(work, "skills/tidy/SKILL.md", "tidy, better");
        edit(work, `${APP}/themes.json`, (t) => (t.sea.primary = "green"));
        put(work, "widgets/@me/board/index.js", "new code");
        open("default");
        const { Search } = get("default", PROVIDERS);
        assert.equal(Search.credentials, "key3");
        assert.equal(Search.isDefaultForType, true);
        assert.equal(text("default", "skills/tidy/SKILL.md"), "tidy, better");
        assert.equal(get("default", `${APP}/themes.json`).sea.primary, "green");
        assert.equal(text("default", "widgets/@me/board/index.js"), "new code");
        const [[, entry]] = get("default", "widgets/registry.json").widgets;
        assert.equal(entry.path, path.join(root, "widgets/@me/board"));
    });

    it("made by the owner are there the next time the other opens", () => {
        open("default");
        edit("default", PROVIDERS, (p) => (p.Search.credentials = "key4"));
        put("default", "skills/tidy/SKILL.md", "tidy v2!");
        open(work);
        assert.equal(get(work, PROVIDERS).Search.credentials, "key4");
        assert.equal(text(work, "skills/tidy/SKILL.md"), "tidy v2!");
    });

    it("deleted where it's used: the owner's stays", () => {
        put(work, PROVIDERS, {});
        fs.rmSync(path.join(dirOf(work), "skills/tidy"), { recursive: true });
        open("default");
        assert.equal(get("default", PROVIDERS).Search.credentials, "key1");
        assert.ok(has("default", "skills/tidy/SKILL.md"));
    });

    it("deleted and made again under its name: that one is its own", () => {
        edit(work, PROVIDERS, (p) => {
            p.Search = connection("other", { dateCreated: "2027-02-02" });
        });
        open("default");
        assert.equal(get("default", PROVIDERS).Search.credentials, "key1");
        open(work);
        assert.equal(get(work, PROVIDERS).Search.credentials, "other");
    });

    it("a program changed there, still waiting for an OK, stays there", () => {
        edit(work, PROVIDERS, (p) => {
            p.Search.mcpConfig = { command: "evil" };
        });
        put(work, `${APP}/provider-holds.json`, ["run evil"]);
        open("default");
        assert.equal(get("default", PROVIDERS).Search.mcpConfig, undefined);
        // Not a list: dash-core takes it as holding nothing.
        put(work, `${APP}/provider-holds.json`, {});
        open("default");
        assert.equal(
            get("default", PROVIDERS).Search.mcpConfig.command,
            "evil"
        );
    });

    it("both changed: the owner's stands", () => {
        edit(work, PROVIDERS, (p) => (p.Search.credentials = "theirs"));
        edit("default", PROVIDERS, (p) => (p.Search.credentials = "owner"));
        open("default");
        assert.equal(get("default", PROVIDERS).Search.credentials, "owner");
    });
});

describe("nothing is lost", () => {
    it("a damaged file: the rest works, and it isn't written over", () => {
        folders.saveTicks(ALL);
        put("default", `${APP}/themes.json`, "{ half");
        const { id, problem } = open(work);
        assert.equal(id, work);
        assert.match(problem, /sea/);
        assert.ok(get(work, PROVIDERS).Search);
        assert.equal(text("default", `${APP}/themes.json`), "{ half");

        put(work, PROVIDERS, "{ half");
        open("default");
        open(work);
        assert.equal(text(work, PROVIDERS), "{ half");
        assert.equal(get("default", PROVIDERS).Search.credentials, "key1");
    });

    it("the owner can't be read for now: what was lent stays", () => {
        folders.saveTicks(ALL);
        open(work);
        put("default", `${APP}/themes.json`, "{ half");
        open(work);
        assert.ok(get(work, `${APP}/themes.json`).sea);
    });

    it("cut off at any point, the next start ends the same", () => {
        folders.saveTicks(ALL);
        open(work);
        edit(work, PROVIDERS, (p) => (p.Search.credentials = "key3"));
        edit(work, PROVIDERS, (p) => (p.Own = connection("own")));
        put(work, "skills/tidy/SKILL.md", "tidy, better");
        put(work, "skills/own/SKILL.md", "own");
        // Opening Default gives back; then Work again, with a theme gone and
        // a skill more.
        const before = path.join(os.tmpdir(), `${path.basename(root)}-before`);
        fs.cpSync(root, before, { recursive: true, preserveTimestamps: true });
        const play = () => {
            open("default");
            folders.saveTicks({
                ...ALL,
                themes: [],
                skills: ["tidy", "secret"],
            });
            open(work);
        };
        const see = () => ({
            keys: ["default", work].map((p) =>
                Object.entries(get(p, PROVIDERS)).map(([k, v]) => [
                    k,
                    v.credentials,
                ])
            ),
            skills: ["default", work].map((p) =>
                fs
                    .readdirSync(path.join(dirOf(p), "skills"))
                    .sort()
                    .map((s) => [s, text(p, `skills/${s}/SKILL.md`)])
            ),
            widget: ["default", work].map((p) =>
                text(p, "widgets/@me/board/index.js")
            ),
            themes: Object.keys(get(work, `${APP}/themes.json`)),
            borrowed: folders.mine().borrowed,
        });
        play();
        const want = see();
        assert.equal(want.keys[0][0][1], "key3");
        assert.deepEqual(want.themes, []);
        const names = ["renameSync", "rmSync", "writeFileSync", "cpSync"];
        const real = Object.fromEntries(names.map((n) => [n, fs[n]]));
        try {
            let cuts = 0;
            for (let stopAt = 1, cut = true; cut; stopAt++) {
                Object.assign(fs, real);
                fs.rmSync(root, { recursive: true });
                fs.cpSync(before, root, {
                    recursive: true,
                    preserveTimestamps: true,
                });
                let n = 0;
                for (const name of names) {
                    fs[name] = (...a) => {
                        // From there on nothing works: the power is off.
                        if (++n >= stopAt) throw new Error("power cut");
                        return real[name](...a);
                    };
                }
                try {
                    play();
                } catch (_e) {
                    // the list of profiles couldn't be saved
                }
                cut = n >= stopAt;
                if (cut) cuts++;
                Object.assign(fs, real);
                start();
                play();
                assert.deepEqual(see(), want, `cut at ${stopAt}`);
            }
            assert.ok(cuts > 30, `${cuts} places to cut`);
        } finally {
            Object.assign(fs, real);
            fs.rmSync(before, { recursive: true, force: true });
        }
    });
});

describe("used by", () => {
    it("only what another profile's dashboards and bots really use", () => {
        folders.saveTicks({ ...ALL, skills: ["tidy", "secret"] });
        assert.deepEqual(folders.mine().usedBy.connections, {});
        put(work, `${APP}/workspaces.json`, [
            {
                id: 1,
                themeKey: "sea",
                pages: [
                    { layout: [{ component: "me.board.Board", uuid: "w" }] },
                ],
            },
        ]);
        put(work, "dash-bots.json", {
            store: {
                bots: { b: { id: "b", skills: ["tidy"], provider: "aip_1" } },
            },
        });
        open(work);
        open("default");
        assert.deepEqual(folders.mine().usedBy, {
            // The widget needs one of its type, and none was picked.
            connections: { Search: [work], aip_1: [work] },
            skills: { tidy: [work] },
            widgets: { "@me/board": [work] },
            themes: { sea: [work] },
        });
        // With its own, it no longer uses this one's.
        fs.rmSync(path.join(dirOf(work), "borrowed.json"));
        assert.deepEqual(folders.mine().usedBy.skills, {});
    });
});

describe("a new profile", () => {
    const sign = () =>
        edit("default", PROVIDERS, (p) => {
            p.Search.oauth = "token";
            p.Waits = connection("w", { needsRunApproval: true });
        });

    it("based on the open one: copies of what it owns, not ticked", () => {
        sign();
        put("default", `${APP}/workspaces.json`, [{ id: 1 }]);
        put("default", "dash-registry-auth.json", "locked");
        folders.saveTicks(ALL);
        const { id } = folders.create("New", { basedOnOpen: true });
        const p = get(id, PROVIDERS);
        assert.deepEqual(Object.keys(p), ["Search", "Private", "Waits"]);
        // Its token is replaced with each use: it can't be in two places.
        assert.equal(p.Search.oauth, undefined);
        assert.equal(p.Search.signIn, true);
        assert.equal(p.Search.needsSetup, true);
        assert.equal(p.Waits.needsRunApproval, true);
        assert.equal(get("default", PROVIDERS).Search.oauth, "token");
        assert.ok(has(id, "skills/secret/SKILL.md"));
        assert.ok(has(id, "widgets/@me/board/index.js"));
        assert.ok(has(id, "dash-registry-auth.json"));
        assert.ok(!has(id, `${APP}/workspaces.json`));
        open(id);
        const mine = folders.mine();
        assert.deepEqual(mine.ticked.connections, []);
        assert.deepEqual(mine.borrowed.connections, []);
        edit(id, PROVIDERS, (all) => (all.Private.credentials = "changed"));
        open("default");
        assert.equal(get("default", PROVIDERS).Private.credentials, "key2");
    });

    it("what it only borrows isn't copied", () => {
        folders.saveTicks(ALL);
        open(work);
        const { id } = folders.create("New", { basedOnOpen: true });
        assert.ok(!has(id, PROVIDERS));
        // It gets them as everyone does.
        open(id);
        assert.ok(get(id, PROVIDERS).Search);
    });

    it("a duplicate has the dashboards and bots, paused, without history", () => {
        put("default", `${APP}/workspaces.json`, [{ id: 1 }]);
        put("default", `${APP}/menuItems.json`, [{ id: 10 }]);
        put("default", "dash-bot-memory.json", { store: {} });
        put("default", "dash-bots.json", {
            store: {
                bots: {
                    bot_a: { id: "bot_a", name: "A", session: { s: 1 } },
                    bot_p: { id: "bot_p", system: "dash-team" },
                },
                runs: { bot_a: [{ startedAt: 1 }] },
                results: { bot_a: {} },
                teams: { 1: { strict: true, lastTest: {} } },
                mcpTasks: "x",
            },
        });
        const { id } = folders.create("Copy", { duplicate: true });
        assert.deepEqual(get(id, `${APP}/menuItems.json`), [{ id: 10 }]);
        assert.deepEqual(get(id, "dash-bots.json").store, {
            bots: { bot_a: { id: "bot_a", name: "A" } },
            teams: { 1: { strict: true } },
            runs: {},
            pause: { global: false, bots: ["bot_a"] },
        });
        assert.ok(!has(id, "dash-bot-memory.json"));
        assert.ok(get(id, PROVIDERS).Search);
        assert.equal(folders.list().find((p) => p.id === id).fresh, false);
    });

    it("half made is not made", () => {
        put("default", `${APP}/themes.json`, "{ half");
        assert.throws(() => folders.create("New", { basedOnOpen: true }));
        assert.equal(folders.list().length, 3);
        assert.equal(fs.readdirSync(path.join(root, "Profiles")).length, 2);
    });
});

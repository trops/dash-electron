"use strict";

/**
 * profileAccounts.test.js — an app's account, shared with its connection
 * (dash-core DASH-351, dash-profiles PRD US-6). The database is laid out by
 * OpenConnector's own updates; made-up data only.
 */
const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const folders = require("./lib/profileFolders.cjs");

const PROVIDERS = "Dashboard/@trops/dash-electron/providers.json";
const UPDATES = path.join(
    __dirname,
    "../node_modules/@oomol-lab/open-connector/assets/open-connector/migrations"
);
let root;
let work;
const dirOf = (id) =>
    id === "default" ? root : path.join(root, "Profiles", id);
const at = (id, ...p) => path.join(dirOf(id), ...p);
const start = () => {
    let dir = root;
    return folders.openAtStart(
        { getPath: () => dir, setPath: (_n, d) => (dir = d) },
        { DASH_PROFILE_FOLDERS: "1" }
    );
};
const open = (id) => {
    folders.openNext(id);
    return start();
};
const put = (file, v) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(v));
};
const get = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const sql = (id, use) => {
    const db = new DatabaseSync(at(id, "connectors/data/connect.sqlite"));
    try {
        return use(db);
    } finally {
        db.close();
    }
};
const rows = (id) =>
    sql(id, (db) =>
        db
            .prepare(
                "select id, connection_name as name, value from connections order by value"
            )
            .all()
            .map((r) => ({ ...r }))
    );

/** What OpenConnector makes on its first start, and one account in it. */
function connectorOf(id, { keys = "K", value = "locked-1" } = {}) {
    put(at(id, "connectors/keys.json"), { v: 1, encryptionKey: keys });
    fs.mkdirSync(at(id, "connectors/data"), { recursive: true });
    sql(id, (db) => {
        db.exec("pragma journal_mode = wal");
        db.exec(
            "create table runtime_migrations (name text primary key, applied_at text not null)"
        );
        for (const f of fs.readdirSync(UPDATES).sort()) {
            if (!f.endsWith(".sql")) continue;
            db.exec(fs.readFileSync(path.join(UPDATES, f), "utf8"));
            db.prepare("insert into runtime_migrations values (?, 'x')").run(f);
        }
        db.prepare(
            "insert into connections (id, service, connection_name, value, updated_at, revision) values (?, 'todoist', 'default', ?, 'x', 'r1')"
        ).run(`acc-${id.slice(0, 4)}`, value);
    });
    put(at(id, PROVIDERS), {
        Todoist: {
            type: "todoist",
            dateCreated: "2027",
            mcpConfig: {
                transport: "openconnector",
                service: "todoist",
                connectionId: `acc-${id.slice(0, 4)}`,
                connectionName: "default",
            },
        },
    });
}
const accountIn = (id, name = "Todoist") => {
    const { connectionId } = get(at(id, PROVIDERS))[name].mcpConfig;
    return rows(id).find((r) => r.id === connectionId);
};

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "dash-profile-accounts-"));
    start();
    work = folders.create("Work", { basedOnOpen: true }).id;
    connectorOf("default");
});
afterEach(() => {
    folders.openAtStart({ getPath: () => root }, {});
    fs.rmSync(root, { recursive: true, force: true });
});
const share = () => folders.saveTicks({ connections: ["Todoist"] });

describe("an app's account", () => {
    it("goes with its connection, and leaves with it", () => {
        share();
        assert.equal(open(work).problem, null);
        assert.equal(accountIn(work).value, "locked-1");
        assert.deepEqual(
            get(at(work, "connectors/keys.json")),
            get(at("default", "connectors/keys.json"))
        );
        // OpenConnector finds it up to date, and nothing else of Default's.
        const count = (t) =>
            sql(
                work,
                (db) => db.prepare(`select count(*) n from ${t}`).get().n
            );
        assert.equal(
            count("runtime_migrations"),
            fs.readdirSync(UPDATES).filter((f) => f.endsWith(".sql")).length
        );
        assert.equal(count("connections"), 1);

        open("default");
        folders.saveTicks({});
        open(work);
        assert.deepEqual(rows(work), []);
        assert.equal(rows("default").length, 1);
    });

    it("a new key goes back to the owner, or on to who uses it", () => {
        share();
        open(work);
        sql(work, (db) => db.exec("update connections set value = 'locked-2'"));
        open("default");
        assert.equal(accountIn("default").value, "locked-2");
        sql("default", (db) =>
            db.exec("update connections set value = 'locked-3'")
        );
        open(work);
        assert.equal(accountIn(work).value, "locked-3");
        assert.equal(rows(work).length, 1);
    });

    it("beside one of its own, for the same app", () => {
        connectorOf(work, { value: "work-key" });
        const all = get(at(work, PROVIDERS));
        put(at(work, PROVIDERS), { "Work Todoist": all.Todoist });
        share();
        assert.equal(open(work).problem, null);
        assert.equal(accountIn(work).value, "locked-1");
        assert.equal(accountIn(work, "Work Todoist").value, "work-key");
        open("default");
        folders.saveTicks({});
        open(work);
        assert.deepEqual(
            rows(work).map((r) => r.value),
            ["work-key"]
        );
    });

    it("locked with another key: not shared, and it says so", () => {
        connectorOf(work, { keys: "other", value: "work-key" });
        put(at(work, PROVIDERS), {});
        share();
        assert.match(open(work).problem, /Todoist: .*differently/);
        assert.deepEqual(get(at(work, PROVIDERS)), {});
        assert.equal(rows(work).length, 1);
        // Its name is free there for one of its own.
        assert.deepEqual(folders.mine().borrowed.connections, []);
    });

    it("a profile based on this one has its own copy", () => {
        const { id } = folders.create("New", { basedOnOpen: true });
        assert.equal(accountIn(id).value, "locked-1");
        sql(id, (db) => db.exec("delete from connections"));
        assert.equal(rows("default").length, 1);
    });
});

"use strict";

/**
 * profileAccounts.cjs — an app connected through OpenConnector (dash-core
 * DASH-351) keeps its key in a database, connectors/data/connect.sqlite, not
 * with the connection. This copies one account's row between two profiles.
 *
 * A row is locked with the key in connectors/keys.json, so both profiles
 * need the same one: a profile that has none yet takes the other's. Two that
 * already differ can't share an account, and it says so.
 */

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const at = (dir, ...p) => path.join(dir, "connectors", ...p);
const KEYS = ["keys.json"];
const DB = ["data", "connect.sqlite"];

/** Connected, with a key: a service that needs none has no row. */
function hasAccount(entry) {
    const c = (entry && entry.mcpConfig) || {};
    return (
        c.transport === "openconnector" &&
        !!c.connectionId &&
        c.connectionId !== `${c.service}:default`
    );
}

/** Use the database in `dir`, then close it. */
function withDb(dir, use, { readOnly = false } = {}) {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(at(dir, ...DB), { readOnly });
    try {
        db.exec("pragma busy_timeout = 3000");
        return use(db);
    } finally {
        db.close();
    }
}

const rowOf = (db, id) =>
    db.prepare("select * from connections where id = ?").get(id) || null;

/** The account's row, or null. */
function read(dir, id) {
    if (!id || !fs.existsSync(at(dir, ...DB))) return null;
    return withDb(dir, (db) => rowOf(db, id), { readOnly: true });
}

/** Changes when its key or sign-in does. */
function print(dir, id) {
    const row = read(dir, id);
    return row && row.value;
}

/** Take the other profile's keys when this one has made none. */
function takeKeys(from, to) {
    const file = at(to, ...KEYS);
    if (fs.existsSync(file) || !fs.existsSync(at(from, ...KEYS))) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(at(from, ...KEYS), `${file}.tmp`);
    fs.chmodSync(`${file}.tmp`, 0o600);
    fs.renameSync(`${file}.tmp`, file);
}

const sameKeys = (a, b) =>
    fs.readFileSync(at(a, ...KEYS), "utf8") ===
    fs.readFileSync(at(b, ...KEYS), "utf8");

/** An empty database laid out like the other's, none of its rows. */
function makeLike(from, to) {
    const file = at(to, ...DB);
    if (fs.existsSync(file)) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const { parts, done } = withDb(
        from,
        (db) => ({
            // Tables before their indexes.
            parts: db
                .prepare(
                    "select sql from sqlite_master where sql is not null and name not like 'sqlite_%' order by type = 'table' desc"
                )
                .all(),
            done: db.prepare("select * from runtime_migrations").all(),
        }),
        { readOnly: true }
    );
    const { DatabaseSync } = require("node:sqlite");
    const temp = `${file}.new`;
    fs.rmSync(temp, { force: true });
    const db = new DatabaseSync(temp);
    try {
        for (const { sql } of parts) db.exec(sql);
        for (const row of done) insert(db, "runtime_migrations", row);
    } finally {
        db.close();
    }
    fs.renameSync(temp, file);
}

function insert(db, table, row) {
    const cols = Object.keys(row);
    db.prepare(
        `insert into ${table} (${cols.join()}) values (${cols
            .map(() => "?")
            .join()})`
    ).run(...Object.values(row));
}

/** The row with only what the other database has a place for. */
function fit(db, row) {
    const has = new Set(
        db
            .prepare("select name from pragma_table_info('connections')")
            .all()
            .map((c) => c.name)
    );
    const out = {};
    for (const [k, v] of Object.entries(row)) {
        if (has.has(k)) out[k] = v;
        else if (v != null) {
            throw new Error("An account is from a newer version of Dash.");
        }
    }
    return out;
}

/**
 * Put an account in another profile, or change the one it has there.
 * @param {object} config  the connection's mcpConfig in `from`
 * @param {object|null} was  the one it has in `to`
 * @returns {{ connectionId, connectionName }} as it's known in `to`
 */
function copy(from, to, config, was) {
    const row = read(from, config.connectionId);
    // Removed there: the connection says it needs its key.
    if (!row) {
        return was
            ? {
                  connectionId: was.connectionId,
                  connectionName: was.connectionName,
              }
            : {};
    }
    takeKeys(from, to);
    if (!sameKeys(from, to)) {
        throw new Error("These profiles lock their app accounts differently.");
    }
    makeLike(from, to);
    return withDb(to, (db) => {
        const { id, service, connection_name: name, ...rest } = fit(db, row);
        const here = was && rowOf(db, was.connectionId);
        if (here) {
            const cols = Object.keys(rest);
            db.prepare(
                `update connections set ${cols
                    .map((c) => `${c} = ?`)
                    .join()} where id = ?`
            ).run(...Object.values(rest), here.id);
            return {
                connectionId: here.id,
                connectionName: here.connection_name,
            };
        }
        const taken = (n, i) =>
            db
                .prepare(
                    "select 1 from connections where (service = ? and connection_name = ?) or id = ?"
                )
                .get(service, n, i);
        const free = !taken(name, id);
        const next = free
            ? { id, name }
            : { id: randomUUID(), name: `${name}-${randomUUID().slice(0, 8)}` };
        insert(db, "connections", {
            id: next.id,
            service,
            connection_name: next.name,
            ...rest,
        });
        return { connectionId: next.id, connectionName: next.name };
    });
}

function drop(dir, id) {
    if (!fs.existsSync(at(dir, ...DB))) return;
    withDb(dir, (db) =>
        db.prepare("delete from connections where id = ?").run(id)
    );
}

module.exports = { hasAccount, print, copy, drop, takeKeys };

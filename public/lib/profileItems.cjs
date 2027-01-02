"use strict";

/**
 * profileItems.cjs — the things one profile can let others use, each read
 * and written in a profile's own folder (dash-core
 * docs/requirements/prd/dash-profiles.md, US-6).
 *
 *   connections  Dashboard/<app>/providers.json, by name, and
 *                Dashboard/<app>/ai-providers.json, by id ("aip_…")
 *   skills       skills/<name>/
 *   widgets      widgets/@scope/name/ and its line in widgets/registry.json
 *   themes       Dashboard/<app>/themes.json, by key
 *
 * A store here works on closed files: nothing of Dash may be using them,
 * but for reading. Everything is written aside, then renamed.
 *   keys(dir)           what's there
 *   whyNot(dir, key)    why it can't be shared, for the user; null: it can
 *   print(dir, key)     changes when the thing does; null when it's gone
 *   copy(from, to, key, { back })  back: a change made by a borrower
 *   drop(dir, key)
 */

const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");
const { readJson, names, copy } = require("./profileMoveFiles.cjs");
const accounts = require("./profileAccounts.cjs");

const KINDS = ["connections", "skills", "widgets", "themes"];
const WORK = ".sharing";
const TEST_PREFIX = "__test__";

const own = (o, k) => (o && Object.hasOwn(o, k) && o[k] != null ? o[k] : null);

/** The same text for the same value, whatever order its keys are in. */
function stable(v) {
    if (Array.isArray(v)) return `[${v.map(stable).join()}]`;
    if (!v || typeof v !== "object") return JSON.stringify(v) || "null";
    const keys = Object.keys(v)
        .filter((k) => v[k] !== undefined)
        .sort();
    return `{${keys
        .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
        .join()}}`;
}
const printOf = (v) => createHash("sha256").update(stable(v)).digest("hex");

/** Whole, then renamed: a crash leaves the old file or the new one. */
function saveJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
    fs.renameSync(temp, file);
}

/** A JSON object; missing → {}, damaged or something else → throws. */
function readMap(file) {
    const v = readJson(file, {});
    if (!v || typeof v !== "object" || Array.isArray(v)) {
        throw new Error(`${path.basename(file)} can't be read.`);
    }
    return v;
}

// ---- folders ---------------------------------------------------------------

/** A folder's files by name, size and time; not what npm put there. */
function printFolder(dir) {
    const out = [];
    const look = (at) => {
        for (const d of fs.readdirSync(path.join(dir, at), {
            withFileTypes: true,
        })) {
            const name = path.join(at, d.name);
            if (d.name === ".DS_Store") continue;
            if (d.isDirectory()) {
                if (d.name !== "node_modules") look(name);
                continue;
            }
            const s = fs.lstatSync(path.join(dir, name));
            out.push(`${name} ${s.size} ${Math.round(s.mtimeMs)}`);
        }
    };
    look("");
    return printOf(out.sort());
}

/**
 * Put a copy of `from` at `to`. The old one is moved aside first, and where
 * it was is written down, so a start after a crash can put it back.
 */
function replaceFolder(root, from, to) {
    const work = path.join(root, WORK);
    fs.rmSync(path.join(work, "new"), { recursive: true, force: true });
    copy(from, path.join(work, "new"));
    if (!isFolder(path.join(work, "new"))) {
        throw new Error(`${path.basename(from)} isn't there to copy.`);
    }
    saveJson(path.join(work, "where.json"), { to: path.relative(root, to) });
    if (fs.existsSync(to)) fs.renameSync(to, path.join(work, "old"));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(path.join(work, "new"), to);
    fs.rmSync(work, { recursive: true, force: true });
}

/** Finish, or undo, a replaceFolder() that was cut off. */
function recover(root) {
    const work = path.join(root, WORK);
    if (!fs.existsSync(work)) return;
    const old = path.join(work, "old");
    if (fs.existsSync(old)) {
        const to = path.join(root, readMap(path.join(work, "where.json")).to);
        if (!fs.existsSync(to)) fs.renameSync(old, to);
    }
    fs.rmSync(work, { recursive: true, force: true });
}

const isFolder = (at) => {
    try {
        return fs.statSync(at).isDirectory();
    } catch (_e) {
        return false;
    }
};

// ---- the stores ------------------------------------------------------------

/** What a connection runs or reaches: dash-core's reachFingerprint(). */
function reachOf({ providerClass, mcpConfig, wsConfig }) {
    const c = (providerClass === "websocket" ? wsConfig : mcpConfig) || {};
    if (providerClass === "websocket") return c.url ? `ws ${c.url}` : null;
    if (typeof c.command === "string" && c.command) {
        return `run ${[c.command, ...(Array.isArray(c.args) ? c.args : [])]
            .map(String)
            .join(" ")
            .split(/\s+/)
            .filter(Boolean)
            .join(" ")}`;
    }
    return typeof c.url === "string" && c.url ? `url ${c.url}` : null;
}

/** @param {string} appId  the folder under Dashboard/ */
function createItems(appId) {
    const inApp = (dir, file) => path.join(dir, "Dashboard", appId, file);

    const connections = {
        file: (dir) => inApp(dir, "providers.json"),
        read: (dir) => readMap(inApp(dir, "providers.json")),
        keys(dir) {
            return Object.entries(connections.read(dir))
                .filter(([k, p]) => !k.startsWith(TEST_PREFIX) && p && p.type)
                .map(([k]) => k);
        },
        has: (dir, key) => !!own(connections.read(dir), key),
        made: (dir, key) => (own(connections.read(dir), key) || {}).dateCreated,
        whyNot(dir, key) {
            const p = own(connections.read(dir), key);
            if (!p || !p.type) return "It isn't here any more.";
            const held = readJson(inApp(dir, "provider-holds.json"), []);
            // As dash-core reads it: anything but a list holds nothing.
            const isHeld = Array.isArray(held) && held.includes(reachOf(p));
            return p.needsRunApproval || isHeld
                ? "It needs your OK to run first."
                : null;
        },
        print(dir, key) {
            const p = own(connections.read(dir), key);
            if (!p) return null;
            // Which one is the usual of its type is each profile's own.
            const { isDefaultForType: _d, dateUpdated: _u, ...rest } = p;
            if (!accounts.hasAccount(p)) return printOf(rest);
            const { connectionId, connectionName: _n, ...mcp } = p.mcpConfig;
            const row = accounts.print(dir, connectionId);
            return printOf({ ...rest, mcpConfig: mcp, row });
        },
        copy(from, to, key, { back = false } = {}) {
            const next = { ...own(connections.read(from), key) };
            const all = connections.read(to);
            const was = own(all, key);
            const usual = was
                ? was.isDefaultForType
                : !back &&
                  next.isDefaultForType &&
                  !Object.values(all).some(
                      (p) => p && p.type === next.type && p.isDefaultForType
                  );
            if (usual) next.isDefaultForType = true;
            else delete next.isDefaultForType;
            if (accounts.hasAccount(next)) {
                next.mcpConfig = {
                    ...next.mcpConfig,
                    ...accounts.copy(
                        from,
                        to,
                        next.mcpConfig,
                        was && accounts.hasAccount(was) ? was.mcpConfig : null
                    ),
                };
            }
            saveJson(connections.file(to), { ...all, [key]: next });
            // The tools it had when it was last asked: only a saving of time.
            const tools = own(
                readMap(inApp(from, "connection-tools.json")),
                key
            );
            if (!tools) return;
            const file = inApp(to, "connection-tools.json");
            saveJson(file, { ...readMap(file), [key]: tools });
        },
        drop(dir, key) {
            const { [key]: gone, ...rest } = connections.read(dir);
            if (!gone) return;
            saveJson(connections.file(dir), rest);
            if (!accounts.hasAccount(gone)) return;
            const { connectionId } = gone.mcpConfig;
            const used = Object.values(rest).some(
                (p) =>
                    accounts.hasAccount(p) &&
                    p.mcpConfig.connectionId === connectionId
            );
            if (!used) accounts.drop(dir, connectionId);
        },
    };

    const aiProviders = {
        file: (dir) => inApp(dir, "ai-providers.json"),
        read(dir) {
            const data = readJson(aiProviders.file(dir), { providers: [] });
            if (!data || !Array.isArray(data.providers)) {
                throw new Error("ai-providers.json can't be read.");
            }
            return data.providers;
        },
        find: (dir, key) =>
            aiProviders.read(dir).find((p) => p && p.id === key) || null,
        save(dir, providers) {
            saveJson(aiProviders.file(dir), { version: 1, providers });
        },
        keys: (dir) => aiProviders.read(dir).map((p) => p.id),
        /** Names are one of a kind there, so the same name counts too. */
        has(dir, key, from) {
            const all = aiProviders.read(dir);
            const theirs = from && aiProviders.find(from, key);
            const name = theirs && String(theirs.name).toLowerCase();
            return all.some(
                (p) =>
                    p.id === key ||
                    (name && String(p.name).toLowerCase() === name)
            );
        },
        whyNot: (dir, key) =>
            aiProviders.find(dir, key) ? null : "It isn't here any more.",
        print(dir, key) {
            const p = aiProviders.find(dir, key);
            if (!p) return null;
            const { dateUpdated: _u, ...rest } = p;
            return printOf(rest);
        },
        copy(from, to, key) {
            const next = aiProviders.find(from, key);
            const all = aiProviders.read(to);
            const i = all.findIndex((p) => p.id === key);
            aiProviders.save(
                to,
                i < 0 ? [...all, next] : all.map((p, n) => (n === i ? next : p))
            );
        },
        drop(dir, key) {
            const all = aiProviders.read(dir);
            const rest = all.filter((p) => p.id !== key);
            if (rest.length !== all.length) aiProviders.save(dir, rest);
        },
    };

    const skillAt = (dir, key) => {
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key)) {
            throw new Error("That isn't a skill's name.");
        }
        return path.join(dir, "skills", key);
    };
    const skills = {
        keys: (dir) =>
            names(path.join(dir, "skills")).filter(
                (n) =>
                    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(n) &&
                    fs.existsSync(path.join(dir, "skills", n, "SKILL.md"))
            ),
        has: (dir, key) => fs.existsSync(skillAt(dir, key)),
        whyNot: (dir, key) =>
            skills.keys(dir).includes(key) ? null : "It isn't here any more.",
        print: (dir, key) =>
            isFolder(skillAt(dir, key)) ? printFolder(skillAt(dir, key)) : null,
        copy: (from, to, key) =>
            replaceFolder(to, skillAt(from, key), skillAt(to, key)),
        drop: (dir, key) =>
            fs.rmSync(skillAt(dir, key), { recursive: true, force: true }),
    };

    const widgetsIn = (dir) => path.join(dir, "widgets");
    const registryOf = (dir) => path.join(widgetsIn(dir), "registry.json");
    const widgetAt = (dir, key) => {
        if (!/^(@[\w.-]*\w[\w.-]*\/)?[\w-][\w.-]*$/.test(key)) {
            throw new Error("That isn't a widget package's name.");
        }
        return path.join(widgetsIn(dir), ...key.split("/"));
    };
    const inside = (dir, at) => {
        const rel = path.relative(widgetsIn(dir), String(at || ""));
        return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
    };
    const widgets = {
        read(dir) {
            const data = readMap(registryOf(dir));
            return { ...data, widgets: new Map(data.widgets || []) };
        },
        save(dir, data) {
            saveJson(registryOf(dir), {
                ...data,
                lastUpdated: new Date().toISOString(),
                widgets: [...data.widgets],
            });
        },
        keys: (dir) => [...widgets.read(dir).widgets.keys()],
        // A folder that isn't in the list is taken up by the registry.
        has: (dir, key) =>
            widgets.read(dir).widgets.has(key) ||
            fs.existsSync(widgetAt(dir, key)),
        whyNot(dir, key) {
            const entry = widgets.read(dir).widgets.get(key);
            if (!entry || !isFolder(entry.path)) {
                return "Its files are missing.";
            }
            const pkg = readJson(path.join(entry.path, "package.json"), {});
            return /^@ai-built\/draft-/.test(key) ||
                (pkg.dash && pkg.dash.draft)
                ? "It's still a draft."
                : null;
        },
        print(dir, key) {
            const entry = widgets.read(dir).widgets.get(key);
            if (!entry || !isFolder(entry.path)) return null;
            const { path: at, ...rest } = entry;
            return printOf([rest, inside(dir, at) ? printFolder(at) : at]);
        },
        copy(from, to, key) {
            const entry = { ...widgets.read(from).widgets.get(key) };
            const data = widgets.read(to);
            // One that's loaded from a folder of the user's stays there.
            if (inside(from, entry.path)) {
                const was = data.widgets.get(key);
                const at =
                    was && inside(to, was.path) ? was.path : widgetAt(to, key);
                replaceFolder(to, entry.path, at);
                entry.path = at;
            }
            data.widgets.set(key, entry);
            widgets.save(to, data);
        },
        drop(dir, key) {
            const data = widgets.read(dir);
            if (data.widgets.delete(key)) widgets.save(dir, data);
            fs.rmSync(widgetAt(dir, key), { recursive: true, force: true });
        },
    };

    const themeFile = (dir) => inApp(dir, "themes.json");
    const themes = {
        keys: (dir) => Object.keys(readMap(themeFile(dir))),
        has: (dir, key) => !!own(readMap(themeFile(dir)), key),
        whyNot: (dir, key) =>
            themes.has(dir, key) ? null : "It isn't here any more.",
        print(dir, key) {
            const t = own(readMap(themeFile(dir)), key);
            return t ? printOf(t) : null;
        },
        copy(from, to, key) {
            saveJson(themeFile(to), {
                ...readMap(themeFile(to)),
                [key]: own(readMap(themeFile(from)), key),
            });
        },
        drop(dir, key) {
            const { [key]: gone, ...rest } = readMap(themeFile(dir));
            if (gone !== undefined) saveJson(themeFile(dir), rest);
        },
    };

    const stores = { connections, skills, widgets, themes };
    /** The store a key is in: an AI provider's id says it's one. */
    const storeOf = (kind, key) =>
        kind === "connections" && /^aip_/.test(key)
            ? aiProviders
            : stores[kind];
    const keys = (dir, kind) =>
        kind === "connections"
            ? [...connections.keys(dir), ...aiProviders.keys(dir)]
            : stores[kind].keys(dir);
    return {
        inApp,
        storeOf,
        connections: connections.read,
        aiProviders: aiProviders.read,
        widgets: (dir) => widgets.read(dir).widgets,
        keys,
        lendable: (dir, kind) =>
            keys(dir, kind).filter((k) => !storeOf(kind, k).whyNot(dir, k)),
    };
}

/** { connections: f("connections"), … } */
const byKind = (f) => Object.fromEntries(KINDS.map((k) => [k, f(k)]));

module.exports = {
    KINDS,
    byKind,
    createItems,
    recover,
    saveJson,
    readMap,
    own,
};

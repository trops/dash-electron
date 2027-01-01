"use strict";

/**
 * profileFolders.cjs — one data folder per profile (dash-core
 * docs/requirements/prd/dash-profiles.md, US-6, step 1).
 *
 * Default keeps the folder Dash has always used (the "root"). Every other
 * profile has its own, in <root>/Profiles/<id>/. Dash opens one of them per
 * start: openAtStart() points userData at it before anything reads or writes
 * there, so settings, bots, keys, history and browser storage are all
 * separate without any of that code knowing about profiles.
 *
 * Which one is open is in <root>/profile-folders.json. If that can't be
 * read, or the folder is gone, Dash opens Default and leaves the file alone.
 *
 * OFF unless DASH_PROFILE_FOLDERS=1. Off, nothing here is read or written.
 *
 * No require("electron"), so it runs under plain Node in tests.
 */

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const DEFAULT_ID = "default";
const INDEX_FILE = "profile-folders.json";
const FOLDERS_DIR = "Profiles";
const CLAUDE_DIR = "claude-code";
// An id becomes a folder name: no dots or slashes, so never outside Profiles/.
const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
// Any of these signs Claude in whatever folder it uses, so a profile with
// its own sign-in would silently run on the computer's.
const CLAUDE_SIGN_IN_VARS = [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
];

// Set by openAtStart; null while it's off.
let opened = null;
// The environment's own values of what openAtStart changed.
let before = {};

function isOn(env = process.env) {
    return env.DASH_PROFILE_FOLDERS === "1";
}

function folderOf(root, id) {
    if (id === DEFAULT_ID) return root;
    if (typeof id !== "string" || !SAFE_ID.test(id)) {
        throw new Error("That isn't a profile id.");
    }
    return path.join(root, FOLDERS_DIR, id);
}

function isFolder(dir) {
    try {
        return fs.statSync(dir).isDirectory();
    } catch (_e) {
        return false;
    }
}

/** The saved list. Missing → empty; unreadable → throws. */
function readIndex(root) {
    let text;
    try {
        text = fs.readFileSync(path.join(root, INDEX_FILE), "utf8");
    } catch (e) {
        if (e.code === "ENOENT") return { active: DEFAULT_ID, profiles: [] };
        throw e;
    }
    const data = JSON.parse(text);
    if (!data || !Array.isArray(data.profiles)) {
        throw new Error(`${INDEX_FILE} isn't a list of profiles.`);
    }
    return { active: data.active || DEFAULT_ID, profiles: data.profiles };
}

/** Written whole, then renamed: a crash leaves the old file or the new one. */
function writeIndex(root, { active, profiles }) {
    const file = path.join(root, INDEX_FILE);
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(
        temp,
        JSON.stringify({ version: 1, active, profiles }, null, 2)
    );
    fs.renameSync(temp, file);
}

/**
 * Point Dash at the open profile's folder. Call once, before anything uses
 * userData and before the app is ready.
 *
 * @param {{getPath: Function, setPath: Function}} app
 * @param {Object} [env]  changed in place for a profile's own Claude sign-in
 * @returns {{root, id, dir, problem}|null} null when it's off
 */
function openAtStart(app, env = process.env) {
    opened = null;
    before = {};
    if (!isOn(env)) return null;
    const root = app.getPath("userData");
    let id = DEFAULT_ID;
    let problem = null;
    try {
        const index = readIndex(root);
        const known =
            index.active === DEFAULT_ID ||
            index.profiles.some((p) => p && p.id === index.active);
        if (known && isFolder(folderOf(root, index.active))) {
            id = index.active;
        } else if (index.active !== DEFAULT_ID) {
            problem = "The last profile's folder is missing. Opened Default.";
        }
    } catch (e) {
        problem = `The list of profiles can't be read (${e.message}). Opened Default.`;
    }
    const dir = folderOf(root, id);
    if (id !== DEFAULT_ID) {
        app.setPath("userData", dir);
        // Claude Code keeps its sign-in per config folder. Sharing the
        // computer's is a choice that comes with step 3; until then, no.
        for (const name of ["CLAUDE_CONFIG_DIR", ...CLAUDE_SIGN_IN_VARS]) {
            before[name] = env[name];
        }
        env.CLAUDE_CONFIG_DIR = path.join(dir, CLAUDE_DIR);
        for (const name of CLAUDE_SIGN_IN_VARS) delete env[name];
    }
    opened = { root, id, dir, problem };
    return { ...opened };
}

/**
 * Put back what openAtStart changed in the environment. A restarted Dash
 * inherits it: without this, Default would come back on the last profile's
 * Claude sign-in.
 */
function restoreEnv(env = process.env) {
    for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete env[name];
        else env[name] = value;
    }
    before = {};
}

function requireOn() {
    if (!opened) throw new Error("Separate profiles are turned off.");
    return opened;
}

/** The profile Dash has open, or null when it's off. */
function current() {
    return opened ? { ...opened } : null;
}

/** Every profile, Default first: [{ id, name, active }]. */
function list() {
    const { root, id } = requireOn();
    return [
        { id: DEFAULT_ID, name: "Default" },
        ...readIndex(root).profiles.map((p) => ({ id: p.id, name: p.name })),
    ].map((p) => ({ ...p, active: p.id === id }));
}

/** A new, empty profile. Doesn't open it. */
function create(name) {
    const { root } = requireOn();
    const clean = String(name || "").trim();
    if (!clean) throw new Error("Give the profile a name.");
    const index = readIndex(root);
    const taken = [{ name: "Default" }, ...index.profiles].some(
        (p) => String(p.name).toLowerCase() === clean.toLowerCase()
    );
    if (taken) throw new Error(`There's already a profile named ${clean}.`);
    const profile = {
        id: randomUUID(),
        name: clean,
        createdAt: new Date().toISOString(),
    };
    fs.mkdirSync(folderOf(root, profile.id), { recursive: true, mode: 0o700 });
    writeIndex(root, { ...index, profiles: [...index.profiles, profile] });
    return { id: profile.id, name: profile.name, active: false };
}

/** Throws unless `id` is a profile Dash can open. */
function assertCanOpen(id) {
    const { root } = requireOn();
    const known =
        id === DEFAULT_ID || readIndex(root).profiles.some((p) => p.id === id);
    if (!known || !isFolder(folderOf(root, id))) {
        throw new Error("That profile isn't on this computer.");
    }
}

/** Which profile the next start opens. */
function openNext(id) {
    assertCanOpen(id);
    const { root } = requireOn();
    writeIndex(root, { ...readIndex(root), active: id });
}

module.exports = {
    DEFAULT_ID,
    INDEX_FILE,
    FOLDERS_DIR,
    isOn,
    openAtStart,
    restoreEnv,
    current,
    list,
    create,
    assertCanOpen,
    openNext,
};

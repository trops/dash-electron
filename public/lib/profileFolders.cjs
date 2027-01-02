"use strict";

/**
 * profileFolders.cjs — one data folder per profile (dash-core
 * docs/requirements/prd/dash-profiles.md, US-6).
 *
 * Default keeps the folder Dash has always used (the "root"). Every other
 * profile has its own, in <root>/Profiles/<id>/. Dash opens one of them per
 * start: openAtStart() points userData at it before anything reads or writes
 * there, so settings, bots, keys, history and browser storage are all
 * separate without any of that code knowing about profiles. What the other
 * profiles share is put into that folder first (profileSharing.cjs).
 *
 * The list of them is <root>/profile-folders.json:
 *   { active, profiles: [{ id, name, createdAt, fresh? }], ticks,
 *     deleting?, defaultName? }
 * If that can't be read, or the folder is gone, Dash opens Default and
 * leaves the file alone.
 *
 * OFF unless DASH_PROFILE_FOLDERS=1. Off, nothing here is read or written.
 *
 * No require("electron"), so it runs under plain Node in tests.
 */

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const sharing = require("./profileSharing.cjs");
const { createItems, KINDS } = require("./profileItems.cjs");
const { usedBy } = require("./profileUses.cjs");
const {
    copyOwned,
    copyDashboards,
    copyAccount,
    copyWelcomed,
} = require("./profileNew.cjs");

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
    return env.DASH_PROFILE_FOLDERS === "1" && !env.DASH_PROFILES_AS_BEFORE;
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
        if (e.code === "ENOENT") {
            return { active: DEFAULT_ID, profiles: [], ticks: {} };
        }
        throw e;
    }
    const data = JSON.parse(text);
    if (!data || !Array.isArray(data.profiles)) {
        throw new Error(`${INDEX_FILE} isn't a list of profiles.`);
    }
    return {
        active: data.active || DEFAULT_ID,
        profiles: data.profiles.filter((p) => p && p.id),
        ticks: data.ticks || {},
        deleting: data.deleting || null,
        defaultName: data.defaultName || null,
    };
}

/** Every profile's id and name, Default first. */
const everyProfile = (index) => [
    { id: DEFAULT_ID, name: index.defaultName || "Default" },
    ...index.profiles,
];

/** Written whole, then renamed: a crash leaves the old file or the new one. */
function writeIndex(root, { active, profiles, ticks, deleting, defaultName }) {
    const file = path.join(root, INDEX_FILE);
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(
        temp,
        JSON.stringify(
            {
                version: 1,
                active,
                profiles,
                ticks,
                ...(deleting ? { deleting } : {}),
                ...(defaultName ? { defaultName } : {}),
            },
            null,
            2
        )
    );
    fs.renameSync(temp, file);
}

const isKnown = (index, id) =>
    id === DEFAULT_ID ||
    (id !== index.deleting && index.profiles.some((p) => p.id === id));

/** What the sharing works on: the list, and where each profile is. */
function sharingContext(root, index, appId) {
    return {
        index,
        items: createItems(appId),
        dirOf(id, { deleting = false } = {}) {
            if (!isKnown(index, id) && !(deleting && id === index.deleting)) {
                return null;
            }
            const dir = folderOf(root, id);
            return isFolder(dir) ? dir : null;
        },
    };
}

/**
 * Point Dash at the open profile's folder, with what the others share in
 * it. Call once, before anything uses userData and before the app is ready.
 *
 * @param {{getPath: Function, setPath: Function}} app
 * @param {Object} [env]  changed in place for a fresh profile's Claude sign-in
 * @param {{ appId?: string }} [opts]  the folder under Dashboard/
 * @returns {{root, id, dir, shared, problem}|null} null when it's off
 *   shared: for dash-core's utils/dataFolders.js, what is the computer's
 */
function openAtStart(
    app,
    env = process.env,
    { appId = "@trops/dash-electron" } = {}
) {
    opened = null;
    before = {};
    if (!isOn(env)) return null;
    const root = app.getPath("userData");
    let id = DEFAULT_ID;
    let problem = null;
    let fresh = false;
    try {
        const index = readIndex(root);
        if (
            isKnown(index, index.active) &&
            isFolder(folderOf(root, index.active))
        ) {
            id = index.active;
        } else if (index.active !== DEFAULT_ID && !index.deleting) {
            problem = "The last profile's folder is missing. Opened Default.";
        }
        fresh = index.profiles.some((p) => p.id === id && p.fresh);
        const ctx = sharingContext(root, index, appId);
        const problems = index.profiles.length ? sharing.atStart(ctx, id) : [];
        if (problems.length) {
            problem = [
                ...(problem ? [problem] : []),
                `Some shared things couldn't be updated (${problems.join(
                    "; "
                )}).`,
            ].join(" ");
        }
    } catch (e) {
        problem = `The list of profiles can't be read (${e.message}). Opened Default.`;
    }
    const dir = folderOf(root, id);
    if (id !== DEFAULT_ID) {
        app.setPath("userData", dir);
    }
    // Claude Code keeps its sign-in per config folder: this computer's for
    // every profile but one that started fresh.
    if (fresh) {
        for (const name of ["CLAUDE_CONFIG_DIR", ...CLAUDE_SIGN_IN_VARS]) {
            before[name] = env[name];
        }
        env.CLAUDE_CONFIG_DIR = path.join(dir, CLAUDE_DIR);
        for (const name of CLAUDE_SIGN_IN_VARS) delete env[name];
    }
    opened = { root, id, dir, shared: { computer: root }, problem, appId };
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

/** Every profile, Default first: [{ id, name, fresh, active }]. */
function list() {
    const { root, id } = requireOn();
    const index = readIndex(root);
    return everyProfile(index)
        .filter((p) => isKnown(index, p.id))
        .map((p) => ({
            id: p.id,
            name: p.name,
            fresh: !!p.fresh,
            active: p.id === id,
        }));
}

/**
 * On Windows the key that locks saved keys and sign-ins is in the data
 * folder itself ("Local State"), not in the keychain. Every profile gets
 * Default's, or what it shares couldn't be read from the other.
 */
function copyWindowsKey(root, dir) {
    let key;
    try {
        const file = path.join(root, "Local State");
        key = JSON.parse(fs.readFileSync(file, "utf8")).os_crypt;
    } catch (_e) {
        // none yet: nothing is locked with it
    }
    if (!key) return;
    fs.writeFileSync(
        path.join(dir, "Local State"),
        JSON.stringify({ os_crypt: key })
    );
}

/** The name to save; throws when it's empty or another profile's. */
function cleanName(index, name, me = null) {
    const clean = String(name || "").trim();
    if (!clean) throw new Error("Give the profile a name.");
    const taken = everyProfile(index).some(
        (p) =>
            p.id !== me && String(p.name).toLowerCase() === clean.toLowerCase()
    );
    if (taken) throw new Error(`There's already a profile named ${clean}.`);
    return clean;
}

/**
 * A new profile. Doesn't open it.
 * @param {string} name
 * @param {{ basedOnOpen?: boolean, duplicate?: boolean,
 *   platform?: string }} [opts]
 *   basedOnOpen: with copies of what the open profile owns; else it starts
 *   fresh, and never gets what others share
 *   duplicate: its dashboards and bots too; fresh if the open one is
 *   account: a fresh one signed in to the same Dash account
 *   files: { name: text } put in it
 */
function create(
    name,
    {
        basedOnOpen = false,
        duplicate = false,
        account = false,
        files = {},
        platform = process.platform,
    } = {}
) {
    const { root, id: me, dir: from, appId } = requireOn();
    const index = readIndex(root);
    const fresh = duplicate
        ? index.profiles.some((p) => p.id === me && p.fresh)
        : !basedOnOpen;
    const profile = {
        id: randomUUID(),
        name: cleanName(index, name),
        createdAt: new Date().toISOString(),
        ...(fresh ? { fresh: true } : {}),
    };
    const dir = folderOf(root, profile.id);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
        if (platform === "win32") copyWindowsKey(root, dir);
        copyWelcomed(from, dir);
        const items = createItems(appId);
        if (basedOnOpen || duplicate) copyOwned(items, from, dir);
        if (duplicate) copyDashboards(items, from, dir);
        if (account) copyAccount(from, dir);
        for (const [f, text] of Object.entries(files)) {
            fs.writeFileSync(path.join(dir, f), text, { mode: 0o600 });
        }
        writeIndex(root, {
            ...index,
            profiles: [...index.profiles, profile],
        });
    } catch (e) {
        // Half a profile is none: it's only copies.
        fs.rmSync(dir, { recursive: true, force: true });
        throw e;
    }
    return { id: profile.id, name: profile.name, active: false };
}

/** Rename the open profile. */
function rename(name) {
    const { root, id } = requireOn();
    const index = readIndex(root);
    const clean = cleanName(index, name, id);
    writeIndex(root, {
        ...index,
        defaultName: id === DEFAULT_ID ? clean : index.defaultName,
        profiles: index.profiles.map((p) =>
            p.id === id ? { ...p, name: clean } : p
        ),
    });
}

/** Throws unless `id` is a profile Dash can open. */
function assertCanOpen(id) {
    const { root } = requireOn();
    if (!isKnown(readIndex(root), id) || !isFolder(folderOf(root, id))) {
        throw new Error("That profile isn't on this computer.");
    }
}

/**
 * Which profile the next start opens.
 * @param {{ deleting?: string }} [opts]  the open profile, to be deleted
 *   once another is open
 */
function openNext(id, { deleting } = {}) {
    assertCanOpen(id);
    const { root } = requireOn();
    const index = readIndex(root);
    writeIndex(root, {
        ...index,
        active: id,
        deleting: deleting || index.deleting,
    });
}

/**
 * Move the deleted profile's folder to the Trash, now that another one is
 * open, then forget it. If that fails it stays hidden, and is tried again.
 * @param {(dir: string) => Promise<void>} trash  shell.trashItem
 * @returns {Promise<string|null>} the id of the one that's gone
 */
async function finishDeleting(trash) {
    if (!opened) return null;
    const { root } = opened;
    const { deleting } = readIndex(root);
    if (!deleting || deleting === opened.id || deleting === DEFAULT_ID) {
        return null;
    }
    const dir = folderOf(root, deleting);
    if (isFolder(dir)) await trash(dir);
    const index = readIndex(root);
    const { [deleting]: _gone, ...ticks } = index.ticks;
    writeIndex(root, {
        ...index,
        profiles: index.profiles.filter((p) => p.id !== deleting),
        ticks,
        deleting: null,
    });
    return deleting;
}

/** The open profile's side of the sharing (dash-core's host mine()). */
function mine() {
    const { root, id, dir, appId } = requireOn();
    const index = readIndex(root);
    const ctx = sharingContext(root, index, appId);
    const own = sharing.ownKeys(ctx.items, dir);
    const ticks = sharing.ticksOf(index, id);
    const borrowed = sharing.borrowedIn(dir);
    const each = (f) => Object.fromEntries(KINDS.map((k) => [k, f(k)]));
    return {
        ticked: each((k) =>
            ticks[k].filter(
                (key) =>
                    own[k].includes(key) &&
                    !ctx.items.storeOf(k, key).whyNot(dir, key)
            )
        ),
        borrowed: each((k) =>
            Object.entries(borrowed[k]).map(([key, ownerId]) => ({
                key,
                ownerId,
            }))
        ),
        usedBy: usedBy(ctx, id),
        cantShare: each((k) =>
            Object.fromEntries(
                own[k]
                    .map((key) => [
                        key,
                        ctx.items.storeOf(k, key).whyNot(dir, key),
                    ])
                    .filter(([, why]) => why)
            )
        ),
    };
}

/**
 * Save what the open profile lets the others use. Each of them has it, or
 * loses it, the next time it opens. Throws for one that can't be shared.
 */
function saveTicks(ticked) {
    const { root, id, dir, appId } = requireOn();
    const index = readIndex(root);
    const items = createItems(appId);
    const own = sharing.ownKeys(items, dir);
    const wanted = sharing.ticksOf({ ticks: { [id]: ticked } }, id);
    for (const k of KINDS) {
        for (const key of wanted[k]) {
            const why = own[k].includes(key)
                ? items.storeOf(k, key).whyNot(dir, key)
                : "It isn't this profile's.";
            if (why) throw new Error(`${key} can't be shared. ${why}`);
        }
    }
    const ticks = Object.fromEntries(
        KINDS.map((k) => [k, [...new Set(wanted[k])]])
    );
    writeIndex(root, { ...index, ticks: { ...index.ticks, [id]: ticks } });
}

module.exports = {
    DEFAULT_ID,
    INDEX_FILE,
    FOLDERS_DIR,
    isOn,
    folderOf,
    readIndex,
    writeIndex,
    copyWindowsKey,
    openAtStart,
    restoreEnv,
    current,
    list,
    create,
    rename,
    mine,
    saveTicks,
    finishDeleting,
    assertCanOpen,
    openNext,
};

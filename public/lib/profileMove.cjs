"use strict";

/**
 * profileMove.cjs — gives each of today's profiles its own folder, once
 * (dash-core docs/requirements/prd/dash-profiles.md, US-6 step 4).
 *
 *   1. A full copy of the folder, kept: "Before profiles <date>".
 *   2. Every new folder, and Default's changed files, built in .moving/.
 *   3. Every record counted, before and after. Different → stop, nothing
 *      has changed.
 *   4. The change-over, from a list saved first: cut off half way, the next
 *      start carries on with it.
 *
 * Runs with no part of Dash started: nothing else may have these files open.
 * Off with profileFolders.cjs. No require("electron"), for tests.
 */

const fs = require("fs");
const path = require("path");
const folders = require("./profileFolders.cjs");
const { createItems, KINDS } = require("./profileItems.cjs");
const { copySingles } = require("./profileNew.cjs");
const { planMove } = require("./profileMovePlan.cjs");
const files = require("./profileMoveFiles.cjs");

const { DEFAULT_ID, INDEX_FILE, FOLDERS_DIR } = folders;
const STATE_FILE = "profile-move.json";
const WORK_DIR = ".moving";
const COPY_PREFIX = "Before profiles";
const ASIDE_PREFIX = "Profiles set aside";

// Remade by the browser when missing; some are gigabytes.
const CACHES = [
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnCache",
    "DawnGraphiteCache",
    "DawnWebGPUCache",
    "GrShaderCache",
    "ShaderCache",
];
const isOurs = (name) =>
    [INDEX_FILE, STATE_FILE, WORK_DIR, FOLDERS_DIR].includes(name) ||
    name.startsWith(COPY_PREFIX) ||
    name.startsWith(ASIDE_PREFIX) ||
    name.startsWith("Singleton");

const remove = (at) => fs.rmSync(at, { recursive: true, force: true });

function readState(root) {
    return files.readJson(path.join(root, STATE_FILE), null);
}

/** Whole, then renamed, so it's never half written. */
function writeState(root, state) {
    const file = path.join(root, STATE_FILE);
    files.writeJson(`${file}.tmp`, state);
    fs.renameSync(`${file}.tmp`, file);
}

/**
 * What this start has to do first.
 * @returns {"move"|"finish"|"old"|null}  finish: a change-over was cut off;
 *   old: it was undone, or this version couldn't do it: Dash as it was
 */
function needed(root, version) {
    let state;
    try {
        state = readState(root);
    } catch (_e) {
        return "old";
    }
    if (state && (state.stage === "swap" || state.stage === "restore")) {
        return "finish";
    }
    if (state && state.undone) return "old";
    if (state && state.failedIn)
        return state.failedIn === version ? "old" : "move";
    return fs.existsSync(path.join(root, INDEX_FILE)) ? null : "move";
}

/** Has anyone made a profile here? If not, all of it is Default's already. */
function hasProfiles(root) {
    return files
        .appFolders(root)
        .some((dir) => fs.existsSync(path.join(root, dir, "profiles.json")));
}

/** A name that isn't taken: "<prefix> 2027-01-02", then "… (2)". */
function freeName(root, prefix, now) {
    const base = `${prefix} ${now.toISOString().slice(0, 10)}`;
    let name = base;
    for (let n = 2; fs.existsSync(path.join(root, name)); n++) {
        name = `${base} (${n})`;
    }
    return name;
}

/** Every file under `dir`, as "path size". */
function listing(dir, skip = () => false, at = "") {
    const out = [];
    for (const d of fs.readdirSync(path.join(dir, at), {
        withFileTypes: true,
    })) {
        if (!at && skip(d.name)) continue;
        const name = path.join(at, d.name);
        if (d.isDirectory()) out.push(...listing(dir, skip, name));
        else if (d.isFile()) {
            out.push(`${name} ${fs.statSync(path.join(dir, name)).size}`);
        }
    }
    return out.sort();
}

/**
 * The full copy. Checked file by file; only then does it get its name.
 * Yields how far it is, 0 to 1, after each part.
 */
function* keepCopy(root, now) {
    const skip = (name) => isOurs(name) || CACHES.includes(name);
    const temp = path.join(root, WORK_DIR, "copy");
    fs.mkdirSync(temp, { recursive: true, mode: 0o700 });
    const all = fs.readdirSync(root).filter((name) => !skip(name));
    for (const [i, name] of all.entries()) {
        files.copy(path.join(root, name), path.join(temp, name));
        yield (i + 1) / all.length;
    }
    if (String(listing(root, skip)) !== String(listing(temp))) {
        throw new Error("The copy of your data isn't complete.");
    }
    const name = freeName(root, COPY_PREFIX, now);
    fs.renameSync(temp, path.join(root, name));
    return name;
}

/** Every profile there was, whichever app folder it's listed in. */
function oldProfiles(src) {
    const byId = new Map();
    let active = DEFAULT_ID;
    for (const { profiles: saved } of src.apps) {
        for (const p of (saved && saved.profiles) || []) {
            if (!p || byId.has(p.id)) continue;
            folders.folderOf(src.root, p.id); // throws on an unsafe id
            byId.set(p.id, p);
        }
        if (saved && saved.activeProfileId) active = saved.activeProfileId;
    }
    return {
        profiles: [...byId.values()],
        active: byId.has(active) ? active : DEFAULT_ID,
    };
}

/**
 * What Default lets the others use: everything they used until now, or
 * their bots would stop working. Alone, it shares nothing yet.
 */
function allTicked(root, src, others) {
    if (!others.length) return {};
    const ticks = Object.fromEntries(KINDS.map((k) => [k, []]));
    for (const a of src.apps) {
        const items = createItems(path.relative("Dashboard", a.dir));
        for (const kind of KINDS) {
            ticks[kind] = [
                ...new Set([...ticks[kind], ...items.lendable(root, kind)]),
            ];
        }
    }
    return { [DEFAULT_ID]: ticks };
}

/**
 * Everything the change-over will do, built beside the real folder. Yields
 * how far it is, 0 to 1; returns what to change.
 */
function* build(root, box, platform) {
    const work = (...p) => path.join(root, WORK_DIR, ...p);
    const src = files.readFolder(root, box);
    const { profiles, active } = oldProfiles(src);
    const plan = planMove({
        profiles,
        dashboards: src.apps.flatMap((a) => a.dashboards),
        folders: src.apps.flatMap((a) => a.folders),
        bots: src.bots.bots || {},
        conversations: (src.recent.store || {}).entries || {},
    });
    const own = files.owners(src, plan);
    const gone = files.writeProfile(
        src,
        plan,
        own,
        DEFAULT_ID,
        work(DEFAULT_ID)
    );
    // The old lists: left there, they'd hide what's in none of them.
    gone.push(...src.apps.map((a) => path.join(a.dir, "profiles.json")));

    const others = profiles.filter((p) => p.id !== DEFAULT_ID);
    for (const [i, p] of others.entries()) {
        yield i / (others.length + 1);
        files.writeProfile(src, plan, own, p.id, work("profiles", p.id));
        if (platform === "win32") {
            folders.copyWindowsKey(root, work("profiles", p.id));
        }
        copySingles(root, work("profiles", p.id));
    }
    yield others.length / (others.length + 1);

    // Default as it will be, to count it before anything changes.
    const check = work("check");
    for (const name of fs.readdirSync(root)) {
        if (/^(dash-.*|widgetMcpGrants)\.json$/.test(name)) {
            files.copy(path.join(root, name), path.join(check, name));
        }
    }
    for (const name of ["Dashboard", "bots", "goals", "jobs"]) {
        files.copy(path.join(root, name), path.join(check, name));
    }
    files.copy(work(DEFAULT_ID), check);
    for (const f of gone) remove(path.join(check, f));
    const result = files.compare(files.census(root, box), [
        files.census(check, box),
        ...others.map((p) => files.census(work("profiles", p.id), box)),
    ]);
    remove(check);
    const first = profiles.find((p) => p.id === DEFAULT_ID);
    return {
        gone,
        result,
        index: {
            active,
            profiles: others.map(({ id, name, createdAt }) => ({
                id,
                name,
                createdAt,
            })),
            ticks: allTicked(root, src, others),
            defaultName: first && first.name,
        },
    };
}

/** Each part can be done twice, so a second try just carries on. */
function swap(root, state) {
    const work = (...p) => path.join(root, WORK_DIR, ...p);
    for (const { id } of state.index.profiles) {
        if (!fs.existsSync(work("profiles", id))) continue;
        fs.mkdirSync(path.join(root, FOLDERS_DIR), {
            recursive: true,
            mode: 0o700,
        });
        fs.renameSync(work("profiles", id), folders.folderOf(root, id));
    }
    for (const line of state.changed) {
        if (fs.existsSync(work(DEFAULT_ID, line))) {
            fs.renameSync(work(DEFAULT_ID, line), path.join(root, line));
        }
    }
    for (const f of state.gone) remove(path.join(root, f));
    folders.writeIndex(root, state.index);
    writeState(root, { done: true, copy: state.copy, counts: state.counts });
    remove(work());
}

function restoreCopy(root, state) {
    const copyAt = path.join(root, state.copy);
    const profilesAt = path.join(root, FOLDERS_DIR);
    if (fs.existsSync(profilesAt)) {
        fs.renameSync(profilesAt, path.join(root, state.aside));
    }
    // What Dash made since is set aside too, never deleted.
    const aside = path.join(root, state.aside, DEFAULT_ID);
    fs.mkdirSync(aside, { recursive: true, mode: 0o700 });
    for (const name of state.names) {
        const now = path.join(root, name);
        const then = path.join(copyAt, name);
        const kept = path.join(aside, name);
        if (fs.existsSync(now) && !fs.existsSync(kept)) {
            fs.renameSync(now, kept);
        }
        if (fs.existsSync(then)) {
            // Cut off while copying: start this one again.
            remove(now);
            files.copy(then, now);
        }
    }
    remove(path.join(root, INDEX_FILE));
    remove(path.join(root, WORK_DIR));
    writeState(root, {
        ...(state.failed || { undone: true }),
        copy: state.copy,
        aside: state.aside,
    });
}

/**
 * Finish a change-over, or a way back, that was cut off.
 * @returns {{ ok: boolean, problem?: string }}  as move()
 */
function finish(root, version, now = new Date()) {
    const state = readState(root);
    if (state && state.stage === "restore") restoreCopy(root, state);
    if (!state || state.stage !== "swap") return { ok: true };
    return changeOver(root, state, version, now);
}

/**
 * The change-over. One that fails (a full disk, say) is undone from the full
 * copy, which is kept.
 */
function changeOver(root, state, version, now) {
    try {
        swap(root, state);
        return { ok: true, copy: state.copy, counts: state.counts };
    } catch (e) {
        const next = wayBack(root, state.copy, now);
        next.failed = { failedIn: version, problem: e.message };
        writeState(root, next);
        restoreCopy(root, next);
        return { ok: false, problem: e.message };
    }
}

/**
 * Do the move, a part at a time: yields how far it is, 0 to 1. Only when
 * needed() says "move", or to try again.
 * @returns {{ ok: boolean, problem?: string, counts?: object, copy?: string }}
 *   not ok: everything is as it was, and this version won't try by itself
 */
function* moveInParts({
    root,
    safeStorage,
    version,
    platform = process.platform,
    now = new Date(),
}) {
    const work = path.join(root, WORK_DIR);
    let copy = null;
    try {
        remove(work);
        // yield* with its progress brought into [from, to].
        const within = function* (parts, from, to) {
            for (;;) {
                const { done, value } = parts.next();
                if (done) return value;
                yield from + value * (to - from);
            }
        };
        copy = yield* within(keepCopy(root, now), 0, 0.5);
        const box = files.secretBox(safeStorage);
        const { gone, result, index } = yield* within(
            build(root, box, platform),
            0.5,
            0.9
        );
        if (result.problems.length) {
            throw new Error(
                `The counts don't match (${result.problems.join("; ")}).`
            );
        }
        const changed = listing(path.join(work, DEFAULT_ID)).map((l) =>
            l.replace(/ \d+$/, "")
        );
        writeState(root, {
            stage: "swap",
            copy,
            counts: result.counts,
            changed,
            gone,
            index,
        });
    } catch (e) {
        remove(work);
        // Nothing changed, so there's nothing this copy is needed for.
        if (copy) remove(path.join(root, copy));
        writeState(root, { failedIn: version, problem: e.message });
        return { ok: false, problem: e.message };
    }
    yield 0.95;
    return changeOver(root, readState(root), version, now);
}

/** The whole move at once. */
function move(opts) {
    const parts = moveInParts(opts);
    for (;;) {
        const { done, value } = parts.next();
        if (done) return value;
    }
}

/** What restoreCopy() has to do, to be saved first. */
function wayBack(root, copy, now) {
    const names = [
        ...new Set([
            ...fs.readdirSync(root),
            ...fs.readdirSync(path.join(root, copy)),
        ]),
    ].filter((n) => !isOurs(n) && !CACHES.includes(n));
    return {
        stage: "restore",
        copy,
        aside: freeName(root, ASIDE_PREFIX, now),
        names,
    };
}

/** The full copy's folder, or null when there's none (any more). */
function keptCopy(root) {
    const state = readState(root);
    if (!state || !state.done || !state.copy) return null;
    const dir = path.join(root, state.copy);
    return fs.existsSync(dir) ? dir : null;
}

/**
 * The way back: Dash as it was before the move. What was made since isn't in
 * it; that's set aside, in "Profiles set aside <date>". Only writes down
 * what to do: the next start does it, before Dash has a file open.
 */
function goBackNext(root, now = new Date()) {
    if (!keptCopy(root)) {
        throw new Error("There's no copy from before profiles.");
    }
    writeState(root, wayBack(root, readState(root).copy, now));
}

/** The copy, for its line in Settings: { at, bytes }, or null. */
function copyInfo(root) {
    const dir = keptCopy(root);
    if (!dir) return null;
    const bytes = listing(dir).reduce(
        (sum, l) => sum + Number(l.slice(l.lastIndexOf(" ") + 1)),
        0
    );
    return { at: fs.statSync(dir).birthtime.toISOString(), bytes };
}

module.exports = {
    STATE_FILE,
    WORK_DIR,
    needed,
    hasProfiles,
    move,
    moveInParts,
    finish,
    goBackNext,
    keptCopy,
    copyInfo,
};

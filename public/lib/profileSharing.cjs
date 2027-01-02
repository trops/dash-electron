"use strict";

/**
 * profileSharing.cjs — one profile's things, used by the others (dash-core
 * docs/requirements/prd/dash-profiles.md, US-6 step 3).
 *
 * The owner ticks what the others may use. The ticks are with the list of
 * profiles (profileFolders.cjs):
 *   ticks: { [profileId]: { connections: [key], skills, widgets, themes } }
 *
 * One profile is open at a time. So as Dash starts, before anything opens a
 * file, atStart()
 *   1. gives back to their owners the changes the last profile made to what
 *      it had borrowed (a new key, a sign-in that renewed itself);
 *   2. puts what the others tick into the profile that's opening, and takes
 *      out what's no longer ticked.
 * A profile that started fresh gets nothing. What a profile has itself is
 * never touched: with the same key, its own is the one it uses.
 *
 * What's borrowed is in <profile>/borrowed.json:
 *   { inUse, items: { [kind]: { [key]: { owner, theirs, mine, … } } } }
 *   theirs, mine: how the thing was in each folder when it was lent
 *   made: when a connection was made, to tell it from a new one of its name
 *   pending: being put there; the profile hasn't had it open yet
 * It's written before the thing itself, so a borrowed thing is never taken
 * for the profile's own. Cut off anywhere, the next start does it again.
 */

const fs = require("fs");
const path = require("path");
const {
    KINDS,
    byKind,
    recover,
    saveJson,
    readMap,
    own,
} = require("./profileItems.cjs");

const STATE_FILE = "borrowed.json";

/** One profile's ticks, every kind there, whatever the file holds. */
function ticksOf(index, id) {
    const t = own(index.ticks, id) || {};
    return byKind((k) =>
        Array.isArray(t[k]) ? t[k].filter((x) => typeof x === "string") : []
    );
}

/** Nothing there → empty. Damaged → throws: what's whose isn't known. */
function readState(dir) {
    const data = readMap(path.join(dir, STATE_FILE));
    return {
        inUse: !!data.inUse,
        items: byKind((k) => ({ ...(data.items || {})[k] })),
    };
}

/** What a profile has borrowed: { [kind]: { [key]: ownerId } }. */
function borrowedIn(dir) {
    const { items } = readState(dir);
    return byKind((k) =>
        Object.fromEntries(
            Object.entries(items[k]).map(([key, b]) => [key, b.owner])
        )
    );
}

/** The keys that are a profile's own. */
function ownKeys(items, dir) {
    const { items: borrowed } = readState(dir);
    return byKind((k) =>
        items.keys(dir, k).filter((key) => !own(borrowed[k], key))
    );
}

/**
 * @param {{ index: object, dirOf: (id) => string|null, items: object }} ctx
 *   dirOf: a known profile's folder, null when it's gone or being deleted
 *   items: profileItems.cjs createItems()
 * @param {string} id  the profile that's opening
 * @returns {string[]} what couldn't be done; the rest was
 */
function atStart(ctx, id) {
    const problems = [];
    const say = (what, e) => problems.push(`${what}: ${e.message}`);
    const all = ["default", ...ctx.index.profiles.map((p) => p.id)];
    for (const p of all) {
        const dir = ctx.dirOf(p, { deleting: true });
        if (!dir) continue;
        try {
            recover(dir);
        } catch (e) {
            say(p, e);
        }
    }
    // Every one, not just the last: a start that was cut off may have left
    // one before it.
    for (const p of all) {
        const dir = ctx.dirOf(p, { deleting: true });
        if (!dir || !fs.existsSync(path.join(dir, STATE_FILE))) continue;
        try {
            giveBack(ctx, dir, say);
        } catch (e) {
            say(p, e);
        }
    }
    try {
        borrow(ctx, id, all, say);
    } catch (e) {
        say(id, e);
    }
    return problems;
}

/** 1. What the profile in `dir` changed of other profiles' things. */
function giveBack({ dirOf, items }, dir, say) {
    const state = readState(dir);
    if (!state.inUse) return;
    const save = () => saveJson(path.join(dir, STATE_FILE), state);
    let left = false;
    for (const kind of KINDS) {
        for (const [key, b] of Object.entries(state.items[kind])) {
            if (b.pending) continue;
            try {
                const store = items.storeOf(kind, key);
                const mine = store.print(dir, key);
                // Unchanged, or deleted here: the owner's is as it was.
                if (!mine || mine === b.mine) continue;
                // Deleted, then made again: that's this profile's own.
                if (b.made && store.made(dir, key) !== b.made) {
                    delete state.items[kind][key];
                    save();
                    continue;
                }
                const owner = dirOf(b.owner);
                const theirs = owner && store.print(owner, key);
                if (!theirs) continue;
                // A program that waits for the user's OK stays where it is.
                if (store.whyNot(dir, key)) {
                    left = true;
                    continue;
                }
                if (theirs === b.theirs) {
                    store.copy(dir, owner, key, { back: true });
                }
                // Else the owner's has changed too, or this start was cut
                // off after the copy: the owner's stands.
                b.mine = mine;
                b.theirs = store.print(owner, key);
                save();
            } catch (e) {
                left = true;
                say(key, e);
            }
        }
    }
    if (!left) state.inUse = false;
    save();
}

/** Who lends each thing: { [kind]: Map(key → ownerId) }. */
function lenders({ index, dirOf, items }, id, all, was, say) {
    return byKind((kind) => {
        const out = new Map();
        for (const owner of all) {
            if (owner === id) continue;
            const dir = dirOf(owner);
            if (!dir) continue;
            for (const key of ticksOf(index, owner)[kind]) {
                const before = own(was[kind], key);
                // It keeps the one it has, while that's still ticked.
                if (out.has(key) && !(before && before.owner === owner))
                    continue;
                try {
                    const theirs = own(readState(dir).items[kind], key);
                    if (theirs) continue; // only lends its own
                    if (!items.storeOf(kind, key).whyNot(dir, key)) {
                        out.set(key, owner);
                    }
                } catch (e) {
                    // Not read isn't the same as not shared: keep it.
                    if (before && before.owner === owner) out.set(key, null);
                    say(key, e);
                }
            }
        }
        return out;
    });
}

/** 2. What the others tick, and nothing they don't. */
function borrow(ctx, id, all, say) {
    const { index, dirOf, items } = ctx;
    const dir = dirOf(id);
    const state = readState(dir);
    const fresh = index.profiles.some((p) => p.id === id && p.fresh);
    const lent = fresh
        ? byKind(() => new Map())
        : lenders(ctx, id, all, state.items, say);
    const had = KINDS.some((k) => Object.keys(state.items[k]).length);
    if (!had && !KINDS.some((k) => lent[k].size)) return;
    const save = () => saveJson(path.join(dir, STATE_FILE), state);

    for (const kind of KINDS) {
        const here = state.items[kind];
        for (const key of Object.keys(here)) {
            if (lent[kind].has(key)) continue;
            try {
                items.storeOf(kind, key).drop(dir, key);
                delete here[key];
                save();
            } catch (e) {
                say(key, e);
            }
        }
        for (const [key, owner] of lent[kind]) {
            if (owner === null) continue;
            try {
                const store = items.storeOf(kind, key);
                const from = dirOf(owner);
                const b = own(here, key);
                if (!b && store.has(dir, key, from)) continue;
                const theirs = store.print(from, key);
                const same = b && !b.pending && b.owner === owner;
                if (same && b.theirs === theirs && store.print(dir, key)) {
                    continue;
                }
                here[key] = { ...b, owner, theirs, pending: true };
                save();
                const lentNow = () => ({
                    owner,
                    theirs,
                    mine: store.print(dir, key),
                    made: store.made && store.made(dir, key),
                });
                try {
                    store.copy(from, dir, key);
                    here[key] = lentNow();
                } catch (e) {
                    say(key, e);
                    recover(dir);
                    // Not there: its name is free for one of its own.
                    if (!store.print(dir, key)) delete here[key];
                    else here[key] = b && !b.pending ? b : lentNow();
                }
                save();
            } catch (e) {
                say(key, e);
            }
        }
    }
    state.inUse = true;
    save();
}

module.exports = {
    STATE_FILE,
    ticksOf,
    borrowedIn,
    ownKeys,
    atStart,
};

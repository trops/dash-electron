"use strict";

/**
 * profileHost.cjs — what dash-core's pages can ask of the profiles, set as
 * globalThis.__dashProfileHost before dash-core loads (its side and the
 * contract: electron/profile/profileHostMethods.js there).
 *
 * Everything is done as the open profile. Another profile's id is only ever
 * one to open, or to leave a copy for.
 */

const fs = require("fs");
const path = require("path");
const profileMove = require("./profileMove.cjs");

/**
 * What a new profile is loaded from (dash-core profileHostLoad.js): text
 * that dash-core made, and locked, kept in the profile's folder until done.
 */
const LOAD_FILE = "profile-load.json";

/** Default's folder; the copy from before the move has every profile in it. */
function onlyDefault({ folders }) {
    const { id, root } = folders.current();
    if (id !== folders.DEFAULT_ID) {
        throw new Error("Open Default to use the copy from before the move.");
    }
    return root;
}

/** The copy's folder; throws when there's none. */
function keptCopy(deps) {
    const dir = profileMove.keptCopy(onlyDefault(deps));
    if (!dir) throw new Error("There's no copy from before the move.");
    return dir;
}

const METHODS = {
    list: ({ folders }) => ({
        activeId: folders.current().id,
        profiles: folders.list().map(({ id, name, fresh }) => ({
            id,
            name,
            fresh,
        })),
    }),
    mine: ({ folders }) => folders.mine(),
    saveTicks: ({ folders }, ticked) => folders.saveTicks(ticked || {}),
    create: ({ folders }, { name, basedOnOpen } = {}) => ({
        id: folders.create(name, { basedOnOpen: !!basedOnOpen }).id,
    }),
    rename: ({ folders }, name) => folders.rename(name),
    duplicate: ({ folders }, name) => ({
        id: folders.create(name, { duplicate: true }).id,
    }),
    deletePreview({ folders }) {
        const loses = [];
        for (const [kind, keys] of Object.entries(folders.mine().usedBy)) {
            for (const [key, profileIds] of Object.entries(keys)) {
                loses.push({ kind, key, profileIds });
            }
        }
        return { loses };
    },
    remove: ({ profileSwitch }) => profileSwitch().remove(),
    switchTo: ({ profileSwitch }, id) => profileSwitch().switchTo(id),
    switchState: ({ profileSwitch }) => profileSwitch().state(),
    stopAndSwitch: ({ profileSwitch }) => profileSwitch().stop(),
    cancelSwitch: ({ profileSwitch }) => profileSwitch().cancel(),
    copyDashboard: ({ copies }, what) => copies.copyDashboard(what || {}),
    offers: ({ copies }) => copies.offers(),
    answerOffer: ({ copies }, id, add) => copies.answerOffer(id, add === true),
    beforeMove: (deps) => profileMove.copyInfo(onlyDefault(deps)),
    showBeforeMove: (deps) => deps.shell().showItemInFolder(keptCopy(deps)),
    /** Not for the page: dash-core's main process makes and reads `held`. */
    createForLoad: ({ folders }, { name, held, withAccount }) => ({
        id: folders.create(name, {
            account: withAccount === true,
            files: { [LOAD_FILE]: held },
        }).id,
    }),
    heldLoad({ folders }) {
        const file = path.join(folders.current().dir, LOAD_FILE);
        return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    },
    loadDone: ({ folders }) =>
        fs.rmSync(path.join(folders.current().dir, LOAD_FILE), { force: true }),
    /** Dash restarts: the next start puts the copy back before all else. */
    restoreBeforeMove(deps) {
        keptCopy(deps);
        deps.profileSwitch().restart(() =>
            profileMove.goBackNext(onlyDefault(deps))
        );
    },
    deleteBeforeMove: (deps) => deps.shell().trashItem(keptCopy(deps)),
};

/**
 * @param {{ folders: object, copies: object, shell: () => object,
 *   profileSwitch: () => object }} deps  profileSwitch: asked for when it's
 *   used; it's made later
 */
function createProfileHost(deps) {
    return Object.fromEntries(
        Object.entries(METHODS).map(([name, run]) => [
            name,
            async (...args) => run(deps, ...args),
        ])
    );
}

module.exports = { createProfileHost };

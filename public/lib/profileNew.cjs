"use strict";

/**
 * profileNew.cjs — what a new profile gets from the one it's made from
 * (dash-core dash-profiles PRD, US-6): copies of everything that one owns
 * except dashboards and bots. A duplicate has those too, without their
 * history. From then on the two are separate.
 */

const path = require("path");
const { copy, readJson } = require("./profileMoveFiles.cjs");
const { KINDS, saveJson } = require("./profileItems.cjs");
const { takeKeys } = require("./profileAccounts.cjs");
const { ownKeys } = require("./profileSharing.cjs");

/** Files every profile has for itself: the account, saved checks, Claude. */
const ACCOUNT_FILE = "dash-registry-auth.json";
const SINGLE_FILES = [
    ACCOUNT_FILE,
    "dash-publisher-key.json",
    "check-library.json",
    "dash-claude-cli.json",
];

/** The Dash account's sign-in. */
function copyAccount(from, to) {
    copy(path.join(from, ACCOUNT_FILE), path.join(to, ACCOUNT_FILE));
}

/** Welcome to Dash, seen: it isn't shown again in each new profile. */
function copyWelcomed(from, to) {
    const f = "dash-onboarding.json";
    copy(path.join(from, f), path.join(to, f));
}

function copySingles(from, to) {
    for (const f of SINGLE_FILES) copy(path.join(from, f), path.join(to, f));
}

/**
 * A sign-in whose token is replaced each time it's used can't be in two
 * places: the copy asks to be signed in again.
 */
function askToSignIn(items, dir) {
    const all = items.connections(dir);
    let changed = false;
    for (const p of Object.values(all)) {
        if (!p || !p.oauth) continue;
        delete p.oauth;
        p.needsSetup = true;
        p.signIn = true;
        changed = true;
    }
    if (changed) saveJson(items.inApp(dir, "providers.json"), all);
}

/** Copy what the profile in `from` owns into the new folder `to`. */
function copyOwned(items, from, to) {
    takeKeys(from, to);
    copySingles(from, to);
    // First, so a program that waits for the user's OK never runs without.
    const holds = readJson(items.inApp(from, "provider-holds.json"), null);
    if (holds) saveJson(items.inApp(to, "provider-holds.json"), holds);
    const mine = ownKeys(items, from);
    for (const kind of KINDS) {
        for (const key of mine[kind]) {
            const store = items.storeOf(kind, key);
            // Missing files, or a draft. A held connection does go: held.
            if (kind !== "connections" && store.whyNot(from, key)) continue;
            store.copy(from, to, key);
        }
    }
    askToSignIn(items, to);
}

/**
 * Its dashboards, their folders and its bots: set up the same, with no
 * conversation, history or memory. The bots are paused, and a dashboard's
 * widgets do nothing on a schedule, so no work is done twice.
 */
function copyDashboards(items, from, to) {
    for (const f of ["workspaces.json", "menuItems.json"]) {
        copy(items.inApp(from, f), items.inApp(to, f));
    }
    const settings = readJson(
        path.join(from, "Dashboard", "settings.json"),
        null
    );
    if (settings) {
        const { userDataDirectory, dataDirectory, ...rest } = settings;
        // Its own server, off: a copied key would let the same apps in.
        if (rest.mcpDashServer) {
            const { token, ...server } = rest.mcpDashServer;
            rest.mcpDashServer = { ...server, enabled: false };
        }
        saveJson(path.join(to, "Dashboard", "settings.json"), rest);
    }
    const file = readJson(path.join(from, "dash-bots.json"), {});
    const was = file.store || {};
    const bots = {};
    for (const [id, bot] of Object.entries(was.bots || {})) {
        // Dash makes its own team in every folder.
        if (!bot || bot.system === "dash-team") continue;
        const { session, chatSession, teamSessions, ...rest } = bot;
        bots[id] = rest;
    }
    const teams = {};
    for (const [id, { lastTest, ...team }] of Object.entries(was.teams || {})) {
        teams[id] = team;
    }
    saveJson(path.join(to, "dash-bots.json"), {
        store: {
            bots,
            teams,
            settings: was.settings,
            runs: {},
            pause: { global: false, bots: Object.keys(bots) },
        },
    });
    copy(
        path.join(from, "dash-install.json"),
        path.join(to, "dash-install.json")
    );
}

module.exports = {
    copyOwned,
    copyDashboards,
    copySingles,
    copyAccount,
    copyWelcomed,
};

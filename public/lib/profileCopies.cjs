"use strict";

/**
 * profileCopies.cjs — "Copy to other profiles…" on a dashboard (dash-core
 * dash-profiles PRD, US-6). The copy waits in <root>/profile-copies/ until
 * the other profile opens and adds it there. It has the dashboard and its
 * bots: no keys, conversations, history or memory. From then on the two are
 * separate, so what's added gets ids of its own.
 *
 * What may leave a profile is decided by dash-core, with the same code as a
 * saved profile file (`parts`): without it nothing is copied.
 *   parts.blankSecretsInDashboards(workspaces, registry) → { workspaces }
 *   parts.portableSetupBot(bot) → the bot without what's this computer's
 */

const fs = require("fs");
const path = require("path");
const { randomUUID, randomBytes } = require("crypto");
const { readJson, names } = require("./profileMoveFiles.cjs");
const { teamsOf, linkedBots } = require("./profileMovePlan.cjs");
const { createItems, saveJson } = require("./profileItems.cjs");

const FOLDER = "profile-copies";
const SAFE_FILE = /^[0-9a-f-]{36}\.json$/;

function readAll(root) {
    const out = [];
    for (const n of names(path.join(root, FOLDER))) {
        if (!SAFE_FILE.test(n)) continue;
        const file = path.join(root, FOLDER, n);
        try {
            out.push({ ...readJson(file, {}), file });
        } catch (_e) {
            // Damaged: leave it; nothing else depends on it.
        }
    }
    return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** The dashboard's own bots, then the ones those can't work without. */
function botsOf(all, dashboardId) {
    const todo = Object.values(all).filter((b) =>
        teamsOf(b).includes(String(dashboardId))
    );
    const found = new Map();
    while (todo.length) {
        const bot = todo.shift();
        if (!bot || found.has(bot.id) || bot.system === "dash-team") continue;
        found.set(bot.id, bot);
        todo.push(...linkedBots(bot).map((id) => all[id]));
    }
    return [...found.values()];
}

const newBotId = () =>
    `bot_${Date.now().toString(36)}_${randomBytes(6).toString("hex")}`;

/**
 * @param {{ folders: object, core: () => object, appId: string,
 *   getWindow: () => object }} deps  core: dash-core's main-process exports
 */
function createProfileCopies({ folders, core, appId, getWindow }) {
    // "Not now" is asked again the next time the profile opens.
    const later = new Set();

    return {
        /** Hold a copy for each profile in `toIds`. */
        copyDashboard({ dashboardId, toIds }) {
            const { root, id: me, dir } = folders.current();
            const others = folders.list().filter((p) => p.id !== me);
            const to = [...new Set(toIds || [])];
            if (!to.length) throw new Error("Choose a profile to copy to.");
            if (to.some((id) => !others.some((p) => p.id === id))) {
                throw new Error("That profile isn't on this computer.");
            }
            const { profileParts: parts, widgetRegistry } = core();
            if (!parts) throw new Error("Dash can't copy a dashboard yet.");
            const all = readJson(
                path.join(dir, "Dashboard", appId, "workspaces.json"),
                []
            );
            const found = all.find((w) => String(w.id) === String(dashboardId));
            if (!found) throw new Error("That dashboard isn't here any more.");
            const { workspaces } = parts.blankSecretsInDashboards(
                [found],
                widgetRegistry.getWidgetRegistry()
            );
            const store = readJson(path.join(dir, "dash-bots.json"), {}).store;
            const bots = botsOf((store || {}).bots || {}, dashboardId).map(
                (b) => {
                    // Its own conversations stay with it.
                    const { session, chatSession, teamSessions, ...bot } =
                        parts.portableSetupBot(b);
                    return { ...bot, id: b.id };
                }
            );
            for (const toId of to) {
                const id = randomUUID();
                saveJson(path.join(root, FOLDER, `${id}.json`), {
                    id,
                    fromId: me,
                    toId,
                    at: new Date().toISOString(),
                    dashboard: workspaces[0],
                    bots,
                });
            }
        },

        /** What's waiting for the open profile, oldest first. */
        offers() {
            const { root, id: me } = folders.current();
            const all = folders.list();
            return readAll(root)
                .filter((o) => o.toId === me && !later.has(o.id))
                .map((o) => ({
                    id: o.id,
                    fromName:
                        (all.find((p) => p.id === o.fromId) || {}).name ||
                        "a deleted profile",
                    dashboard: o.dashboard.name || "Untitled",
                    bots: o.bots.map((b) => b.name),
                }));
        },

        /**
         * Add a copy to the open profile, or leave it for next time.
         * @returns {{ problems: string[] }}  bots that couldn't be added
         */
        answerOffer(id, add) {
            const { root, id: me } = folders.current();
            const offer = readAll(root).find(
                (o) => o.id === id && o.toId === me
            );
            if (!offer) throw new Error("That copy isn't here any more.");
            if (!add) {
                later.add(id);
                return { problems: [] };
            }
            const problems = addCopy(offer);
            fs.rmSync(offer.file, { force: true });
            return { problems };
        },

        /** A deleted profile's copies go with it. */
        forget(profileId) {
            for (const o of readAll(folders.current().root)) {
                if (o.toId === profileId) fs.rmSync(o.file, { force: true });
            }
        },
    };

    function addCopy(offer) {
        const { botController, workspaceController, providerController } =
            core();
        const win = getWindow();
        // Its own ids, everywhere they're named: the same dashboard may be
        // here already, from an earlier copy or the move.
        const dashboardId = Date.now();
        let text = JSON.stringify(offer.bots);
        let page = JSON.stringify(offer.dashboard);
        for (const { id } of offer.bots) {
            const next = newBotId();
            text = text.split(id).join(next);
            page = page.split(id).join(next);
        }
        const saved = workspaceController.saveWorkspaceForApplication(
            win,
            appId,
            // In no folder: the ones it knows are the other profile's.
            { ...JSON.parse(page), id: dashboardId, menuId: null }
        );
        if (!saved || saved.error) {
            throw new Error("The dashboard couldn't be added.");
        }

        // A bot can't be saved with a connection that isn't here.
        const listed = providerController.listProviders(win, appId) || {};
        const here = new Set((listed.providers || []).map((p) => p.name));
        const lead = botController
            .list()
            .find(
                (b) =>
                    b.role === "lead" && teamsOf(b).includes(`${dashboardId}`)
            );
        const ai = new Set(
            createItems(appId)
                .aiProviders(folders.current().dir)
                .map((p) => p.id)
        );
        const wasId = String(offer.dashboard.id);
        let waiting = JSON.parse(text).map((b) => ({
            ...b,
            // Its AI isn't here: this profile's usual one.
            ...(/^aip_/.test(b.provider || "") && !ai.has(b.provider)
                ? { provider: null, model: null }
                : {}),
            subscriptions: (b.subscriptions || []).map((s) =>
                s && s.source && String(s.source.workspaceId) === wasId
                    ? {
                          ...s,
                          source: {
                              ...s.source,
                              workspaceId: String(dashboardId),
                          },
                      }
                    : s
            ),
            // The dashboard got its lead as it was saved: that one is it.
            ...(b.role === "lead" && lead ? { id: lead.id } : {}),
            workspaceId: teamsOf(b).includes(wasId)
                ? String(dashboardId)
                : null,
            teams: teamsOf(b).includes(wasId) ? [String(dashboardId)] : [],
            mcpServers: (b.mcpServers || []).filter((n) => here.has(n)),
            toolSelections: Object.fromEntries(
                Object.entries(b.toolSelections || {}).filter(([n]) =>
                    here.has(n)
                )
            ),
        }));
        // A bot may need another to be there first: go round until the
        // ones that are left don't change.
        let problems = [];
        for (let left = -1; waiting.length && waiting.length !== left; ) {
            left = waiting.length;
            problems = [];
            waiting = waiting.filter((bot) => {
                try {
                    const { id } = botController.save(bot, { keepId: true });
                    botController.pauseBot(id);
                    return false;
                } catch (e) {
                    const [why] = String(e.message).split("\n");
                    problems.push(`${bot.name}: ${why}`);
                    return true;
                }
            });
        }
        return problems;
    }
}

module.exports = { createProfileCopies, FOLDER };

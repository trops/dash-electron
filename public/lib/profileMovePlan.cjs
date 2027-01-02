"use strict";

/**
 * profileMovePlan.cjs — who gets what when today's profiles get a folder
 * each (dash-core docs/requirements/prd/dash-profiles.md, US-6 step 4).
 *
 * Until now a profile was a list of ids in one folder (dash-core
 * profileStore.js). Everything else — jobs, conversations, memory — says
 * only which dashboard or bot it's about. Pure: it's given what was read,
 * and answers two questions for each thing:
 *   holders(…)  every profile that gets it
 *   home(…)     the one that keeps its history: Default if it held it, else
 *               the first that did
 * In no profile → Default.
 */

const DEFAULT_ID = "default";
const key = (id) => String(id);

/** Every "[bot_…]" in an event name, and every bot a bot's checks name. */
const botsIn = (text) =>
    [...String(text).matchAll(/\[(bot_[\w-]+)\]/g)].map((m) => m[1]);

const teamsOf = (bot) =>
    [...new Set([...(bot.teams || []), bot.workspaceId].filter(Boolean))].map(
        key
    );

/** The bots a bot can't work without: helpers, reviewers, who it waits for. */
function linkedBots(bot) {
    const out = [];
    for (const d of [].concat(bot.doesJob || []))
        if (d && d.bot) out.push(d.bot);
    for (const s of (bot.checks && bot.checks.steps) || []) {
        for (const v of [s.botId, s.backTo]) {
            if (typeof v === "string") out.push(v);
        }
    }
    for (const s of bot.subscriptions || []) out.push(...botsIn(s.eventType));
    return out;
}

const itemsOf = (ws) => [
    ...(ws.layout || []),
    ...(ws.pages || []).flatMap((p) => (p && p.layout) || []),
];

/**
 * @param {{ profiles: object[], dashboards: object[], folders: object[],
 *   bots: object, conversations: object }} data
 */
function planMove({ profiles, dashboards, folders, bots, conversations }) {
    const ids = [
        DEFAULT_ID,
        ...profiles.map((p) => p.id).filter((id) => id !== DEFAULT_ID),
    ];
    const ticked = (kind, id) =>
        profiles
            .filter((p) => ((p.items || {})[kind] || []).map(key).includes(id))
            .map((p) => p.id);
    // Default first, so the first holder is the home.
    const order = (set) => {
        const found = ids.filter((id) => set.has(id));
        return found.length ? found : [DEFAULT_ID];
    };

    const dashHolders = new Map();
    const widgetHolders = new Map();
    const folderSets = new Map();
    for (const ws of dashboards) {
        const held = order(new Set(ticked("dashboards", key(ws.id))));
        dashHolders.set(key(ws.id), held);
        for (const item of itemsOf(ws)) {
            if (item && item.uuid) widgetHolders.set(key(item.uuid), held);
        }
        // No folder saved reads as the first one.
        const folder = key(ws.menuId == null ? 1 : ws.menuId);
        const set = folderSets.get(folder) || new Set();
        held.forEach((p) => set.add(p));
        folderSets.set(folder, set);
    }
    const folderHolders = new Map();
    for (const f of folders) {
        const id = key(f.id);
        const set = new Set(ticked("folders", id));
        for (const p of folderSets.get(id) || []) set.add(p);
        folderHolders.set(id, order(set));
    }

    // Which bots each profile needs: its dashboards' teams, the ones ticked
    // for it, then whoever those can't work without.
    const botSets = new Map(Object.keys(bots).map((id) => [id, new Set()]));
    for (const p of ids) {
        const mine = (d) => (dashHolders.get(d) || []).includes(p);
        const todo = [];
        for (const [id, bot] of Object.entries(bots)) {
            if (bot.system === "dash-team") {
                // Dash makes its own team in every folder.
                if (p === DEFAULT_ID) todo.push(id);
                continue;
            }
            const teams = teamsOf(bot);
            // A lead runs one dashboard: opening it used to tick the lead
            // for whichever profile was open.
            const counts =
                bot.role !== "lead" ||
                !teams.some((d) => dashHolders.has(d)) ||
                teams.some(mine);
            if (
                teams.some(mine) ||
                (ticked("bots", id).includes(p) && counts)
            ) {
                todo.push(id);
            }
        }
        for (const ws of dashboards) {
            if (!mine(key(ws.id))) continue;
            for (const item of itemsOf(ws)) {
                if (!item) continue;
                todo.push(...botsIn(JSON.stringify(item.listeners || {})));
                const old = item.userPrefs && item.userPrefs.botId;
                if (typeof old === "string") todo.push(old);
            }
        }
        while (todo.length) {
            const id = todo.pop();
            const set = botSets.get(id);
            if (!set || set.has(p)) continue;
            if (bots[id].system === "dash-team" && p !== DEFAULT_ID) continue;
            set.add(p);
            todo.push(...linkedBots(bots[id]));
        }
    }
    const botHolders = new Map(
        [...botSets].map(([id, set]) => [id, order(set)])
    );

    const plan = {
        ids,
        dashboard: (id) => dashHolders.get(key(id)) || [DEFAULT_ID],
        knowsDashboard: (id) => id != null && dashHolders.has(key(id)),
        folder: (id) => folderHolders.get(key(id)) || [DEFAULT_ID],
        widget: (uuid) => widgetHolders.get(key(uuid)) || null,
        bot: (id) => botHolders.get(id) || [DEFAULT_ID],
        knowsBot: (id) => botHolders.has(id),
        /** The profile a record belongs to: its dashboard's, else its bot's. */
        home(dashboardId, ...botIds) {
            if (plan.knowsDashboard(dashboardId)) {
                return plan.dashboard(dashboardId)[0];
            }
            const bot = botIds.find((id) => id && plan.knowsBot(id));
            return bot ? plan.bot(bot)[0] : DEFAULT_ID;
        },
        /**
         * A conversation: Default's, unless the lead it's with is in exactly
         * one other profile and not in Default.
         */
        conversation(id) {
            const c = conversations[id] || {};
            const said = c.conversation || {};
            const lead = (said.recipient || {}).botId;
            const form = (said.botForm || {}).workspaceId;
            let held = null;
            if (lead && plan.knowsBot(lead)) held = plan.bot(lead);
            else if (plan.knowsDashboard(form)) held = plan.dashboard(form);
            return held && held.length === 1 ? held[0] : DEFAULT_ID;
        },
    };
    return plan;
}

module.exports = { DEFAULT_ID, planMove, teamsOf, itemsOf, linkedBots };

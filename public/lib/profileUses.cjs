"use strict";

/**
 * profileUses.cjs — which of a profile's things its dashboards and bots
 * really refer to, and so who uses what another profile shares (dash-core
 * dash-profiles PRD, US-6: "Used by N profiles" counts only real use).
 */

const path = require("path");
const { readJson } = require("./profileMoveFiles.cjs");
const { byKind, own } = require("./profileItems.cjs");
const { ticksOf, borrowedIn } = require("./profileSharing.cjs");

/** Every string in a value, however deep. */
function strings(v, out = []) {
    if (typeof v === "string") out.push(v);
    else if (v && typeof v === "object") {
        Object.values(v).forEach((x) => strings(x, out));
    }
    return out;
}

/** Every widget placed in a dashboard, its pages and side included. */
function placed(v, out = []) {
    if (!v || typeof v !== "object") return out;
    if (typeof v.component === "string") out.push(v);
    Object.values(v).forEach((x) => placed(x, out));
    return out;
}

const listOf = (v) => (Array.isArray(v) ? v : []);
const nameOf = (v) => (typeof v === "string" ? v : v && v.name);

/** What a profile refers to: { [kind]: Set(key) }. */
function usesIn(items, dir) {
    const uses = byKind(() => new Set());
    const file = (f, none) => readJson(items.inApp(dir, f), none);
    const dashboards = listOf(file("workspaces.json", []));
    const providers = Object.entries(items.connections(dir));
    const packages = [...items.widgets(dir)];

    /** The connection a widget gets when none is picked for it. */
    const usual = (type) => {
        const all = providers.filter(([, p]) => p && p.type === type);
        const hit = all.find(([, p]) => p.isDefaultForType);
        if (hit) return hit[0];
        return all.length === 1 ? all[0][0] : null;
    };

    for (const ws of dashboards) {
        if (!ws) continue;
        if (ws.themeKey) uses.themes.add(String(ws.themeKey));
        for (const item of placed(ws)) {
            const picked = {
                ...own(ws.selectedProviders, String(item.uuid)),
                ...item.selectedProviders,
            };
            strings(picked).forEach((n) => uses.connections.add(n));
            // "scope.package.Widget", or just the widget's name.
            const parts = item.component.split(".");
            const widget = parts[parts.length - 1];
            const key =
                item.packageId ||
                item._sourcePackage ||
                (parts.length === 3 && `@${parts[0]}/${parts[1]}`) ||
                (packages.find(([, e]) =>
                    listOf(e.componentNames).includes(widget)
                ) || [])[0];
            if (!key) continue;
            uses.widgets.add(key);
            const entry = (packages.find(([k]) => k === key) || [])[1] || {};
            const one = listOf(entry.widgets).find((w) => w.name === widget);
            for (const need of listOf((one || entry).providers)) {
                const name = !own(picked, need.type) && usual(need.type);
                if (name) uses.connections.add(name);
            }
        }
    }

    const settings = readJson(
        path.join(dir, "Dashboard", "settings.json"),
        null
    );
    if (settings && settings.theme) uses.themes.add(String(settings.theme));

    const store = readJson(path.join(dir, "dash-bots.json"), {}).store || {};
    const bots = Object.values(store.bots || {}).filter(Boolean);
    for (const bot of bots) {
        for (const n of [
            ...listOf(bot.mcpServers).map(nameOf),
            ...Object.keys(bot.toolSelections || {}),
            bot.provider,
        ]) {
            if (n) uses.connections.add(n);
        }
        for (const s of [...listOf(bot.skills), ...listOf(bot.alwaysSkills)]) {
            if (nameOf(s)) uses.skills.add(nameOf(s));
        }
    }
    for (const team of Object.values(store.teams || {})) {
        if (!team) continue;
        for (const s of [
            ...listOf(team.skills),
            ...listOf(team.skillsAlways),
        ]) {
            if (nameOf(s)) uses.skills.add(nameOf(s));
        }
    }
    // An AI provider's id is its own wherever it's named: a bot, a job's
    // default, a provider profile.
    for (const s of strings([bots, store.settings])) {
        if (/^aip_/.test(s)) uses.connections.add(s);
    }
    return uses;
}

/**
 * Who uses what `me` ticks: { [kind]: { [key]: [profileId] } }. Only what
 * they'd get from `me`: not their own, nor another profile's.
 */
function usedBy({ index, dirOf, items }, me) {
    const out = byKind(() => ({}));
    const all = ["default", ...index.profiles.map((p) => p.id)];
    for (const user of index.profiles.concat({ id: "default" })) {
        const dir = user.id !== me && !user.fresh && dirOf(user.id);
        if (!dir) continue;
        const uses = usesIn(items, dir);
        const borrowed = borrowedIn(dir);
        for (const kind of Object.keys(out)) {
            for (const key of ticksOf(index, me)[kind]) {
                if (!uses[kind].has(key)) continue;
                const from = own(borrowed[kind], key);
                const store = items.storeOf(kind, key);
                if (!from && store.has(dir, key, dirOf(me))) continue;
                const lender =
                    from && ticksOf(index, from)[kind].includes(key)
                        ? from
                        : all.find(
                              (p) =>
                                  p !== user.id &&
                                  ticksOf(index, p)[kind].includes(key)
                          );
                if (lender !== me) continue;
                out[kind][key] = [...(out[kind][key] || []), user.id];
            }
        }
    }
    return out;
}

module.exports = { usedBy, usesIn };

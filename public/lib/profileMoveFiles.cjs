"use strict";

/**
 * profileMoveFiles.cjs — reads one Dash folder, and writes what one profile
 * gets of it (dash-core dash-profiles PRD, US-6 step 4).
 *
 * Saved keys and answers are locked with a key that belongs to the app, not
 * the folder, so records move as they are. They're opened only to learn
 * whose they are; one that won't open stays with Default.
 */

const fs = require("fs");
const path = require("path");
const { DEFAULT_ID, teamsOf } = require("./profileMovePlan.cjs");

const PREFIX = "enc:v1:";

/** Opens and locks like dash-core's bots/secretBox.js. */
function secretBox(safeStorage) {
    return {
        open(value) {
            if (typeof value !== "string" || !value.startsWith(PREFIX)) {
                return value;
            }
            try {
                return safeStorage.decryptString(
                    Buffer.from(value.slice(PREFIX.length), "base64")
                );
            } catch (_e) {
                return null;
            }
        },
        /** Locked if the value it replaces was. */
        seal(text, like) {
            if (typeof like !== "string" || !like.startsWith(PREFIX)) {
                return text;
            }
            return PREFIX + safeStorage.encryptString(text).toString("base64");
        },
    };
}

/** Missing → `fallback`. Damaged → throws: the move stops, nothing changed. */
function readJson(file, fallback) {
    let text;
    try {
        text = fs.readFileSync(file, "utf8");
    } catch (e) {
        if (e.code === "ENOENT") return fallback;
        throw e;
    }
    try {
        return JSON.parse(text);
    } catch (_e) {
        throw new Error(`${path.basename(file)} can't be read.`);
    }
}

function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 });
}

const names = (dir) => {
    try {
        return fs.readdirSync(dir).filter((n) => n !== ".DS_Store");
    } catch (e) {
        if (e.code === "ENOENT") return [];
        throw e;
    }
};

/** Not a socket or a lock another program holds: those can't be copied. */
function isData(file) {
    const s = fs.lstatSync(file);
    return s.isFile() || s.isDirectory() || s.isSymbolicLink();
}

/** Copies a file or folder if it's there. On a Mac this takes no extra room. */
function copy(from, to) {
    if (!fs.existsSync(from)) return;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, {
        recursive: true,
        preserveTimestamps: true,
        verbatimSymlinks: true,
        mode: fs.constants.COPYFILE_FICLONE,
        filter: isData,
    });
}

/** <folder>/Dashboard/<app>/ : an app id can have a slash in it. */
function appFolders(root) {
    const base = path.join(root, "Dashboard");
    const out = [];
    const look = (dir, depth) => {
        for (const n of names(dir)) {
            const at = path.join(dir, n);
            if (!fs.statSync(at).isDirectory()) continue;
            if (fs.existsSync(path.join(at, "workspaces.json"))) {
                out.push(path.relative(root, at));
            } else if (depth < 2) look(at, depth + 1);
        }
    };
    look(base, 1);
    return out;
}

/** A goal's or a job's record, opened; null when it can't be. */
function openRecord(file, box) {
    try {
        const raw = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!raw || raw.sealed === undefined) return raw;
        const text = box.open(raw.sealed);
        return text == null ? null : JSON.parse(text);
    } catch (_e) {
        return null;
    }
}

/** A list or map kept as one (locked) text: opened, or null. */
function openText(text, box) {
    if (typeof text !== "string") return null;
    const plain = box.open(text);
    if (plain == null) return null;
    try {
        return JSON.parse(plain);
    } catch (_e) {
        return null;
    }
}

const auditFiles = ["bots/audit.log", "bots/audit.log.1"];
const lines = (file) =>
    fs.existsSync(file)
        ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean)
        : [];

/** Everything in a Dash folder that is split between profiles. */
function readFolder(root, box) {
    const at = (...p) => path.join(root, ...p);
    const store = (name) => readJson(at(`${name}.json`), {});
    const bots = store("dash-bots");
    const jobFiles = names(at("jobs")).filter((n) => /^job_.*\.json$/.test(n));
    return {
        root,
        box,
        at,
        finalDir: (id) => path.join(root, "Profiles", id),
        apps: appFolders(root).map((dir) => ({
            dir,
            dashboards: readJson(at(dir, "workspaces.json"), []),
            folders: readJson(at(dir, "menuItems.json"), []).filter(Boolean),
            profiles: readJson(at(dir, "profiles.json"), null),
        })),
        botFile: bots,
        bots: bots.store || {},
        memory: store("dash-bot-memory"),
        budgets: store("dash-bot-budgets"),
        recent: store("dash-create-recent"),
        session: store("dash-session"),
        scheduler: store("dash-scheduler"),
        notifications: store("dash-notifications"),
        issues: store("dash-issues"),
        grants: readJson(at("widgetMcpGrants.json"), {}),
        settings: readJson(at("Dashboard", "settings.json"), null),
        goals: names(at("goals")).map((id) => ({
            id,
            goal: openRecord(at("goals", id, "goal.json"), box),
        })),
        jobs: jobFiles.map((n) => ({
            id: n.replace(/\.json$/, ""),
            job: openRecord(at("jobs", n), box),
        })),
        numbers: readJson(at("jobs", "numbers.json"), null),
        held: readJson(at("jobs", "held.json"), null),
        pictures: names(at("bots", "conversation-pictures")),
    };
}

/** An issues file's list, from either version; null when it won't open. */
function issueList(file, box) {
    if (Array.isArray(file.issues)) return file.issues;
    return file.sealed === undefined ? [] : openText(file.sealed, box);
}

/**
 * Who each record goes to, by looking inside goals and jobs once. A job, its
 * goals and its runs stay together: apart, Dash clears them away as leftovers.
 */
function owners(src, plan) {
    const jobHome = new Map();
    const goalHome = new Map();
    const runHome = new Map(); // "<botId> <startedAt>" → profile
    for (const { id, goal } of src.goals) {
        const g = goal || {};
        goalHome.set(
            id,
            plan.home(
                g.workspaceId,
                g.flow && g.flow.botId,
                g.createdBy && g.createdBy.botId
            )
        );
    }
    for (const { id, job } of src.jobs) {
        const j = job || {};
        const steps = [
            ...(j.steps || []),
            ...(j.tries || []).flatMap((t) => (t && t.steps) || []),
        ];
        const home = plan.home(
            j.workspaceId,
            j.leadId,
            ...steps.map((s) => s.botId)
        );
        jobHome.set(id, home);
        for (const s of steps) {
            if (s.goalId && goalHome.has(s.goalId))
                goalHome.set(s.goalId, home);
            if (s.botId && s.runAt) runHome.set(`${s.botId} ${s.runAt}`, home);
        }
    }
    return {
        job: (id) => jobHome.get(id) || DEFAULT_ID,
        goal: (id) => goalHome.get(id) || null,
        run(botId, run) {
            const held = plan.bot(botId);
            const home =
                runHome.get(`${botId} ${run.startedAt}`) ||
                goalHome.get(run.goalId);
            // Only where the bot is, or the run couldn't be seen.
            return held.includes(home) ? home : held[0];
        },
    };
}

const pick = (obj, keep) =>
    Object.fromEntries(
        Object.entries(obj || {}).filter(([k, v]) => keep(k, v))
    );

/** One text of several records, with only some kept. Won't open → Default's. */
function part(text, box, p, filter) {
    if (text === undefined) return undefined;
    const value = openText(text, box);
    if (value == null) return p === DEFAULT_ID ? text : undefined;
    return box.seal(JSON.stringify(filter(value)), text);
}

/** dash-bots.json for one profile. */
function botsFor(src, plan, own, p) {
    const { bots: s, box } = src;
    const has = (id) => plan.bot(id).includes(p);
    const isHome = (id) => plan.bot(id)[0] === p;
    const bots = {};
    const paused = new Set(((s.pause || {}).bots || []).filter(has));
    for (const [id, bot] of Object.entries(s.bots || {})) {
        if (!has(id)) continue;
        const b = { ...bot };
        const keep = (d) =>
            !plan.knowsDashboard(d) || plan.dashboard(d).includes(p);
        if (plan.ids.length > 1 && teamsOf(bot).some((d) => !keep(d))) {
            const teams = teamsOf(bot).filter(keep);
            if (bot.teams) b.teams = teams;
            b.workspaceId = teams[0] || null;
            if (bot.teamSessions) {
                b.teamSessions = pick(bot.teamSessions, (d) => keep(d));
            }
        }
        if (p !== DEFAULT_ID) {
            // Claude finds a session by the folder it was in: a new one.
            for (const k of ["session", "chatSession", "teamSessions"]) {
                if (k in b) b[k] = k === "teamSessions" ? {} : null;
            }
        }
        if (!isHome(id)) paused.add(id);
        bots[id] = b;
    }
    const out = {
        ...(p === DEFAULT_ID ? s : pick(s, (k) => ["settings"].includes(k))),
        bots,
        runs: {},
        results: pick(s.results, isHome),
        samples: pick(s.samples, isHome),
        teams: {},
        pause: { ...(s.pause || {}), bots: [...paused] },
    };
    for (const [id, runs] of Object.entries(s.runs || {})) {
        const mine = plan.knowsBot(id)
            ? runs.filter((r) => own.run(id, r) === p)
            : p === DEFAULT_ID
            ? runs
            : [];
        if (mine.length) out.runs[id] = mine;
    }
    for (const [d, team] of Object.entries(s.teams || {})) {
        if (!plan.dashboard(d).includes(p)) continue;
        const { lastTest, ...setup } = team;
        out.teams[d] = plan.dashboard(d)[0] === p ? team : setup;
    }
    const queue = part(s.pausedQueue, box, p, (q) => pick(q, isHome));
    const tasks = part(s.mcpTasks, box, p, (list) =>
        list.filter((t) => plan.home(t.teamId, t.leadId) === p)
    );
    for (const [k, v] of [
        ["pausedQueue", queue],
        ["mcpTasks", tasks],
    ]) {
        if (v === undefined) delete out[k];
        else out[k] = v;
    }
    return { ...src.botFile, store: out };
}

/** Who a memory, budget or spending scope belongs to. */
function scopeOwner(plan, scope) {
    const [kind, ...rest] = scope.split(":");
    const id = rest.join(":");
    if (kind === "workspace") return plan.dashboard(id);
    if (kind === "workflow") return plan.dashboard(id.split("/")[0]);
    if (kind === "bot") return plan.bot(id);
    if (kind === "plan") return [plan.conversation(id)];
    return [DEFAULT_ID];
}

/**
 * Write what profile `p` gets into `to`. Default gets only the files that
 * change; what it loses whole (a goal's folder, a job) is returned.
 */
function writeProfile(src, plan, own, p, to) {
    const isDefault = p === DEFAULT_ID;
    const out = (...f) => path.join(to, ...f);
    const save = (name, value) => writeJson(out(...name.split("/")), value);
    const gone = [];
    const home = (held) => held[0] === p;

    for (const app of src.apps) {
        const dir = app.dir.split(path.sep).join("/");
        save(
            `${dir}/workspaces.json`,
            app.dashboards.filter((w) => plan.dashboard(w.id).includes(p))
        );
        save(
            `${dir}/menuItems.json`,
            app.folders.filter((f) => plan.folder(f.id).includes(p))
        );
        if (isDefault) continue;
        for (const f of ["profileAccounts.json", "profileAutoSave.json"]) {
            const all = readJson(src.at(app.dir, f), null);
            if (!all) continue;
            const mine = {};
            for (const [who, byId] of Object.entries(all)) {
                if (byId && byId[p]) mine[who] = { [p]: byId[p] };
            }
            save(`${dir}/${f}`, mine);
        }
        const keys = readJson(src.at(app.dir, "profile-keys.json"), null);
        if (keys) {
            save(
                `${dir}/profile-keys.json`,
                pick(keys, (k) => k === p || k === `${p}#file`)
            );
        }
        copy(
            src.at(app.dir, "dashboard-ratings.json"),
            out(app.dir, "dashboard-ratings.json")
        );
    }

    save("dash-bots.json", botsFor(src, plan, own, p));
    const memory = (src.memory.store || {}).scopes || {};
    save("dash-bot-memory.json", {
        ...src.memory,
        store: {
            ...src.memory.store,
            scopes: pick(memory, (s) => home(scopeOwner(plan, s))),
        },
    });
    const money = src.budgets.store || {};
    const spent = (by) =>
        Object.fromEntries(
            Object.entries(by || {}).map(([when, scopes]) => [
                when,
                pick(scopes, (s) => home(scopeOwner(plan, s))),
            ])
        );
    save("dash-bot-budgets.json", {
        ...src.budgets,
        store: {
            ...money,
            // A limit goes with every copy, the overall one too.
            budgets: pick(
                money.budgets,
                (s) => s === "global" || scopeOwner(plan, s).includes(p)
            ),
            spend: spent(money.spend),
            days: spent(money.days),
            overrides: Object.fromEntries(
                Object.entries(money.overrides || {}).map(([when, b]) => [
                    when,
                    pick(b, (id) => plan.bot(id)[0] === p),
                ])
            ),
        },
    });

    const entries = (src.recent.store || {}).entries || {};
    const mine = pick(entries, (id) => plan.conversation(id) === p);
    save("dash-create-recent.json", {
        ...src.recent,
        store: { ...src.recent.store, entries: mine },
    });

    const session = src.session.profiles || {};
    if (isDefault) {
        save("dash-session.json", {
            ...src.session,
            profiles: pick(session, (id) => id === DEFAULT_ID),
        });
    } else if (session[p]) save("dash-session.json", session[p]);

    const tasks = {};
    for (const [k, t] of Object.entries(src.scheduler.tasks || {})) {
        const held = plan.knowsDashboard(t.workspaceId)
            ? plan.dashboard(t.workspaceId)
            : plan.widget(t.widgetId) || [DEFAULT_ID];
        if (home(held)) tasks[k] = t;
        // A copy doesn't do the same work twice.
        else if (held.includes(p)) tasks[k] = { ...t, enabled: false };
    }
    save("dash-scheduler.json", { ...src.scheduler, tasks });

    const n = src.notifications;
    const threadHome = (t) =>
        own.goal(((t || {}).answer || {}).goalId) || DEFAULT_ID;
    const notes = {
        ...n,
        instances: pick(n.instances, (id) =>
            (plan.widget(id) || [DEFAULT_ID]).includes(p)
        ),
    };
    if (n.threads) notes.threads = n.threads.filter((t) => threadHome(t) === p);
    if (!isDefault) {
        delete notes.held;
        delete notes.problems;
    }
    save("dash-notifications.json", notes);

    const issues = issueList(src.issues, src.box);
    if (issues == null) {
        if (isDefault) save("dash-issues.json", src.issues);
    } else if (src.issues.issues || src.issues.sealed !== undefined) {
        const kept = issues.filter((i) => {
            const a = i.asset || {};
            return plan.home(a.workspaceId, a.botId) === p;
        });
        save(
            "dash-issues.json",
            src.issues.issues
                ? { ...src.issues, issues: kept }
                : {
                      ...src.issues,
                      sealed: src.box.seal(
                          JSON.stringify(kept),
                          src.issues.sealed
                      ),
                  }
        );
    }

    // A bot's own folder is in the profile's: what it was allowed to read
    // there is at the new place.
    const moved = (value) =>
        isDefault
            ? value
            : JSON.parse(
                  JSON.stringify(value, (_k, v) => {
                      const was = path.join(src.root, "bots") + path.sep;
                      return typeof v === "string" && v.startsWith(was)
                          ? path.join(
                                src.finalDir(p),
                                "bots",
                                v.slice(was.length)
                            )
                          : v;
                  })
              );
    save(
        "widgetMcpGrants.json",
        moved(
            pick(src.grants, (k) => {
                if (plan.knowsBot(k)) return plan.bot(k).includes(p);
                const one = k.match(/#([^#:]+):([^:]+)$/);
                if (!one) return true;
                return (plan.widget(one[2]) || plan.dashboard(one[1])).includes(
                    p
                );
            })
        )
    );

    for (const { id } of src.goals) {
        const where = own.goal(id) || DEFAULT_ID;
        if (where === p && !isDefault) {
            copy(src.at("goals", id), out("goals", id));
        } else if (where !== p && isDefault) gone.push(`goals/${id}`);
    }
    for (const { id } of src.jobs) {
        const where = own.job(id);
        for (const f of [`jobs/${id}.json`, `jobs/logs/${id}`]) {
            if (where === p && !isDefault) copy(src.at(f), out(f));
            else if (where !== p && isDefault) gone.push(f);
        }
    }
    if (src.numbers) {
        save("jobs/numbers.json", {
            ...src.numbers,
            last: pick(src.numbers.last, (d) =>
                d === "" ? isDefault : plan.dashboard(d).includes(p)
            ),
        });
    }
    if (src.held) {
        const sealed = part(src.held.sealed, src.box, p, (h) =>
            pick(h, (g) => (own.goal(g) || DEFAULT_ID) === p)
        );
        if (sealed !== undefined)
            save("jobs/held.json", { ...src.held, sealed });
    }

    // Pictures: with every conversation and job that shows them.
    const shown = new Map();
    const show = (f, where) =>
        f && shown.set(f, (shown.get(f) || new Set()).add(where));
    for (const [id, e] of Object.entries(entries)) {
        for (const m of ((e || {}).conversation || {}).messages || []) {
            for (const pic of m.pictures || []) {
                show(pic.file, plan.conversation(id));
            }
        }
    }
    for (const { id, job } of src.jobs) {
        for (const pic of (job && job.pictures) || []) {
            show(pic.file, own.job(id));
        }
    }
    for (const f of src.pictures) {
        const base = f.replace(/\.json$/, "");
        const where = shown.get(f) || shown.get(base) || new Set([DEFAULT_ID]);
        const at = `bots/conversation-pictures/${f}`;
        if (where.has(p) && !isDefault) copy(src.at(at), out(at));
        else if (!where.has(p) && isDefault) gone.push(at);
    }

    for (const id of names(src.at("bots")).filter((x) =>
        x.startsWith("bot_")
    )) {
        const where = plan.bot(id)[0];
        if (where === p && !isDefault) {
            copy(src.at("bots", id), out("bots", id));
        } else if (where !== p && isDefault) gone.push(`bots/${id}`);
        else if (!isDefault && plan.bot(id).includes(p)) {
            fs.mkdirSync(out("bots", id, "files"), { recursive: true });
        }
    }
    for (const f of auditFiles) {
        const kept = lines(src.at(f)).filter((l) => auditHome(plan, l) === p);
        if (!fs.existsSync(src.at(f))) continue;
        fs.mkdirSync(path.dirname(out(f)), { recursive: true });
        fs.writeFileSync(out(f), kept.map((l) => `${l}\n`).join(""), {
            mode: 0o600,
        });
    }

    if (!isDefault) {
        if (src.settings) {
            const { userDataDirectory, dataDirectory, ...rest } = src.settings;
            // Its own server, off: a copied key would let the same apps in.
            if (rest.mcpDashServer) {
                const { token, ...server } = rest.mcpDashServer;
                rest.mcpDashServer = { ...server, enabled: false };
            }
            save("Dashboard/settings.json", rest);
        }
        for (const f of [
            "dash-onboarding.json",
            "dash-install.json",
            "widgetMcpGrants.fs-attribution-cleaned",
            "check-packages",
        ]) {
            copy(src.at(f), out(f));
        }
    }
    return gone;
}

function auditHome(plan, line) {
    try {
        const { botId } = JSON.parse(line);
        return plan.knowsBot(botId) ? plan.bot(botId)[0] : DEFAULT_ID;
    } catch (_e) {
        return DEFAULT_ID;
    }
}

/**
 * Every record in a folder, by kind, each as one line that names it. `once`
 * kinds are history: each is in one profile only. The others can be copied.
 */
function census(root, box) {
    const s = readFolder(root, box);
    const ids = (o) => Object.keys(o || {});
    const nested = (o) =>
        ids(o).flatMap((a) => ids(o[a]).map((b) => `${a} ${b}`));
    const list = (text) => openText(text, box) || [];
    const count = (file, sep) =>
        names(s.at(file)).flatMap((d) =>
            names(s.at(file, d, sep)).map((f) => `${d} ${f}`)
        );
    return {
        copied: {
            dashboards: s.apps.flatMap((a) =>
                a.dashboards.map((w) => `${a.dir} ${w.id}`)
            ),
            folders: s.apps.flatMap((a) =>
                a.folders.map((f) => `${a.dir} ${f.id}`)
            ),
            bots: ids(s.bots.bots),
            teams: ids(s.bots.teams),
            permissions: ids(s.grants),
            pictures: s.pictures,
            "widget schedules": ids(s.scheduler.tasks),
            "widget alerts": ids(s.notifications.instances),
            limits: ids((s.budgets.store || {}).budgets),
        },
        once: {
            runs: ids(s.bots.runs).flatMap((b) =>
                s.bots.runs[b].map((r) => `${b} ${r.startedAt}`)
            ),
            results: nested(s.bots.results),
            samples: ids(s.bots.samples),
            conversations: ids((s.recent.store || {}).entries),
            memory: nested((s.memory.store || {}).scopes),
            spending: [
                ...nested((s.budgets.store || {}).spend),
                ...nested((s.budgets.store || {}).days),
            ],
            goals: s.goals.map((g) => g.id),
            "goal steps": count("goals", "tasks"),
            evidence: count("goals", "evidence"),
            jobs: s.jobs.map((j) => j.id),
            "job logs": names(s.at("jobs", "logs")),
            "held work": ids(s.held && openText(s.held.sealed, box)),
            "queued events": nested(openText(s.bots.pausedQueue, box)),
            tasks: list(s.bots.mcpTasks).map((t) => t.id),
            issues: (issueList(s.issues, box) || []).map((i) => i.id),
            threads: (s.notifications.threads || []).map((t) => t.id),
            "bot folders": names(s.at("bots"))
                .filter((b) => b.startsWith("bot_"))
                .flatMap((b) =>
                    names(s.at("bots", b, "files")).map((f) => `${b} ${f}`)
                ),
            "log lines": auditFiles.flatMap((f) => lines(s.at(f))),
        },
    };
}

/**
 * Compare what there was with what each profile has now.
 * @returns {{ problems: string[], counts: object }}
 */
function compare(before, after) {
    const problems = [];
    const counts = {};
    const sorted = (l) => [...l].sort();
    for (const [kind, was] of Object.entries(before.once)) {
        const now = after.flatMap((a) => a.once[kind]);
        counts[kind] = was.length;
        if (JSON.stringify(sorted(was)) !== JSON.stringify(sorted(now))) {
            problems.push(`${kind}: ${was.length} before, ${now.length} after`);
        }
    }
    for (const [kind, was] of Object.entries(before.copied)) {
        const a = [...new Set(was)];
        const b = new Set(after.flatMap((x) => x.copied[kind]));
        counts[kind] = a.length;
        const lost = a.filter((x) => !b.has(x)).length;
        if (lost || b.size !== a.length) {
            problems.push(`${kind}: ${a.length} before, ${b.size} after`);
        }
    }
    return { problems, counts };
}

module.exports = {
    secretBox,
    readJson,
    writeJson,
    names,
    copy,
    appFolders,
    readFolder,
    owners,
    writeProfile,
    census,
    compare,
};

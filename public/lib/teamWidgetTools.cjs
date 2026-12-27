/**
 * teamWidgetTools.cjs — the widget hooks dash-core's Dash team calls
 * (create-entry PRD CRE-011, slice 3b-1), handed over in
 * botController.init({ widgetTools }):
 *
 *   build({ name, componentCode, configCode, description, provider, update,
 *           edit })
 *       code checks → compile → a draft, installed into @ai-built/
 *       (aiBuild.cjs) once the Checker passed it. An update only ever
 *       replaces an @ai-built/ widget; its old config is kept so check() can
 *       compare. During a change to one widget the user has (edit, from
 *       dash-core — consolidation Phase 3) the build is held to that widget:
 *       in place it keeps its name and is built inside a copy of its own
 *       package (installed with Update original); as new, it's built in a
 *       copy of that package and installed as a remix of it.
 *   checkDraft({ widgetName, componentCode, configCode, sourcePackage, files })
 *       the Widget Builder's unsaved code (and its helper files): compiled
 *       inside a copy of its package, code checks + scorecard; kept as
 *       "draft:<Name>".
 *   reviewRun(prompt, run) / installAllowed({ checkName, installName,
 *       componentCode, files, checkerUnavailable })
 *       the Checker's verdict on a draft, read from its own run; and whether
 *       the Widget Builder may install — only the exact code that passed
 *       (consolidation Phase 1a).
 *   check({ name })
 *       compile + code checks (incl. a connection's widget asking for keys)
 *       + scorecard (must-fix misses marked) for an installed widget, plus the
 *       config from before its last update (dash-core compares the two).
 *   guide({ providers, components, session })
 *       the Widget Builder's short guide (DASH-201: rules, the generated
 *       props of those components, the closest example — under 8 KB) and
 *       the known tool names for those provider types. A build with a
 *       session (the bot's run) is refused until that session read it.
 *
 * The checks are the Widget Builder's own (widgetChecks.cjs is generated
 * from src/AiAssistant). Result shapes are plain data; dash-core words them.
 */
"use strict";

const fs = require("fs");
const { compilePreview, aiBuild, helperFiles } = require("./aiBuild.cjs");
const { prepareWidgetConfig } = require("./widgetImportFixes.cjs");
const { validateImportedNames } = require("./widgetImports.cjs");
const checks = require("./widgetChecks.cjs");
const {
    providerCallProblems,
    declaredTypes,
} = require("./providerCallChecks.cjs");

const WIDGET_NAME = /^[A-Z][A-Za-z0-9]{1,48}$/;

/** "PASSED" / "FAILED" at the end of the Checker's answer, or null. */
function verdictOf(output) {
    const m = /VERDICT:\s*(PASSED|FAILED)/i.exec(String(output || ""));
    return m ? m[1].toUpperCase() : null;
}

/**
 * Problems in the helper files' code, named by each file's path. Tests and
 * stories are skipped unless includeTests (the install gate passes it for
 * the ones a widget imports); `imports` and `warnings` as codeProblems
 * (the Dash team's build; the install gate).
 */
function helperProblems(
    helpers,
    { includeTests = false, imports = false, warnings = null } = {}
) {
    const problems = [];
    for (const h of helpers || []) {
        if (!/\.(?:js|jsx)$/.test(h.path)) continue;
        if (!includeTests && NOT_WIDGET_CODE.test(h.path)) continue;
        const notes = warnings ? [] : null;
        for (const p of codeProblems(String(h.content || ""), "", {
            imports,
            warnings: notes,
        })) {
            problems.push(`${h.path}: ${p}`);
        }
        for (const n of notes || []) warnings.push(`${h.path}: ${n}`);
    }
    return problems;
}
// Tests and stories ship in some packages but aren't widget code.
const NOT_WIDGET_CODE = /(?:^|\/)__tests__\/|\.(?:test|spec|stories)\.[jt]sx?$/;
const AI_SCOPE = "@ai-built/";

/**
 * The team writes settings the documented way: userConfig as an object
 * keyed by setting name. Dash reads a list too (installed widgets keep
 * working), so this holds the team's builds only — not the install gate.
 */
function configProblems(configCode, previousConfigCode = null) {
    return /\buserConfig\s*:\s*\[/.test(String(configCode || ""))
        ? [
              'userConfig is a list — write it as an object keyed by setting name, e.g. userConfig: { title: { type: "text", displayName: "Title", defaultValue: "Counter" } }',
          ]
        : settingTypeProblems(configCode, previousConfigCode);
}

/**
 * A widget that uses a connection says which one, by its ID: another to the
 * same service has other tools. Dash won't install one that doesn't.
 */
function connectionProblems(componentCode, configCode) {
    const config = String(configCode || "");
    const unnamed =
        /\bproviderClass["']?\s*:\s*["']mcp["']/.test(config) ||
        (/\buseMcpProvider\s*\(/.test(String(componentCode || "")) &&
            !/\bconnections["']?\s*:\s*\[/.test(config));
    return unnamed
        ? [
              'it uses a connection without naming it — in the config write connections: [{ id: "<connection ID>", required: true }] instead of providers, and useConnection("<connection ID>") in the code, with the ID given with its tools',
          ]
        : [];
}

// A setting for a web address or an email, typed "text": Dash can only check
// it (and say "Not a web address" under a URL missing its ":") when it's
// "url" or "email". Hosts, servers and postal addresses aren't web
// addresses (a bare "10.0.0.5" is a fine host).
const URL_SETTING = /(url|uri|endpoint|link)$/i;
const URL_LABEL = /\b(url|web address|endpoint|link)\b/i;
const EMAIL_SETTING = /email/i;

/** Where the object opened at src[open] ("{") closes — strings skipped. */
function objectEnd(src, open) {
    let depth = 0;
    let quote = null;
    for (let i = open; i < src.length; i += 1) {
        const c = src[i];
        if (quote) {
            if (c === "\\") i += 1;
            else if (c === quote) quote = null;
            continue;
        }
        if (c === "'" || c === '"' || c === "`") quote = c;
        else if (c === "{") depth += 1;
        else if (c === "}") {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return -1;
}

/** The userConfig entries: [{ key, props }] (props as written). */
function userConfigEntries(configCode) {
    const src = String(configCode || "");
    const m = /\buserConfig\s*:\s*\{/.exec(src);
    if (!m) return [];
    const open = m.index + m[0].length - 1;
    const end = objectEnd(src, open);
    if (end < 0) return [];
    const out = [];
    const key = /\s*,?\s*["']?([A-Za-z_$][\w$]*)["']?\s*:\s*\{/y;
    let i = open + 1;
    while (i < end) {
        key.lastIndex = i;
        const k = key.exec(src);
        if (!k) break;
        const start = key.lastIndex - 1;
        const close = objectEnd(src, start);
        if (close < 0 || close > end) break;
        out.push({ key: k[1], props: src.slice(start + 1, close) });
        i = close + 1;
    }
    return out;
}

const typeOf = (props) => {
    const t = /\btype\s*:\s*["']([a-z]+)["']/.exec(props);
    return t ? t[1] : null;
};

/**
 * The settings the team writes say what they hold: a web address is
 * type "url", an email type "email" (Dash checks those as they're set).
 * A change to a widget is held to it only for settings it adds — one the
 * widget already had stays as the user knows it.
 */
function settingTypeProblems(configCode, previousConfigCode = null) {
    const had = new Set(
        userConfigEntries(previousConfigCode).map((e) => e.key)
    );
    const problems = [];
    for (const { key, props } of userConfigEntries(configCode)) {
        if (had.has(key) || typeOf(props) !== "text") continue;
        const label = /\bdisplayName\s*:\s*["']([^"']*)["']/.exec(props);
        const name = label ? label[1] : "";
        if (EMAIL_SETTING.test(key) || EMAIL_SETTING.test(name)) {
            problems.push(
                `userConfig.${key} holds an email — make it type: "email" so Dash checks it as it's set`
            );
        } else if (URL_SETTING.test(key) || URL_LABEL.test(name)) {
            problems.push(
                `userConfig.${key} holds a web address — make it type: "url" so Dash checks it as it's set (and offers "http://…" when the ":" is missing)`
            );
        }
    }
    return problems;
}

/**
 * The Widget Builder's code checks on a widget's source → problems. With
 * its .dash.js config, a widget that has a connection is also checked for
 * asking the user for keys or calling the service itself. With the code of
 * the widget being changed (previousCode), only colors and raw controls the change adds count
 * — an older widget's own colors don't block an edit to it. With
 * `imports` (the Dash team's build and check — not the install gate), what
 * it imports from dash-react and dash-core has to exist there. With
 * `warnings` (an array — the install gate), hard-coded colors and raw controls go there
 * instead: they don't block an install or a publish, only the Builder's and
 * the Dash team's own code.
 */
function codeProblems(
    componentCode,
    configCode = "",
    { previousCode = null, imports = false, warnings = null } = {}
) {
    const problems = [];
    const api = checks.validateProviderApiUsage(componentCode);
    if (!api.ok) {
        for (const e of api.errors) {
            problems.push(
                `line ${e.line}: ${e.service}.${e.method} isn't a provider API${
                    e.suggestion ? ` — ${e.suggestion}` : ""
                }`
            );
        }
    }
    const botCalls = checks.validateNoBotCalls(componentCode);
    if (!botCalls.ok) {
        for (const e of botCalls.errors) {
            problems.push(
                `line ${e.line}: ${e.snippet} — widgets may not start bots; publish an event the user wires a bot to`
            );
        }
    }
    const publishing = checks.validateEventPublishing(componentCode);
    if (!publishing.ok) {
        for (const e of publishing.errors) {
            problems.push(
                `line ${e.line}: ${e.snippet} sends the bare event name, so no bot or widget hears it — ${e.suggestion}`
            );
        }
    }
    const modal = checks.validateNoModalUsage(componentCode);
    if (!modal.ok) {
        for (const e of modal.errors) {
            problems.push(
                `line ${e.line}: <${e.tag}> isn't allowed in a widget${
                    e.suggestion ? ` — ${e.suggestion}` : ""
                }`
            );
        }
    }
    // Design guide: color comes from dash-react, never the call site.
    const colors = checks.validateNoHardcodedColors(componentCode);
    if (!colors.ok) {
        for (const e of colors.errors) {
            const raw = e.snippet.replace(/\(\)$/, "(");
            if (previousCode && previousCode.includes(raw)) continue;
            (warnings || problems).push(
                `line ${e.line}: ${e.snippet} is a hard-coded color — ${e.suggestion}`
            );
        }
    }
    // Design guide: every control is a dash-react component, so theme
    // switches reach it. Same rules as colors: an edit is held only to the
    // raw controls it adds, and the install gate only warns.
    const controls = checks.validateNoRawControls(componentCode);
    if (!controls.ok) {
        // Counted per tag, not matched by text: a tag split over lines is
        // just "<button", so any old one would excuse every new one.
        const before = {};
        if (previousCode) {
            const old = checks.validateNoRawControls(previousCode);
            for (const e of old.ok ? [] : old.errors) {
                before[e.tag] = (before[e.tag] || 0) + 1;
            }
        }
        for (const e of controls.errors) {
            if (before[e.tag] > 0) {
                before[e.tag] -= 1;
                continue;
            }
            (warnings || problems).push(
                `Raw <${e.tag}> at line ${e.line}: ${e.suggestion}`
            );
        }
    }
    // DASH-201: a prop the dash-react component doesn't take is dropped
    // without a word (<Tag title> is an empty chip). Props from dash-react's
    // own code; an edit is held only to the ones it adds, and the install
    // gate only warns — as with raw controls.
    const props = checks.validateComponentProps(componentCode);
    if (!props.ok) {
        const before = {};
        if (previousCode) {
            for (const e of checks.validateComponentProps(previousCode)
                .errors) {
                const k = `${e.component}.${e.prop}`;
                before[k] = (before[k] || 0) + 1;
            }
        }
        for (const e of props.errors) {
            const k = `${e.component}.${e.prop}`;
            if (before[k] > 0) {
                before[k] -= 1;
                continue;
            }
            (warnings || problems).push(`line ${e.line}: ${e.suggestion}`);
        }
    }
    const refs = checks.validateComponentReferences(componentCode);
    if (!refs.ok) {
        for (const e of refs.errors) {
            problems.push(
                `line ${e.line}: ${e.name} isn't a dash-react component${
                    e.suggestion ? ` — ${e.suggestion}` : ""
                }`
            );
        }
    }
    if (imports) {
        for (const e of validateImportedNames(componentCode).errors) {
            problems.push(
                `line ${e.line}: ${e.name} isn't exported by ${e.from}, so it's undefined when the widget renders — ${e.suggestion}`
            );
        }
    }
    const creds = checks.validateProviderCredentials(componentCode, configCode);
    if (!creds.ok) {
        for (const e of creds.errors) {
            problems.push(
                e.kind === "setting"
                    ? `setting "${e.name}" asks for a key the ${e.provider} connection already provides — ${e.suggestion}`
                    : `line ${e.line}: calls ${e.provider} directly with fetch — ${e.suggestion}`
            );
        }
    }
    return problems;
}

// Checklist items a widget must get right — the Checker fails it without
// them: a data widget's loading and error states, and dash-react buttons
// (a raw <button> ignores the theme). The rest (titles, spacing,
// primitives) are things to improve.
const MUST_FIX = [/^Loading state/, /^Error state/, /^Every button is/];

/**
 * Scorecard rows → { failed: [{ item, matches, mustFix }], passed: n,
 * notCheckable: n }.
 */
function scorecardSummary(componentCode) {
    const rows = checks.evaluateScorecard(componentCode);
    return {
        failed: rows
            .filter((r) => r.pass === false)
            .map((r) => ({
                item: r.item,
                matches: r.matches.slice(0, 3),
                mustFix: MUST_FIX.some((re) => re.test(r.item)),
            })),
        passed: rows.filter((r) => r.pass === true).length,
        notCheckable: rows.filter((r) => r.pass === null).length,
    };
}

/**
 * build_widget before widget_guide in the same run (DASH-201): refused,
 * saying exactly which guide to read — the components the code imports
 * from dash-react and the providers its config declares.
 */
function unguided(componentCode, configCode) {
    const components = [
        ...new Set(checks.dashReactImports(componentCode || "").values()),
    ];
    const providers = declaredTypes(configCode || "");
    const args = JSON.stringify({ components, providers });
    return {
        success: false,
        needsGuide: true,
        error: `Read widget_guide first — this build hasn't yet, and it has the props each component really takes. Call widget_guide with ${args}, check the code against it, then build_widget again.`,
    };
}

/**
 * @param {object} deps
 *   getRegistry(): the dash-core widget registry (getWidget)
 *   readWidgetSources({ widgetName, componentName }): dash-core's reader
 *   getWindows(): app windows told about a fresh install
 *   aiBuild / compilePreview: optional overrides (tests)
 *   compileWidget(dir) / getPackagePath(name): the whole-package compile
 *     and an installed package's folder — dash-core's by default
 */
function createTeamWidgetTools(deps) {
    // name → the config before the Builder's last update of it (this run of
    // the app); check() hands it back so the Checker can compare.
    const previousConfigs = new Map();
    // name → the component code before that update, so the checks only
    // count colors the update added.
    const previousComponents = new Map();
    const buildWidget = deps.aiBuild || aiBuild;
    const compile = deps.compilePreview || compilePreview;
    const compilePackage =
        deps.compileWidget ||
        ((dir) =>
            require("@trops/dash-core/electron").widgetCompiler.compileWidget(
                dir
            ));
    const packagePath =
        deps.getPackagePath ||
        ((name) => {
            const w = deps.getRegistry().getWidget(name);
            return w && w.path && fs.existsSync(w.path) ? w.path : null;
        });
    // The build sessions (a bot's run, from dash-core) that read the guide
    // (DASH-201): build() with a session refuses until it has. The newest
    // few are kept; a run is over long before it falls off.
    const guided = [];
    function noteGuided(session) {
        if (guided.includes(session)) return;
        guided.push(session);
        if (guided.length > 50) guided.shift();
    }
    // "draft:<Name>" → the Widget Builder's last check of its unsaved code,
    // for the Checker's check_widget.
    const drafts = new Map();
    let draftStamp = 0;
    // The user's live provider tools ({ [type]: { provider, tools } }),
    // asked for by provider type — set by the bot controller
    // (useLiveTools). A widget's calls are checked against them.
    let liveToolsFor = null;
    function useLiveTools(fn) {
        liveToolsFor = typeof fn === "function" ? fn : null;
    }
    async function liveCallProblems(componentCode, configCode) {
        const types = declaredTypes(configCode);
        if (!liveToolsFor || !types.length) return [];
        try {
            const live = (await liveToolsFor(types)) || {};
            return providerCallProblems(componentCode, configCode, live);
        } catch (_e) {
            return []; // not known now; nothing to hold it to
        }
    }

    // During a Checker run (reviewRun): the drafts it ran check_widget on,
    // each with its stamp at the check — the verdict counts only for those.
    let reviewing = null;

    /**
     * The Widget Builder's unsaved code, checked before anything is saved:
     * compiled inside a copy of its package (shared files and all — the
     * install's own build), then the code checks and the checklist. Kept as
     * "draft:<Name>" for the Checker. The installed package isn't touched.
     */
    async function checkDraft({
        widgetName,
        componentCode,
        configCode,
        sourcePackage = null,
        files = [],
        previousCode = null,
    } = {}) {
        const name = String(widgetName || "").trim();
        const helpers = helperFiles(files, [name], [componentCode, configCode]);
        if (!WIDGET_NAME.test(name) || !componentCode) {
            return { success: false, error: "Which widget, with what code?" };
        }
        const path = require("path");
        const os = require("os");
        // Its own folder: two checks of one widget at once never share one.
        const dir = fs.mkdtempSync(
            path.join(os.tmpdir(), `dash-check-${name}-`)
        );
        try {
            const from = sourcePackage ? packagePath(sourcePackage) : null;
            if (from) {
                fs.cpSync(from, dir, { recursive: true });
                for (const stale of ["dist", "index.cjs.js", "index.cjs.css"]) {
                    fs.rmSync(path.join(dir, stale), {
                        recursive: true,
                        force: true,
                    });
                }
            }
            fs.mkdirSync(path.join(dir, "widgets"), { recursive: true });
            fs.writeFileSync(
                path.join(dir, "widgets", `${name}.js`),
                componentCode
            );
            // The same config fixes the install makes (type: "widget", the
            // export, the component import) — so the draft compiles and
            // previews as it will install.
            fs.writeFileSync(
                path.join(dir, "widgets", `${name}.dash.js`),
                prepareWidgetConfig(configCode || "", {
                    componentSource: componentCode,
                    componentName: name,
                }).source
            );
            for (const h of helpers) {
                const target = path.join(dir, h.path);
                fs.mkdirSync(path.dirname(target), { recursive: true });
                fs.writeFileSync(target, h.content);
            }
            let compiled = { ok: true };
            let bundleSource = null;
            try {
                await compilePackage(dir);
                // Kept for the user's preview before install (cell builds,
                // consolidation Phase 2b) — the very code that was checked.
                const out = path.join(dir, "dist", "index.cjs.js");
                if (fs.existsSync(out)) {
                    bundleSource = fs.readFileSync(out, "utf8");
                }
            } catch (err) {
                compiled = {
                    ok: false,
                    error: (err && err.message) || "didn't compile",
                };
            }
            const result = {
                success: true,
                widgetName: `draft:${name}`,
                componentName: name,
                compile: compiled,
                problems: [
                    ...codeProblems(componentCode, configCode || "", {
                        previousCode,
                        imports: true,
                    }),
                    ...helperProblems(helpers, { imports: true }),
                    // Its calls, against the user's live provider tools.
                    ...(await liveCallProblems(
                        componentCode,
                        configCode || ""
                    )),
                ],
                scorecard: scorecardSummary(componentCode),
                componentCode,
                configCode: configCode || "",
                files: helpers,
                previousConfigCode: null,
            };
            Object.defineProperty(result, "stamp", { value: ++draftStamp });
            // Not part of what the Checker reads; only previewDraft hands it out.
            Object.defineProperty(result, "bundleSource", {
                value: bundleSource,
            });
            drafts.set(result.widgetName, result);
            return result;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    async function build({
        name,
        componentCode,
        configCode,
        description = "",
        provider = null,
        update = false,
        edit = null,
        session = null,
    } = {}) {
        // DASH-201: the guide comes first — a widget written from memory
        // invents props (<Tag title>) and the build can't tell it what
        // the components really take until it's read the guide.
        if (session && !guided.includes(String(session))) {
            return unguided(componentCode, configCode);
        }
        if (edit) {
            return buildChange({
                name,
                componentCode,
                configCode,
                description,
                provider,
                update,
                edit,
            });
        }
        if (!WIDGET_NAME.test(String(name || ""))) {
            return {
                success: false,
                error: "The widget name must be PascalCase letters and numbers, e.g. GmailUnreadCount.",
            };
        }
        if (!componentCode || !configCode) {
            return {
                success: false,
                error: "Both the component code and the .dash.js config are needed.",
            };
        }
        const scoped = `${AI_SCOPE}${name.toLowerCase()}`;
        const existing = deps.getRegistry().getWidget(scoped);
        if (existing && !update) {
            return {
                success: false,
                error: `${scoped} already exists. Pass update: true to change it, or pick another name.`,
            };
        }
        if (update && !existing) {
            return {
                success: false,
                error: `There's no ${scoped} to update — only widgets the AI built can be updated.`,
            };
        }
        // The widget as it is, for an update: the Checker compares configs,
        // and only colors the update adds count.
        const before = update
            ? await deps.readWidgetSources({ widgetName: scoped })
            : null;
        const previousCode =
            before && before.success ? before.componentCode || "" : null;
        // The Widget Builder's checks first — a draft that fails them isn't kept.
        const problems = [
            ...codeProblems(componentCode, configCode, {
                previousCode,
                imports: true,
            }),
            ...connectionProblems(componentCode, configCode),
            ...configProblems(
                configCode,
                before && before.success ? before.configCode || "" : null
            ),
        ];
        if (problems.length) {
            return {
                success: false,
                error: "The code didn't pass the widget checks; fix these and build again.",
                problems,
            };
        }
        // Written as a draft — nothing is installed until the Checker passes
        // it (consolidation Phase 1b). Built inside a copy of the widget's
        // package when it updates one, the same as the install's build.
        const draft = await checkDraft({
            widgetName: name,
            componentCode,
            configCode,
            sourcePackage: update ? scoped : null,
            previousCode,
        });
        if (!draft || !draft.success) {
            return {
                success: false,
                error: (draft && draft.error) || "The build failed.",
            };
        }
        if (!draft.compile.ok) {
            return {
                success: false,
                error: `It didn't build: ${draft.compile.error}`,
            };
        }
        if (before && before.success) {
            draft.previousConfigCode = before.configCode || "";
            // Kept off the tool result (the Checker gets the draft as JSON).
            Object.defineProperty(draft, "previousComponentCode", {
                value: previousCode,
            });
        }
        // What installing it takes, once it passes.
        Object.defineProperty(draft, "install", {
            value: {
                description,
                // { type, providerClass } snaps the config's providers to
                // what the user has; anything else leaves it as written.
                selectedProvider:
                    provider && provider.type && provider.providerClass
                        ? provider
                        : null,
                scoped,
            },
        });
        return { success: true, widgetName: draft.widgetName, package: scoped };
    }

    /**
     * A change to one widget the user has (consolidation Phase 3): the
     * Builder's build, held to edit = { package, componentName, mode,
     * aiBuilt } (worked out in dash-core from what's installed). In place,
     * it keeps the widget's name and compiles inside a copy of its package;
     * as new, a new @ai-built name, compiled in a copy of that package and
     * installed as a remix of it. The draft remembers the change, so only
     * that change's preview installs it.
     */
    async function buildChange({
        name,
        componentCode,
        configCode,
        description,
        provider,
        update,
        edit,
    }) {
        const inPlace = edit.mode === "update";
        const pkg = String(edit.package || "");
        const own = String(edit.componentName || "");
        if (!WIDGET_NAME.test(String(name || ""))) {
            return {
                success: false,
                error: "The widget name must be PascalCase letters and numbers, e.g. GmailUnreadCount.",
            };
        }
        if (inPlace && name !== own) {
            return {
                success: false,
                error: `This change goes into ${own} itself: build it with name "${own}" and update: true.`,
            };
        }
        if (!inPlace && update) {
            return {
                success: false,
                error: `This change is saved as a new widget — ${own} stays as it is. Build it under a new name, without update.`,
            };
        }
        if (!componentCode || !configCode) {
            return {
                success: false,
                error: "Both the component code and the .dash.js config are needed.",
            };
        }
        if (!deps.getRegistry().getWidget(pkg)) {
            return {
                success: false,
                error: `${pkg} isn't installed here any more.`,
            };
        }
        const scoped = inPlace ? pkg : `${AI_SCOPE}${name.toLowerCase()}`;
        if (
            inPlace &&
            edit.aiBuilt &&
            scoped !== `${AI_SCOPE}${own.toLowerCase()}`
        ) {
            return {
                success: false,
                error: `${own} shares its package with other widgets, so it can't be changed in place here — save the change as a new widget.`,
            };
        }
        if (!inPlace && deps.getRegistry().getWidget(scoped)) {
            return {
                success: false,
                error: `${scoped} already exists — pick another name for the new widget.`,
            };
        }
        // The widget being changed: in place, the Checker compares configs;
        // either way only colors the change adds count.
        const before = await deps.readWidgetSources({
            widgetName: pkg,
            componentName: own,
        });
        const previousCode =
            before && before.success ? before.componentCode || "" : null;
        const problems = [
            ...codeProblems(componentCode, configCode, {
                previousCode,
                imports: true,
            }),
            ...connectionProblems(componentCode, configCode),
            ...configProblems(
                configCode,
                before && before.success ? before.configCode || "" : null
            ),
        ];
        if (problems.length) {
            return {
                success: false,
                error: "The code didn't pass the widget checks; fix these and build again.",
                problems,
            };
        }
        // Built inside a copy of the widget's package either way — its other
        // files come along, as they will when it's installed.
        const draft = await checkDraft({
            widgetName: name,
            componentCode,
            configCode,
            sourcePackage: pkg,
            previousCode,
        });
        if (!draft || !draft.success) {
            return {
                success: false,
                error: (draft && draft.error) || "The build failed.",
            };
        }
        if (!draft.compile.ok) {
            return {
                success: false,
                error: `It didn't build: ${draft.compile.error}`,
            };
        }
        if (previousCode != null) {
            Object.defineProperty(draft, "previousComponentCode", {
                value: previousCode,
            });
        }
        // In place, the Checker compares it with the widget as it was.
        if (inPlace && before && before.success) {
            draft.previousConfigCode = before.configCode || "";
        }
        const manifest = (before && before.manifest) || {};
        Object.defineProperty(draft, "install", {
            value: {
                description,
                selectedProvider:
                    provider && provider.type && provider.providerClass
                        ? provider
                        : null,
                scoped,
                // Which change this draft is: only its preview installs it.
                edit: { package: pkg, mode: edit.mode },
                // Update original on the user's own package (not @ai-built).
                updateOriginal: inPlace && !edit.aiBuilt ? pkg : null,
                remixMeta: inPlace
                    ? null
                    : {
                          remixedFrom: {
                              package: pkg,
                              component: own,
                              author: manifest.author || "Unknown",
                              version: manifest.version || "1.0.0",
                          },
                      },
            },
        });
        return { success: true, widgetName: draft.widgetName, package: scoped };
    }

    /**
     * Install a draft the Checker passed (a plan build's Install step;
     * place_widget with a draft) — exactly the code that was checked, as
     * @ai-built/<name>. Refused when it was never written, didn't pass its
     * code checks, or the Checker hasn't passed this exact version.
     */
    async function installDraft({ name, edit = null } = {}) {
        const key = String(name || "").trim();
        const draft = drafts.get(key);
        if (!draft) {
            return {
                success: false,
                error: `There's no ${key} to install — build_widget writes it first.`,
            };
        }
        if (!draft.install) {
            return {
                success: false,
                error: `${key} was changed in the Widget Builder since the Builder wrote it — build it again with build_widget.`,
            };
        }
        // A change's draft installs only from that change's preview, and a
        // change installs only its own draft (consolidation Phase 3).
        const made = draft.install.edit || null;
        if (
            (made || edit) &&
            !(
                made &&
                edit &&
                made.package === edit.package &&
                made.mode === edit.mode
            )
        ) {
            return {
                success: false,
                error: made
                    ? `${key} is a change to ${made.package} — it's installed from its preview in the conversation.`
                    : `${key} wasn't built as this change — build it again.`,
            };
        }
        // Installed already: it's that widget now (never installed twice —
        // a newer version would be overwritten with this one).
        if (draft.installedAs) {
            return {
                success: true,
                widgetName: draft.installedAs,
                already: true,
            };
        }
        if (!draft.compile.ok || draft.problems.length) {
            return {
                success: false,
                error: `${key} didn't pass its checks — fix them and build it again.${
                    draft.problems.length
                        ? ` What's wrong: ${draft.problems.join("; ")}`
                        : ""
                }`,
            };
        }
        if (!draft.review || draft.review.verdict !== "PASSED") {
            return {
                success: false,
                error: `${key} hasn't passed the Checker yet — ask the Checker to check ${key}.`,
            };
        }
        const result = await buildWidget(
            {
                widgetName: draft.componentName,
                componentCode: draft.componentCode,
                configCode: draft.configCode,
                description: draft.install.description,
                selectedProvider: draft.install.selectedProvider,
                // A change (Phase 3): in place on the user's own package, or
                // a new widget made from it.
                ...(draft.install.updateOriginal
                    ? { updateOriginal: draft.install.updateOriginal }
                    : {}),
                ...(draft.install.remixMeta
                    ? { remixMeta: draft.install.remixMeta }
                    : {}),
            },
            { windows: deps.getWindows() }
        );
        if (!result || !result.success) {
            return {
                success: false,
                error: (result && result.error) || "The install failed.",
            };
        }
        const widgetName = result.widgetName || draft.install.scoped;
        if (draft.previousConfigCode != null) {
            previousConfigs.set(widgetName, draft.previousConfigCode);
        }
        if (draft.previousComponentCode != null) {
            previousComponents.set(widgetName, draft.previousComponentCode);
        }
        Object.defineProperty(draft, "installedAs", { value: widgetName });
        // What's installed is what was previewed — or the step says so, and
        // nothing says it's updated while other code runs. (Its code can't
        // be read: nothing to compare.)
        let now = null;
        try {
            now = await deps.readWidgetSources({
                widgetName,
                componentName: draft.componentName,
            });
        } catch (_) {
            now = null; // can't read it: nothing to compare
        }
        if (
            now &&
            now.success &&
            typeof now.componentCode === "string" &&
            now.componentCode.trim() !== draft.componentCode.trim()
        ) {
            return {
                success: false,
                widgetName,
                error: `${key} was installed, but the code it runs isn't the code you previewed — build it again.`,
            };
        }
        return { success: true, widgetName };
    }

    async function check({ name } = {}) {
        const widgetName = String(name || "").trim();
        if (!widgetName) return { success: false, error: "Which widget?" };
        if (widgetName.startsWith("draft:")) {
            const draft = drafts.get(widgetName);
            if (draft && reviewing) reviewing.set(widgetName, draft.stamp);
            return (
                draft || {
                    success: false,
                    error: `${widgetName} hasn't been written or checked yet.`,
                }
            );
        }
        const src = await deps.readWidgetSources({ widgetName });
        if (!src || !src.success) {
            return {
                success: false,
                error: (src && src.error) || `Couldn't read ${widgetName}.`,
            };
        }
        const compiled = await compile({
            widgetName: src.componentName,
            componentCode: src.componentCode,
            configCode: src.configCode,
        });
        return {
            success: true,
            widgetName,
            componentName: src.componentName,
            compile:
                compiled && compiled.success
                    ? { ok: true }
                    : {
                          ok: false,
                          error:
                              (compiled && compiled.error) || "didn't compile",
                      },
            problems: [
                ...codeProblems(src.componentCode, src.configCode || "", {
                    previousCode: previousComponents.get(widgetName) || null,
                    imports: true,
                }),
                ...(await liveCallProblems(
                    src.componentCode,
                    src.configCode || ""
                )),
            ],
            scorecard: scorecardSummary(src.componentCode),
            configCode: src.configCode || "",
            previousConfigCode: previousConfigs.has(widgetName)
                ? previousConfigs.get(widgetName)
                : null,
        };
    }

    /**
     * A Dash team Checker run (botController.run): when it reviews a draft
     * ("draft:<Name>" in its request), its verdict is kept with that draft —
     * unless the draft was checked again while it ran.
     */
    /**
     * A Checker run: its verdict is recorded on the draft it ran check_widget
     * on — only when it checked exactly one, and that draft hasn't changed
     * since (a verdict never lands on a draft named in the request but not
     * checked, nor authorizes a rewrite). `prompt` is the request (kept for
     * the callers; the check itself decides which draft).
     */
    async function reviewRun(prompt, run) {
        const outer = reviewing;
        const seen = new Map();
        reviewing = seen;
        let record;
        try {
            record = await run();
        } finally {
            reviewing = outer;
        }
        if (seen.size === 1) {
            const [[key, stamp]] = [...seen];
            const now = drafts.get(key);
            if (now && now.stamp === stamp) {
                Object.defineProperty(now, "review", {
                    value: {
                        verdict: verdictOf(record && record.output),
                        status: (record && record.status) || null,
                    },
                    configurable: true,
                });
            }
        }
        return record;
    }

    /**
     * May the Widget Builder install this? Only the exact code (and helper
     * files) that passed the code checks and the Checker — a remix's export
     * rename aside. checkerUnavailable: why the Checker couldn't review
     * (paused, not set up) — checked code then goes through, saying so.
     */
    function installAllowed({
        checkName,
        installName,
        componentCode,
        files = [],
        checkerUnavailable = null,
    } = {}) {
        const draft = drafts.get(`draft:${String(checkName || "")}`);
        if (!draft) {
            return {
                ok: false,
                error: "This widget hasn't been checked yet — wait for the check to finish.",
            };
        }
        if (!draft.compile.ok || draft.problems.length) {
            return {
                ok: false,
                error: "It didn't pass its checks — fix them first.",
            };
        }
        // The Builder may rename the default export (remix name; the
        // widget's own name over ComposedWidget) — every other byte must match.
        const unnamed = (code) =>
            String(code || "").replace(
                /(export\s+default\s+function\s+)[A-Za-z_$][\w$]*/,
                "$1__Widget__"
            );
        const sameCode =
            unnamed(componentCode) === unnamed(draft.componentCode);
        const sameHelpers =
            JSON.stringify(
                helperFiles(files, [checkName, installName], [componentCode])
            ) === JSON.stringify(draft.files);
        if (!sameCode || !sameHelpers) {
            return {
                ok: false,
                error: "The code changed after it was checked — wait for it to be checked again.",
            };
        }
        const verdict = draft.review && draft.review.verdict;
        if (verdict === "PASSED") return { ok: true, reviewSkipped: null };
        if (verdict !== "FAILED" && checkerUnavailable) {
            return { ok: true, reviewSkipped: String(checkerUnavailable) };
        }
        return {
            ok: false,
            error: "The Checker hasn't passed it yet — wait for its review, or use Check again.",
        };
    }

    /**
     * The short guide (DASH-201): the rules, the props of the components
     * the widget uses (generated from dash-react) and the closest example —
     * small enough to read inline, not a 68 KB file to grep. With a session
     * (the bot's run, from dash-core), build() in that session is allowed.
     */
    function guide({
        providers = [],
        components = [],
        live = null,
        session = null,
    } = {}) {
        const g = checks.buildWidgetGuide({ providers, components });
        const tools = {};
        for (const type of Array.isArray(providers) ? providers : []) {
            const known = checks.getKnownToolsForType(String(type));
            tools[type] = (known || []).map((t) => ({
                name: t.name,
                description: t.description || "",
                args: t.args || [],
            }));
        }
        if (session) noteGuided(String(session));
        // The user's live tools (what each takes), when the bot controller
        // has them — they win over the known list.
        return {
            rules: g.text,
            components: g.components,
            example: g.example,
            tools,
            live: live || {},
        };
    }

    /**
     * A checked draft's compiled code, for the user's preview before it's
     * installed (cell builds, consolidation Phase 2b): { success,
     * bundleSource, componentName, configCode } or { success: false, error }.
     */
    function previewDraft({ name } = {}) {
        const key = String(name || "").trim();
        const draft = drafts.get(key);
        if (!draft) {
            return {
                success: false,
                error: `${
                    key || "That draft"
                } isn't here any more — build it again.`,
            };
        }
        if (!draft.bundleSource) {
            return { success: false, error: "That draft didn't compile." };
        }
        return {
            success: true,
            bundleSource: draft.bundleSource,
            componentName: draft.componentName,
            // Its code, for the preview's Code and What changed (Phase 3).
            componentCode: draft.componentCode || "",
            configCode: draft.configCode || "",
        };
    }

    /** A draft's code, compiled or not — held to the user's choices. */
    function draftCode({ name } = {}) {
        const draft = drafts.get(String(name || "").trim());
        if (!draft) return { success: false, error: "That draft isn't here." };
        return {
            success: true,
            componentCode: draft.componentCode || "",
            configCode: draft.configCode || "",
        };
    }

    return {
        build,
        check,
        checkDraft,
        previewDraft,
        draftCode,
        installDraft,
        reviewRun,
        installAllowed,
        guide,
        useLiveTools,
    };
}

module.exports = {
    createTeamWidgetTools,
    codeProblems,
    configProblems,
    connectionProblems,
    settingTypeProblems,
    helperProblems,
    NOT_WIDGET_CODE,
    scorecardSummary,
    AI_SCOPE,
};

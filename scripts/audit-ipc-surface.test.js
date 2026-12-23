/**
 * audit-ipc-surface.test.js
 *
 * Tests the *parser and classifier* for the IPC-surface audit, not
 * the live codebase. Hand-fed source strings let us pin behavior on
 * each category independently, so the audit's classification is
 * reproducible regardless of how the live tree shifts. If a future
 * handler-registration pattern is added (e.g. a new
 * `registerHandler(...)` helper), update both this fixture and the
 * parser — the count divergence will be loud.
 */
"use strict";

const assert = require("node:assert");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { tempDir } = require("./testUtils/tempDir");

const {
    classifyEvent,
    parseInvokes,
    parseHandlers,
    parseHandlerMapFactories,
    parseHandlerMap,
    parseRegistrarCalls,
    parseRegistrar,
    findDashCoreSourceRoot,
    buildAuditTable,
    parseConstantDeclarations,
    resolveChannel,
    runCheck,
} = require("./audit-ipc-surface");

test("classifyEvent: invoke + no handler → 'dead'", () => {
    assert.strictEqual(
        classifyEvent({ hasInvoke: true, hasHandler: false }),
        "dead"
    );
});

test("classifyEvent: handler exists but no invoke → 'phantom'", () => {
    assert.strictEqual(
        classifyEvent({ hasInvoke: false, hasHandler: true }),
        "phantom"
    );
});

test("classifyEvent: widgetId + gate-in-handler → 'gated'", () => {
    assert.strictEqual(
        classifyEvent({
            hasInvoke: true,
            hasHandler: true,
            handlerHasWidgetId: true,
            handlerHasGateRef: true,
            delegateHasGateRef: false,
        }),
        "gated"
    );
});

test("classifyEvent: widgetId + gate-in-delegate → 'gated'", () => {
    // The MCP/fs case: handler is a thin pass-through that hands off to
    // a controller method whose body has the gate. The audit must
    // recognize this or it will misclassify every Phase 1 + Phase 2
    // surface as ungated.
    assert.strictEqual(
        classifyEvent({
            hasInvoke: true,
            hasHandler: true,
            handlerHasWidgetId: true,
            handlerHasGateRef: false,
            delegateHasGateRef: true,
        }),
        "gated"
    );
});

test("classifyEvent: widgetId but neither gate ref → 'widget-passthru'", () => {
    // Most dangerous case: the handler accepts widgetId, suggesting
    // per-widget scoping, but no gate is reachable. Classify
    // distinctly so reviewers see it apart from generic 'system'.
    assert.strictEqual(
        classifyEvent({
            hasInvoke: true,
            hasHandler: true,
            handlerHasWidgetId: true,
            handlerHasGateRef: false,
            delegateHasGateRef: false,
        }),
        "widget-passthru"
    );
});

test("classifyEvent: handler without widgetId → 'system'", () => {
    assert.strictEqual(
        classifyEvent({
            hasInvoke: true,
            hasHandler: true,
            handlerHasWidgetId: false,
            handlerHasGateRef: false,
            delegateHasGateRef: false,
        }),
        "system"
    );
});

test("parseInvokes: extracts both constants and inline-string channels", () => {
    const src = `
    const { CH_ONE, CH_TWO } = require("../events");
    const api = {
      first: () => ipcRenderer.invoke(CH_ONE, {}),
      second: (x) => ipcRenderer.invoke(CH_TWO, { x }),
      thirdly: () => ipcRenderer.invoke("inline-string-channel"),
      fourth: () => ipcRenderer.invoke('single-quoted'),
    };
  `;
    const out = parseInvokes(src);
    // Each entry: { displayName, value, isLiteral }
    const byDisplay = Object.fromEntries(out.map((e) => [e.displayName, e]));
    assert.deepStrictEqual(Object.keys(byDisplay).sort(), [
        "CH_ONE",
        "CH_TWO",
        "inline-string-channel",
        "single-quoted",
    ]);
    assert.strictEqual(byDisplay.CH_ONE.isLiteral, false);
    assert.strictEqual(byDisplay["inline-string-channel"].isLiteral, true);
    assert.strictEqual(
        byDisplay["inline-string-channel"].value,
        "inline-string-channel"
    );
    assert.strictEqual(byDisplay["single-quoted"].value, "single-quoted");
});

test("parseInvokes: resolves constant value via the constant map", () => {
    const src = `ipcRenderer.invoke(THEME_LIST, { appId });`;
    const constMap = new Map([["THEME_LIST", "theme-list"]]);
    const out = parseInvokes(src, constMap);
    assert.strictEqual(out.length, 1);
    assert.strictEqual(out[0].displayName, "THEME_LIST");
    assert.strictEqual(out[0].value, "theme-list");
    assert.strictEqual(out[0].isLiteral, false);
});

test("parseConstantDeclarations: builds name→value map from events file", () => {
    const src = `
    const FOO = "foo-channel";
    const BAR = 'bar-channel';
    const BAZ = "baz-channel-complete";
    module.exports = { FOO, BAR, BAZ };
  `;
    const map = parseConstantDeclarations(src);
    assert.strictEqual(map.get("FOO"), "foo-channel");
    assert.strictEqual(map.get("BAR"), "bar-channel");
    assert.strictEqual(map.get("BAZ"), "baz-channel-complete");
});

test("resolveChannel: prefers constant displayName over literal when same value", () => {
    // Audit display rule: when invoke side uses a constant and handler
    // side uses an inline string with the same value, the table shows
    // the constant name (more readable for the operator).
    const invoke = {
        displayName: "THEME_LIST",
        value: "theme-list",
        isLiteral: false,
    };
    const handler = {
        displayName: "theme-list",
        value: "theme-list",
        isLiteral: true,
    };
    assert.strictEqual(
        resolveChannel(invoke, handler).displayName,
        "THEME_LIST"
    );
});

test("parseHandlers: extracts both constants and inline-string handlers", () => {
    const src = `
    logger.loggedHandle(CH_ONE, (e, message) => {
      const { widgetId, filename } = message;
      return _runFsGate(getSenderWindow(e), "saveToFile", widgetId);
    });
    ipcMain.handle(CH_TWO, (e, message) => {
      return doInternalThing(message.foo);
    });
    logger.loggedHandle("theme-list", (e, message) => {
      return listThemesForApplication(getSenderWindow(e), message.appId);
    });
    ipcMain.handle('client-cache-invalidate', async (e, { appId }) => {
      return { success: true };
    });
  `;
    const out = parseHandlers(src);
    const byDisplay = Object.fromEntries(out.map((h) => [h.displayName, h]));
    assert.deepStrictEqual(Object.keys(byDisplay).sort(), [
        "CH_ONE",
        "CH_TWO",
        "client-cache-invalidate",
        "theme-list",
    ]);
    assert.strictEqual(byDisplay.CH_ONE.handlerHasWidgetId, true);
    assert.strictEqual(byDisplay.CH_ONE.handlerHasGateRef, true);
    assert.strictEqual(byDisplay.CH_TWO.handlerHasWidgetId, false);
    assert.strictEqual(byDisplay["theme-list"].isLiteral, true);
    assert.strictEqual(byDisplay["theme-list"].value, "theme-list");
    assert.strictEqual(
        byDisplay["client-cache-invalidate"].value,
        "client-cache-invalidate"
    );
});

test("parseHandlers: handler body slice respects nesting", () => {
    const src = `
    logger.loggedHandle(CH_NESTED, (e, message) =>
      saveToFile(
        getSenderWindow(e),
        message.data,
        message.filename,
        message.append,
        message.returnEmpty,
        message.widgetId,
      ),
    );
  `;
    const out = parseHandlers(src);
    assert.strictEqual(out.length, 1);
    assert.strictEqual(out[0].handlerHasWidgetId, true);
});

test("parseHandlers: handler body for inline-string channel slices correctly", () => {
    const src = `
    ipcMain.handle("client-cache-invalidate", async (e, { appId, providerName }) => {
      clientCache.invalidate(appId, providerName);
      responseCache.clear();
      return { success: true };
    });
  `;
    const out = parseHandlers(src);
    assert.strictEqual(out.length, 1);
    assert.strictEqual(out[0].displayName, "client-cache-invalidate");
    assert.strictEqual(out[0].handlerHasWidgetId, false);
    assert.strictEqual(out[0].handlerHasGateRef, false);
});

test("parseHandlers: extracts the delegate function (skips getSenderWindow)", () => {
    const src = `
    logger.loggedHandle(CH_DELEGATE, (e, message) =>
      mcpController.callTool(getSenderWindow(e), message.serverName, message.widgetId)
    );
  `;
    const out = parseHandlers(src);
    assert.strictEqual(out.length, 1);
    assert.strictEqual(
        out[0].delegate,
        "callTool",
        "qualified call form: prefer the method name over the module"
    );
});

test("parseHandlers: bareword delegate", () => {
    const src = `
    logger.loggedHandle(CH_BARE, (e, message) =>
      saveToFile(getSenderWindow(e), message.data, message.widgetId)
    );
  `;
    const out = parseHandlers(src);
    assert.strictEqual(out[0].delegate, "saveToFile");
});

test("parseHandlers: resolves constant displayName via the constant map", () => {
    const src = `logger.loggedHandle(THEME_LIST, (e, m) => listThemesForApplication(getSenderWindow(e), m.appId));`;
    const constMap = new Map([["THEME_LIST", "theme-list"]]);
    const out = parseHandlers(src, constMap);
    assert.strictEqual(out.length, 1);
    assert.strictEqual(out[0].displayName, "THEME_LIST");
    assert.strictEqual(out[0].value, "theme-list");
    assert.strictEqual(out[0].isLiteral, false);
});

// ---- runCheck (CI regression-gate mode) ------------------------------

test("runCheck: current ⊆ allowlist → no findings, no warnings", () => {
    const rows = [
        { channel: "FOO", classification: "dead" },
        { channel: "bar-pass", classification: "widget-passthru" },
        { channel: "BAZ_OK", classification: "system" }, // not concerning
        { channel: "QUX_GATED", classification: "gated" }, // not concerning
    ];
    const allowlist = {
        dead: ["FOO"],
        "widget-passthru": ["bar-pass"],
        phantom: [],
    };
    const result = runCheck(rows, allowlist);
    assert.deepStrictEqual(result.newFindings, []);
    assert.deepStrictEqual(result.staleAllowlist, []);
});

test("runCheck: new dead entry not in allowlist → flagged as finding", () => {
    const rows = [
        { channel: "EXISTING_DEAD", classification: "dead" },
        { channel: "NEW_DEAD", classification: "dead" },
    ];
    const allowlist = {
        dead: ["EXISTING_DEAD"],
        "widget-passthru": [],
        phantom: [],
    };
    const result = runCheck(rows, allowlist);
    assert.strictEqual(result.newFindings.length, 1);
    assert.strictEqual(result.newFindings[0].channel, "NEW_DEAD");
    assert.strictEqual(result.newFindings[0].classification, "dead");
});

test("runCheck: new widget-passthru entry → flagged", () => {
    const rows = [
        { channel: "new-passthru", classification: "widget-passthru" },
    ];
    const allowlist = { dead: [], "widget-passthru": [], phantom: [] };
    const result = runCheck(rows, allowlist);
    assert.strictEqual(result.newFindings.length, 1);
    assert.strictEqual(result.newFindings[0].channel, "new-passthru");
});

test("runCheck: stale allowlist entry (channel no longer concerning) → warning, not finding", () => {
    // Allowlist says "FOO is dead", but current state shows it as gated.
    // That's an improvement; we warn so the developer can refresh the
    // allowlist, but we don't fail.
    const rows = [{ channel: "FOO", classification: "gated" }];
    const allowlist = { dead: ["FOO"], "widget-passthru": [], phantom: [] };
    const result = runCheck(rows, allowlist);
    assert.deepStrictEqual(result.newFindings, []);
    assert.strictEqual(result.staleAllowlist.length, 1);
    assert.strictEqual(result.staleAllowlist[0].channel, "FOO");
    assert.strictEqual(result.staleAllowlist[0].allowlistedAs, "dead");
    assert.strictEqual(result.staleAllowlist[0].nowClassifiedAs, "gated");
});

test("runCheck: stale allowlist entry (channel removed entirely) → warning", () => {
    // Allowlist references a channel that no longer appears at all
    // (api was deleted; gate still has the entry).
    const rows = [];
    const allowlist = {
        dead: ["GONE_CHANNEL"],
        "widget-passthru": [],
        phantom: [],
    };
    const result = runCheck(rows, allowlist);
    assert.deepStrictEqual(result.newFindings, []);
    assert.strictEqual(result.staleAllowlist.length, 1);
    assert.strictEqual(result.staleAllowlist[0].channel, "GONE_CHANNEL");
    assert.strictEqual(result.staleAllowlist[0].nowClassifiedAs, null);
});

test("runCheck: missing allowlist class falls back to empty list", () => {
    const rows = [{ channel: "X", classification: "phantom" }];
    const allowlist = { dead: [], "widget-passthru": [] }; // no "phantom" key
    const result = runCheck(rows, allowlist);
    assert.strictEqual(result.newFindings.length, 1);
    assert.strictEqual(result.newFindings[0].channel, "X");
});

test("runCheck: ignores `system` and `gated` classifications", () => {
    // Concerning classes are dead/widget-passthru/phantom only.
    // New `system` entries (most ordinary feature work) should not
    // trip the gate.
    const rows = [
        { channel: "NEW_SYSTEM", classification: "system" },
        { channel: "NEW_GATED", classification: "gated" },
    ];
    const allowlist = { dead: [], "widget-passthru": [], phantom: [] };
    const result = runCheck(rows, allowlist);
    assert.deepStrictEqual(result.newFindings, []);
});

// --- Handlers registered in a loop over a dash-core map (DASH-265) ---

const FLOW_CONSTANTS = new Map([
    ["FLOWS_PICK_FOLDER", "flows-pick-folder"],
    ["JOBS_AHEAD", "jobs-ahead"],
    ["JOBS_STEP_LOG", "jobs-step-log"],
]);

test("parseInvokes: namespaced constant (E.X) resolves", () => {
    const src = `
        const E = require("../events/flowEvents");
        const x = () => ipcRenderer.invoke(E.JOBS_AHEAD, { jobId });
    `;
    const out = parseInvokes(src, FLOW_CONSTANTS);
    assert.deepStrictEqual(out, [
        { displayName: "JOBS_AHEAD", value: "jobs-ahead", isLiteral: false },
    ]);
});

test("parseInvokes: calls through a local invoke wrapper count", () => {
    const src = `
        const call = (channel, msg = {}) => ipcRenderer.invoke(channel, msg);
        const api = {
            pickFolder: (opts = {}) => call(E.FLOWS_PICK_FOLDER, opts),
            other: () => recall(E.JOBS_AHEAD),
        };
    `;
    const out = parseInvokes(src, FLOW_CONSTANTS);
    assert.deepStrictEqual(
        out.map((o) => o.value),
        ["flows-pick-folder"]
    );
});

test("parseHandlerMapFactories: finds a map registered in a loop", () => {
    const src = `
        for (const [channel, handle] of Object.entries(
            flowHandlers({ dialog, getMainWindow: () => mainWindow })
        )) {
            logger.loggedHandle(channel, (e, msg) => handle(msg || {}));
        }
        // A loop that doesn't register its key is not one.
        for (const [k, v] of Object.entries(otherMap())) {
            console.log(k, v);
        }
    `;
    assert.deepStrictEqual(parseHandlerMapFactories(src), ["flowHandlers"]);
});

test("parseHandlerMap: reads computed keys, bodies and delegates", () => {
    const src = `
        const E = require("../events/flowEvents");
        function flowHandlers({ dialog = null, getMainWindow = () => null } = {}) {
            const pick = async (properties) => dialog.showOpenDialog({ properties });
            return {
                [E.FLOWS_PICK_FOLDER]: async (m) => {
                    const p = await pick(m.file ? ["openFile"] : ["openDirectory"], "a, b");
                    return p ? { path: p } : { canceled: true };
                },
                [E.JOBS_STEP_LOG]: (m) =>
                    require("../controller/botController").jobStepLog(m.jobId, m.stepId),
                [E.JOBS_AHEAD]: (m) => gateToolCall(m.widgetId),
                [E.NOT_A_CHANNEL]: () => null,
            };
        }
    `;
    const out = parseHandlerMap(src, "flowHandlers", FLOW_CONSTANTS);
    assert.deepStrictEqual(
        out.map((h) => [h.displayName, h.value, h.delegate]),
        [
            ["FLOWS_PICK_FOLDER", "flows-pick-folder", "pick"],
            ["JOBS_STEP_LOG", "jobs-step-log", "jobStepLog"],
            ["JOBS_AHEAD", "jobs-ahead", "gateToolCall"],
        ]
    );
    assert.strictEqual(out[1].handlerHasWidgetId, false);
    assert.strictEqual(out[2].handlerHasWidgetId, true);
    assert.strictEqual(out[2].handlerHasGateRef, true);
});

test("parseHandlerMap: source without the factory → no handlers", () => {
    const src = `function somethingElse() { return { [E.JOBS_AHEAD]: () => 1 }; }`;
    assert.deepStrictEqual(
        parseHandlerMap(src, "flowHandlers", FLOW_CONSTANTS),
        []
    );
});

test("parseHandlers: a channel read off the file's own object resolves", () => {
    const src = `
        const CHANNELS = {
            STATUS: "connectors:status",
            RUN_ACTION: 'connectors:run-action',
        };
        ipcMain.handle(CHANNELS.STATUS, () => host.status());
        ipcMain.handle(
            CHANNELS.RUN_ACTION,
            (_e, m) => gateToolCall(m.widgetId),
        );
        ipcMain.handle(E.JOBS_AHEAD, () => ahead());
    `;
    const out = parseHandlers(src, FLOW_CONSTANTS);
    assert.deepStrictEqual(
        out.map((h) => [h.displayName, h.value]),
        [
            ["connectors:status", "connectors:status"],
            ["connectors:run-action", "connectors:run-action"],
            ["JOBS_AHEAD", "jobs-ahead"],
        ]
    );
    assert.strictEqual(out[1].handlerHasWidgetId, true);
    assert.strictEqual(out[1].handlerHasGateRef, true);
});

test("parseRegistrarCalls: finds functions handed ipcMain.handle", () => {
    const src = `
        require("./skillController").registerSkillHandlers(
            (channel, fn) => ipcMain.handle(channel, fn),
            ctl,
        );
        registerWithLogger((c, f) => logger.loggedHandle(c, f));
        // Not a registration: it registers something else, or nothing.
        list.forEach((channel, fn) => console.log(channel, fn));
        registerSwapped((channel, fn) => ipcMain.handle(fn, channel));
    `;
    assert.deepStrictEqual(parseRegistrarCalls(src), [
        "registerSkillHandlers",
        "registerWithLogger",
    ]);
});

test("parseRegistrar: reads what a function registers through its first parameter", () => {
    const src = `
        function other(handle) { handle(FLOWS_PICK_FOLDER, () => 1); }
        function registerJobs(handle, ctl) {
            handle(JOBS_AHEAD, (_e, msg) => ctl.ahead(msg && msg.jobId));
            handle(JOBS_STEP_LOG, (_e, msg) => gateToolCall(msg.widgetId));
            ctl.handle(FLOWS_PICK_FOLDER, () => 1);
        }
    `;
    const out = parseRegistrar(src, "registerJobs", FLOW_CONSTANTS);
    assert.deepStrictEqual(
        out.map((h) => [h.value, h.delegate, h.handlerHasGateRef]),
        [
            ["jobs-ahead", "ahead", false],
            ["jobs-step-log", "gateToolCall", true],
        ]
    );
    assert.deepStrictEqual(parseRegistrar(src, "nope", FLOW_CONSTANTS), []);
});

// A small dash-electron with a linked dash-core that has no dist/.
function tempRepos({ wired }) {
    const root = tempDir("zz-ipc-audit-");
    const core = path.join(root, "core");
    const app = path.join(root, "app");
    const write = (file, text) => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
    };
    write(
        path.join(core, "electron/events/xEvents.js"),
        `const X_LIST = "x-list";`
    );
    write(
        path.join(core, "electron/api/xApi.js"),
        `const api = { list: () => ipcRenderer.invoke(X_LIST) };`
    );
    write(
        path.join(core, "electron/controller/x.js"),
        `function registerX(handle, ctl) { handle(X_LIST, () => ctl.list()); }`
    );
    write(
        path.join(core, "electron/controller/setup.js"),
        wired
            ? `registerX((channel, fn) => ipcMain.handle(channel, fn), ctl);`
            : ``
    );
    write(path.join(app, "public/electron.js"), "");
    fs.mkdirSync(path.join(app, "node_modules/@trops"), { recursive: true });
    fs.symlinkSync(core, path.join(app, "node_modules/@trops/dash-core"));
    return { app, core };
}

test("buildAuditTable: a register function counts only when it's handed ipcMain.handle", () => {
    const on = tempRepos({ wired: true });
    const off = tempRepos({ wired: false });
    const of = ({ app, core }) =>
        buildAuditTable(app, core).map((r) => [r.channel, r.classification]);
    assert.deepStrictEqual(of(on), [["X_LIST", "system"]]);
    assert.deepStrictEqual(of(off), [["X_LIST", "dead"]]);
});

test("findDashCoreSourceRoot: a linked dash-core that isn't built is still found", () => {
    const { app, core } = tempRepos({ wired: true });
    assert.strictEqual(findDashCoreSourceRoot(app), fs.realpathSync(core));
});

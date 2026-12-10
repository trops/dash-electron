"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { applyE2eHidden, isHidden } = require("./e2eHidden");

function fakes() {
    const calls = [];
    class BrowserWindow {
        constructor() {
            this.visible = false;
        }
        isVisible() {
            return this.visible;
        }
        show() {
            calls.push("show");
            this.visible = true;
        }
        showInactive() {
            calls.push("showInactive");
            this.visible = true;
        }
        focus() {
            calls.push("focus");
        }
        moveTop() {
            calls.push("moveTop");
        }
    }
    const app = {
        focus: () => calls.push("app.focus"),
        setActivationPolicy: (p) => calls.push(`policy:${p}`),
        dock: { hide: () => calls.push("dock.hide") },
        on: (ev) => calls.push(`on:${ev}`),
    };
    return { calls, app, BrowserWindow };
}

describe("DASH_E2E_HIDDEN", () => {
    it("off: nothing changes", () => {
        const { calls, app, BrowserWindow } = fakes();
        assert.equal(applyE2eHidden({ app, BrowserWindow, env: {} }), false);
        const w = new BrowserWindow();
        w.show();
        w.focus();
        assert.deepEqual(calls, ["show", "focus"]);
        assert.equal(isHidden({ DASH_E2E_HIDDEN: "0" }), false);
    });

    it("on: windows show inactive and never take focus; no Dock icon", () => {
        const { calls, app, BrowserWindow } = fakes();
        assert.equal(
            applyE2eHidden({
                app,
                BrowserWindow,
                env: { DASH_E2E_HIDDEN: "1" },
                platform: "darwin",
            }),
            true
        );
        assert.deepEqual(calls.splice(0), [
            "policy:accessory",
            "dock.hide",
            "on:browser-window-created",
        ]);
        const w = new BrowserWindow();
        w.show();
        w.show();
        w.focus();
        w.moveTop();
        app.focus();
        assert.deepEqual(calls, ["showInactive"]);
        assert.equal(w.isVisible(), true);
    });
});

/**
 * e2eHidden.js — e2e runs that never take the screen (DASH-321).
 *
 * With DASH_E2E_HIDDEN=1 the app opens every window without focus: no Dock
 * icon, never the frontmost app, windows shown inactive (so they still
 * paint and Playwright screenshots work) and never focused. The person at
 * the computer keeps typing while the flow suite runs.
 *
 * Off (unset), nothing changes.
 */
"use strict";

const isHidden = (env = process.env) => env.DASH_E2E_HIDDEN === "1";

/**
 * Apply it before any window is made (top of the main process). Returns
 * whether it's on.
 * @param {{ app, BrowserWindow, env?, platform? }} deps
 */
function applyE2eHidden({
    app,
    BrowserWindow,
    env = process.env,
    platform = process.platform,
}) {
    if (!isHidden(env)) return false;
    const proto = BrowserWindow && BrowserWindow.prototype;
    if (proto) {
        // show() activates the app and makes the window key; showInactive()
        // puts it on screen behind whatever has focus.
        proto.show = function show() {
            if (!this.isVisible()) this.showInactive();
        };
        proto.focus = function focus() {};
        proto.moveTop = function moveTop() {};
    }
    if (app) {
        app.focus = function focus() {};
        if (platform === "darwin") {
            // An accessory app has no Dock icon and isn't made frontmost.
            if (typeof app.setActivationPolicy === "function")
                app.setActivationPolicy("accessory");
            if (app.dock && typeof app.dock.hide === "function")
                app.dock.hide();
        }
        // A window made with show: true (the default) shows as it's made:
        // put focus straight back where it was.
        if (typeof app.on === "function" && platform === "darwin") {
            app.on("browser-window-created", (_e, win) => {
                if (win && typeof win.blur === "function") win.blur();
            });
        }
    }
    return true;
}

module.exports = { isHidden, applyE2eHidden };

"use strict";

/**
 * profileRestart.cjs — restarts Dash into another profile's folder
 * (dash-core docs/requirements/prd/dash-profiles.md, US-6, step 1).
 *
 * switchTo() only asks Dash to quit, the usual way: the questions about
 * running bots still come first. The choice is saved and the restart booked
 * as the last thing before Dash closes, so a cancelled quit changes nothing
 * and a later, ordinary quit never brings Dash back.
 *
 * Three ways back up:
 *   - normally, app.relaunch()
 *   - an update is waiting: the updater restarts Dash itself. A second
 *     restart would start the old copy while it's being replaced.
 *   - from source (npm run dev:profiles): exit with DASH_RESTART_CODE, and
 *     scripts/dev-electron.js starts Dash again. app.relaunch() would end
 *     the npm script, and the page's dev server with it.
 */

function createProfileRestart({
    app,
    folders,
    env = process.env,
    updateReady = () => false,
    installUpdate = () => {},
    onError = () => {},
}) {
    let wanted = null;
    let more = {};
    let byUpdater = false;
    let listening = false;

    function beforeClosing() {
        if (wanted === null) return;
        const id = wanted;
        wanted = null;
        try {
            folders.openNext(id, { deleting: more.remove });
            if (more.lastThing) more.lastThing();
        } catch (e) {
            // Dash is already closing: come back in the profile it was in.
            onError(e);
        }
        folders.restoreEnv(env);
        if (byUpdater) return;
        const code = Number(env.DASH_RESTART_CODE);
        if (code) app.exit(code);
        else app.relaunch();
    }

    return {
        /**
         * Quit, then open profile `id`. Throws when it can't be opened.
         * @param {{ again?: boolean, remove?: string,
         *   lastThing?: () => void }} [opts]
         *   again: restart even when it's the open one
         *   remove: the open profile's id, to delete it once `id` is open
         *   lastThing: done as Dash closes, before the restart
         */
        switchTo(id, opts = {}) {
            folders.assertCanOpen(id);
            if (!opts.again && folders.current().id === id) return false;
            wanted = id;
            more = opts;
            byUpdater = !env.DASH_RESTART_CODE && !!updateReady();
            // Added now, not at startup, so it runs after the handlers that
            // save things on the way out.
            if (!listening) {
                listening = true;
                app.on("will-quit", beforeClosing);
            }
            if (byUpdater) installUpdate();
            else app.quit();
            return true;
        },
        /** The quit was cancelled: stay in this profile. */
        cancel() {
            wanted = null;
            more = {};
            byUpdater = false;
        },
    };
}

module.exports = { createProfileRestart };

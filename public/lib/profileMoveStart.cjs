"use strict";

/**
 * profileMoveStart.cjs — the start that moves today's profiles into their
 * own folders (profileMove.cjs), then restarts Dash. It's part of an
 * update, so it asks nothing.
 *
 * Saved answers and jobs can only be opened once the app is ready, and by
 * then Dash's stores have their files open. So that start does nothing else.
 */

const folders = require("./profileFolders.cjs");
const profileMove = require("./profileMove.cjs");
const { openMoveWindow } = require("./profileMoveWindow.cjs");

/** Lets the window draw before the next part, which holds everything up. */
const breathe = () => new Promise((r) => setTimeout(r, 20));

/** Runs the parts one by one, and says how far it is. */
async function inParts(parts, progress) {
    for (;;) {
        const { done, value } = parts.next();
        if (done) return value;
        await progress(value);
        await breathe();
    }
}

/**
 * @returns {boolean} true: this start is the move's; load nothing more
 */
function moveFirst({
    app,
    dialog,
    env = process.env,
    safeStorage = () => require("electron").safeStorage,
    openWindow = () => openMoveWindow(require("electron").BrowserWindow),
}) {
    // Inherited from the start before this one: each start decides again.
    delete env.DASH_PROFILES_AS_BEFORE;
    if (!folders.isOn(env)) return false;
    const root = app.getPath("userData");
    const version = app.getVersion();
    const todo = profileMove.needed(root, version);
    if (todo === "old") env.DASH_PROFILES_AS_BEFORE = "1";
    if (todo !== "move" && todo !== "finish") return false;
    if (todo === "move" && !profileMove.hasProfiles(root)) {
        folders.writeIndex(root, {
            active: "default",
            profiles: [],
            ticks: {},
        });
        return false;
    }

    const restart = () => {
        const code = Number(env.DASH_RESTART_CODE);
        if (code) return app.exit(code);
        app.relaunch();
        return app.exit(0);
    };
    /** Until it's done, or the user opens Dash as it was. */
    async function run(win) {
        const again = () =>
            inParts(
                profileMove.moveInParts({
                    root,
                    version,
                    safeStorage: safeStorage(),
                }),
                win.progress
            );
        let result =
            todo === "finish"
                ? profileMove.finish(root, version)
                : await again();
        while (!result.ok) {
            console.error("[profiles] the move failed:", result.problem);
            if ((await win.failed()) !== "again") return;
            await win.progress(0);
            result = await again();
        }
        await win.progress(1);
    }
    app.whenReady()
        .then(openWindow)
        .then(async (win) => {
            await win.progress(0);
            await run(win);
            return restart();
        })
        .catch((e) => {
            // Not even what there was could be put back (a full disk, say).
            // A restart now would meet the same: the next start carries on.
            dialog.showErrorBox(
                "Your profiles couldn't be moved",
                `Nothing is lost. Dash carries on with it the next time you open it.\n\n${e.message}`
            );
            return app.exit(1);
        });
    return true;
}

module.exports = { moveFirst };

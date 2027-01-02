"use strict";

/**
 * closeQuestions.cjs — what Dash asks, and waits for, before it closes:
 * to quit (US-018 AC6) or to open another profile (dash-core
 * docs/requirements/prd/dash-profiles.md, US-6 step 2).
 *
 * Every wait ends with the pages saving: a conversation is saved a moment
 * after its answer arrives, and Dash used to close in that moment.
 */

// Set by dash-core (src/utils/unsavedWork.js); an older one has none.
const ALL_SAVED = "globalThis.__dashAllSaved ? __dashAllSaved() : true";

function createCloseQuestions({
    dialog,
    botController,
    getMainWindow,
    getWindows,
    warn = () => {},
    saveWaitMs = 6000,
}) {
    // The choice being carried out: a later one (Quit, while a switch waits
    // for the bots) takes its place.
    let latest = 0;

    /** Show `opts` over the main window; the button's number. */
    function ask(opts) {
        const win = getMainWindow();
        return win && !win.isDestroyed()
            ? dialog.showMessageBoxSync(win, opts)
            : dialog.showMessageBoxSync(opts);
    }

    /** Everything closing would cut off: [{ id, name }]. */
    function working() {
        try {
            // A dash-core from before listWorking: the running bots, at least.
            return (
                (botController.listWorking
                    ? botController.listWorking()
                    : botController.listRunning()) || []
            );
        } catch (err) {
            warn("[bots] what's running can't be read", err.message);
            return [];
        }
    }

    return {
        ask,
        working,

        /**
         * Ask about the bots at work. Synchronous, so a `before-quit`
         * handler can still hold the quit.
         * @param {{ verb: string, detail: (names: string[]) => string }} say
         * @returns {"none"|"stop"|"wait"|"cancel"}
         */
        askAboutBots({ verb, detail }) {
            const names = working().map((w) => w.name);
            if (!names.length) return "none";
            const choice = ask({
                type: "warning",
                buttons: [
                    `Stop them and ${verb}`,
                    `${verb[0].toUpperCase()}${verb.slice(1)} when they finish`,
                    "Cancel",
                ],
                defaultId: 1,
                cancelId: 2,
                title: "Bots are running",
                message:
                    names.length === 1
                        ? `${names[0]} is still running.`
                        : `${names.length} bots are still running.`,
                detail: detail(names),
            });
            return ["stop", "wait"][choice] || "cancel";
        },

        /**
         * Carry the answer out, then let the pages save.
         * @param {"none"|"stop"|"wait"} choice
         * @returns {Promise<boolean>} false when a later choice took over
         */
        async settle(choice) {
            latest += 1;
            const mine = latest;
            try {
                if (choice === "stop") await botController.interruptAll();
                if (choice === "wait") await botController.whenIdle();
            } catch (err) {
                warn("[bots] stopping or waiting failed", err.message);
            }
            if (mine !== latest) return false;
            await this.savePages();
            return mine === latest;
        },

        /** Wait for each window to save what it holds, `saveWaitMs` at most. */
        async savePages() {
            let timer = null;
            const late = new Promise((resolve) => {
                timer = setTimeout(() => resolve("late"), saveWaitMs);
            });
            const saves = getWindows()
                .filter((w) => w && !w.isDestroyed())
                .map((w) =>
                    w.webContents
                        .executeJavaScript(ALL_SAVED, true)
                        .catch((err) => {
                            warn("[close] a page can't save", err.message);
                        })
                );
            const done = await Promise.race([Promise.all(saves), late]);
            clearTimeout(timer);
            if (done === "late") warn("[close] a page took too long to save");
        },

        /** Does the open dashboard have unsaved edits? */
        async hasUnsavedEdits() {
            const win = getMainWindow();
            if (!win || win.isDestroyed()) return false;
            try {
                return !!(await win.webContents.executeJavaScript(
                    "Boolean(globalThis.__dashboardIsDirty)",
                    true
                ));
            } catch (err) {
                warn("[unsaved-guard] check failed", err.message);
                return false;
            }
        },
    };
}

module.exports = { createCloseQuestions };

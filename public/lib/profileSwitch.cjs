"use strict";

/**
 * profileSwitch.cjs — switches profile, asking first (dash-core
 * docs/requirements/prd/dash-profiles.md, US-6 step 2).
 *
 * Everything is asked and waited for before the quit starts: a quit can
 * only be held while its handler is synchronous, and reading the page isn't.
 *   1. Unsaved dashboard edits: Keep editing, or discard them.
 *   2. Bots at work: wait for them, stop them, or cancel.
 *   3. Edits made while waiting: asked about again.
 * Then profileRestart.cjs quits and opens the other profile.
 */

function createProfileSwitch({
    questions,
    folders,
    restart,
    // Let the quit through without its own questions; (false) takes it back.
    allowQuit,
}) {
    async function keepsEditing(name) {
        if (!(await questions.hasUnsavedEdits())) return false;
        return (
            questions.ask({
                type: "warning",
                buttons: ["Discard changes and switch", "Keep editing"],
                defaultId: 1,
                cancelId: 1,
                title: "Unsaved changes",
                message: "You have unsaved dashboard edits.",
                detail: `Switching to ${name} now will discard them.`,
            }) !== 0
        );
    }

    return {
        /**
         * @param {string} id  the profile to open
         * @returns {Promise<boolean>} true when Dash is closing to open it;
         *   throws when it can't be opened
         */
        async switchTo(id) {
            folders.assertCanOpen(id);
            if (folders.current().id === id) return false;
            const { name } = folders.list().find((p) => p.id === id);

            if (await keepsEditing(name)) return false;
            const choice = questions.askAboutBots({
                verb: "switch",
                detail: (names) =>
                    `${
                        names.length > 1 ? `${names.join(", ")}.\n\n` : ""
                    }Dash restarts to open ${name}. If you stop ${
                        names.length > 1 ? "them" : "it"
                    } now, finished steps are kept. You can run the job again when you come back.`,
            });
            if (choice === "cancel") return false;
            if (!(await questions.settle(choice))) return false;
            // The wait can be long: there may be new edits.
            if (choice === "wait" && (await keepsEditing(name))) return false;

            allowQuit(true);
            try {
                return restart.switchTo(id);
            } catch (err) {
                allowQuit(false);
                throw err;
            }
        },
    };
}

module.exports = { createProfileSwitch };

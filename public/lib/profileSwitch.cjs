"use strict";

/**
 * profileSwitch.cjs — opens another profile, once the bots at work are done
 * or stopped (dash-core docs/requirements/prd/dash-profiles.md, US-6 step 2).
 *
 * Everything is asked before this: dash-core's windows ask about unsaved
 * dashboard edits and running bots, and follow the wait through state().
 * Nothing quits until the wait is over: a quit can only be held while its
 * handler is synchronous. Then profileRestart.cjs quits and opens the other
 * profile.
 */

function createProfileSwitch({
    questions,
    folders,
    restart,
    // Let the quit through without its own questions; (false) takes it back.
    allowQuit,
    onError = () => {},
}) {
    // The switch under way: { to: { id, name }, more, tries }.
    let now = null;

    async function carryOut(choice) {
        const mine = now;
        const turn = ++mine.tries;
        try {
            const goOn = await questions.settle(choice);
            // Cancelled, or another switch or Stop took its place.
            if (now !== mine || mine.tries !== turn) return;
            if (!goOn) {
                // Dash is quitting for good.
                now = null;
                return;
            }
            allowQuit(true);
            restart.switchTo(mine.to.id, mine.more);
        } catch (err) {
            if (now === mine) now = null;
            allowQuit(false);
            onError(err);
        }
    }

    function begin(id, choice, more = {}) {
        folders.assertCanOpen(id);
        const { name } = folders.list().find((p) => p.id === id);
        now = { to: { id, name }, more, tries: 0 };
        carryOut(choice);
    }

    return {
        /**
         * Open a profile when the bots at work have finished. Answers at
         * once; state() says how far it is.
         * @returns {boolean} false when it's the open one
         */
        switchTo(id) {
            folders.assertCanOpen(id);
            if (folders.current().id === id) return false;
            begin(id, "wait");
            return true;
        },

        /** { to: { id, name }, waitingFor: [{ name }] }, or null. */
        state() {
            if (!now) return null;
            return {
                to: now.to,
                waitingFor: questions.working().map(({ name }) => ({ name })),
            };
        },

        /** Don't wait any longer: stop the bots, keep what they have. */
        stop() {
            // It can finish, or be cancelled, as this is asked.
            if (now) carryOut("stop");
        },

        /** Stay here; the bots carry on. */
        cancel() {
            if (!now) return;
            now = null;
            questions.drop();
            restart.cancel();
            allowQuit(false);
        },

        /** Delete the open profile: stop its bots, open Default. */
        remove() {
            const { id } = folders.current();
            if (id === folders.DEFAULT_ID) {
                throw new Error("The Default profile can't be deleted.");
            }
            begin(folders.DEFAULT_ID, "stop", { remove: id });
        },

        /**
         * Stop the bots and start this profile again.
         * @param {() => void} lastThing  done as Dash closes
         */
        restart(lastThing) {
            begin(folders.current().id, "stop", { again: true, lastThing });
        },
    };
}

module.exports = { createProfileSwitch };

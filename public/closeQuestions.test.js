"use strict";

/**
 * closeQuestions.test.js — what Dash asks and waits for before it quits or
 * opens another profile (US-018 AC6; dash-core dash-profiles PRD, US-6
 * step 2).
 */

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { createCloseQuestions } = require("./lib/closeQuestions.cjs");
const { createProfileSwitch } = require("./lib/profileSwitch.cjs");

/**
 * Dash with `bots` at work and a page that may have unsaved edits.
 * `answers` are the buttons pressed, by their words; `calls` is what
 * happened, in order.
 */
function dash({ bots = [], edits = [], answers = [], ...over } = {}) {
    const calls = [];
    const shown = [];
    const win = {
        isDestroyed: () => false,
        webContents: {
            executeJavaScript: async (code) => {
                if (/Dirty/.test(code)) return !!edits.shift();
                calls.push("save");
                return true;
            },
        },
    };
    const questions = createCloseQuestions({
        dialog: {
            showMessageBoxSync: (_win, opts) => {
                shown.push(opts);
                const n = opts.buttons.indexOf(answers.shift());
                assert.notEqual(n, -1, `no such button: ${opts.buttons}`);
                return n;
            },
        },
        botController: {
            listWorking: () => bots.map((name) => ({ id: name, name })),
            interruptAll: async () => calls.push("stop"),
            whenIdle: async () => calls.push("wait"),
        },
        getMainWindow: () => win,
        getWindows: () => [win],
        ...over,
    });
    const allowed = [];
    const profiles = createProfileSwitch({
        questions,
        folders: {
            assertCanOpen: (id) => {
                if (id === "gone") throw new Error("No such profile.");
            },
            current: () => ({ id: "default" }),
            list: () => [
                { id: "default", name: "Default" },
                { id: "w", name: "Work" },
            ],
        },
        restart: {
            switchTo: (id) => {
                if (over.broken) throw new Error("disk");
                calls.push(`open ${id}`);
                return true;
            },
        },
        allowQuit: (ok) => allowed.push(ok),
    });
    return { questions, profiles, calls, shown, allowed };
}

describe("switching profile", () => {
    it("nothing going: saves and switches, asking nothing", async () => {
        const d = dash();
        assert.equal(await d.profiles.switchTo("w"), true);
        assert.deepEqual(d.calls, ["save", "open w"]);
        assert.deepEqual(d.shown, []);
        assert.deepEqual(d.allowed, [true]);
    });

    it("the same profile, or one that can't be opened, asks nothing", async () => {
        const d = dash({ bots: ["Planner"] });
        assert.equal(await d.profiles.switchTo("default"), false);
        await assert.rejects(d.profiles.switchTo("gone"), /No such profile/);
        assert.deepEqual(d.calls, []);
    });

    it("waits for the bots, or stops them, then saves, then switches", async () => {
        const wait = dash({
            bots: ["Planner", "Coder"],
            answers: ["Switch when they finish"],
        });
        await wait.profiles.switchTo("w");
        assert.deepEqual(wait.calls, ["wait", "save", "open w"]);
        const [box] = wait.shown;
        assert.equal(box.message, "2 bots are still running.");
        assert.equal(
            box.detail,
            "Planner, Coder.\n\nDash restarts to open Work. If you stop them now, finished steps are kept. You can run the job again when you come back."
        );
        assert.equal(box.buttons[box.defaultId], "Switch when they finish");
        assert.equal(box.buttons[box.cancelId], "Cancel");

        const stop = dash({
            bots: ["Planner"],
            answers: ["Stop them and switch"],
        });
        await stop.profiles.switchTo("w");
        assert.deepEqual(stop.calls, ["stop", "save", "open w"]);
        assert.equal(stop.shown[0].message, "Planner is still running.");
    });

    it("Cancel and Keep editing change nothing", async () => {
        const cancel = dash({ bots: ["Planner"], answers: ["Cancel"] });
        assert.equal(await cancel.profiles.switchTo("w"), false);
        const keep = dash({
            bots: ["Planner"],
            edits: [true],
            answers: ["Keep editing"],
        });
        assert.equal(await keep.profiles.switchTo("w"), false);
        for (const d of [cancel, keep]) {
            assert.deepEqual(d.calls, []);
            assert.deepEqual(d.allowed, []);
            assert.equal(d.shown.length, 1);
        }
        const [box] = keep.shown;
        assert.equal(box.buttons[box.defaultId], "Keep editing");
        assert.equal(box.cancelId, box.defaultId);
    });

    it("edits made while the bots finished are asked about too", async () => {
        const d = dash({
            bots: ["Planner"],
            edits: [false, true],
            answers: ["Switch when they finish", "Keep editing"],
        });
        assert.equal(await d.profiles.switchTo("w"), false);
        assert.deepEqual(d.calls, ["wait", "save"]);
        assert.deepEqual(d.allowed, []);
    });

    it("a switch that fails gives the quit its questions back", async () => {
        const d = dash({ broken: true });
        await assert.rejects(d.profiles.switchTo("w"), /disk/);
        assert.deepEqual(d.allowed, [true, false]);
    });
});

describe("the questions", () => {
    it("quitting while a switch waits for the bots: Dash quits, for good", async () => {
        let finish;
        const calls = [];
        const d = dash({
            bots: ["Planner"],
            answers: ["Switch when they finish"],
            botController: {
                listWorking: () => [{ id: "b", name: "Planner" }],
                whenIdle: () => new Promise((r) => (finish = r)),
                interruptAll: async () => {
                    calls.push("stop");
                    finish();
                },
            },
        });
        const switching = d.profiles.switchTo("w");
        while (!finish) await new Promise((r) => setTimeout(r, 1));
        assert.equal(await d.questions.settle("stop"), true);
        assert.equal(await switching, false);
        assert.deepEqual(calls, ["stop"]);
        assert.ok(!d.calls.includes("open w"));
    });

    it("an older dash-core: its running bots still count", () => {
        const d = dash({
            botController: { listRunning: () => [{ id: "b", name: "Coder" }] },
        });
        assert.deepEqual(d.questions.working(), [{ id: "b", name: "Coder" }]);
    });

    it("quit keeps its own words", () => {
        const d = dash({ bots: ["Planner"], answers: ["Cancel"] });
        d.questions.askAboutBots({ verb: "quit", detail: () => "x" });
        assert.deepEqual(d.shown[0].buttons, [
            "Stop them and quit",
            "Quit when they finish",
            "Cancel",
        ]);
    });

    it("a page that hangs or is gone never keeps Dash open", async () => {
        const warned = [];
        const page = (executeJavaScript, gone = false) => ({
            isDestroyed: () => gone,
            webContents: { executeJavaScript },
        });
        const d = dash({
            saveWaitMs: 10,
            warn: (m) => warned.push(m),
            getWindows: () => [
                page(() => new Promise(() => {})),
                page(async () => {
                    throw new Error("closed");
                }),
                page(() => assert.fail("asked a closed window"), true),
            ],
        });
        assert.equal(await d.questions.settle("none"), true);
        assert.equal(warned.length, 2);
    });
});

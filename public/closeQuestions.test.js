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
 * Dash with `bots` at work. `answers` are the buttons pressed, by their words; `calls` is what
 * happened, in order.
 */
function dash({ bots = [], answers = [], ...over } = {}) {
    const calls = [];
    const shown = [];
    const win = {
        isDestroyed: () => false,
        webContents: {
            executeJavaScript: async () => {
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
    const errors = [];
    const profiles = createProfileSwitch({
        questions,
        folders: {
            assertCanOpen: (id) => {
                if (id === "gone") throw new Error("No such profile.");
            },
            DEFAULT_ID: "default",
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
            },
            cancel: () => calls.push("cancel"),
        },
        allowQuit: (ok) => allowed.push(ok),
        onError: (e) => errors.push(e.message),
    });
    return { questions, profiles, calls, shown, allowed, errors };
}

/** Everything that was waiting has gone on. */
const settled = () => new Promise((r) => setTimeout(r, 5));

describe("switching profile", () => {
    it("waits, saves, then switches, asking nothing itself", async () => {
        const d = dash({ bots: ["Planner"] });
        assert.equal(d.profiles.switchTo("w"), true);
        await settled();
        assert.deepEqual(d.calls, ["wait", "save", "open w"]);
        assert.deepEqual(d.shown, []);
        assert.deepEqual(d.allowed, [true]);
    });

    it("the same profile, or one that can't be opened, does nothing", async () => {
        const d = dash({ bots: ["Planner"] });
        assert.equal(d.profiles.switchTo("default"), false);
        assert.throws(() => d.profiles.switchTo("gone"), /No such profile/);
        await settled();
        assert.deepEqual(d.calls, []);
        assert.equal(d.profiles.state(), null);
    });

    it("Stop, even pressed twice, stops the bots and switches once", async () => {
        const waiting = [];
        const calls = [];
        const d = dash({
            botController: {
                listWorking: () => [{ id: "b", name: "Planner" }],
                whenIdle: () => new Promise((r) => waiting.push(r)),
                interruptAll: async () => {
                    calls.push("stop");
                    waiting.forEach((r) => r());
                },
            },
        });
        d.profiles.switchTo("w");
        d.profiles.stop();
        d.profiles.stop();
        await settled();
        assert.deepEqual(calls, ["stop", "stop"]);
        assert.deepEqual(
            d.calls.filter((c) => c !== "save"),
            ["open w"]
        );
    });

    it("a switch that fails gives the quit its questions back", async () => {
        const d = dash({ broken: true });
        d.profiles.switchTo("w");
        await settled();
        assert.deepEqual(d.allowed, [true, false]);
        assert.deepEqual(d.errors, ["disk"]);
        assert.equal(d.profiles.state(), null);
    });
});

describe("the questions", () => {
    it("quitting while a switch waits for the bots: Dash quits, for good", async () => {
        let finish;
        const calls = [];
        const d = dash({
            botController: {
                listWorking: () => [{ id: "b", name: "Planner" }],
                whenIdle: () => new Promise((r) => (finish = r)),
                interruptAll: async () => {
                    calls.push("stop");
                    finish();
                },
            },
        });
        d.profiles.switchTo("w");
        while (!finish) await new Promise((r) => setTimeout(r, 1));
        assert.equal(await d.questions.settle("stop"), true);
        await settled();
        assert.equal(d.profiles.state(), null);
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

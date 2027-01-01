"use strict";

const { it } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { runUntilDone, RESTART_CODE } = require("./dev-electron");

function run() {
    const started = [];
    let ended = null;
    runUntilDone(
        () => {
            const child = new EventEmitter();
            started.push(child);
            return child;
        },
        (code) => {
            ended = code;
        }
    );
    return { started, ended: () => ended };
}

it("starts Dash again on the restart code, then ends with its exit code", () => {
    const r = run();
    r.started[0].emit("exit", RESTART_CODE, null);
    assert.equal(r.started.length, 2);
    assert.equal(r.ended(), null);
    r.started[1].emit("exit", 0, null);
    assert.equal(r.started.length, 2);
    assert.equal(r.ended(), 0);
});

it("doesn't start again after a crash or a kill", () => {
    const r = run();
    r.started[0].emit("exit", null, "SIGKILL");
    assert.equal(r.started.length, 1);
    assert.equal(r.ended(), 1);
});

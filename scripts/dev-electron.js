#!/usr/bin/env node
/**
 * dev-electron.js — runs Dash from source and starts it again when it asks
 * to restart into another profile (public/lib/profileRestart.cjs). Used by
 * `npm run dev:profiles`. Any other exit ends it, as `electron .` does.
 */
"use strict";

const { spawn } = require("child_process");

const RESTART_CODE = 75;

/** Runs `start()` (→ child process) until it exits with anything else. */
function runUntilDone(start, done) {
    let child = null;
    const next = () => {
        child = start();
        child.on("error", (err) => {
            console.error(`[dev-electron] ${err.message}`);
            done(1);
        });
        child.on("exit", (code, signal) => {
            if (code === RESTART_CODE) next();
            else done(signal ? 1 : code);
        });
    };
    next();
    return { kill: (signal) => child && child.kill(signal) };
}

module.exports = { runUntilDone, RESTART_CODE };

if (require.main === module) {
    const electron = require("electron"); // under Node: the binary's path
    const run = runUntilDone(
        () =>
            spawn(electron, [".", ...process.argv.slice(2)], {
                stdio: "inherit",
                env: {
                    ...process.env,
                    DASH_RESTART_CODE: String(RESTART_CODE),
                },
            }),
        (code) => process.exit(code == null ? 1 : code)
    );
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
        process.on(signal, () => run.kill(signal));
    }
}

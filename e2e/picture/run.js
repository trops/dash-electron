#!/usr/bin/env node
// Takes one picture (README.md). CI only, like the flows.
const { spawnSync } = require("child_process");
const path = require("path");

const r = spawnSync(
    "npx",
    [
        "playwright",
        "test",
        "--config",
        path.join(__dirname, "playwright.config.js"),
    ],
    { stdio: "inherit", cwd: path.resolve(__dirname, "../..") }
);
process.exit(r.status == null ? 2 : r.status);

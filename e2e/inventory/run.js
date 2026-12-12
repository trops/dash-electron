#!/usr/bin/env node
// npm run test:inventory [-- --update]: the "nothing removed" gate.
const { spawnSync } = require("child_process");
const path = require("path");

const update = process.argv.includes("--update");
const r = spawnSync(
    "npx",
    [
        "playwright",
        "test",
        "--config",
        path.join(__dirname, "playwright.config.js"),
    ],
    {
        stdio: "inherit",
        cwd: path.resolve(__dirname, "../.."),
        env: { ...process.env, INVENTORY_UPDATE: update ? "1" : "" },
    }
);
process.exit(r.status == null ? 2 : r.status);

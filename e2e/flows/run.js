#!/usr/bin/env node
/**
 * npm run test:flows [-- <screen>...] [-- <playwright args>]
 *
 *   npm run test:flows                       every screen
 *   npm run test:flows -- workflow           one screen (spec file name)
 *   npm run test:flows -- settings rail      several
 *   npm run test:flows -- workflow --shard=1/2
 *
 * A screen name picks exactly its spec file (`settings` is settings.spec.js,
 * not dashsettings or botsettings). Anything starting with `-` goes to
 * Playwright as it is.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { SCREENS } = require("./screens");

const args = process.argv.slice(2);
const screens = args.filter((a) => !a.startsWith("-"));
const rest = args.filter((a) => a.startsWith("-"));
const unknown = screens.filter((s) => !SCREENS.includes(s));
if (unknown.length) {
    console.error(
        `Unknown screen(s): ${unknown.join(", ")}. Screens: ${SCREENS.join(
            ", "
        )}`
    );
    process.exit(2);
}
for (const s of screens) {
    if (!fs.existsSync(path.join(__dirname, `${s}.spec.js`))) {
        console.error(`No e2e/flows/${s}.spec.js`);
        process.exit(2);
    }
}
const r = spawnSync(
    "npx",
    [
        "playwright",
        "test",
        "--config",
        path.join(__dirname, "playwright.config.js"),
        // Playwright reads a filter as a regex on the file path: the slash
        // keeps `settings` from matching dashsettings.spec.js.
        ...screens.map((s) => `flows/${s}\\.spec\\.js$`),
        ...rest,
    ],
    { stdio: "inherit", cwd: path.resolve(__dirname, "../..") }
);
process.exit(r.status == null ? 2 : r.status);

// @ts-check
// One picture of one screen of the real app (README.md).
//
//   PICTURE_SCREEN=dashsettings/Permissions node e2e/picture/run.js
//
// Runs its own dev server on DASH_DEV_URL (default http://localhost:3100),
// so it can run beside a dev Dash that holds 3000.
const { defineConfig } = require("@playwright/test");

// The flows launch Electron windows over whatever is on screen: they run in
// CI (GitHub Actions, xvfb) only. DASH_FLOWS_LOCAL=1 runs them anyway.
if (!process.env.CI && process.env.DASH_FLOWS_LOCAL !== "1") {
    throw new Error(
        "The e2e flows and inventory run in CI only (they open Electron " +
            "windows). Set DASH_FLOWS_LOCAL=1 to run them here anyway."
    );
}

const DEV_URL = process.env.DASH_DEV_URL || "http://localhost:3100";
process.env.DASH_DEV_URL = DEV_URL;
const port = new URL(DEV_URL).port || "80";

module.exports = defineConfig({
    testDir: ".",
    testMatch: "picture.spec.js",
    timeout: 120000,
    expect: { timeout: 10000 },
    fullyParallel: false,
    workers: 1,
    retries: 0,
    reporter: [["list"]],
    outputDir: "./report/test-results",
    webServer: {
        command: `PORT=${port} BROWSER=none npm start`,
        url: DEV_URL,
        timeout: 300000,
        reuseExistingServer: true,
        cwd: "../..",
    },
});

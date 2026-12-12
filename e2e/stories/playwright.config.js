// @ts-check
// The story check (stories.spec.js): the DASH-326 screen map stories next
// to the app on the seed fixture. See ../flows/ACTIONS.md and DASH-328.
//
//   npm run test:stories                every story
//   npm run test:stories -- DASH-345    one build ticket's stories
//
// Runs its own dev server on DASH_DEV_URL (default http://localhost:3100),
// so it can run beside a dev Dash that holds 3000.
const { defineConfig } = require("@playwright/test");

// It launches Electron windows over whatever is on screen: CI (GitHub
// Actions, xvfb) only. DASH_FLOWS_LOCAL=1 runs it anyway.
if (!process.env.CI && process.env.DASH_FLOWS_LOCAL !== "1") {
    throw new Error(
        "The story check runs in CI only (it opens Electron windows). Set " +
            "DASH_FLOWS_LOCAL=1 to run it here anyway."
    );
}

const DEV_URL = process.env.DASH_DEV_URL || "http://localhost:3100";
process.env.DASH_DEV_URL = DEV_URL;
const port = new URL(DEV_URL).port || "80";

module.exports = defineConfig({
    testDir: ".",
    testMatch: "stories.spec.js",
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

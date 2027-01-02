#!/usr/bin/env node
/**
 * npm run test:stories [-- <TICKET>...] [-- <playwright args>]
 *
 *   npm run test:stories                  every story
 *   npm run test:stories -- DASH-345      one build ticket's stories
 *
 * STORIES_DIR points at a static Storybook build of dash-react (default
 * ../dash-react/storybook-static next to this repo).
 */
const { spawnSync } = require("child_process");
const path = require("path");

const args = process.argv.slice(2);
const tickets = args.filter((a) => /^DASH-\d+$/.test(a));
const rest = args.filter((a) => !/^DASH-\d+$/.test(a));
const r = spawnSync(
    "npx",
    [
        "playwright",
        "test",
        "--config",
        path.join(__dirname, "playwright.config.js"),
        ...rest,
    ],
    {
        stdio: "inherit",
        cwd: path.resolve(__dirname, "../.."),
        env: {
            ...process.env,
            STORIES_ONLY: tickets.join(",") || process.env.STORIES_ONLY || "",
        },
    }
);
process.exit(r.status == null ? 2 : r.status);

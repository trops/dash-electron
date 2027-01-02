#!/usr/bin/env node
/**
 * fullPass.js — the full e2e set runs once per change (e2e-flows.yml).
 *
 * A run where every screen, the inventory and the story check passed leaves
 * an artifact named for what it tested. A later run of the same thing (the
 * release gate after its pull request, most often) finds it and doesn't run
 * the set again.
 *
 *   node scripts/fullPass.js key <dash-react sha>   the artifact's name
 *   node scripts/fullPass.js find <name>            the run that left it, or
 *                                                   nothing (GITHUB_REPOSITORY
 *                                                   and GH_TOKEN in the env)
 *
 * The name is a hash of every committed file, so of the dash-core version in
 * the lockfile too, and of the dash-react commit the stories come from. Only
 * the app's own version number is left out: a release changes it, and no
 * test depends on it. Whenever this can't be sure, everything runs.
 */
"use strict";

const { execFileSync } = require("child_process");
const crypto = require("crypto");

const PREFIX = "e2e-full-pass-";
const VERSIONED = ["package.json", "package-lock.json"];

/** The file without the app's own version. */
function withoutVersion(text) {
    const json = JSON.parse(text);
    delete json.version;
    if (json.packages && json.packages[""]) delete json.packages[""].version;
    return JSON.stringify(json);
}

/**
 * @param {string} dashReact  the dash-react commit the stories come from
 * @param {string} [cwd]  the repo; what's committed at HEAD counts
 */
function passName(dashReact, cwd = process.cwd()) {
    if (!/^[0-9a-f]{40}$/.test(dashReact || "")) {
        throw new Error(`Not a dash-react commit: ${dashReact}`);
    }
    const git = (...args) =>
        execFileSync("git", args, {
            cwd,
            encoding: "utf8",
            maxBuffer: 1 << 28,
        });
    const hash = crypto.createHash("sha256").update(`${dashReact}\n`);
    for (const line of git("ls-tree", "-r", "-z", "HEAD").split("\0")) {
        const file = line.slice(line.indexOf("\t") + 1);
        if (!VERSIONED.includes(file)) hash.update(`${line}\0`);
    }
    for (const file of VERSIONED) {
        hash.update(`${withoutVersion(git("show", `HEAD:${file}`))}\0`);
    }
    return PREFIX + hash.digest("hex");
}

/** The run that left a pass, from GitHub's answer; null for none. */
function passedRun(answer, name) {
    const found = ((answer && answer.artifacts) || []).find((a) => {
        const run = a && a.workflow_run;
        return (
            a.name === name &&
            a.expired === false &&
            run &&
            run.id &&
            // Left by this repo's own branch: a fork's run can't vouch.
            run.head_repository_id === run.repository_id
        );
    });
    return found ? found.workflow_run.id : null;
}

module.exports = { passName, passedRun, PREFIX };

if (require.main === module) {
    const [what, arg] = process.argv.slice(2);
    if (what === "key") {
        console.log(passName(arg));
    } else if (what === "find") {
        const repo = process.env.GITHUB_REPOSITORY;
        const answer = execFileSync(
            "gh",
            ["api", `repos/${repo}/actions/artifacts?per_page=100&name=${arg}`],
            { encoding: "utf8" }
        );
        const run = passedRun(JSON.parse(answer), arg);
        if (run) console.log(`https://github.com/${repo}/actions/runs/${run}`);
    } else {
        console.error("Usage: node scripts/fullPass.js <key|find> <arg>");
        process.exit(2);
    }
}

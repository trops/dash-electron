"use strict";

/** fullPass.js and the e2e shards: the full set runs once, and all of it. */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { passName, passedRun } = require("./fullPass");
const { STORY_SHARDS } = require("../e2e/flows/screens");

const REACT = "a".repeat(40);
let repo;
const git = (...args) =>
    execFileSync(
        "git",
        ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
        { cwd: repo, stdio: "ignore" }
    );
/** The name once these files are committed over what's there. */
function nameWith(files, react = REACT) {
    for (const [f, text] of Object.entries(files)) {
        fs.writeFileSync(
            path.join(repo, f),
            typeof text === "string" ? text : JSON.stringify(text)
        );
    }
    git("add", "-A");
    git("commit", "--allow-empty", "-m", "x");
    return passName(react, repo);
}
const pkg = (version, core = "1") => ({
    "package.json": { version, dependencies: { core } },
    "package-lock.json": {
        version,
        packages: { "": { version }, "node_modules/core": { version: core } },
    },
});

before(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "dash-full-pass-"));
    git("init", "-q");
});
after(() => fs.rmSync(repo, { recursive: true, force: true }));

describe("passName", () => {
    it("same for another commit, or app version, of the same code", () => {
        const first = nameWith({ "a.js": "1", ...pkg("0.0.1") });
        assert.match(first, /^e2e-full-pass-[0-9a-f]{64}$/);
        assert.equal(nameWith({}), first);
        assert.equal(nameWith(pkg("0.0.2")), first);
    });

    it("another for any other change", () => {
        const names = [
            nameWith({ "a.js": "1", ...pkg("0.0.1") }),
            nameWith({ "a.js": "2" }),
            nameWith({ "b.js": "2" }),
            nameWith(pkg("0.0.1", "2")),
            nameWith({}, "b".repeat(40)),
        ];
        assert.equal(new Set(names).size, names.length);
    });

    it("no dash-react commit: no name", () => {
        assert.throws(() => passName("", repo), /Not a dash-react commit/);
    });
});

describe("passedRun", () => {
    const art = (over = {}, run = {}) => ({
        name: "n",
        expired: false,
        workflow_run: {
            id: 7,
            repository_id: 1,
            head_repository_id: 1,
            ...run,
        },
        ...over,
    });
    it("finds this repo's own pass, and nothing else", () => {
        assert.equal(passedRun({ artifacts: [art()] }, "n"), 7);
        for (const a of [
            art({ expired: true }),
            art({ name: "other" }),
            art({ workflow_run: null }),
            art({}, { head_repository_id: 2 }),
        ]) {
            assert.equal(passedRun({ artifacts: [a] }, "n"), null);
        }
        assert.equal(passedRun({}, "n"), null);
    });
});

describe("the story check's parts", () => {
    it("run every ticket exactly once", () => {
        const src = fs.readFileSync(
            path.join(__dirname, "../e2e/stories/states.js"),
            "utf8"
        );
        const tickets = [
            ...new Set(
                [...src.matchAll(/ticket: "([^"]+)"/g)].map((m) => m[1])
            ),
        ];
        assert.ok(tickets.length > 10);
        for (const t of tickets) {
            const parts = STORY_SHARDS.filter((s) =>
                s.only
                    ? s.only.split(",").includes(t)
                    : !s.skip.split(",").includes(t)
            );
            assert.equal(parts.length, 1, `${t} is in ${parts.length} parts`);
        }
    });
});

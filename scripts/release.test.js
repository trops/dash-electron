/**
 * release.test.js — scripts/release.js against a real temporary git
 * "remote" and a fake `gh` (DASH-48). Same file in dash-core, dash-react
 * and dash-electron.
 */
"use strict";

const { describe, it, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const {
    release,
    compareVersions,
    nextPatch,
    resolveVersionOnlyConflict,
    lockfileProblem,
    filesToCommit,
} = require("./release");

const made = [];
after(() => {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});
function tmp(prefix) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    made.push(d);
    return d;
}
function git(cwd, ...args) {
    return execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        stdio: "pipe",
    }).trim();
}

// A fake `gh`: keeps one PR per branch in a JSON file; `pr merge` really
// merges the branch into main on the "remote" through a scratch clone.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs");
const { execFileSync } = require("child_process");
const state = process.env.FAKE_GH_STATE;
const db = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, "utf8")) : {};
const save = () => fs.writeFileSync(state, JSON.stringify(db));
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
const [cmd, sub, ...rest] = process.argv.slice(2);
const branch = () => git(process.cwd(), "branch", "--show-current");
if (cmd === "auth") process.exit(0);
if (cmd === "pr" && sub === "view") {
  const pr = db[rest[0]];
  if (!pr) { console.error("no pull requests found"); process.exit(1); }
  console.log(JSON.stringify(pr));
  process.exit(0);
}
if (cmd === "pr" && sub === "create") {
  const b = branch();
  db[b] = { number: Object.keys(db).length + 1, state: "OPEN", url: "https://example/pr/" + b, mergeCommit: null };
  save();
  console.log(db[b].url);
  process.exit(0);
}
if (cmd === "pr" && sub === "merge") {
  const b = rest[0];
  const mf = state + ".mergefails";
  const m = fs.existsSync(mf) ? Number(fs.readFileSync(mf, "utf8")) : 0;
  if (m < Number(process.env.FAKE_GH_MERGE_FAILS || 0)) {
    fs.writeFileSync(mf, String(m + 1));
    console.error("GraphQL: Base branch was modified. Review and try the merge again. (mergePullRequest)");
    process.exit(1);
  }
  const scratch = process.env.FAKE_GH_SCRATCH;
  git(scratch, "fetch", "origin");
  git(scratch, "checkout", "-q", "-B", process.env.FAKE_GH_MAIN, "origin/" + process.env.FAKE_GH_MAIN);
  git(scratch, "merge", "--no-ff", "-q", "-m", "Merge " + b, "origin/" + b);
  git(scratch, "push", "-q", "origin", process.env.FAKE_GH_MAIN);
  db[b].state = "MERGED";
  db[b].mergeCommit = { oid: git(scratch, "rev-parse", "HEAD") };
  save();
  process.exit(0);
}
const checkRuns = /^repos\\/\\{owner\\}\\/\\{repo\\}\\/commits\\/([0-9a-f]+)\\/check-runs$/.exec(sub || "");
if (cmd === "api" && checkRuns) {
  // The check runs of one commit. FAKE_GH_CHECKS: pass (default) | fail |
  // cancel | none | "pending,pending,pass" (one state per call; the last
  // repeats). FAKE_GH_FAIL_SHA: that commit's run failed (an old push).
  const sha = checkRuns[1];
  fs.appendFileSync(state + ".shas", sha + "\\n");
  const plan = (process.env.FAKE_GH_CHECKS || "pass").split(",");
  const f = state + ".checks";
  const n = fs.existsSync(f) ? Number(fs.readFileSync(f, "utf8")) : 0;
  fs.writeFileSync(f, String(n + 1));
  let now = plan[Math.min(n, plan.length - 1)];
  if (process.env.FAKE_GH_FAIL_SHA && sha === process.env.FAKE_GH_FAIL_SHA) now = "fail";
  const run = (status, conclusion) => ({ name: "validate", status, conclusion });
  const runs =
    now === "none" ? [] :
    now === "pending" ? [run("in_progress", null)] :
    now === "pass" ? [run("completed", "success")] :
    now === "cancel" ? [run("completed", "cancelled")] :
    [run("completed", "failure")];
  console.log(JSON.stringify({ total_count: runs.length, check_runs: runs }));
  process.exit(0);
}
console.error("fake gh: unsupported " + process.argv.slice(2).join(" "));
process.exit(1);
`;

let origin;
let work;
let env;
const MAIN = "main";

function setup() {
    const root = tmp("release-test-");
    origin = path.join(root, "origin.git");
    git(root, "init", "-q", "--bare", "-b", MAIN, origin);
    const seed = path.join(root, "seed");
    git(root, "clone", "-q", origin, seed);
    git(seed, "checkout", "-q", "-b", MAIN);
    fs.writeFileSync(
        path.join(seed, "package.json"),
        JSON.stringify({ name: "x", version: "1.0.0" }, null, 2) + "\n"
    );
    fs.writeFileSync(path.join(seed, "a.txt"), "one\n");
    git(seed, "add", ".");
    git(
        seed,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "commit",
        "-q",
        "-m",
        "init"
    );
    git(seed, "push", "-q", "origin", MAIN);

    work = path.join(root, "work");
    git(root, "clone", "-q", origin, work);
    const scratch = path.join(root, "scratch");
    git(root, "clone", "-q", origin, scratch);
    for (const d of [work, scratch]) {
        git(d, "config", "user.name", "t");
        git(d, "config", "user.email", "t@t");
    }
    const bin = path.join(root, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "gh"), FAKE_GH, { mode: 0o755 });
    env = {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        FAKE_GH_STATE: path.join(root, "gh.json"),
        FAKE_GH_SCRATCH: scratch,
        FAKE_GH_MAIN: MAIN,
        RELEASE_SKIP_GH_AUTH: "1",
        RELEASE_CHECKS_INTERVAL_SEC: "0.01",
        RELEASE_CHECKS_GRACE_SEC: "0.05",
        RELEASE_MERGE_RETRY_SEC: "0.01",
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
    };
}

function change(file = "a.txt", text = "two\n") {
    fs.writeFileSync(path.join(work, file), text);
}
const opts = (mode) => ({
    mode,
    message: "feat: x",
    main: MAIN,
    preCommit: "",
});
const quiet = (fn) => {
    const log = console.log;
    console.log = () => {};
    try {
        return fn();
    } finally {
        console.log = log;
    }
};
const remoteTags = () => git(work, "ls-remote", "--tags", "origin");
const remoteMainVersion = () =>
    JSON.parse(git(work, "show", `origin/${MAIN}:package.json`)).version;

describe("release.js", () => {
    beforeEach(setup);

    it("does it all in one go from local changes", () => {
        git(work, "checkout", "-q", "-b", "feat/one");
        change();
        const r = quiet(() => release(opts("release"), { cwd: work, env }));
        git(work, "fetch", "-q", "origin");
        assert.equal(r.tag, "v1.0.1");
        assert.equal(remoteMainVersion(), "1.0.1");
        assert.match(remoteTags(), /refs\/tags\/v1\.0\.1/);
        assert.equal(git(work, "branch", "--show-current"), MAIN);
    });

    it("resumes after --pr: merges and tags without a new commit or bump", () => {
        git(work, "checkout", "-q", "-b", "feat/two");
        change();
        quiet(() => release(opts("pr"), { cwd: work, env }));
        const before = git(work, "rev-parse", "HEAD");
        const r = quiet(() => release(opts("release"), { cwd: work, env }));
        assert.equal(r.tag, "v1.0.1");
        git(work, "fetch", "-q", "origin");
        // The merge commit's first parent is main, its second the branch tip.
        assert.equal(git(work, "rev-parse", `${r.sha}^2`), before);
        assert.equal(remoteMainVersion(), "1.0.1");
    });

    it("goes straight to tagging when the PR is already merged", () => {
        git(work, "checkout", "-q", "-b", "feat/three");
        change();
        quiet(() => release(opts("pr"), { cwd: work, env }));
        execFileSync("gh", ["pr", "merge", "feat/three", "--merge"], {
            cwd: work,
            env,
        });
        const r = quiet(() => release(opts("release"), { cwd: work, env }));
        assert.equal(r.tag, "v1.0.1");
        assert.match(remoteTags(), /refs\/tags\/v1\.0\.1/);
    });

    it("is a no-op the second time (tag already there)", () => {
        git(work, "checkout", "-q", "-b", "feat/four");
        change();
        quiet(() => release(opts("pr"), { cwd: work, env }));
        execFileSync("gh", ["pr", "merge", "feat/four", "--merge"], {
            cwd: work,
            env,
        });
        // Someone already tagged it.
        const db = JSON.parse(fs.readFileSync(env.FAKE_GH_STATE, "utf8"));
        git(work, "fetch", "-q", "origin");
        git(work, "tag", "v1.0.1", db["feat/four"].mergeCommit.oid);
        git(work, "push", "-q", "origin", "v1.0.1");
        const r = quiet(() => release(opts("release"), { cwd: work, env }));
        assert.equal(r.tag, "v1.0.1");
    });

    it("refuses a tag that's on another commit", () => {
        git(work, "checkout", "-q", "-b", "feat/five");
        change();
        quiet(() => release(opts("pr"), { cwd: work, env }));
        git(work, "tag", "v1.0.1", `origin/${MAIN}`);
        assert.throws(
            () => quiet(() => release(opts("release"), { cwd: work, env })),
            /already exists on/
        );
    });

    it("works in a worktree while main is checked out elsewhere", () => {
        const wt = path.join(path.dirname(work), "wt");
        git(
            work,
            "worktree",
            "add",
            "-q",
            "-b",
            "feat/six",
            wt,
            `origin/${MAIN}`
        );
        // `work` keeps main checked out.
        assert.equal(git(work, "branch", "--show-current"), MAIN);
        fs.writeFileSync(path.join(wt, "a.txt"), "six\n");
        const r = quiet(() => release(opts("release"), { cwd: wt, env }));
        assert.equal(r.tag, "v1.0.1");
        // The worktree ends detached on the merge commit.
        assert.equal(git(wt, "branch", "--show-current"), "");
        assert.equal(git(wt, "rev-parse", "HEAD"), r.sha);
    });

    it("bumps only once per branch, past main", () => {
        git(work, "checkout", "-q", "-b", "feat/seven");
        change();
        quiet(() => release(opts("push"), { cwd: work, env }));
        change("a.txt", "seven again\n");
        quiet(() => release(opts("push"), { cwd: work, env }));
        const pkg = JSON.parse(
            fs.readFileSync(path.join(work, "package.json"), "utf8")
        );
        assert.equal(pkg.version, "1.0.1");
    });

    it("says when there's nothing to release", () => {
        git(work, "checkout", "-q", "-b", "feat/empty");
        assert.throws(
            () => quiet(() => release(opts("release"), { cwd: work, env })),
            /Nothing to release/
        );
    });

    it("won't run on main", () => {
        change();
        assert.throws(
            () => quiet(() => release(opts("pr"), { cwd: work, env })),
            /Create a feature branch/
        );
    });

    it("won't merge while PR CI is failing", () => {
        git(work, "checkout", "-q", "-b", "feat/red");
        change();
        quiet(() => release(opts("pr"), { cwd: work, env }));
        assert.throws(
            () =>
                quiet(() =>
                    release(opts("release"), {
                        cwd: work,
                        env: { ...env, FAKE_GH_CHECKS: "pending,fail" },
                    })
                ),
            /PR CI failed: validate\. Nothing was merged/
        );
        const db = JSON.parse(fs.readFileSync(env.FAKE_GH_STATE, "utf8"));
        assert.equal(db["feat/red"].state, "OPEN");
        assert.equal(remoteMainVersion(), "1.0.0");
    });

    it("waits for PR CI that's still running, then releases", () => {
        git(work, "checkout", "-q", "-b", "feat/wait");
        change();
        const r = quiet(() =>
            release(opts("release"), {
                cwd: work,
                env: { ...env, FAKE_GH_CHECKS: "none,pending,pending,pass" },
            })
        );
        assert.equal(r.tag, "v1.0.1");
    });

    it("tries the merge again when GitHub says the base was modified", () => {
        git(work, "checkout", "-q", "-b", "feat/retry");
        change();
        const r = quiet(() =>
            release(opts("release"), {
                cwd: work,
                env: { ...env, FAKE_GH_MERGE_FAILS: "2" },
            })
        );
        assert.equal(r.tag, "v1.0.1");
    });

    it("gives up after three refused merges, with nothing merged", () => {
        git(work, "checkout", "-q", "-b", "feat/refused");
        change();
        assert.throws(() =>
            quiet(() =>
                release(opts("release"), {
                    cwd: work,
                    env: { ...env, FAKE_GH_MERGE_FAILS: "5" },
                })
            )
        );
        assert.equal(remoteMainVersion(), "1.0.0");
    });

    it("reads the checks of the commit it just pushed, not an earlier push", () => {
        git(work, "checkout", "-q", "-b", "feat/stale");
        change();
        quiet(() => release(opts("pr"), { cwd: work, env }));
        const oldPush = git(work, "rev-parse", "HEAD");
        // A new change on the branch; the old push's PR CI had failed.
        change("a.txt", "fixed\n");
        const r = quiet(() =>
            release(opts("release"), {
                cwd: work,
                env: { ...env, FAKE_GH_FAIL_SHA: oldPush },
            })
        );
        assert.equal(r.tag, "v1.0.1");
        const asked = fs
            .readFileSync(env.FAKE_GH_STATE + ".shas", "utf8")
            .trim()
            .split("\n");
        assert.ok(!asked.includes(oldPush));
        assert.equal(git(work, "rev-parse", `${r.sha}^2`), asked[0]);
    });

    it("a cancelled run stops it too", () => {
        git(work, "checkout", "-q", "-b", "feat/cancel");
        change();
        assert.throws(
            () =>
                quiet(() =>
                    release(opts("release"), {
                        cwd: work,
                        env: { ...env, FAKE_GH_CHECKS: "cancel" },
                    })
                ),
            /PR CI failed: validate/
        );
    });

    it("won't merge a PR with no checks at all, unless told to", () => {
        git(work, "checkout", "-q", "-b", "feat/nochecks");
        change();
        quiet(() => release(opts("pr"), { cwd: work, env }));
        const noChecks = { ...env, FAKE_GH_CHECKS: "none" };
        assert.throws(
            () =>
                quiet(() =>
                    release(opts("release"), { cwd: work, env: noChecks })
                ),
            /No PR CI checks/
        );
        const r = quiet(() =>
            release(opts("release"), {
                cwd: work,
                env: { ...noChecks, RELEASE_ALLOW_NO_CHECKS: "1" },
            })
        );
        assert.equal(r.tag, "v1.0.1");
    });
});

describe("two PRs open at once (DASH-60)", () => {
    beforeEach(setup);

    // Two branches from the same main, each opened as a PR (each bumps to
    // 1.0.1), then released one after the other.
    function twoPrs({ sameFile = false } = {}) {
        git(work, "checkout", "-q", "-b", "feat/first");
        change("a.txt", "first\n");
        quiet(() => release(opts("pr"), { cwd: work, env }));
        git(work, "checkout", "-q", "-b", "feat/second", `origin/${MAIN}`);
        change(sameFile ? "a.txt" : "b.txt", "second\n");
        if (!sameFile) git(work, "add", "b.txt");
        quiet(() => release(opts("pr"), { cwd: work, env }));
        git(work, "checkout", "-q", "feat/first");
        const first = quiet(() => release(opts("release"), { cwd: work, env }));
        assert.equal(first.tag, "v1.0.1");
        git(work, "checkout", "-q", "feat/second");
    }

    it("the second takes main's version and bumps past it, with no hand fixes", () => {
        twoPrs();
        const r = quiet(() => release(opts("release"), { cwd: work, env }));
        assert.equal(r.tag, "v1.0.2");
        git(work, "fetch", "-q", "origin");
        assert.equal(remoteMainVersion(), "1.0.2");
        // Both PRs' work is on main.
        assert.equal(git(work, "show", `origin/${MAIN}:a.txt`), "first");
        assert.equal(git(work, "show", `origin/${MAIN}:b.txt`), "second");
        assert.match(remoteTags(), /refs\/tags\/v1\.0\.2/);
    });

    it("three at once: the third's version clashes with main's, and is fixed", () => {
        // All three opened from the same main (1.0.0), each claiming 1.0.1.
        for (const [b, file] of [
            ["feat/a", "a.txt"],
            ["feat/b", "b.txt"],
            ["feat/c", "c.txt"],
        ]) {
            git(work, "checkout", "-q", "-b", b, `origin/${MAIN}`);
            change(file, `${b}\n`);
            git(work, "add", file);
            quiet(() => release(opts("pr"), { cwd: work, env }));
        }
        const said = [];
        const log = console.log;
        const tags = [];
        try {
            for (const b of ["feat/a", "feat/b", "feat/c"]) {
                git(work, "checkout", "-q", b);
                console.log = (...a) => said.push(`${b}: ${a.join(" ")}`);
                tags.push(release(opts("release"), { cwd: work, env }).tag);
                console.log = log;
            }
        } finally {
            console.log = log;
        }
        assert.deepEqual(tags, ["v1.0.1", "v1.0.2", "v1.0.3"]);
        git(work, "fetch", "-q", "origin");
        assert.equal(remoteMainVersion(), "1.0.3");
        for (const [file, text] of [
            ["a.txt", "feat/a"],
            ["b.txt", "feat/b"],
            ["c.txt", "feat/c"],
        ]) {
            assert.equal(git(work, "show", `origin/${MAIN}:${file}`), text);
        }
        // The third went through the version clash (main 1.0.2, it 1.0.1).
        assert.ok(
            said.some((l) =>
                /^feat\/c: Took main's version in package\.json/.test(l)
            ),
            said.join("\n")
        );
    });

    it("a real conflict still stops, with nothing merged", () => {
        twoPrs({ sameFile: true });
        assert.throws(
            () => quiet(() => release(opts("release"), { cwd: work, env })),
            /Merging main into the branch failed \(conflicts in a\.txt\)/
        );
        git(work, "fetch", "-q", "origin");
        assert.equal(remoteMainVersion(), "1.0.1");
        // The merge was undone: no conflict left in the checkout.
        assert.equal(
            git(work, "status", "--porcelain", "--untracked-files=no"),
            ""
        );
    });
});

describe("resolveVersionOnlyConflict", () => {
    const conflict = (ours, theirs) => [
        "<<<<<<< HEAD",
        ...ours,
        "=======",
        ...theirs,
        ">>>>>>> origin/main",
    ];

    it("takes main's side when only version lines clash", () => {
        const text = [
            "{",
            '  "name": "x",',
            ...conflict(['  "version": "1.0.1",'], ['  "version": "1.0.1",']),
            '  "private": true',
            "}",
        ].join("\n");
        assert.equal(
            resolveVersionOnlyConflict(text),
            '{\n  "name": "x",\n  "version": "1.0.1",\n  "private": true\n}'
        );
    });

    it("refuses a clash that's about more than the version", () => {
        const text = conflict(
            ['  "version": "1.0.1",', '  "dependencies": { "a": "1" },'],
            ['  "version": "1.0.1",', '  "dependencies": { "b": "2" },']
        ).join("\n");
        assert.equal(resolveVersionOnlyConflict(text), null);
        assert.equal(
            resolveVersionOnlyConflict(
                conflict(
                    ['    "lodash": "^4.0.0",'],
                    ['    "lodash": "^4.1.0",']
                ).join("\n")
            ),
            null
        );
    });
});

describe("versions", () => {
    it("compares and bumps x.y.z", () => {
        assert.equal(compareVersions("1.0.10", "1.0.9"), 1);
        assert.equal(compareVersions("0.1.953", "0.1.953"), 0);
        assert.equal(compareVersions("0.0.9", "0.1.0"), -1);
        assert.equal(nextPatch("0.1.953"), "0.1.954");
    });
});

describe("what it commits (DASH-153)", () => {
    beforeEach(setup);

    // A package-lock.json on main, so a branch can change it.
    const lock = (extra = {}, version = "1.0.0") =>
        JSON.stringify(
            {
                name: "x",
                version,
                lockfileVersion: 3,
                packages: { "": { name: "x", version }, ...extra },
            },
            null,
            2
        ) + "\n";
    function seedLockfile() {
        git(work, "checkout", "-q", MAIN);
        fs.writeFileSync(path.join(work, "package-lock.json"), lock());
        git(work, "add", "package-lock.json");
        git(work, "commit", "-q", "-m", "lockfile");
        git(work, "push", "-q", "origin", MAIN);
    }
    const listFile = (...files) => {
        const f = path.join(tmp("release-files-"), "files.txt");
        fs.writeFileSync(f, files.join("\n") + "\n");
        return f;
    };
    const filesIn = (ref) =>
        git(work, "show", "--name-only", "--format=", ref).split("\n");

    it("commits only the files named before validation ran", () => {
        git(work, "checkout", "-q", "-b", "feat/named");
        change("a.txt", "mine\n");
        const named = listFile("a.txt");
        const r = quiet(() =>
            release({ ...opts("commit"), filesFrom: named }, { cwd: work, env })
        );
        assert.equal(r.done, "commit");
        assert.deepEqual(filesIn("HEAD~1"), ["a.txt"]);
        assert.equal(git(work, "status", "--porcelain"), "");
    });

    it("stops, committing nothing, when validation changed another file", () => {
        git(work, "checkout", "-q", "-b", "feat/rewrote");
        change("a.txt", "mine\n");
        const named = listFile("a.txt");
        // What a formatter run over the whole repo does.
        fs.writeFileSync(
            path.join(work, "package.json"),
            JSON.stringify({ name: "x", version: "1.0.0" }) + "\n"
        );
        const before = git(work, "rev-parse", "HEAD");
        assert.throws(
            () =>
                quiet(() =>
                    release(
                        { ...opts("pr"), filesFrom: named },
                        { cwd: work, env }
                    )
                ),
            /changed during validation.*package\.json.*Nothing was committed/
        );
        assert.equal(git(work, "rev-parse", "HEAD"), before);
        assert.equal(fs.existsSync(env.FAKE_GH_STATE), false);
    });

    it("without a list, commits every changed tracked file, deletions too", () => {
        fs.writeFileSync(path.join(work, "b.txt"), "b\n");
        git(work, "add", "b.txt");
        git(work, "commit", "-q", "-m", "b");
        git(work, "push", "-q", "origin", MAIN);
        git(work, "checkout", "-q", "-b", "feat/all");
        change("a.txt", "mine\n");
        fs.rmSync(path.join(work, "b.txt"));
        fs.writeFileSync(path.join(work, "new.txt"), "new\n");
        git(work, "add", "new.txt");
        quiet(() => release(opts("commit"), { cwd: work, env }));
        assert.deepEqual(filesIn("HEAD~1").sort(), [
            "a.txt",
            "b.txt",
            "new.txt",
        ]);
        assert.equal(git(work, "status", "--porcelain"), "");
    });

    it("commits a file removed with git rm, named in the list (DASH-167)", () => {
        fs.writeFileSync(path.join(work, "gone.txt"), "g\n");
        git(work, "add", "gone.txt");
        git(work, "commit", "-q", "-m", "gone");
        git(work, "push", "-q", "origin", MAIN);
        git(work, "checkout", "-q", "-b", "feat/git-rm");
        change("a.txt", "mine\n");
        git(work, "rm", "-q", "gone.txt");
        const named = listFile("a.txt", "gone.txt");
        quiet(() =>
            release({ ...opts("commit"), filesFrom: named }, { cwd: work, env })
        );
        assert.deepEqual(filesIn("HEAD~1").sort(), ["a.txt", "gone.txt"]);
        assert.equal(fs.existsSync(path.join(work, "gone.txt")), false);
        assert.equal(git(work, "status", "--porcelain"), "");
    });

    it("won't commit a lockfile change no dependency explains", () => {
        seedLockfile();
        git(work, "checkout", "-q", "-b", "feat/lock");
        change("a.txt", "mine\n");
        fs.writeFileSync(
            path.join(work, "package-lock.json"),
            lock({ "node_modules/foo": { version: "2.0.0" } })
        );
        const before = git(work, "rev-parse", "HEAD");
        assert.throws(
            () => quiet(() => release(opts("commit"), { cwd: work, env })),
            /package-lock\.json changed, but no dependency in package\.json did/
        );
        assert.equal(git(work, "rev-parse", "HEAD"), before);
        // A person can still say so.
        quiet(() =>
            release(opts("commit"), {
                cwd: work,
                env: { ...env, RELEASE_ALLOW_LOCKFILE: "1" },
            })
        );
        assert.ok(filesIn("HEAD~1").includes("package-lock.json"));
    });

    it("commits a lockfile change that comes with a dependency change", () => {
        seedLockfile();
        git(work, "checkout", "-q", "-b", "feat/dep");
        fs.writeFileSync(
            path.join(work, "package.json"),
            JSON.stringify(
                {
                    name: "x",
                    version: "1.0.0",
                    dependencies: { foo: "^2.0.0" },
                },
                null,
                2
            ) + "\n"
        );
        fs.writeFileSync(
            path.join(work, "package-lock.json"),
            lock({ "node_modules/foo": { version: "2.0.0" } })
        );
        quiet(() => release(opts("commit"), { cwd: work, env }));
        assert.deepEqual(filesIn("HEAD~1").sort(), [
            "package-lock.json",
            "package.json",
        ]);
    });
});

describe("lockfileProblem / filesToCommit", () => {
    const lock = (version, foo) =>
        JSON.stringify({
            version,
            packages: {
                "": { version },
                ...(foo ? { "node_modules/foo": { version: foo } } : {}),
            },
        });
    const pkg = (version, deps) =>
        JSON.stringify({ version, ...(deps ? { dependencies: deps } : {}) });

    it("lets the lockfile's own version fields change", () => {
        assert.equal(
            lockfileProblem({
                lockBefore: lock("1.0.0", "1.0.0"),
                lockNow: lock("1.0.1", "1.0.0"),
                pkgBefore: [pkg("1.0.0")],
                pkgNow: pkg("1.0.1"),
            }),
            null
        );
    });

    it("refuses other lockfile changes when only package.json's version moved", () => {
        assert.match(
            lockfileProblem({
                lockBefore: lock("1.0.0", "1.0.0"),
                lockNow: lock("1.0.1", "1.2.0"),
                pkgBefore: [pkg("1.0.0", { foo: "^1.0.0" })],
                pkgNow: pkg("1.0.1", { foo: "^1.0.0" }),
            }),
            /no dependency in package\.json did/
        );
    });

    it("allows them when the branch changed a dependency (against its base)", () => {
        assert.equal(
            lockfileProblem({
                lockBefore: lock("1.0.0", "1.0.0"),
                lockNow: lock("1.0.0", "2.0.0"),
                pkgBefore: [
                    pkg("1.0.0", { foo: "^2.0.0" }),
                    pkg("1.0.0", { foo: "^1.0.0" }),
                ],
                pkgNow: pkg("1.0.0", { foo: "^2.0.0" }),
            }),
            null
        );
    });

    it("names exactly the listed files, and stops on any other", () => {
        assert.deepEqual(filesToCommit(["a", "b"], null), ["a", "b"]);
        assert.deepEqual(filesToCommit(["a"], ["a", "gone"]), ["a"]);
        assert.throws(() => filesToCommit(["a", "b"], ["a"]), /: b\./);
    });
});

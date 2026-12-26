/**
 * scripts/setup.sh: which Node versions it lets through. Runs the real script
 * in a temp folder with a stand-in `node` that only reports a version.
 */
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const WANTED = fs.readFileSync(path.join(ROOT, ".nvmrc"), "utf8").trim();

function setupWith(version) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dash-setup-"));
    try {
        const bin = path.join(dir, "bin");
        fs.mkdirSync(bin);
        fs.writeFileSync(
            path.join(bin, "node"),
            `#!/bin/sh\n[ "$1" = "-v" ] && echo v${version}\nexit 0\n`,
            { mode: 0o755 }
        );
        fs.mkdirSync(path.join(dir, "src", "Widgets"), { recursive: true });
        fs.copyFileSync(path.join(ROOT, ".nvmrc"), path.join(dir, ".nvmrc"));
        return spawnSync("bash", [path.join(ROOT, "scripts", "setup.sh")], {
            cwd: dir,
            encoding: "utf8",
            env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
        });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

test("the version in .nvmrc passes without a warning", () => {
    const r = setupWith(`${WANTED.replace(/^v/, "")}.13.1`);
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout, /⚠️|❌/);
});

test("Electron's oldest version and newer ones pass with a warning", () => {
    ["22.12.0", "23.1.0", "99.0.0"].forEach((v) => {
        const r = setupWith(v);
        assert.strictEqual(r.status, 0, `${v}: ${r.stdout}${r.stderr}`);
        assert.match(r.stdout, /⚠️/, v);
    });
});

test("versions Electron can't install on are refused, with the way out", () => {
    ["18.20.0", "20.19.0", "22.11.0"].forEach((v) => {
        const r = setupWith(v);
        assert.strictEqual(r.status, 1, v);
        assert.match(r.stdout, /too old/);
        assert.match(r.stdout, /nvm install/);
    });
});

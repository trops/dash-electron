/**
 * Does the OpenConnector helper (DASH-351) run as Dash runs it: on Dash's own
 * binary as Node, answering its health check and stopping when its stdin
 * closes, with its licenses beside it? Calls no outside service.
 *
 *   npm run check:open-connector                     # Electron + build-sidecar
 *   npm run check:open-connector -- <app binary> <server.mjs>
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const [
    binary = createRequire(import.meta.url)("electron"),
    server = path.join(root, "build-sidecar/open-connector-node/server.mjs"),
] = process.argv.slice(2);

for (const f of ["LICENSE.txt", "LICENSE-APACHE-2.0.txt", "NOTICE.md"]) {
    if (!existsSync(path.join(path.dirname(server), f))) {
        throw new Error(`OpenConnector's ${f} isn't beside ${server}`);
    }
}

const port = await new Promise((resolve, reject) => {
    const s = createServer().on("error", reject);
    s.listen(0, "127.0.0.1", () => {
        const { port } = s.address();
        s.close(() => resolve(port));
    });
});
const secret = () => randomBytes(32).toString("base64");
const token = secret();
const dataDir = mkdtempSync(path.join(tmpdir(), "open-connector-check-"));
const started = Date.now();
const child = spawn(binary, [server], {
    env: {
        ELECTRON_RUN_AS_NODE: "1",
        ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
        OC_PORT: String(port),
        OC_DATA_DIR: dataDir,
        OC_ENCRYPTION_KEY: secret(),
        OC_ADMIN_TOKEN: secret(),
        OC_RUNTIME_TOKEN: token,
    },
    stdio: ["pipe", "inherit", "inherit"],
});
const exited = new Promise((resolve) => {
    child.on("exit", (code) => resolve(`stopped (code ${code})`));
    child.on("error", (e) => resolve(e.message));
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms, "timeout"));

try {
    let healthy = false;
    while (!healthy && Date.now() - started < 30000) {
        const res = await fetch(`http://127.0.0.1:${port}/v1/health`, {
            headers: { authorization: `Bearer ${token}` },
        }).catch(() => null);
        healthy = !!res && res.ok;
        if (!healthy) {
            const ended = await Promise.race([exited, wait(200)]);
            if (ended !== "timeout") {
                throw new Error(`OpenConnector didn't start: ${ended}`);
            }
        }
    }
    if (!healthy) throw new Error("OpenConnector didn't answer in 30 seconds");
    console.log(`OpenConnector answered in ${Date.now() - started} ms`);
    child.stdin.end();
    if ((await Promise.race([exited, wait(10000)])) === "timeout") {
        throw new Error("OpenConnector kept running after Dash let go of it");
    }
    console.log("OpenConnector stopped with Dash");
} finally {
    child.kill();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
}

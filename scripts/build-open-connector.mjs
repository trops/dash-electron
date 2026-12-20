/**
 * Build the OpenConnector sidecar (DASH-351 spike) into one executable.
 *
 * Runs under Bun (Bun.build compiles executables):
 *   npm run build:open-connector                      # selected providers
 *   PROVIDERS=all npm run build:open-connector        # every provider
 *   PROVIDERS=github,slack npm run build:open-connector
 *   TARGET=bun-darwin-x64 npm run build:open-connector
 *
 * Output: build-sidecar/open-connector-sidecar (git-ignored).
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { getConnectorBuildOptions } from "@oomol-lab/open-connector/build";

const DEFAULT_PROVIDERS = [
    "github",
    "slack",
    "notion",
    "jira",
    "confluence",
    "hackernews",
];

const root = path.resolve(import.meta.dir, "..");
const outDir = path.join(root, "build-sidecar");
const outfile = path.join(outDir, "open-connector-sidecar");
const target = process.env.TARGET || "bun-darwin-arm64";
const wanted = (process.env.PROVIDERS || "").trim();
const providers =
    wanted === "all"
        ? undefined
        : wanted
        ? wanted.split(",").map((p) => p.trim())
        : DEFAULT_PROVIDERS;

mkdirSync(outDir, { recursive: true });
const started = Date.now();
const prepared = await getConnectorBuildOptions(providers ? { providers } : {});
try {
    const result = await Bun.build({
        entrypoints: [path.join(root, "sidecar/open-connector/server.mjs")],
        target: "bun",
        format: "esm",
        splitting: true,
        minify: true,
        plugins: prepared.plugins,
        external: prepared.external,
        compile: { outfile, target, assets: prepared.assets },
    });
    if (!result.success) {
        for (const log of result.logs) console.error(log);
        process.exit(1);
    }
} finally {
    await prepared.dispose();
}
console.log(
    `open-connector sidecar: ${outfile} (${target}, providers: ${
        providers ? providers.join(",") : "all"
    }) in ${Date.now() - started} ms`
);

/**
 * Build the OpenConnector helper (DASH-351) for Electron's own Node. Every
 * packaged app has it (forge.config.js prePackage); `npm run dev` makes it
 * when it's missing or for another version (--if-missing).
 *
 * Electron 45 ships Node 24.24, which meets OpenConnector's minimum
 * (^24.22.1), so the sidecar no longer needs its own Bun runtime: Dash
 * starts it with its own binary (ELECTRON_RUN_AS_NODE). This bundles the
 * server and only the chosen providers with esbuild, and copies only their
 * catalog and the migrations beside it.
 *
 *   npm run build:open-connector-node                   # selected providers
 *   PROVIDERS=all npm run build:open-connector-node     # every provider
 *   PROVIDERS=github,slack npm run build:open-connector-node
 *
 * Output: build-sidecar/open-connector-node/ (git-ignored):
 *   server.mjs + chunks, open-connector/ (catalog, migrations), and its
 *   licenses.
 */
import { existsSync, readFileSync } from "node:fs";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { getConnectorBuildOptions } from "@oomol-lab/open-connector/build";

const DEFAULT_PROVIDERS = [
    "airtable",
    "algolia",
    "asana",
    "brave_search",
    "calendly",
    "circleci",
    "clickup",
    "cloudflare",
    "confluence",
    "datadog",
    "exa",
    "figma",
    "firecrawl",
    "github",
    "gitlab",
    "hackernews",
    "home_assistant",
    "jira",
    "linear",
    "mailchimp",
    "monday",
    "n8n",
    "netlify",
    "notion",
    "openai",
    "pagerduty",
    "posthog",
    "resend",
    "sendgrid",
    "serpapi",
    "shopify",
    "slack",
    "stripe",
    "supabase",
    "tavily",
    "telegram",
    "todoist",
    "typeform",
    "vercel",
    "zendesk",
];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "build-sidecar", "open-connector-node");
const wanted = (process.env.PROVIDERS || "").trim();
const providers =
    wanted === "all"
        ? undefined
        : wanted
        ? wanted.split(",").map((p) => p.trim())
        : DEFAULT_PROVIDERS;

// The runtime finds its catalog beside its own file (in the package) or in a
// Bun executable. Bundled, it is beside the bundle: ./open-connector/.
const assetsBesideBundle = {
    name: "open-connector-assets-beside-bundle",
    setup(b) {
        b.onLoad({ filter: /[/\\]server[/\\]connector-assets\.js$/ }, () => ({
            contents: `
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
export function getConnectorAssetDirectory() {
    return join(dirname(fileURLToPath(import.meta.url)), "open-connector");
}
export function isStandaloneExecutable() { return false; }
`,
            loader: "js",
        }));
    },
};

// Dash ships no native modules. The SFTP provider's ssh2 loads two optional
// add-ons inside try/catch and falls back to plain JavaScript without them.
const noNativeAddons = {
    name: "no-native-addons",
    setup(b) {
        b.onResolve({ filter: /\.node$/ }, (args) => ({
            path: args.path,
            external: true,
        }));
    },
};

const pkgDir = path.join(root, "node_modules/@oomol-lab/open-connector");
const { version } = JSON.parse(
    readFileSync(path.join(pkgDir, "package.json"), "utf8")
);
const madeFile = path.join(outDir, "package.json");
if (
    process.argv.includes("--if-missing") &&
    existsSync(madeFile) &&
    JSON.parse(readFileSync(madeFile, "utf8")).version === version
) {
    process.exit(0);
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
const started = Date.now();
const prepared = await getConnectorBuildOptions(providers ? { providers } : {});
try {
    // The provider plugin's onEnd reads Bun's `result.success`; esbuild
    // reports `errors`. Check its registry was replaced ourselves.
    let replaced = !providers;
    const providerPlugins = prepared.plugins.map((plugin) => ({
        name: plugin.name,
        setup(b) {
            plugin.setup({
                ...b,
                onLoad: (opts, fn) =>
                    b.onLoad(opts, async (args) => {
                        const out = await fn(args);
                        if (out) replaced = true;
                        return out;
                    }),
                onEnd: () => {},
            });
        },
    }));
    await build({
        entryPoints: [path.join(root, "sidecar/open-connector/server.mjs")],
        bundle: true,
        platform: "node",
        target: "node24",
        format: "esm",
        splitting: true,
        minify: true,
        outdir: outDir,
        outExtension: { ".js": ".mjs" },
        external: prepared.external,
        plugins: [noNativeAddons, assetsBesideBundle, ...providerPlugins],
        // Bundled CommonJS dependencies still call require().
        banner: {
            js: 'import { createRequire as __ocRequire } from "node:module"; const require = __ocRequire(import.meta.url);',
        },
        logLevel: "warning",
    });
    if (!replaced) {
        throw new Error(
            "The build did not load Open Connector's executor registry."
        );
    }
    await cp(prepared.assets[0], path.join(outDir, "open-connector"), {
        recursive: true,
    });
    // Its license asks for these beside every copy.
    for (const f of ["LICENSE.txt", "LICENSE-APACHE-2.0.txt", "NOTICE.md"]) {
        await cp(path.join(pkgDir, f), path.join(outDir, f));
    }
    // Last, so a build that stopped halfway is made again.
    await writeFile(
        madeFile,
        `${JSON.stringify({ type: "module", private: true, version })}\n`
    );
} finally {
    await prepared.dispose();
}
console.log(
    `open-connector (node): ${outDir} (providers: ${
        providers ? providers.join(",") : "all"
    }) in ${Date.now() - started} ms`
);

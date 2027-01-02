#!/usr/bin/env node
/**
 * Which flow shards a CI run needs (.github/workflows/e2e-flows.yml).
 *
 *   node e2e/flows/ci-plan.js all                  every shard
 *   node e2e/flows/ci-plan.js <screen>...          the shards of those screens
 *   git diff --name-only A B | node e2e/flows/ci-plan.js --changed
 *                                                  the shards a change touches
 *
 * Prints JSON: { matrix: { include: [{ name, screens, part }] },
 * inventory: bool, why: string }. `matrix.include` is empty when nothing
 * needs a shard. `stories` is the story check's parts; `full`: every screen
 * runs, and both checks. With GITHUB_OUTPUT set it also writes each there.
 *
 * A changed file maps to screens like this (when unsure: every screen):
 *   e2e/flows/<screen>.spec.js         that screen
 *   e2e/inventory/**, e2e/stories/**   the inventory and the story check
 *   docs, *.md, .claude/, .dash/, other e2e suites, unit tests, CI or
 *   release scripts, other workflows   nothing
 *   everything else (src/, public/, package.json, the lockfile with its
 *   dash-core version, e2e/helpers, the flow harness, this workflow)
 *                                      every screen, and the inventory
 */
const fs = require("fs");
const { SCREENS, SHARDS, STORY_SHARDS } = require("./screens");

// Every screen has a shard (a new spec added to SCREENS but no shard would
// otherwise never run in CI).
const sharded = new Set(SHARDS.flatMap((s) => s.screens));
const lost = SCREENS.filter((s) => !sharded.has(s));
if (lost.length) {
    console.error(`Screens in no shard (e2e/flows/screens.js): ${lost}`);
    process.exit(2);
}

const NOTHING = [
    /^docs\//,
    /\.md$/,
    /^\.claude\//,
    /^\.dash\//,
    /^e2e\/(tests|security)\//,
    /^e2e\/playwright\.config\.js$/,
    /\.test\.c?js$/,
    /^e2e\/flows\/(sync-actions|ci-summary)\.js$/,
    /^scripts\/(?!(copyDashReactFonts|fullPass)\.js$)/,
    /^\.github\/(?!workflows\/(e2e-flows|pr-ci)\.yml$)/,
    /^test-results\//,
    /^\.gitignore$/,
    /^LICENSE/,
];

function plan(argv, stdin) {
    if (argv[0] === "all" || argv.length === 0) {
        return { screens: SCREENS, inventory: true, why: "every screen" };
    }
    if (argv[0] !== "--changed") {
        const bad = argv.filter((s) => !SCREENS.includes(s));
        if (bad.length) throw new Error(`Unknown screen(s): ${bad}`);
        return {
            screens: argv,
            inventory: false,
            why: `asked for ${argv.join(", ")}`,
        };
    }
    const files = stdin
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
    const screens = new Set();
    let inventory = false;
    const reasons = [];
    for (const f of files) {
        const spec = f.match(/^e2e\/flows\/(\w+)\.spec\.js$/);
        if (spec && SCREENS.includes(spec[1])) {
            screens.add(spec[1]);
            continue;
        }
        // The inventory and the story check (e2e/stories) share a job flag.
        if (/^e2e\/(inventory|stories)\//.test(f)) {
            inventory = true;
            continue;
        }
        if (NOTHING.some((re) => re.test(f))) continue;
        // Anything else may change any screen.
        return {
            screens: SCREENS,
            inventory: true,
            why: `${f} may touch any screen`,
        };
    }
    if (screens.size) reasons.push(`specs changed: ${[...screens]}`);
    if (inventory) reasons.push("inventory changed");
    return {
        screens: SCREENS.filter((s) => screens.has(s)),
        inventory,
        why: reasons.join("; ") || "no file a flow screen depends on changed",
    };
}

const argv = process.argv.slice(2);
const stdin = argv[0] === "--changed" ? fs.readFileSync(0, "utf8") : "";
const p = plan(argv, stdin);
const want = new Set(p.screens);
const include = SHARDS.filter((s) => s.screens.some((x) => want.has(x))).map(
    (s) => ({
        name: s.name,
        // A shard that holds several screens runs only the ones asked for.
        screens: s.screens.filter((x) => want.has(x)).join(" "),
        part: s.part || "",
    })
);
const out = {
    matrix: { include },
    any: include.length > 0,
    inventory: p.inventory,
    stories: { include: STORY_SHARDS },
    full: p.inventory && p.screens.length === SCREENS.length,
    why: p.why,
};
console.log(JSON.stringify(out, null, 1));
if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(
        process.env.GITHUB_OUTPUT,
        [
            `matrix=${JSON.stringify(out.matrix)}`,
            `any=${out.any}`,
            `inventory=${out.inventory}`,
            `stories=${JSON.stringify(out.stories)}`,
            `full=${out.full}`,
            `why=${out.why.replace(/\n/g, " ")}`,
            "",
        ].join("\n")
    );
}

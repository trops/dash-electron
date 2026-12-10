#!/usr/bin/env node
/**
 * Joins the shards' report.md files (report-reporter.js) into one summary:
 * PASS / FAIL / SKIP / FIXME per screen, then every failure with its reason.
 *
 *   node e2e/flows/ci-summary.js <report.md>...   prints Markdown
 *
 * CI appends it to the job summary (.github/workflows/e2e-flows.yml).
 */
const fs = require("fs");

const KINDS = ["PASS", "FAIL", "SKIP", "FIXME"];
const by = {}; // screen -> kind -> count
const fails = [];
for (const file of process.argv.slice(2)) {
    if (!fs.existsSync(file)) continue;
    let screen = null;
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        const h = line.match(/^## (\S+)$/);
        if (h) {
            screen = h[1];
            continue;
        }
        const m = line.match(
            /^\| (\S+) \| (.*?) \| \*\*(PASS|FAIL|SKIP|FIXME)\*\* \| (.*) \|$/
        );
        if (!m || !screen) continue;
        by[screen] = by[screen] || { PASS: 0, FAIL: 0, SKIP: 0, FIXME: 0 };
        by[screen][m[3]]++;
        if (m[3] === "FAIL")
            fails.push(
                `- **${screen} ${m[1]}** ${m[2]}: ${m[4]
                    .replace(/\s*\(\[screenshot\]\([^)]*\)\)/, "")
                    .slice(0, 300)}`
            );
    }
}
const total = { PASS: 0, FAIL: 0, SKIP: 0, FIXME: 0 };
const lines = [
    "## Action flows",
    "",
    `| Screen | ${KINDS.join(" | ")} |`,
    `|---|${KINDS.map(() => "---:").join("|")}|`,
];
for (const s of Object.keys(by).sort()) {
    for (const k of KINDS) total[k] += by[s][k];
    lines.push(`| ${s} | ${KINDS.map((k) => by[s][k]).join(" | ")} |`);
}
lines.push(`| **all** | ${KINDS.map((k) => `**${total[k]}**`).join(" | ")} |`);
lines.push("");
if (fails.length) lines.push(`### Failures (${fails.length})`, "", ...fails);
if (!Object.keys(by).length) lines.push("_No shard reports found._");
console.log(lines.join("\n"));

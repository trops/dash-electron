#!/usr/bin/env node
/**
 * Writes the last run's results (e2e/flows/report.md) into the Test column
 * of e2e/flows/ACTIONS.md, keeping every other column (John's call
 * included) as it is.
 *
 *   node e2e/flows/sync-actions.js [--copy <path>]
 *
 * --copy also writes the updated file to <path> (John's notes folder).
 * A row whose ID has numbered sub-tests (BS24 → BS24.1, BS24.2…) gets
 * PASS only when all of them passed.
 */
const fs = require("fs");
const path = require("path");

const ACTIONS = path.join(__dirname, "ACTIONS.md");
const REPORT = path.join(__dirname, "report.md");

function results() {
    const out = {}; // screen -> id -> { status, why }
    if (!fs.existsSync(REPORT)) return out;
    let screen = null;
    for (const line of fs.readFileSync(REPORT, "utf8").split("\n")) {
        const h = line.match(/^## (\S+)$/);
        if (h) {
            screen = h[1];
            out[screen] = out[screen] || {};
            continue;
        }
        const m = line.match(
            /^\| (\S+) \| .*? \| \*\*(PASS|FAIL|SKIP|FIXME)\*\* \| (.*) \|$/
        );
        if (!m || !screen) continue;
        let why = m[3].replace(/\s*\(\[screenshot\]\([^)]*\)\)/, "").trim();
        why = why
            .replace(/^Error:\s*/, "")
            .replace(/\s+(expect\(|Locator:|Call log:).*$/, "");
        out[screen][m[1]] = { status: m[2], why: why.slice(0, 160) };
    }
    return out;
}

function cell(res, id) {
    if (!res) return null;
    if (res[id]) {
        const r = res[id];
        return r.status === "PASS" ? "PASS" : `${r.status}: ${r.why}`;
    }
    const subs = Object.keys(res).filter((k) => k.startsWith(`${id}.`));
    if (!subs.length) return null;
    const bad = subs.filter((k) => res[k].status !== "PASS");
    if (!bad.length) return "PASS";
    return `FAIL: ${bad
        .map((k) => `${k} ${res[k].status} (${res[k].why})`)
        .join("; ")}`.slice(0, 300);
}

const res = results();
let screen = null;
const lines = fs
    .readFileSync(ACTIONS, "utf8")
    .split("\n")
    .map((line) => {
        const h = line.match(/^## .*\(`(\w+)\.spec\.js`/);
        if (h) {
            screen = h[1];
            return line;
        }
        if (line.startsWith("## ")) screen = null;
        const m = line.match(/^\| ([^|]+?) \| (.*)$/);
        if (!m || !screen || /^(ID|---)/.test(m[1])) return line;
        const cols = line.split(/(?<!\\)\|/).slice(1, -1);
        if (cols.length !== 6) return line;
        const c = cell(res[screen], cols[0].trim());
        if (!c) return line;
        cols[4] = ` ${c.replace(/\|/g, "\\|")} `;
        return `|${cols.join("|")}|`;
    });
fs.writeFileSync(ACTIONS, lines.join("\n"));
const i = process.argv.indexOf("--copy");
if (i >= 0 && process.argv[i + 1])
    fs.copyFileSync(ACTIONS, process.argv[i + 1]);
console.log(`updated ${ACTIONS}${i >= 0 ? ` and ${process.argv[i + 1]}` : ""}`);

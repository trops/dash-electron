/**
 * Writes e2e/flows/report.md (git-ignored): PASS, FAIL or SKIP with the
 * reason for every action, grouped by screen, with failure screenshots
 * (e2e/flows/report/*.png).
 */
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "report.md");
const first = (s) =>
    String(s || "")
        .replace(/\u001b\[[0-9;]*m/g, "")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(" ");
const esc = (s) => String(s || "").replace(/\|/g, "\\|");

class FlowsReport {
    constructor() {
        this.rows = [];
        this.started = new Date().toISOString();
    }
    onTestEnd(test, result) {
        const screen = path.basename(test.location.file, ".spec.js");
        const [id, ...rest] = test.title.split(" ");
        const notes = [...test.annotations, ...(result.annotations || [])];
        const fixme = notes.find((a) => a.type === "fixme") && {
            description: notes
                .filter((a) => a.type === "fixme")
                .map((a) => a.description)
                .find(Boolean),
        };
        const skip = notes.find((a) => a.type === "skip");
        const status =
            result.status === "passed"
                ? "PASS"
                : result.status === "skipped"
                  ? fixme
                      ? "FIXME"
                      : "SKIP"
                  : "FAIL";
        const why =
            status === "FIXME"
                ? (fixme && fixme.description) || "fixme (approved)"
                : status === "SKIP"
                  ? (skip && skip.description) || "skipped"
                  : status === "FAIL"
                    ? first(
                          result.error &&
                              (result.error.message || result.error.value)
                      )
                    : "";
        const shot = (result.attachments || []).find(
            (a) => a.name === "screenshot" && a.path
        );
        this.rows.push({
            screen,
            id,
            action: rest.join(" "),
            status,
            why,
            shot: shot ? path.relative(__dirname, shot.path) : null,
            ms: result.duration,
        });
    }
    onEnd() {
        const n = (s) => this.rows.filter((r) => r.status === s).length;
        const lines = [
            "# Action flows report",
            "",
            `${this.started} → ${new Date().toISOString()}`,
            "",
            `**PASS ${n("PASS")} · FAIL ${n("FAIL")} · SKIP ${n(
                "SKIP"
            )} · FIXME ${n("FIXME")}** of ${this.rows.length}`,
            "",
        ];
        for (const screen of [...new Set(this.rows.map((r) => r.screen))]) {
            lines.push(
                `## ${screen}`,
                "",
                "| ID | Action | Result | Why |",
                "|---|---|---|---|"
            );
            for (const r of this.rows.filter((x) => x.screen === screen)) {
                lines.push(
                    `| ${r.id} | ${esc(r.action)} | **${r.status}** | ${esc(
                        r.why
                    )}${r.shot ? ` ([screenshot](${r.shot}))` : ""} |`
                );
            }
            lines.push("");
        }
        fs.writeFileSync(OUT, lines.join("\n"));
        console.log(`\nreport: ${OUT}`);
    }
}
module.exports = FlowsReport;

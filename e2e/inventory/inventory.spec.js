/**
 * "Nothing removed" gate (owner's rule, 2026-12-10): lists every control a
 * user can see on every screen (screens.js) as `role · name`, numbers as N,
 * writes current.json and compares it with the committed baseline.json.
 *
 * Fails when a baseline control is missing and isn't listed in
 * approved-removals.txt (`<screen> :: <control> :: <TICKET>`), or when a
 * baseline screen can't be reached (`<screen> :: * :: <TICKET>` approves a
 * whole screen's removal). New controls are reported, not failed.
 *
 *   npm run test:inventory               check
 *   npm run test:inventory -- --update   write baseline.json from this build
 */
const fs = require("fs");
const path = require("path");
const F = require("../flows/_flows");
const { SCREENS } = require("./screens");

const { test, expect } = F;
const DIR = __dirname;
const BASELINE = path.join(DIR, "baseline.json");
const CURRENT = path.join(DIR, "current.json");
const APPROVED = path.join(DIR, "approved-removals.txt");
const REPORT = path.join(DIR, "report", "report.md");

// A renamed screen is compared with its old name's list.
const baseName = (name) =>
    name === "settings/Connections" ? "settings/Providers & tools" : name;

// Every visible control: what a user can press, type in, toggle or pick.
const CONTROLS = () => {
    const SEL =
        'button, a[href], [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="option"], [role="combobox"], input:not([type="hidden"]), select, textarea, [contenteditable="true"]';
    const seen = new Set();
    const out = [];
    for (const el of document.querySelectorAll(SEL)) {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (
            r.width < 2 ||
            r.height < 2 ||
            cs.visibility === "hidden" ||
            cs.display === "none" ||
            +cs.opacity === 0
        )
            continue;
        // Not skipped when an ancestor is aria-hidden: Headless UI hides the
        // app behind a modal window a moment after it opens, so skipping it
        // made the list depend on timing (dashsettings/Bots lost the whole
        // sidebar in some runs). Visible on screen is what counts.
        const role =
            el.getAttribute("role") ||
            (el.tagName === "A"
                ? "link"
                : el.tagName === "INPUT"
                ? `input:${el.type}`
                : el.tagName.toLowerCase());
        const name = (
            el.getAttribute("aria-label") ||
            el.getAttribute("title") ||
            el.getAttribute("placeholder") ||
            el.innerText ||
            ""
        )
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 80);
        const key = `${role} · ${name.replace(/\d+/g, "N") || "(no name)"}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(key);
    }
    return out.sort();
};

test("inventory: every baseline control is still there", async ({
    app: { page },
}) => {
    test.setTimeout(30 * 60 * 1000);
    const current = {};
    for (const s of SCREENS) {
        try {
            await F.reload(page);
            await s.go(page);
            await page.waitForTimeout(400);
            let list = await page.evaluate(CONTROLS);
            // A screen's controls one click deeper count as its own (e.g.
            // How it runs' Budget… on the Workflow, DASH-337).
            for (const more of s.also || []) {
                // A step that can't be done leaves the screen as it was read
                // (what it would add then shows as removed).
                const ok = await more(page).then(
                    () => true,
                    (e) => {
                        console.log(
                            `[inventory] ${s.name}: ${
                                String(e.message).split("\n")[0]
                            }`
                        );
                        return false;
                    }
                );
                if (!ok) continue;
                await page.waitForTimeout(400);
                list = [
                    ...new Set([...list, ...(await page.evaluate(CONTROLS))]),
                ].sort();
            }
            current[baseName(s.name)] = list;
        } catch (e) {
            current[baseName(s.name)] = {
                error: String(e.message).split("\n")[0],
            };
        }
    }
    fs.writeFileSync(CURRENT, JSON.stringify(current, null, 1) + "\n");

    if (process.env.INVENTORY_UPDATE === "1") {
        const broken = Object.entries(current).filter(
            ([, v]) => !Array.isArray(v)
        );
        fs.writeFileSync(BASELINE, JSON.stringify(current, null, 1) + "\n");
        console.log(
            `baseline written: ${BASELINE}${
                broken.length
                    ? ` (${broken.length} screens unreachable: ${broken
                          .map(([k]) => k)
                          .join(", ")})`
                    : ""
            }`
        );
        return;
    }

    if (!fs.existsSync(BASELINE)) {
        // No baseline yet: current.json is the candidate (CI uploads it as
        // the inventory-current artifact; commit it as baseline.json). A
        // release (INVENTORY_REQUIRE_BASELINE=1) can't pass without one.
        const msg =
            "No e2e/inventory/baseline.json yet. This run's list is in " +
            "e2e/inventory/current.json: review it and commit it as " +
            "baseline.json (or run npm run test:inventory -- --update).";
        console.log(`::warning::${msg}`);
        expect(
            process.env.INVENTORY_REQUIRE_BASELINE !== "1",
            `${msg} A release needs the baseline.`
        ).toBe(true);
        return;
    }
    const base = JSON.parse(fs.readFileSync(BASELINE, "utf8"));
    // `<screen> :: <control> :: <TICKET>`. A screen ending in * matches
    // every screen starting with it (workflow* is workflow, workflow/menu…);
    // a control of * is the whole screen.
    const approvals = (
        fs.existsSync(APPROVED) ? fs.readFileSync(APPROVED, "utf8") : ""
    )
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"))
        .map((l) => l.split(" :: "))
        .filter((parts) => parts.length >= 3)
        .map(([screen, control]) => ({ screen, control }));
    const approvedFor = (screen, control) =>
        approvals.some(
            (a) =>
                (a.screen === screen ||
                    (a.screen.endsWith("*") &&
                        screen.startsWith(a.screen.slice(0, -1)))) &&
                a.control === control
        );
    const removed = [];
    const unreached = [];
    const added = [];
    for (const [screen, controls] of Object.entries(base)) {
        if (!Array.isArray(controls)) continue;
        // `<screen> :: * :: TICKET`: the whole screen went, approved.
        if (approvedFor(screen, "*")) continue;
        const now = current[screen];
        if (!Array.isArray(now)) {
            unreached.push(
                `${screen}: ${now ? now.error : "no longer visited"}`
            );
            continue;
        }
        for (const c of controls)
            if (!now.includes(c) && !approvedFor(screen, c))
                removed.push(`${screen} :: ${c}`);
        for (const c of now)
            if (!controls.includes(c)) added.push(`${screen} :: ${c}`);
    }
    fs.mkdirSync(path.dirname(REPORT), { recursive: true });
    fs.writeFileSync(
        REPORT,
        [
            "# Inventory: controls compared with baseline.json",
            "",
            `## Removed without approval (${removed.length})`,
            ...removed.map((r) => `- ${r}`),
            "",
            `## Screens not reached (${unreached.length})`,
            ...unreached.map((r) => `- ${r}`),
            "",
            `## New controls (${added.length}, not a failure)`,
            ...added.map((r) => `- ${r}`),
            "",
        ].join("\n")
    );
    expect(
        unreached,
        "baseline screens the app can't reach (the whole screen may be gone)"
    ).toEqual([]);
    expect(
        removed,
        "controls removed without a line in approved-removals.txt"
    ).toEqual([]);
});

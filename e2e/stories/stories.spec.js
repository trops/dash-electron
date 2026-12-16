/**
 * The story check (DASH-328): each DASH-326 screen map story next to the
 * same state of Dash on the seed fixture, both at 1440×900, with every
 * difference listed (compare.js) and drawn side by side.
 *
 *   npm run test:stories                 every story (CI only)
 *   npm run test:stories -- DASH-345     one build ticket's stories
 *
 * The stories come from a static Storybook build of dash-react
 * (STORIES_DIR, default ../dash-react/storybook-static; CI builds it from
 * trops/dash-react). The app is the hermetic Dash the action flows use.
 *
 * Output in e2e/stories/report/: `<story>.jpg` side by side, `report.md`
 * every difference per story, `summary.json` counts per story.
 *
 * A ticket's stories fail the run only once that ticket is in BLOCKING
 * (stories.blocking.json): then every difference outside data and AI
 * regions must be fixed, or approved by John by name in
 * stories.approved.txt (`<Story> :: <difference line> :: <TICKET>`). Until
 * then the check only reports. A story that doesn't render always fails:
 * that's the check itself broken.
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("@playwright/test");
const F = require("../flows/_flows");
const { VIEW, INVENTORY, compare, sideBySide, line } = require("./compare");
const { STATES } = require("./states");
const {
    seedProviders,
    plainKeychainIfMissing,
} = require("../helpers/seed-fixture");

const { test, expect } = F;
const DIR = __dirname;
const OUT = path.join(DIR, "report");
const STORIES_DIR = path.resolve(
    process.env.STORIES_DIR ||
        path.join(DIR, "../../../dash-react/storybook-static")
);
const TITLE = "Screens/Screen map";
const BLOCKING = JSON.parse(
    fs.readFileSync(path.join(DIR, "stories.blocking.json"), "utf8")
);
const APPROVED = fs
    .readFileSync(path.join(DIR, "stories.approved.txt"), "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split(" :: "))
    .filter((p) => p.length >= 3);
const only = (process.env.STORIES_ONLY || "").split(",").filter(Boolean);

// A static file server for the Storybook build.
const TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
};
function serve(root) {
    const server = http.createServer((req, res) => {
        const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
        let file = path.join(root, p === "/" ? "index.html" : p);
        if (!file.startsWith(root) || !fs.existsSync(file)) {
            res.writeHead(404);
            return res.end();
        }
        if (fs.statSync(file).isDirectory())
            file = path.join(file, "index.html");
        res.writeHead(200, {
            "content-type":
                TYPES[path.extname(file)] || "application/octet-stream",
        });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise((ok) =>
        server.listen(0, "127.0.0.1", () =>
            ok({ server, base: `http://127.0.0.1:${server.address().port}` })
        )
    );
}

// Story ids from the build's index.json, by export name.
function storyIds() {
    const index = JSON.parse(
        fs.readFileSync(path.join(STORIES_DIR, "index.json"), "utf8")
    );
    const ids = {};
    for (const e of Object.values(index.entries || {}))
        if (e.type === "story" && e.title === TITLE)
            ids[e.name.replace(/\s+/g, "").toLowerCase()] = e.id;
    return ids;
}

async function renderStory(browser, base, id) {
    // Storybook's preview pads every story by 20px and the screen map's
    // frame (W × H, margin -20) takes at most the width left, so at 1440 it
    // was drawn 1400 wide (a window centred 20px left of the app's). 40px
    // more gives the frame its full 1440; the picture is cut back to VIEW.
    const p = await browser.newPage({
        viewport: { width: VIEW.width + 40, height: VIEW.height },
    });
    // marks off: the screen as it would be in the app.
    await p.goto(
        `${base}/iframe.html?id=${id}&viewMode=story&args=marks:!false`
    );
    await p.waitForSelector("#storybook-root > *", { timeout: 30000 });
    await p.waitForTimeout(1500);
    const inv = await p.evaluate(INVENTORY);
    const png = await p.screenshot({
        clip: { x: 0, y: 0, width: VIEW.width, height: VIEW.height },
    });
    await p.close();
    return { inv, png };
}

const tickets = [...new Set(STATES.map((s) => s.ticket))].filter(
    (t) => !only.length || only.includes(t)
);
const results = [];
let browser, server, base, ids;

test.beforeAll(async () => {
    if (!fs.existsSync(path.join(STORIES_DIR, "index.json")))
        throw new Error(
            `No Storybook build at ${STORIES_DIR} (set STORIES_DIR, or build dash-react's: npm run build-storybook)`
        );
    ids = storyIds();
    ({ server, base } = await serve(STORIES_DIR));
    // Headless Chromium hides scrollbars (--hide-scrollbars); the app's
    // window shows them, and a page that scrolls is narrower by one. Show
    // them in the stories too, so both lay out alike.
    browser = await chromium.launch({
        ignoreDefaultArgs: ["--hide-scrollbars"],
    });
    fs.mkdirSync(OUT, { recursive: true });
});

test.afterAll(async () => {
    if (browser) await browser.close();
    if (server) server.close();
    // One report for the whole run, in the states' order. Each ticket's
    // results are also in results-<ticket>.json: a failed (blocking) ticket
    // restarts the worker, and its rows would otherwise be lost.
    for (const f of fs.readdirSync(OUT)) {
        const m = f.match(/^results-(.+)\.json$/);
        if (!m) continue;
        const ticketRows = JSON.parse(
            fs.readFileSync(path.join(OUT, f), "utf8")
        );
        for (const r of ticketRows)
            if (!results.some((x) => x.story === r.story)) results.push(r);
    }
    const order = STATES.map((s) => s.story);
    results.sort((a, b) => order.indexOf(a.story) - order.indexOf(b.story));
    fs.writeFileSync(
        path.join(OUT, "summary.json"),
        JSON.stringify(
            results.map(({ md, ...r }) => r),
            null,
            1
        ) + "\n"
    );
    const total = results.reduce((n, r) => n + r.differences, 0);
    fs.writeFileSync(
        path.join(OUT, "report.md"),
        [
            "# Story check: the DASH-326 stories vs the app",
            "",
            `${
                results.length
            } stories, ${total} differences. Blocking tickets: ${
                BLOCKING.length ? BLOCKING.join(", ") : "none yet (report only)"
            }.`,
            "",
            "| Story | Ticket | Differences | Missing | Extra | Moved | Style |",
            "|---|---|---|---|---|---|---|",
            ...results.map(
                (r) =>
                    `| ${r.story} | ${r.ticket} | ${r.differences} | ${r.missing} | ${r.extra} | ${r.moved} | ${r.style} |`
            ),
            "",
            ...results.map((r) => r.md),
            "",
        ].join("\n")
    );
});

for (const ticket of tickets) {
    test(`${ticket}: its stories vs the app`, async ({ app }) => {
        const { page, electronApp } = app;
        test.setTimeout(20 * 60 * 1000);
        await page.setViewportSize(VIEW).catch(() => {});
        // The stories' accounts: saved through the app (it seals keys with
        // safeStorage, which a seed written before launch can't do).
        await plainKeychainIfMissing(electronApp);
        await seedProviders(page);
        const failures = [];
        for (const st of STATES.filter((s) => s.ticket === ticket)) {
            const id = ids[st.story.toLowerCase()];
            expect(id, `story ${st.story} isn't in the Storybook build`).toBe(
                id || "a story id"
            );
            const story = await renderStory(browser, base, id);

            const skipped = [];
            let appErr = null;
            try {
                await F.reload(page);
                await st.go(page, skipped);
                await page.waitForTimeout(600);
            } catch (e) {
                appErr = String(e.message).split("\n")[0];
            }
            const appInv = await page.evaluate(INVENTORY);
            const appPng = await page.screenshot();

            const { rows, regions } = compare(
                story.inv,
                appInv,
                st.aliases || [],
                st.dataRegions || [],
                st.scope || {}
            );
            const lines = rows.map(line);
            const approved = (l) =>
                APPROVED.some(([s, d]) => s === st.story && d === l);
            const open = lines.filter((l) => !approved(l));
            const jpg = path.join(OUT, `${st.story}.jpg`);
            await sideBySide(
                browser,
                story.png,
                appPng,
                rows,
                jpg,
                `${st.story} (${ticket})`
            );
            const count = (t) => rows.filter((r) => r.type === t).length;
            results.push({
                story: st.story,
                ticket,
                differences: open.length,
                missing: count("missing") + count("data-missing"),
                extra: count("extra"),
                moved: count("moved") + count("resized"),
                style: count("style"),
                appReached: !appErr,
                stepsNotThere: skipped,
                note: st.note || "",
                md: [
                    `## ${st.story} (${ticket}): ${
                        open.length ? `${open.length} difference(s)` : "MATCH"
                    }`,
                    st.note ? `_${st.note}_` : "",
                    appErr ? `**App step failed:** ${appErr}` : "",
                    ...skipped.map((s) => `**Not in the app yet:** ${s}`),
                    `![](${path.basename(jpg)})`,
                    ...regions.map(
                        (g) =>
                            `- region ${g.name}: story ${g.mock}, app ${g.app}${
                                g.app ? " (present)" : ""
                            }`
                    ),
                    ...lines.map((l) => (approved(l) ? `${l} (approved)` : l)),
                ]
                    .filter(Boolean)
                    .join("\n"),
            });
            if (BLOCKING.includes(ticket) && (open.length || appErr))
                failures.push(
                    `${st.story}: ${open.length} difference(s)${
                        appErr ? `, app step failed: ${appErr}` : ""
                    }`
                );
        }
        fs.writeFileSync(
            path.join(OUT, `results-${ticket}.json`),
            JSON.stringify(
                results.filter((r) => r.ticket === ticket),
                null,
                1
            ) + "\n"
        );
        expect(
            failures,
            `${ticket} is blocking: its stories must match (see e2e/stories/report/report.md)`
        ).toEqual([]);
    });
}

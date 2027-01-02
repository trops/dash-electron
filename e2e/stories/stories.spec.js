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
const { isApproved } = require("./approved");
const { STATES } = require("./states");
const {
    seedProviders,
    algoliaNeedsKey,
    plainKeychainIfMissing,
} = require("../helpers/seed-fixture");
const { stubMcpServer } = require("../helpers/mock-mcp-transport");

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
// Tickets compared on the screen's own region (DASH-337): the app shell
// (the left sidebar, the floating lead launcher) and the boards' lead dock
// (the right rail) are DASH-330's, which hasn't merged. For these tickets
// the app's sidebar and launcher are hidden (display: none, so the screen
// lays out as it would without them), the app is as wide as the board's
// screen up to its dock, and the dock is left out of the board's side.
// Drop a ticket once DASH-330 merges.
const SCREEN_ONLY = JSON.parse(
    fs.readFileSync(path.join(DIR, "stories.screen-only.json"), "utf8")
);
// App Settings tickets compared on the Settings page's own area
// (DASH-342): the window's frame and menu (Search in the menu, Spending and
// Activity log, "Capabilities") are DASH-343's, not merged yet. For these
// tickets each side is cut to the area right of the menu and below the
// window's title, from its window's right edge to its bottom (the page
// and the window's footer actions), and places are measured from that
// area's corner, keeping a control's distance to either edge (compare.js
// `align`). Drop a ticket once DASH-343 merges.
const SETTINGS_PAGE = JSON.parse(
    fs.readFileSync(path.join(DIR, "stories.settings-page.json"), "utf8")
);
// Runs in the page: the Settings page's area, or null when no Settings
// window is open. The menu is the column holding its "AI models" item.
const SETTINGS_AREA = () => {
    const item = [...document.querySelectorAll("button, a, [role=button]")]
        .filter((b) => b.offsetParent !== null)
        .find((b) => /^AI models\b/.test((b.textContent || "").trim()));
    if (!item) return null;
    let col = item;
    while (
        col.parentElement &&
        !(
            col.getBoundingClientRect().width <= 320 &&
            col.parentElement.getBoundingClientRect().width > 600
        )
    )
        col = col.parentElement;
    let win = col.parentElement;
    while (win && win.getBoundingClientRect().height < 600)
        win = win.parentElement;
    if (!win) return null;
    const c = col.getBoundingClientRect();
    const w = win.getBoundingClientRect();
    return [
        Math.round(c.right),
        Math.round(c.top),
        Math.round(w.right - c.right),
        Math.round(w.bottom - c.top),
    ];
};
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

// A prep or undo step that hangs fails the state, saying which, instead
// of holding the run until the job's time runs out.
function within(promise, ms, what) {
    let timer;
    return Promise.race([
        promise,
        new Promise((_ok, bad) => {
            timer = setTimeout(
                () => bad(new Error(`${what} took over ${ms / 1000}s`)),
                ms
            );
        }),
    ]).finally(() => clearTimeout(timer));
}

// The app shell (DASH-330's): the left sidebar (the one holding the
// dashboards' search) and the lead's launcher or right sidebar, hidden.
async function hideShell(page) {
    await page.evaluate(() => {
        // By its search box or, narrow (on a dashboard, DASH-374), where it
        // has none, by the nav itself.
        const side = [
            'input[type="search"], [role="searchbox"]',
            '[data-testid="dash-nav"]',
        ]
            .map((q) => document.querySelector(q))
            .map((el) => el && el.closest("aside, [role=complementary]"))
            .find(Boolean);
        if (side) side.setAttribute("data-e2e-shell", "");
        for (const l of document.querySelectorAll(
            '[data-testid="planner-launcher"], [data-testid="lead-dock"]'
        ))
            l.setAttribute("data-e2e-shell", "");
        if (!document.getElementById("e2e-shell-hidden")) {
            const st = document.createElement("style");
            st.id = "e2e-shell-hidden";
            st.textContent = "[data-e2e-shell]{display:none!important}";
            document.head.appendChild(st);
        }
    });
    await page.waitForTimeout(300);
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
    const area = await p.evaluate(SETTINGS_AREA).catch(() => null);
    const png = await p.screenshot({
        clip: { x: 0, y: 0, width: VIEW.width, height: VIEW.height },
    });
    // The board's lead dock (Frame.js LeadDock): where its screen ends.
    const dockX = await p.evaluate(() => {
        const d = document.querySelector('[aria-label="Team lead"]');
        return d ? Math.round(d.getBoundingClientRect().left) : null;
    });
    await p.close();
    return { inv, png, dockX, area };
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
        await algoliaNeedsKey(electronApp, page);
        // GitHub's API answers in the main process without a network: each
        // repo can be read and pushed to, with no .dash/checks (Setup reads
        // the team's repos, DASH-337 mark 82).
        await electronApp.evaluate(() => {
            if (globalThis.__e2eGithubStub) return;
            const real = globalThis.fetch;
            globalThis.__e2eGithubStub = true;
            globalThis.fetch = async (url, opts) => {
                const u = String((url && url.url) || url);
                const m = u.match(
                    /^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/?]+)(\/contents\/)?/
                );
                if (!m) return real(url, opts);
                // No token (no GitHub provider): the team's repos are
                // private, so GitHub says 404.
                const h = (opts && opts.headers) || {};
                const auth = h.Authorization || h.authorization;
                if (!auth)
                    return new Response("{}", {
                        status: 404,
                        headers: { "content-type": "application/json" },
                    });
                const body = m[3]
                    ? []
                    : {
                          full_name: `${m[1]}/${m[2]}`,
                          default_branch: "master",
                          permissions: { pull: true, push: true },
                      };
                return new Response(JSON.stringify(body), {
                    status: 200,
                    headers: { "content-type": "application/json" },
                });
            };
        });
        // The seeded providers' MCP servers answer without a process or a
        // network (Setup checks that each one a bot uses starts).
        for (const cmd of [
            "mcp-atlassian",
            "server-github",
            "slack-mcp-server",
        ])
            await stubMcpServer(electronApp, {
                match: { commandIncludes: cmd },
                tools: [
                    { name: "fixture_tool", inputSchema: { type: "object" } },
                ],
                callResults: {},
            });
        const failures = [];
        for (const st of STATES.filter((s) => s.ticket === ticket)) {
            const id = ids[st.story.toLowerCase()];
            // A story drawn on another board branch (not the dash_react
            // under test) fails only a blocking ticket's check.
            if (!id && !BLOCKING.includes(ticket)) {
                console.log(
                    `${ticket}: story ${st.story} isn't in this Storybook build (not blocking)`
                );
                continue;
            }
            // A ticket that isn't blocking may have boards on an unmerged
            // dash-react branch: say so and go on (a blocking one fails).
            if (!id && !BLOCKING.includes(ticket)) {
                console.log(
                    `[stories] ${st.story} (${ticket}) isn't in the Storybook build; skipped`
                );
                continue;
            }
            expect(id, `story ${st.story} isn't in the Storybook build`).toBe(
                id || "a story id"
            );
            const story = await renderStory(browser, base, id);
            // DASH-330's shell isn't merged: compare the screen's own region.
            const shell = SCREEN_ONLY.includes(ticket)
                ? // The boards' dock is 48 px; under an overlay it may not be found.
                  { width: story.dockX || VIEW.width - 48 }
                : null;
            // A window centred on the whole screen (an App Settings story,
            // `fullFrame`) is drawn over the dock as the boards draw it:
            // the app keeps its full width, the dock's items are still left
            // out of the compare.
            if (shell)
                await page
                    .setViewportSize({
                        width: st.fullFrame ? VIEW.width : shell.width,
                        height: VIEW.height,
                    })
                    .catch(() => {});
            const skipped = [];
            let appErr = null;
            try {
                if (st.prep)
                    await within(
                        st.prep(page, { electronApp }),
                        150000,
                        `${st.story}: its prep`
                    );
                await F.reload(page);
                await st.go(page, skipped);
                await page.waitForTimeout(600);
            } catch (e) {
                appErr = String(e.message).split("\n")[0];
            }
            // Hidden once the state is open (its steps use the sidebar).
            if (shell) await hideShell(page);
            const appInv = await page.evaluate(INVENTORY);
            const appArea = SETTINGS_PAGE.includes(ticket)
                ? await page.evaluate(SETTINGS_AREA).catch(() => null)
                : null;
            const appPng = await page.screenshot();
            // Put back what prep changed, for the next state.
            if (st.undo)
                await within(
                    st.undo(page, { electronApp }),
                    90000,
                    `${st.story}: its undo`
                ).catch((e) => console.log(`[stories] ${e.message}`));
            if (shell) {
                const inDock = (it) => it.x + it.w / 2 >= shell.width;
                story.inv = {
                    ...story.inv,
                    controls: story.inv.controls.filter((m) => !inDock(m)),
                    texts: story.inv.texts.filter((m) => !inDock(m)),
                };
            }
            // A board in a dash-react Modal centres on the browser's
            // width, which renderStory makes 40px wider than the frame (the
            // app's window can't grow past the screen): `boardViewport`
            // moves the board's items back the 20px that adds (DASH-337).
            if (st.boardViewport) {
                const back = (m) => ({ ...m, x: m.x - 20 });
                story.inv = {
                    ...story.inv,
                    controls: story.inv.controls.map(back),
                    texts: story.inv.texts.map(back),
                };
            }
            const { rows, regions } = compare(
                story.inv,
                appInv,
                st.aliases || [],
                st.dataRegions || [],
                st.scope ||
                    (SETTINGS_PAGE.includes(ticket) && story.area && appArea
                        ? { mock: story.area, app: appArea, align: true }
                        : {})
            );
            const lines = rows.map(line);
            // Why a text is a different width: its font on each side.
            const fonts = rows
                .filter((r) => r.type === "resized" && r.m && r.a)
                .map(
                    (r) =>
                        `${st.story} "${r.m.text}": story ${r.m.style.family} / ${r.m.style.tracking} / ${r.m.style.size} ${r.m.style.weight} — app ${r.a.style.family} / ${r.a.style.tracking} / ${r.a.style.size} ${r.a.style.weight}`
                );
            if (fonts.length)
                fs.appendFileSync(
                    path.join(OUT, `${ticket}-fonts.txt`),
                    fonts.join("\n") + "\n"
                );
            const ours = APPROVED.filter(([s]) => s === st.story).map(
                ([, d]) => d
            );
            const approved = (l) => isApproved(l, ours);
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
                    SETTINGS_PAGE.includes(ticket)
                        ? `_Compared on the Settings page's area: story ${JSON.stringify(
                              story.area
                          )}, app ${JSON.stringify(appArea)}._`
                        : "",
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
        // A job a story held running (the fake CLI's hold) ends now, so the
        // app can close.
        try {
            const ud = await electronApp.evaluate(({ app }) =>
                app.getPath("userData")
            );
            fs.rmSync(path.join(ud, "fake-claude.hold"), { force: true });
        } catch (_e) {
            // none held
        }
        // Each worker writes report.md for its own tests only (afterAll), so
        // the ticket's own report is kept too: report/<ticket>.md.
        fs.writeFileSync(
            path.join(OUT, `${ticket}.md`),
            results
                .filter((r) => r.ticket === ticket)
                .map((r) => r.md)
                .join("\n\n") + "\n"
        );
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

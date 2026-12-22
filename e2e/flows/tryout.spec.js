// Throwaway: an independent try-out of a bot's settings (DASH-353).
const fs = require("fs");
const path = require("path");
const F = require("./_flows");
const {
    seedProviders,
    plainKeychainIfMissing,
} = require("../helpers/seed-fixture");
const { test, expect, FX } = F;

const DIR = path.join(__dirname, "report", "tryout");
const win = (page) => page.locator('[data-testid="bot-page"]');

async function snap(page, name) {
    fs.mkdirSync(DIR, { recursive: true });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(DIR, `${name}.png`) });
    const dump = await page.evaluate(() => {
        const roots = [
            ...document.querySelectorAll(
                '[data-testid="bot-page"], [role="dialog"], [role="listbox"], [role="menu"]'
            ),
        ];
        const root = roots.length ? roots : [document.body];
        const controls = [];
        for (const r of root)
            for (const e of r.querySelectorAll(
                "button, input, select, textarea, [role]"
            )) {
                if (!e.offsetParent) continue;
                controls.push(
                    [
                        e.tagName.toLowerCase(),
                        e.getAttribute("role"),
                        e.getAttribute("type"),
                        e.getAttribute("data-testid"),
                        e.getAttribute("aria-label"),
                        e.getAttribute("title"),
                        `checked=${
                            e.checked ??
                            e.getAttribute("aria-checked") ??
                            e.getAttribute("aria-pressed")
                        }`,
                        e.disabled ? "DISABLED" : "",
                        (e.innerText || e.value || "")
                            .replace(/\s+/g, " ")
                            .slice(0, 90),
                    ].join(" | ")
                );
            }
        return `${root
            .map((r) => r.innerText)
            .join("\n-----\n")}\n== controls\n${[...new Set(controls)].join(
            "\n"
        )}`;
    });
    fs.writeFileSync(path.join(DIR, `${name}.txt`), dump);
    console.log(`\n######## ${name}\n${dump}\n`);
}
async function openCoder(page) {
    await F.openWorkflow(page);
    await F.openStepBot(
        page,
        page
            .locator('[data-testid="workflow-step"]')
            .filter({ hasText: /^\s*\d+\s*Coder\s*$/ })
            .first()
    );
}
async function start(app) {
    await plainKeychainIfMissing(app.electronApp);
    await seedProviders(app.page);
}

const tools = (page) =>
    win(page)
        .getByRole("button", { name: "Tools and permissions", exact: true })
        .click();
const use = (page, name) =>
    win(page).getByRole("checkbox", { name: `Use ${name}`, exact: true });
// One user step; a step that can't be done is logged with a picture, and
// the test goes on, so one stuck step doesn't hide the rest.
async function step(page, name, fn) {
    try {
        await fn();
        console.log(`\nSTEP ok: ${name}`);
    } catch (e) {
        console.log(`\nSTEP STUCK: ${name}: ${e.message.slice(0, 600)}`);
        await snap(page, `stuck-${name.replace(/\W+/g, "_")}`);
    }
}
const T = { timeout: 5000 };
const saveBtn = (page) =>
    win(page).getByRole("button", { name: "Save", exact: true });
const pick = (b) => ({
    mcpServers: b.mcpServers,
    toolSelections: b.toolSelections,
    allowedTools: b.allowedTools,
    provider: b.provider,
});
async function readBack(page, name) {
    const b = await F.bot(page, FX.coder);
    console.log(`\n######## saved ${name}: ${JSON.stringify(pick(b))}`);
    fs.writeFileSync(
        path.join(DIR, `${name}.saved.json`),
        JSON.stringify(b, null, 2)
    );
    return b;
}
async function reopen(page, reload) {
    if (reload) await F.reload(page);
    await openCoder(page);
    await tools(page);
}
// What a run is really given: the fake CLI's log.
async function whatARunGets(app, name) {
    const n = app.runs().length;
    await F.api(app.page, "bots.resumeBot", FX.coder).catch(() => {});
    const r = await app.page.evaluate(
        async (id) =>
            Promise.race([
                window.mainApi.bots
                    .run(id, "Say hello")
                    .catch((e) => `threw ${e.message}`),
                new Promise((ok) => setTimeout(() => ok("still going"), 20000)),
            ]),
        FX.coder
    );
    console.log(`\n######## run ${name}: ${JSON.stringify(r).slice(0, 1500)}`);
    fs.writeFileSync(
        path.join(DIR, `${name}.run.json`),
        JSON.stringify({ r, runs: app.runs().slice(n) }, null, 2)
    );
    for (const x of app.runs().slice(n))
        console.log(
            "run servers:",
            JSON.stringify((x.init || {}).sdkMcpServers),
            "trops mentions:",
            JSON.stringify(
                (
                    JSON.stringify(x.init || {}).match(/.{60}trops.{60}/g) || []
                ).slice(0, 12)
            )
        );
}

test("T1 trops, then trops-reviewer, then personal", async ({ app }) => {
    test.setTimeout(240000);
    const { page } = app;
    await start(app);
    await openCoder(page);
    await tools(page);
    await step(page, "search github", async () => {
        await win(page).getByPlaceholder("Find a service").fill("github");
        await snap(page, "t1-00-search-github");
        await win(page).getByPlaceholder("Find a service").fill("");
    });
    await step(page, "pick trops", async () => {
        await use(page, "Trops").click(T);
        await snap(page, "t1-01-picked-trops");
    });
    await step(page, "save trops", async () => {
        await saveBtn(page).click(T);
        await snap(page, "t1-02-saved-trops");
    });
    await readBack(page, "t1-02");
    await step(page, "why is trops-reviewer greyed", async () => {
        const box = await use(page, "Trops Reviewer").boundingBox();
        await page.mouse.move(box.x + 8, box.y + 8);
        await page.waitForTimeout(1200);
        await snap(page, "t1-03a-hover-reviewer");
        await page.mouse.click(box.x + 8, box.y + 8);
        await snap(page, "t1-03b-clicked-greyed-box");
        await win(page)
            .getByRole("button", { name: "Trops Reviewer", exact: true })
            .click(T);
        await snap(page, "t1-03c-clicked-name");
        console.log(
            "row html:",
            await use(page, "Trops Reviewer").evaluate(
                (e) => e.closest("label, li, div").parentElement.outerHTML
            )
        );
    });
    await step(page, "untick trops", async () => {
        await use(page, "Trops").click(T);
        await snap(page, "t1-03d-unticked-trops");
    });
    await step(page, "pick trops-reviewer", async () => {
        await use(page, "Trops Reviewer").click(T);
        await snap(page, "t1-03e-picked-reviewer");
    });
    await step(page, "save trops-reviewer", async () => {
        await saveBtn(page).click(T);
        await snap(page, "t1-04-saved-reviewer");
    });
    await readBack(page, "t1-04");
    await step(page, "close and reopen", async () => {
        await win(page)
            .getByRole("button", { name: "Close", exact: true })
            .first()
            .click(T);
        await expect(win(page)).toHaveCount(0);
        await reopen(page, false);
        await snap(page, "t1-05-reopened");
    });
    await step(page, "reload and reopen", async () => {
        await reopen(page, true);
        await snap(page, "t1-06-reloaded");
    });
    await step(page, "pick personal", async () => {
        await use(page, "Personal").click(T);
        await snap(page, "t1-07-picked-personal");
        await saveBtn(page).click(T);
        await snap(page, "t1-08-saved-personal");
    });
    await step(page, "reload with personal", async () => {
        await reopen(page, true);
        await snap(page, "t1-09-reloaded");
    });
    await readBack(page, "t1-09");
    await whatARunGets(app, "t1-09");
});

for (const [id, both] of [
    ["T2", ["trops", "trops-reviewer"]],
    ["T3", ["trops-reviewer", "trops"]],
])
    test(`${id} a bot saved with ${both.join(" + ")}`, async ({ app }) => {
        test.setTimeout(240000);
        const { page } = app;
        await start(app);
        const k = id.toLowerCase();
        // Through the saved data: the store on disk, not the app's save.
        const file = path.join(app.ud, "dash-bots.json");
        const store = JSON.parse(fs.readFileSync(file, "utf8"));
        store.store.bots[FX.coder].mcpServers = both;
        fs.writeFileSync(file, JSON.stringify(store, null, 2));
        await reopen(page, true);
        await readBack(page, `${k}-00`);
        await snap(page, `${k}-01-both`);
        for (const n of ["Trops", "Trops Reviewer"])
            await step(page, `${k} details ${n}`, async () => {
                await win(page)
                    .getByRole("button", {
                        name: new RegExp(`^(Show|Hide) ${n} tools$`),
                    })
                    .click(T);
                await snap(page, `${k}-02-details-${n.replace(" ", "_")}`);
            });
        await whatARunGets(app, `${k}-03`);
        // The fix a user would try: untick Trops, keep Trops Reviewer.
        await reopen(page, true);
        await step(page, `${k} untick Trops`, async () => {
            await use(page, "Trops").click(T);
            await snap(page, `${k}-04-unticked-trops`);
        });
        await step(page, `${k} tick Trops Reviewer if it isn't`, async () => {
            const r = use(page, "Trops Reviewer");
            if (await r.isChecked()) return;
            await r.click(T);
            await snap(page, `${k}-05-ticked-reviewer`);
        });
        await step(page, `${k} save`, async () => {
            await saveBtn(page).click(T);
            await snap(page, `${k}-06-saved`);
        });
        await reopen(page, true);
        await snap(page, `${k}-07-reloaded`);
        await readBack(page, `${k}-07`);
        await whatARunGets(app, `${k}-08`);
    });

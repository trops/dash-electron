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
async function savedBot(page, name) {
    const b = await F.bot(page, FX.coder);
    fs.mkdirSync(DIR, { recursive: true });
    const s = JSON.stringify(b, null, 2);
    fs.writeFileSync(path.join(DIR, `${name}.saved.json`), s);
    console.log(`\n######## saved ${name}\n${s}\n`);
    return b;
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

test("X1 explore every page of Coder's window", async ({ app }) => {
    const { page } = app;
    await start(app);
    await openCoder(page);
    await snap(page, "x1-00-open");
    await savedBot(page, "x1-start");
    const nav = [
        "Tools & accounts",
        "Tools",
        "Accounts",
        "Connections",
        "Providers",
        "Providers & tools",
        "What it can use",
    ];
    const all = await win(page).getByRole("button").allInnerTexts();
    console.log("buttons:", JSON.stringify(all));
    // The window's left menu: whatever its buttons are called.
    const left = await win(page).evaluate((el) => {
        const x = el.getBoundingClientRect().left;
        return [...el.querySelectorAll("button")]
            .filter((b) => {
                const r = b.getBoundingClientRect();
                return r.width && r.left - x < 60 && r.width < 320;
            })
            .map((b) => b.innerText.trim())
            .filter(Boolean);
    });
    console.log("left menu:", JSON.stringify(left));
    let i = 1;
    for (const label of [...new Set([...left, ...nav])]) {
        if (/save|cancel|delete|run|pause|close/i.test(label)) continue;
        const b = win(page).getByRole("button", { name: label.split("\n")[0] });
        if (!(await b.count())) continue;
        await b
            .first()
            .click({ timeout: 4000 })
            .catch((e) => console.log("no click", label, e.message));
        await snap(
            page,
            `x1-${String(i).padStart(2, "0")}-${label.replace(/\W+/g, "_")}`
        );
        i++;
    }
    expect(i).toBeGreaterThan(0);
});

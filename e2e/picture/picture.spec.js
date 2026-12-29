/**
 * Pictures one screen of the real app on the seed fixture, for a person or
 * a bot that wants to see it before and after a change (README.md).
 *
 *   PICTURE_SCREEN  a name from screens.js
 *   PICTURE_PRESS   what to press there: "Edit bot > Save" (optional)
 *
 * Writes report/picture.png and report/picture.json { screen, pressed,
 * missing, note }. A control that isn't there is not a failure: before a
 * change, that's often the point. The picture shows how far it got.
 */
const fs = require("fs");
const path = require("path");
const F = require("../flows/_flows");
const { SCREENS, GONE } = require("./screens");
const { pressList, findScreen, noteFor } = require("./ask");

const OUT = path.join(__dirname, "report");
const KINDS = ["button", "link", "tab", "menuitem", "switch", "checkbox"];

// What a user could see, to tell whether a press did anything.
const look = (page) =>
    page.evaluate(() => {
        const seen = (e) => e.getClientRects().length > 0;
        return {
            text: document.body.innerText,
            picked: [...document.querySelectorAll("select")]
                .filter(seen)
                .map((e) => e.value)
                .join("\n"),
            windows: [...document.querySelectorAll('[role="dialog"]')].filter(
                seen
            ).length,
            on: [
                ...document.querySelectorAll(
                    '[aria-checked="true"], [aria-selected="true"], [aria-expanded="true"], input:checked'
                ),
            ].filter(seen).length,
        };
    });

// The visible dropdown that has this choice, to pick it there.
async function choice(page, name) {
    const all = page.locator("select:visible:enabled").filter({
        has: page.locator("option", { hasText: name }),
    });
    for (let i = 0; i < (await all.count()); i++) {
        const said = await all.nth(i).locator("option").allTextContents();
        const label = said.find((o) => o.trim() === name);
        if (label) return { click: () => all.nth(i).selectOption({ label }) };
    }
    return null;
}

// The visible control with this name: the whole name first, then a dropdown's
// choice, then part of a name.
async function control(page, name) {
    for (const exact of [true, false]) {
        for (const kind of KINDS) {
            const all = page.getByRole(kind, { name, exact });
            for (let i = 0; i < (await all.count()); i++)
                if (await all.nth(i).isVisible()) return all.nth(i);
        }
        const pick = exact && (await choice(page, name));
        if (pick) return pick;
    }
    return null;
}

F.test("picture", async ({ app: { page } }) => {
    F.test.setTimeout(5 * 60 * 1000);
    const { screen, problem } = findScreen(
        SCREENS,
        process.env.PICTURE_SCREEN,
        GONE
    );
    if (problem) throw new Error(problem);
    const press = pressList(process.env.PICTURE_PRESS);
    fs.mkdirSync(OUT, { recursive: true });

    await F.reload(page);
    await screen.go(page);
    await page.waitForTimeout(800);
    const before = await look(page);
    const pressed = [];
    let missing = null;
    for (const name of press) {
        const c = await control(page, name);
        if (!c) {
            missing = name;
            break;
        }
        await c.click({ timeout: 8000 });
        pressed.push(name);
        await page.waitForTimeout(800);
    }
    const after = await look(page);
    // Away from the last control, so its hover colours aren't in the picture.
    await page.mouse.move(1, 1);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, "picture.png") });
    const note = noteFor({
        pressed,
        missing,
        opened: after.windows > before.windows,
        changed: ["text", "on", "picked"].some((k) => after[k] !== before[k]),
    });
    fs.writeFileSync(
        path.join(OUT, "picture.json"),
        `${JSON.stringify(
            { screen: screen.name, pressed, missing, note },
            null,
            2
        )}\n`
    );
});

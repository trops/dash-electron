/**
 * What a picture was asked for (README.md): which screen, and what to press
 * on it. Pure, tested in scripts/picture-ask.test.js.
 */
"use strict";

/** "Edit bot > Save" (or one per line) as ["Edit bot", "Save"]. */
const pressList = (text) =>
    String(text || "")
        .split(/\n|\s>\s/)
        .map((s) => s.trim())
        .filter(Boolean);

/** The screen by its name in e2e/inventory/screens.js, or a plain reason. */
function findScreen(screens, name) {
    const want = String(name || "").trim();
    const found = screens.find((s) => s.name === want);
    if (found) return { screen: found };
    const last = want.split("/").pop().toLowerCase();
    const near = screens
        .map((s) => s.name)
        .filter((n) => last && n.toLowerCase().includes(last));
    return {
        problem: `There's no screen called "${want}". ${
            near.length
                ? `Did you mean ${near.join(", ")}?`
                : `The screens are: ${screens.map((s) => s.name).join(", ")}.`
        }`,
    };
}

/** One plain line for under the picture. */
function noteFor({ pressed, missing, opened, changed }) {
    if (missing) return `There's no "${missing}" here.`;
    if (!pressed.length) return "";
    if (opened) return "A window opens.";
    return changed ? "The screen changes." : "Nothing happens.";
}

module.exports = { pressList, findScreen, noteFor };

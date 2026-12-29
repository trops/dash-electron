"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
    pressList,
    goneScreens,
    findScreen,
    noteFor,
} = require("../e2e/picture/ask");

const SCREENS = [{ name: "dashsettings/Permissions" }, { name: "workflow" }];

describe("picture a screen: what was asked", () => {
    it("reads what to press, in order", () => {
        assert.deepEqual(pressList("Edit bot > Save"), ["Edit bot", "Save"]);
        assert.deepEqual(pressList(" Grant manually \n"), ["Grant manually"]);
        assert.deepEqual(pressList("A>B"), ["A>B"]);
        assert.deepEqual(pressList(undefined), []);
    });

    it("finds a screen, or says which ones there are", () => {
        assert.equal(findScreen(SCREENS, "workflow").screen, SCREENS[1]);
        assert.match(
            findScreen(SCREENS, "settings/permissions").problem,
            /Did you mean dashsettings\/Permissions\?/
        );
        assert.match(findScreen(SCREENS, "").problem, /The screens are: /);
    });

    it("says a screen was taken out, and never suggests one that was", () => {
        const gone = goneScreens(
            "# why\nbots/When it runs :: * :: DASH-338\nbots/* :: button · Save :: DASH-9\n"
        );
        assert.deepEqual(gone, { "bots/When it runs": "DASH-338" });
        assert.match(
            findScreen(SCREENS, "bots/When it runs", gone).problem,
            /Nobody can open "bots\/When it runs" any more.*DASH-338/
        );
        const all = [...SCREENS, { name: "bots/When it runs" }];
        assert.doesNotMatch(
            findScreen(all, "nope", gone).problem,
            /When it runs/
        );
    });

    it("says what the press did", () => {
        const did = (o) => noteFor({ pressed: ["Grant"], ...o });
        assert.equal(did({}), "Nothing happens.");
        assert.equal(did({ changed: true }), "The screen changes.");
        assert.equal(did({ changed: true, opened: true }), "A window opens.");
        assert.equal(did({ missing: "Save" }), 'There\'s no "Save" here.');
        assert.equal(noteFor({ pressed: [] }), "");
    });
});

/**
 * Static pin: Settings › MCP Server › Other computers (DASH-371) has a
 * main-process handler for each of its channels, and the MCP Dash server
 * comes back when a closed Dash is reopened.
 */
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "electron.js"), "utf8");

const CHANNELS = {
    MCP_OTHER_COMPUTERS_GET: "getOtherComputers(",
    MCP_OTHER_COMPUTERS_SET_ON: "setOtherComputersOn(",
    MCP_OTHER_COMPUTERS_ADD: "addOtherComputer(",
    MCP_OTHER_COMPUTERS_REMOVE: "removeOtherComputer(",
    MCP_OTHER_COMPUTERS_NEW_KEY: "newOtherComputerKey(",
    MCP_OTHER_COMPUTERS_GET_KEY: "getOtherComputerKey(",
};

/** The body of `app.on("<event>", …)`. */
function appHandler(event) {
    const start = src.indexOf(`app.on("${event}"`);
    assert.notEqual(start, -1, `no ${event} handler`);
    return src.slice(start, src.indexOf("\n});", start));
}

describe("other computers IPC handlers", () => {
    for (const [channel, call] of Object.entries(CHANNELS)) {
        it(`${channel} → mcpDashServerController.${call}`, () => {
            const at = src.indexOf(`loggedHandle(${channel},`);
            assert.notEqual(at, -1, `${channel} has no handler`);
            const handler = src.slice(at, src.indexOf(");\n", at));
            assert.ok(handler.includes(`mcpDashServerController.${call}`));
        });
        it(`${channel} is imported from dash-core`, () => {
            assert.match(src, new RegExp(`^ {4}${channel},$`, "m"));
        });
    }
});

it("an older dash-core without these channels still starts", () => {
    const first = src.indexOf("loggedHandle(MCP_OTHER_COMPUTERS_GET,");
    assert.match(
        src.slice(first - 80, first),
        /if \(MCP_OTHER_COMPUTERS_GET\) \{\s*logger\.$/
    );
});

describe("closing and reopening Dash", () => {
    it("closing the last window stops the server without saving it as off", () => {
        assert.match(
            appHandler("window-all-closed"),
            /mcpDashServerController\.stopServer\(null\)/
        );
    });
    it("reopening starts it again, after the window is made", () => {
        assert.match(
            appHandler("activate"),
            /createWindow\(\);[\s\S]*mcpDashServerController\.autoStart\(mainWindow\)/
        );
    });
});

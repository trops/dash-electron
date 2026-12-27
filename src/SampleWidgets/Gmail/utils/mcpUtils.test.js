const { toAddresses } = require("./mcpUtils");

describe("toAddresses — the Gmail server takes a list of addresses", () => {
    it.each([
        ["bob@x.com", ["bob@x.com"]],
        ["Ann <ann@x.com>", ["ann@x.com"]],
        ['"Lee, Ann" <ann@x.com>, bob@x.com', ["ann@x.com", "bob@x.com"]],
        ["a@x.com; b@x.com,", ["a@x.com", "b@x.com"]],
        ["", []],
    ])("%s", (text, list) => expect(toAddresses(text)).toEqual(list));
});

/**
 * A stand-in chat app for the flows: an MCP server on stdio with a
 * "send a message" tool. Each message is a JSON line in the file named by its
 * first argument; the channel "bad" is refused, as a real chat would. The
 * replies in a message's thread are the JSON lines of "<that file>.replies".
 */
const fs = require("fs");
const FILE = process.argv[2];
const TOOLS = [
    {
        name: "list_channels",
        description: "List channels",
        inputSchema: { type: "object", properties: {} },
    },
    {
        name: "send_message",
        description: "Send a message to a channel",
        inputSchema: {
            type: "object",
            properties: {
                channel_id: {
                    type: "string",
                    description: "The channel to post in, like C123",
                },
                text: { type: "string", description: "The message" },
                thread_ts: { type: "string", description: "Post in it" },
            },
            required: ["channel_id", "text"],
        },
    },
    {
        name: "read_thread",
        description: "Read a message's thread",
        inputSchema: {
            type: "object",
            properties: {
                channel_id: { type: "string" },
                thread_ts: { type: "string" },
            },
            required: ["channel_id", "thread_ts"],
        },
    },
];
const say = (o) =>
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...o })}\n`);
require("readline")
    .createInterface({ input: process.stdin })
    .on("line", (line) => {
        let m;
        try {
            m = JSON.parse(line);
        } catch (_e) {
            return;
        }
        if (m.id === undefined) return;
        const ok = (result) => say({ id: m.id, result });
        const text = (t, isError) =>
            ok({ isError, content: [{ type: "text", text: t }] });
        if (m.method === "initialize")
            return ok({
                protocolVersion: m.params.protocolVersion,
                capabilities: { tools: {} },
                serverInfo: { name: "fake-chat", version: "1.0.0" },
            });
        if (m.method === "tools/list") return ok({ tools: TOOLS });
        if (m.method === "ping") return ok({});
        if (m.method === "tools/call") {
            const a = m.params.arguments || {};
            if (a.channel_id === "bad") return text("channel_not_found", true);
            const lines = (f) =>
                fs.existsSync(f)
                    ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean)
                    : [];
            if (m.params.name === "read_thread") {
                const messages = lines(`${FILE}.replies`)
                    .map(JSON.parse)
                    .filter((x) => x.thread_ts === a.thread_ts);
                return text(JSON.stringify({ messages }), false);
            }
            fs.appendFileSync(FILE, `${JSON.stringify(a)}\n`);
            // In words, as slack-mcp-server says it. Each message's id is its
            // place in the file.
            return text(
                `Successfully posted message to channel ${a.channel_id} (ts=${
                    lines(FILE).length
                }.0)`,
                false
            );
        }
        return say({ id: m.id, error: { code: -32601, message: "Unknown" } });
    });

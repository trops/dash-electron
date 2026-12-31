/**
 * A stand-in Ollama for the flows (dash-core DASH-360): two models, one that
 * uses tools and one that doesn't. Runs no model: it always says `says`.
 *
 *   const ollama = await startOwnModelServer({ says: "Hello" });
 *   ollama.url, ollama.chats() (how many questions), ollama.last() (what the
 *   last one asked), await ollama.close()
 */
const http = require("node:http");

const MODELS = {
    "qwen3:32b": {
        capabilities: ["completion", "tools", "thinking"],
        length: 40960,
    },
    "gemma3:27b": { capabilities: ["completion", "vision"], length: 131072 },
};

async function startOwnModelServer({ says = "Hello" } = {}) {
    let chats = 0;
    let last = null;
    const answer = (url, body) => {
        if (url === "/api/tags")
            return { models: Object.keys(MODELS).map((name) => ({ name })) };
        if (url === "/api/show") {
            const { capabilities, length } = MODELS[body.model];
            return {
                capabilities,
                model_info: {
                    "general.architecture": "x",
                    "x.context_length": length,
                },
            };
        }
        if (url === "/api/chat") {
            chats += 1;
            last = body;
            return {
                message: { role: "assistant", content: says },
                done: true,
                done_reason: "stop",
                prompt_eval_count: 10,
                eval_count: 5,
            };
        }
        return null;
    };
    const server = http.createServer((req, res) => {
        let said = "";
        req.on("data", (d) => (said += d));
        req.on("end", () => {
            const body = answer(req.url, said ? JSON.parse(said) : {});
            res.writeHead(body ? 200 : 404, {
                "content-type": "application/json",
            });
            res.end(`${JSON.stringify(body || { error: "not found" })}\n`);
        });
    });
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    return {
        url: `http://127.0.0.1:${server.address().port}`,
        chats: () => chats,
        last: () => last,
        close: () => {
            server.closeAllConnections();
            return new Promise((ok) => server.close(() => ok()));
        },
    };
}

module.exports = { startOwnModelServer };

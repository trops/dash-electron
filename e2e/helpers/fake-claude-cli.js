#!/usr/bin/env node
/**
 * A stand-in for the Claude Code CLI, for e2e runs: no model, no network.
 *
 * Dash's bots run on the Claude Agent SDK, which spawns the `claude` CLI
 * and talks stream-json over stdin/stdout. The seed fixture points Dash at
 * this script (userData/dash-claude-cli.json), so a bot run, a bot test or
 * a lead question in a test gets a canned answer and never reaches a real
 * model, even on a computer where Claude Code is signed in.
 *
 * The answer is FAKE_CLAUDE_ANSWER (env) or a fixed sentence. Every run
 * appends one JSON line (the prompt it got) to FAKE_CLAUDE_LOG when set,
 * so a test can assert that a button really started a run.
 *
 * FAKE_CLAUDE_SCRIPT (a file path): a JSON list of { match, answer }; the
 * first whose regular expression `match` is in the prompt gives the answer
 * (a flow test's bots answer differently on a second try).
 *
 * FAKE_CLAUDE_HOLD (a file path): while that file exists and its text is in
 * the prompt, the run waits before answering, so a test can keep a job
 * running (the story check's "1 running"). Removing the file lets it end.
 */
const fs = require("fs");
const readline = require("readline");

const args = process.argv.slice(2);
if (args.includes("--version") || args.includes("-v")) {
    process.stdout.write("2.1.999 (Claude Code)\n");
    process.exit(0);
}

function scripted(prompt) {
    const file = process.env.FAKE_CLAUDE_SCRIPT;
    if (!file) return null;
    try {
        const rules = JSON.parse(fs.readFileSync(file, "utf8"));
        const hit = (Array.isArray(rules) ? rules : []).find(
            (r) => r && r.match && new RegExp(r.match).test(String(prompt))
        );
        return hit ? String(hit.answer) : null;
    } catch (_e) {
        return null;
    }
}

const ANSWER =
    process.env.FAKE_CLAUDE_ANSWER ||
    "Done. (A canned answer from the e2e fake Claude CLI: no model ran.)";
// The checks library's Describe it (dash-core DASH-350): the Dash Lead
// writes one check, as checkLibraryController's prompt asks. Canned: a
// script check with one input.
const CHECK_ASK = "Write ONE Dash workflow check";
const CHECK_ANSWER = `<check>${JSON.stringify({
    name: "Plan lists files and their tests",
    what: "The plan the Planner hands on lists the files it will change, and a test for each one.",
    kind: "script",
    check: {
        kind: "script",
        script: "function check({ input }) {\n  const a = String((input && input.answer) || '');\n  return /files/.test(a) ? { pass: true, reason: 'The plan lists files' } : { pass: false, reason: 'The plan lists no files' };\n}",
        timeoutSec: 10,
    },
    inputs: [
        {
            key: "ignore",
            label: "Files that need no test",
            default: "docs/**, *.md",
        },
    ],
    fails: "No test for src/utils/formatBytes.js",
    says: "Here's what it will run. It's a script: it reads the plan in the handoff, so it runs without AI and costs nothing. Read it, then save it, or tell me what to change.",
})}</check>`;
const isCheckAsk = (prompt) => String(prompt || "").includes(CHECK_ASK);
// Making a No AI bot (dash-core bot-teams TEAM-018 AC38): the Dash Lead
// writes it once as fixed steps, or says it needs AI each time.
const BOT_ASK = "Write ONE Dash bot that runs WITHOUT AI";
const isBotAsk = (prompt) => String(prompt || "").includes(BOT_ASK);
const botAnswer = (prompt) =>
    /The user's words: .*decide/.test(String(prompt))
        ? `<bot>${JSON.stringify({
              needsAi: "someone has to decide what matters.",
          })}</bot>`
        : `<bot>${JSON.stringify({
              name: "Poster",
              says: "It posts one message, the same way every time.",
              job: {
                  id: "post",
                  name: "Post the title",
                  says: "Posts the ticket's title",
                  params: [
                      {
                          key: "channel",
                          label: "Channel",
                          options: ["C1", "C2"],
                      },
                  ],
                  steps: [
                      {
                          name: "post",
                          note: "Posts the ticket's title",
                          tool: "Test Chat › send_message",
                          args: {
                              channel_id: "{with.channel}",
                              text: "{item.title}",
                          },
                      },
                  ],
              },
          })}</bot>`;
const canned = (prompt) =>
    isCheckAsk(prompt)
        ? CHECK_ANSWER
        : isBotAsk(prompt)
        ? botAnswer(prompt)
        : null;
const SESSION = `fake-${process.pid}-${Date.now()}`;
const out = (m) => process.stdout.write(JSON.stringify(m) + "\n");

function log(entry) {
    const file = process.env.FAKE_CLAUDE_LOG;
    if (!file) return;
    try {
        fs.appendFileSync(
            file,
            JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n"
        );
    } catch (_e) {
        /* best effort */
    }
}

function textOf(content) {
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
        return content
            .map((c) => (c && c.type === "text" ? c.text : ""))
            .join("\n");
    }
    return "";
}

// Every team bot ends with the standard handoff (always on since John
// 2026-12-16): when Dash's hand-off rules are in the run, an answer
// without a ```json block gets one, as a real bot's would.
const HANDOFF_RULES = "Hand-off: end every answer with one ```json block";
// The SDK sends the system prompt in its initialize request on stdin.
let systemPrompt = "";
function withHandoff(said, prompt) {
    const asked = [String(prompt), systemPrompt, ...args].some((a) =>
        String(a).includes(HANDOFF_RULES)
    );
    if (!asked || /```json/.test(said)) return said;
    const summary = said.split("\n")[0].slice(0, 200);
    return `${said}\n\n\`\`\`json\n${JSON.stringify({
        status: "ok",
        summary,
    })}\n\`\`\``;
}

// A lead's answer offers replies (dash-core DASH-330): when the lead's
// rules ask for a <replies> list, the canned answer ends with two, as a
// real lead's would, so a flow can click one.
const REPLIES_RULE = "inside <replies></replies>";
const REPLIES = ["Queue after #12", "Tonight"];
function withReplies(said, prompt) {
    const asked = [String(prompt), systemPrompt, ...args].some((a) =>
        String(a).includes(REPLIES_RULE)
    );
    if (!asked || /<replies>/.test(said)) return said;
    return `${said}\n<replies>${JSON.stringify(REPLIES)}</replies>`;
}

function held(prompt) {
    const file = process.env.FAKE_CLAUDE_HOLD;
    if (!file) return false;
    try {
        const key = fs.readFileSync(file, "utf8").trim();
        return !!key && String(prompt).includes(key);
    } catch (_e) {
        return false;
    }
}

function answer(prompt) {
    if (held(prompt)) {
        setTimeout(() => answer(prompt), 500);
        return;
    }
    log({ prompt: String(prompt).slice(0, 2000), args });
    const said = withReplies(
        withHandoff(scripted(prompt) || ANSWER, prompt),
        prompt
    );
    out({
        type: "system",
        subtype: "init",
        session_id: SESSION,
        model: "fake-model",
        tools: [],
        mcp_servers: [],
        cwd: process.cwd(),
        permissionMode: "default",
        apiKeySource: "none",
    });
    out({
        type: "assistant",
        session_id: SESSION,
        parent_tool_use_id: null,
        message: {
            id: `msg_${SESSION}`,
            type: "message",
            role: "assistant",
            model: "fake-model",
            content: [
                {
                    type: "text",
                    text: canned(prompt) || said,
                },
            ],
            stop_reason: "end_turn",
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
        },
    });
    out({
        type: "result",
        subtype: "success",
        is_error: false,
        session_id: SESSION,
        result: canned(prompt) || said,
        num_turns: 1,
        duration_ms: 1,
        duration_api_ms: 1,
        total_cost_usd: 0,
        usage: {
            input_tokens: 1,
            output_tokens: 1,
            cache_read_input_tokens: 0,
            cache_creation_input_tokens: 0,
        },
        permission_denials: [],
    });
}

// `-p <prompt>` (print mode, no stdin protocol).
const p =
    args.indexOf("-p") >= 0 ? args.indexOf("-p") : args.indexOf("--print");
const streamIn =
    args.includes("stream-json") &&
    args[args.indexOf("--input-format") + 1] === "stream-json";
if (!streamIn) {
    const prompt =
        p >= 0 && args[p + 1] && !args[p + 1].startsWith("-")
            ? args[p + 1]
            : "";
    if (held(prompt)) {
        // Wait until the hold is lifted, then answer and exit.
        const wait = () => {
            if (held(prompt)) return setTimeout(wait, 500);
            if (args.includes("stream-json")) answer(prompt);
            else
                process.stdout.write(
                    (canned(prompt) || withHandoff(ANSWER, prompt)) + "\n"
                );
            process.exit(0);
        };
        wait();
    } else {
        if (args.includes("stream-json")) answer(prompt);
        else
            process.stdout.write(
                (canned(prompt) || withHandoff(ANSWER, prompt)) + "\n"
            );
        process.exit(0);
    }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
    let m;
    try {
        m = JSON.parse(line);
    } catch (_e) {
        return;
    }
    if (m.type === "control_request") {
        const sub = m.request && m.request.subtype;
        if (sub === "initialize") {
            const sp = m.request.systemPrompt;
            const ap = m.request.appendSystemPrompt;
            systemPrompt = [
                ...(Array.isArray(sp) ? sp : [sp]),
                ...(Array.isArray(ap) ? ap : [ap]),
            ]
                .map((x) =>
                    typeof x === "string" ? x : JSON.stringify(x || "")
                )
                .join("\n");
        }
        out({
            type: "control_response",
            response: {
                subtype: "success",
                request_id: m.request_id,
                response:
                    sub === "initialize"
                        ? {
                              commands: [],
                              output_style: "default",
                              available_output_styles: ["default"],
                              models: [],
                              account: {},
                          }
                        : {},
            },
        });
        return;
    }
    if (m.type === "user") {
        answer(textOf(m.message && m.message.content));
        // One answer per run: the SDK closes stdin when it's done.
    }
});
rl.on("close", () => process.exit(0));

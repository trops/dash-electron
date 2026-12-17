/**
 * The boards' jobs for the DASH-339 Jobs stories, put on the fixture's
 * jobs in the running app (prep) and put back after the picture (undo):
 * job #12 waiting on you at Planner's plan, job #10 failed at Coder, each
 * with the boards' steps (Setup, Triage, Planner, Coder, Reviewer,
 * Teardown), titles and activity lines.
 *
 * The app keeps its jobs in memory once loaded, so they're changed there,
 * through dash-core's own job tracker (botController._jobs) and job log
 * (botController._jobLog), the way the app itself writes them. Job #12's
 * plan waits on "You approve the plan" through a checks job written to the
 * goals folder and loaded by the app's goal store (goalController).
 *
 * Until Dry run (dash-core DASH-349, #1144) is on master; then the Jobs
 * story uses a real dry-run job waiting at Planner.
 */
const F = require("../flows/_flows");

const PLAN_GOAL = "goal_fx12plan";
const PLAN_TASK = "task_fx12plan";

/** Runs in the app's main process: the boards' data on jobs #12 and #10. */
function apply(
    _electron,
    { cf, planner, coder, triage, goalId, taskId, waitingId = null }
) {
    const req =
        globalThis.__e2eRequire ||
        (process.mainModule && process.mainModule.require);
    const core = req("@trops/dash-core/electron");
    const fs = req("fs");
    const path = req("path");
    const { app } = req("electron");
    const bc = core.botController;
    const goals = core.goalController;
    const tracker = bc._jobs;
    const log = bc._jobLog;
    const T = Date.now() - 6 * 60 * 1000;
    const at = (s) => new Date(T + s * 1000).toISOString();
    const step = (id, botId, botName, status, start, secs, summary, more) => ({
        id,
        botId,
        botName,
        status,
        why: null,
        runAt: at(start),
        startedAt: at(start),
        endedAt: secs == null ? null : at(start + secs),
        summary,
        goalId: null,
        conversationId: null,
        given: {
            prompt: `${botName}'s instructions, and what the bot before it handed on.`,
        },
        ...(more || {}),
    });
    const saved = {};
    // Fresh step ids each time: an earlier prep's log lines stay with
    // its own ids.
    const k = Date.now().toString(36);
    const sid = (x) => `step_b${x}${k}`;
    const put = (id, change) => {
        const job = tracker.get(id);
        if (!job) return;
        saved[id] = JSON.parse(JSON.stringify(job));
        Object.assign(job, change);
    };
    // Job #12: waiting on you at Planner's plan.
    // The board's #12 goes on the real dry-run job waiting at Planner when
    // there is one (it takes the number 12; the fixture's #12 steps aside).
    const twelve = waitingId || "job_fxcf12";
    if (waitingId) put("job_fxcf12", { number: 112 });
    // The real job's own checks job stays on one of its steps (Triage's,
    // folded), so it isn't listed apart under Checked runs.
    const real = tracker.get(twelve);
    const realGoal =
        (real && (real.steps || []).map((st) => st.goalId).find(Boolean)) ||
        null;
    put(twelve, {
        number: 12,
        // The board's job, not a test run (prep only).
        test: false,
        title: 'DASH-251 formatCount(-1200) shows "-1200" instead of "-1.2K"',
        item: {
            id: "DASH-251",
            url: "https://jira.fixture.test/browse/DASH-251",
            title: 'formatCount(-1200) shows "-1200" instead of "-1.2K"',
            source: "fixture",
        },
        status: "needs-you",
        endedAt: null,
        try: 1,
        steps: [
            step(sid("12a"), "setup", "Setup", "done", 0, 4, "workspace ready"),
            step(
                sid("12b"),
                triage,
                "Triage",
                "done",
                4,
                21,
                "picked up DASH-251",
                realGoal ? { goalId: realGoal } : null
            ),
            step(
                sid("12c"),
                planner,
                "Planner",
                "needs-you",
                25,
                null,
                "plan ready\n\nThe plan is ready: format the absolute value, then put the sign back; add tests for -999, -1200 and -1,500,000; open a pull request on dash-core.",
                {
                    goalId,
                    handoff: {
                        status: "ok",
                        title: "Fix negative numbers in formatCount",
                        steps: [
                            "Format the absolute value, then put the sign back",
                            "Add tests for -999, -1200 and -1,500,000",
                            "Open a pull request on dash-core",
                        ],
                        files_changed: [],
                    },
                }
            ),
            step(sid("12d"), coder, "Coder", "queued", 25, null, ""),
            step(sid("12e"), "reviewer", "Reviewer", "queued", 25, null, ""),
            step(sid("12f"), "teardown", "Teardown", "queued", 25, null, ""),
        ],
    });
    // Job #10: failed at Coder (its checks job is the fixture's).
    const ten = tracker.get("job_fxcf10");
    const coderGoal =
        ten && (ten.steps || []).find((s) => s.botName === "Coder");
    put("job_fxcf10", {
        status: "failed",
        try: 1,
        steps: [
            step(sid("10a"), "setup", "Setup", "done", 0, 4, "workspace ready"),
            step(sid("10b"), triage, "Triage", "done", 4, 20, "sized DASH-247"),
            step(
                sid("10c"),
                planner,
                "Planner",
                "done",
                24,
                120,
                "plan approved"
            ),
            step(
                sid("10d"),
                coder,
                "Coder",
                "failed",
                144,
                80,
                "Lint passes failed 3 times\n\nChanged formatCount to round 999999 to 1M. Lint still reports an unused variable.",
                {
                    goalId: coderGoal ? coderGoal.goalId : null,
                    handoff: coderGoal ? coderGoal.handoff : null,
                }
            ),
            step(sid("10e"), "reviewer", "Reviewer", "skipped", 224, 0, ""),
            step(sid("10f"), "teardown", "Teardown", "done", 224, 3, ""),
        ],
    });
    // Activity lines, through the app's job log.
    const lines = (jobId, stepId, who, botId, told, tools) => {
        log.append(jobId, stepId, {
            type: "start",
            who,
            botId,
            role: "work",
            told,
        });
        tools.forEach(([name, input], i) => {
            const id = `${stepId}_t${i}`;
            log.append(jobId, stepId, { type: "tool", who, id, name, input });
            log.append(jobId, stepId, {
                type: "result",
                who,
                id,
                ok: true,
                output: "",
            });
        });
    };
    lines(
        twelve,
        sid("12c"),
        "Planner",
        planner,
        "Plan DASH-251 from Triage's handoff.",
        [
            ["Read", { file_path: "src/utils/format.js" }],
            ["Read", { file_path: "test/format.test.js" }],
            ["Write", { file_path: "PLAN.md" }],
        ]
    );
    lines(twelve, sid("12b"), "Triage", triage, "Size DASH-251 and label it.", [
        ["Read", { file_path: "DASH-251" }],
    ]);
    lines(
        "job_fxcf10",
        sid("10d"),
        "Coder",
        coder,
        "Do the approved plan for DASH-247.",
        [
            [
                "Edit",
                {
                    file_path: "src/utils/format.js",
                    old_string: "const rounded = n;",
                    new_string: "const rounded = Math.round(n);",
                },
            ],
            ["Bash", { command: "npm run lint" }],
            [
                "Edit",
                {
                    file_path: "src/utils/format.js",
                    old_string: "console.log(n);",
                    new_string: "",
                },
            ],
        ]
    );
    log.flush();
    // Planner's plan waits on you: a checks job at "You approve the plan".
    const dir = path.join(app.getPath("userData"), "goals", goalId);
    fs.mkdirSync(path.join(dir, "tasks"), { recursive: true });
    fs.writeFileSync(
        path.join(dir, "goal.json"),
        JSON.stringify({
            id: goalId,
            workspaceId: cf,
            title: "Planner · DASH-251",
            status: "working",
            source: { kind: "bot", label: "Planner", ref: planner },
            createdAt: T,
            updatedAt: T + 60000,
            flow: {
                kind: "bot-checks",
                botId: planner,
                onFail: "retry",
                handsOn: "answer",
                maxRounds: 3,
                steps: [
                    {
                        id: "step_work",
                        kind: "bot",
                        name: "Planner",
                        botId: planner,
                    },
                    {
                        id: "step_c0",
                        kind: "check",
                        name: "Plan has steps and tests",
                        check: { kind: "command" },
                    },
                    {
                        id: "step_c1",
                        kind: "you",
                        name: "You approve the plan",
                    },
                ],
            },
        })
    );
    fs.writeFileSync(
        path.join(dir, "tasks", `${taskId}.json`),
        JSON.stringify({
            id: taskId,
            goalId,
            title: "DASH-251 formatCount(-1200)",
            status: "ready",
            round: 1,
            maxRounds: 3,
            stepId: "step_c1",
            holder: null,
            history: [
                {
                    stepId: "step_work",
                    status: "passed",
                    said: "bot",
                    botName: "Planner",
                    round: 1,
                    at: T + 60000,
                    output: { answer: "Fix negative numbers in formatCount" },
                },
                {
                    stepId: "step_c0",
                    status: "passed",
                    by: "dash",
                    said: "dash",
                    round: 1,
                    at: T + 62000,
                    summary:
                        "3 steps, each testable; tests named for -999, -1200 and -1,500,000",
                    evidence: [
                        { label: "exit code", value: "0" },
                        { label: "output", value: "plan: 3 steps, 3 tests" },
                    ],
                },
            ],
        })
    );
    goals.store().load();
    globalThis.__dash339Saved = saved;
}

/** Runs in the main process: put jobs #12 and #10 back, remove the rest. */
function revert(_electron, { goalId }) {
    const req =
        globalThis.__e2eRequire ||
        (process.mainModule && process.mainModule.require);
    const core = req("@trops/dash-core/electron");
    const fs = req("fs");
    const path = req("path");
    const { app } = req("electron");
    const tracker = core.botController._jobs;
    const saved = globalThis.__dash339Saved || {};
    for (const [id, was] of Object.entries(saved)) {
        const job = tracker.get(id);
        if (!job) continue;
        for (const k of Object.keys(job)) delete job[k];
        Object.assign(job, was);
    }
    globalThis.__dash339Saved = null;
    fs.rmSync(path.join(app.getPath("userData"), "goals", goalId), {
        recursive: true,
        force: true,
    });
    core.goalController.store().load();
}

const args = () => ({
    cf: F.FX.cf,
    planner: F.FX.planner,
    coder: F.FX.coder,
    triage: F.FX.triage,
    goalId: PLAN_GOAL,
    taskId: PLAN_TASK,
});

const boardJobs = {
    prep: async (page, { electronApp }) => {
        await electronApp.evaluate(apply, args());
    },
    // The board's #12 on the newest job waiting on you (a real dry run).
    onWaiting: async (page, { electronApp }) => {
        const jobs = (await F.api(page, "bots.listJobs", F.FX.cf)) || [];
        // The one waiting at Planner's plan (not another team stop).
        const waiting =
            jobs.find(
                (j) =>
                    j.status === "needs-you" &&
                    (j.steps || []).some(
                        (st) =>
                            st.botName === "Planner" &&
                            st.status === "needs-you"
                    )
            ) || jobs.find((j) => j.status === "needs-you");
        await electronApp.evaluate(apply, {
            ...args(),
            waitingId: waiting ? waiting.id : null,
        });
    },
    undo: async (page, { electronApp }) => {
        await electronApp.evaluate(revert, args());
    },
};

module.exports = { boardJobs };

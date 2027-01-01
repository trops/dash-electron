/**
 * Static pin: every team-lead IPC channel (bot-teams TEAM-002 / TEAM-003) has
 * a main-process handler wired to botController.
 */
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "electron.js"), "utf8");

const CHANNELS = {
    BOTS_ENSURE_LEAD: "botController.ensureLead(",
    BOTS_SET_LEAD_ENABLED: "botController.setLeadEnabled(",
    BOTS_GET_TEAM_SETTINGS: "botController.getTeamSettings(",
    BOTS_DISMISS_LEAD_INTRO: "botController.dismissLeadIntro(",
    BOTS_BUILTIN_INSTRUCTIONS: "botController.builtinInstructions(",
    BOTS_DISMISS_LAYERS_NOTICE: "botController.dismissLayersNotice(",
    BOTS_GET_SETTINGS: "botController.getBotSettings(",
    BOTS_SET_SETTINGS: "botController.setBotSettings(",
    BOTS_ASK_LEAD: "botController.askLead(",
};

// Lead drafts (TEAM-005) are gone — the lead hands off to the Dash team
// (consolidation Phase 2c-2).
it("has no drafts IPC", () => {
    assert.doesNotMatch(
        src,
        /BOTS_LIST_DRAFTS|BOTS_DISMISS_DRAFT|botController\.(listDrafts|dismissDraft)/
    );
});

describe("team lead IPC handlers", () => {
    for (const [channel, call] of Object.entries(CHANNELS)) {
        it(`${channel} → ${call}`, () => {
            const re = new RegExp(
                `loggedHandle\\(${channel},[\\s\\S]{0,240}${call.replace(
                    /[.(]/g,
                    "\\$&"
                )}`
            );
            assert.match(src, re);
        });
    }
});

// Lead-workspace release 5: the asking conversation reaches botController
// (its bots record it on their runs) — a short string only.
describe("team lead IPC — the asking conversation", () => {
    it("BOTS_ASK_LEAD passes the asking conversation", () => {
        assert.match(
            src,
            /loggedHandle\(BOTS_ASK_LEAD,[\s\S]{0,900}conversationId:\s*msg &&\s*typeof msg\.conversationId === "string" &&\s*msg\.conversationId\.length <= 128/
        );
    });
});

// A question to a lead isn't a job (DASH-370): both reach botController.
describe("questions and jobs", () => {
    it("BOTS_ASK_LEAD passes what was typed", () => {
        assert.match(
            src,
            /loggedHandle\(BOTS_ASK_LEAD,[\s\S]{0,1200}shown:\s*msg && typeof msg\.shown === "string"/
        );
    });
    it("BOTS_LIST_JOBS passes `work`", () => {
        assert.match(
            src,
            /loggedHandle\(BOTS_LIST_JOBS,[\s\S]{0,700}work: !!\(msg && msg\.work\)/
        );
    });
});

// Bots view backend (bot-teams TEAM-011 / B1).
describe("Bots view IPC handlers", () => {
    it("BOTS_GET_RUNS → botController.getRuns(botId, { limit })", () => {
        assert.match(
            src,
            /loggedHandle\(\s*BOTS_GET_RUNS,[\s\S]{0,200}botController\.getRuns\([\s\S]{0,80}limit/
        );
    });

    it("BOTS_RUN passes continueConversation (reply to continue)", () => {
        assert.match(
            src,
            /loggedHandle\(\s*BOTS_RUN,[\s\S]{0,700}botController\.run\([\s\S]{0,120}continueConversation/
        );
    });
    it("BOTS_RUN passes the team it runs for (DASH-347)", () => {
        assert.match(
            src,
            /loggedHandle\(\s*BOTS_RUN,[\s\S]{0,900}workspaceId:\s*workspaceId != null \? String\(workspaceId\) : null/
        );
    });
    it("BOTS_RUN passes planId (a Dash team run inside a Create plan, 4e-1)", () => {
        assert.match(
            src,
            /\{ botId, prompt, continueConversation, planId, workspaceId \}[\s\S]{0,600}planId: planId \|\| null/
        );
    });
});

// Tasks via MCP (bot-teams TEAM-016).
describe("Tasks via MCP IPC handlers", () => {
    const LOGGED = {
        BOTS_LIST_MCP_TASKS: "botController.listMcpTasks(",
        BOTS_LIST_MCP_ROUTES: "botController.listMcpRoutes(",
        BOTS_LIST_MCP_TASK_TEAMS: "botController.listMcpTaskTeams(",
        BOTS_SET_TAKES_MCP_TASKS: "botController.setTakesMcpTasks(",
        BOTS_SET_ASKS_TASK_PASSPHRASE: "botController.setAsksTaskPassphrase(",
        BOTS_SET_ONE_JOB_AT_A_TIME: "botController.setOneJobAtATime(",
        // A team's standard handoff switch (DASH-101).
        BOTS_SET_USES_HANDOFFS: "botController.setUsesHandoffs(",
        // The bot handoff fundamentals (DASH-106, -108, -109, -110).
        BOTS_CHECK_SETUP: "botController.checkSetup(",
        BOTS_CHECK_PACKAGES_LIST: "botController.listCheckPackages(",
        BOTS_CHECK_PACKAGES_SEARCH: "botController.searchCheckPackages(",
        BOTS_CHECK_PACKAGE_INSTALL: "botController.installCheckPackage(",
        BOTS_CHECK_PACKAGE_REMOVE: "botController.removeCheckPackage(",
        BOTS_SUGGEST_CHECKS: "botController.suggestChecks(",
        BOTS_DRAFT_CHECK: "botController.draftCheck(",
        BOTS_TRY_CHECK: "botController.tryCheck(",
        BOTS_SAVE_CHECK: "botController.saveCheck(",
        BOTS_TEAM_CHECKS: "botController.teamChecks(",
        BOTS_RESOLVE_TEAM_CHECK: "botController.resolveTeamCheck(",
        BOTS_REPOS_WITHOUT_CHECKS: "botController.reposWithoutChecks(",
        BOTS_SET_UP_REPO_CHECKS: "botController.setUpRepoChecks(",
        BOTS_TEST_TEAM: "botController.testTeam(",
        BOTS_SET_TEST_ITEM: "botController.setTestItem(",

        BOTS_TASK_PASSPHRASE_STATE: "botController.getTaskPassphraseState(",
        BOTS_TASK_PASSPHRASE_REMOVE: "botController.removeTaskPassphrase(",
        BOTS_UNLOCK_MCP_TASKS: "botController.unlockMcpTasks(",
        // How long a job started over MCP waits on an approval (DASH-32).
        BOTS_GET_APPROVAL_WAIT_HOURS: "botController.approvalWaitHours(",
        BOTS_SET_APPROVAL_WAIT_HOURS: "botController.setApprovalWaitHours(",
    };
    for (const [channel, call] of Object.entries(LOGGED)) {
        it(`${channel} → ${call}`, () => {
            const re = new RegExp(
                `loggedHandle\\(${channel},[\\s\\S]{0,240}${call.replace(
                    /[.(]/g,
                    (c) => `\\${c}`
                )}`
            );
            assert.match(src, re);
        });
    }

    it("the passphrase (Set, Show) never goes through loggedHandle — its debug console copies payloads", () => {
        assert.match(
            src,
            /ipcMain\.handle\(BOTS_TASK_PASSPHRASE_REVEAL, \(\) =>\s*botController\.revealTaskPassphrase\(\)/
        );
        assert.match(
            src,
            /ipcMain\.handle\(BOTS_TASK_PASSPHRASE_SET, \(e, msg\) =>\s*botController\.setTaskPassphrase\(/
        );
        assert.doesNotMatch(
            src,
            /loggedHandle\(\s*BOTS_TASK_PASSPHRASE_(REVEAL|SET)\b/
        );
    });
});

// Profiles bring their providers (dash-profiles): Allow lets a profile's
// program run.
describe("Provider Allow IPC", () => {
    it("PROVIDER_MARK_SET_UP → providerController.markProviderSetUp(appId, name)", () => {
        assert.match(
            src,
            /loggedHandle\(PROVIDER_MARK_SET_UP,[\s\S]{0,200}providerController\.markProviderSetUp\(/
        );
    });
    it("PROVIDER_APPROVE_RUN → providerController.approveProviderRun(appId, name)", () => {
        assert.match(
            src,
            /loggedHandle\(PROVIDER_APPROVE_RUN,[\s\S]{0,200}providerController\.approveProviderRun\([\s\S]{0,120}message && message\.providerName/
        );
    });
});

// Profile keys (dash-profiles): the phrase never reaches a log.
describe("Profile keys phrase IPC", () => {
    it("set and unlock go through plain ipcMain.handle to the controller", () => {
        assert.match(
            src,
            /ipcMain\.handle\(PROFILE_SET_KEYS_PHRASE,[\s\S]{0,200}profileController\.setKeysPhrase\(/
        );
        assert.match(
            src,
            /ipcMain\.handle\(PROFILE_UNLOCK_KEYS,[\s\S]{0,200}profileController\.unlockKeys\(/
        );
    });
    it("never through loggedHandle", () => {
        assert.doesNotMatch(
            src,
            /loggedHandle\(\s*PROFILE_(SET_KEYS_PHRASE|UNLOCK_KEYS)\b/
        );
    });
});

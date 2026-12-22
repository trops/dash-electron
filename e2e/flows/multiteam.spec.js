/**
 * A bot on more than one team (DASH-347): a member, not a copy. See
 * ACTIONS.md › Multi-team.
 *
 * The UI that offers it (the bot window's "On N teams", Add to team listing
 * bots already on another team) is DASH-338's; until then a bot joins a
 * second team the way the renderer does it, bots.save({ id, teams }), and
 * every check below reads the result back: the app's API, each team's
 * Dashboard settings › Team, and each team's Workflow Run now.
 */
const fs = require("fs");
const path = require("path");
const F = require("./_flows");
const { test, expect, FX, until } = F;

const NEED = "a bot on more than one team (dash-core DASH-347)";
const settings = (page) => page.locator('[data-testid="dashboard-settings"]');

// Dashboard settings › Team of a dashboard: its Bots card's tile names.
async function teamTiles(page, dash, has = null) {
    await F.home(page, dash);
    await page.getByRole("button", { name: "Dashboard settings" }).click();
    await expect(settings(page)).toBeVisible();
    await settings(page).getByRole("button", { name: /^Team/ }).first().click();
    const card = settings(page).locator('[data-testid="team-bots"]');
    await expect(card).toBeVisible();
    // The bots load after the page: wait for the one that should be there.
    if (has) await expect(card).toContainText(has);
    const names = await card.innerText();
    await page.keyboard.press("Escape");
    await F.reload(page);
    return names;
}

// Run Coder for a team the way a team's Run now does, without waiting for
// its checks (the run record is what's read back).
const startCoder = (page, prompt, workspaceId) =>
    page.evaluate(
        ({ id, prompt, workspaceId }) => {
            window.mainApi.bots
                .run(id, prompt, false, { workspaceId })
                .catch(() => {});
        },
        { id: FX.coder, prompt, workspaceId }
    );
const coderRunning = async (page) =>
    ((await F.api(page, "bots.listRunning")) || []).some(
        (r) => r === FX.coder || (r && r.id === FX.coder)
    );

// Coder's runs, newest last, with the team each ran for.
async function coderRuns(page) {
    const runs = (await F.api(page, "bots.getRuns", FX.coder, 50)) || [];
    return runs.map((r) => ({
        team: r.workspaceId != null ? String(r.workspaceId) : null,
        status: r.status,
        checks: (r.checks && r.checks.state) || null,
    }));
}
// Coder's work for a team is over: not running, and its checks job done.
// Between tries its checks run and Coder isn't "running", so not running
// alone can read as over while its work is about to come back (DASH-352).
const coderDoneFor = async (page, team) =>
    !(await coderRunning(page)) &&
    (await coderRuns(page)).every(
        (r) =>
            r.team !== team ||
            (r.status !== "running" &&
                !["checking", "review"].includes(r.checks))
    );

test("MT1 Add a bot to a second team: the same bot, on both teams", async ({
    app: { page },
}) => {
    F.core.need("multi-team", NEED);
    const before = (await F.api(page, "bots.list")).length;
    await F.coderOnProbe(page);
    const coder = await F.bot(page, FX.coder);
    expect(coder.teams).toEqual([FX.cf, FX.probe]);
    expect(String(coder.workspaceId)).toBe(FX.cf);
    // A member, not a copy: still one Coder.
    const all = await F.api(page, "bots.list");
    expect(all.length).toBe(before);
    expect(all.filter((b) => b.name === "Coder").length).toBe(1);
    // Seen on both teams' Team pages.
    expect(await teamTiles(page, "Code Factory", "Coder")).toContain("Coder");
    expect(await teamTiles(page, "Probe", "Coder")).toContain("Coder");
});

test("MT2 A lead can't join a second team", async ({ app: { page } }) => {
    F.core.need("multi-team", NEED);
    // The save is refused, saying why.
    const why = await F.api(page, "bots.save", {
        id: FX.cfLead,
        teams: [FX.cf, FX.probe],
    }).then(
        (r) => (r && r.errors ? r.errors.join(" ") : ""),
        (e) => String((e && e.message) || e)
    );
    expect(why).toContain("leads one team, so it can't join another");
    expect((await F.bot(page, FX.cfLead)).teams).toEqual([FX.cf]);
});

test("MT3 Run it from each team: each run is for that team, sessions kept per team", async ({
    app,
}) => {
    F.core.need("multi-team", NEED);
    const { page } = app;
    await F.coderOnProbe(page);
    // From Probe, then from Code Factory (one run per bot at a time).
    await startCoder(page, "From Probe.", FX.probe);
    await until(
        async () => (await coderRuns(page)).some((r) => r.team === FX.probe),
        "a Coder run for Probe",
        60000
    );
    await until(
        () => coderDoneFor(page, FX.probe),
        "Coder's Probe work over",
        90000
    );
    await startCoder(page, "From Code Factory.", FX.cf);
    await until(
        async () => (await coderRuns(page)).some((r) => r.team === FX.cf),
        "a Coder run for Code Factory",
        60000
    );
    // Wait for it to finish, as for Probe's run: its prompt reaches the CLI
    // and its session is saved only then. Checking sooner raced the run
    // (Electron 45 starts the CLI a little later, DASH-352).
    await until(
        () => coderDoneFor(page, FX.cf),
        "Coder's Code Factory work over",
        90000
    );
    // Both runs reached the (fake) CLI.
    const prompts = app.runs().map((r) => r.prompt || "");
    expect(prompts.some((p) => p.includes("From Probe."))).toBe(true);
    expect(
        prompts.some((p) => p.includes("From Code Factory.")),
        `Code Factory's prompt reached the CLI. Coder's runs: ${JSON.stringify(
            ((await F.api(page, "bots.getRuns", FX.coder, 50)) || []).map(
                (r) => ({
                    team: r.workspaceId,
                    status: r.status,
                    trigger: r.trigger || null,
                    goalId: r.goalId || null,
                    checks: r.checks || null,
                    skipped: r.skipped || null,
                    prompt: String(r.prompt || "").slice(0, 60),
                    error: r.error || r.errorMessage || null,
                })
            )
        )}; CLI prompts: ${JSON.stringify(
            prompts.map((p) => {
                const asked = p.indexOf("What you were asked:");
                return asked >= 0
                    ? `${p.slice(0, 60)} … ${p.slice(asked, asked + 60)}`
                    : p.slice(0, 80);
            })
        )}`
    ).toBe(true);
    // Its sessions are kept per team: its first team's in `session`,
    // Probe's in teamSessions.
    const coder = await F.bot(page, FX.coder);
    expect(coder.session, "Code Factory's session").toBeTruthy();
    expect(
        coder.teamSessions && coder.teamSessions[FX.probe],
        "Probe's session"
    ).toBeTruthy();
});

test("MT4 Probe's Workflow Run now runs Coder for Probe", async ({ app }) => {
    F.core.need("multi-team", NEED);
    F.core.need("workflow-path", "Run now on the Workflow header (DASH-336)");
    const { page } = app;
    await F.coderOnProbe(page);
    await F.reload(page);
    await F.openWorkflow(page, "Probe");
    await F.wfHeader(page)
        .getByRole("button", { name: "Run now", exact: true })
        .click();
    await until(
        async () => (await coderRuns(page)).some((r) => r.team === FX.probe),
        "a Coder run for Probe",
        60000
    ).catch(async () => {
        const status = await page
            .locator('[data-testid="workflow-run-status"]')
            .innerText()
            .catch(() => "");
        throw new Error(`no run for Probe; the header says: "${status}"`);
    });
});

test("MT5 Remove it from one team: still on the other, never deleted", async ({
    app: { page },
}) => {
    F.core.need("multi-team", NEED);
    await F.coderOnProbe(page);
    // Off its first team: Probe becomes its first.
    await F.api(page, "bots.save", { id: FX.coder, teams: [FX.probe] });
    let coder = await F.bot(page, FX.coder);
    expect(coder.teams).toEqual([FX.probe]);
    expect(String(coder.workspaceId)).toBe(FX.probe);
    expect(await teamTiles(page, "Code Factory")).not.toContain("Coder");
    expect(await teamTiles(page, "Probe", "Coder")).toContain("Coder");
    // Off its last team: unassigned, still there.
    await F.api(page, "bots.save", { id: FX.coder, teams: [] });
    coder = await F.bot(page, FX.coder);
    expect(coder, "Coder still exists").toBeTruthy();
    expect(coder.teams).toEqual([]);
    expect(coder.workspaceId == null).toBe(true);
});

test("MT6 An old single-team bot is read as on that team, and saved with teams once", async ({
    app,
}) => {
    F.core.need("multi-team", NEED);
    const { page } = app;
    // The fixture writes bots as before DASH-347 (workspaceId only).
    const reviewer = await F.bot(page, FX.reviewer);
    expect(reviewer.teams).toEqual([FX.cf]);
    expect(String(reviewer.workspaceId)).toBe(FX.cf);
    // The store wrote the list on load.
    const file = path.join(app.ud, "dash-bots.json");
    await until(
        () => {
            const saved = JSON.parse(fs.readFileSync(file, "utf8"));
            const bots = (saved.store || saved).bots || {};
            const r = bots[FX.reviewer];
            return (
                (r &&
                    Array.isArray(r.teams) &&
                    r.teams.length === 1 &&
                    String(r.teams[0]) === FX.cf) ||
                null
            );
        },
        "Reviewer saved with teams: [Code Factory]",
        10000
    );
});

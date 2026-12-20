/**
 * Settings › Skills (DASH-344, the screen map's Settings Skills and
 * Settings Skill From Bot stories): every action on the page. See
 * ACTIONS.md › "Settings › Skills (DASH-344)"; S6 and S7 (Write one,
 * Delete) stay in settings.spec.js.
 *
 * Every saved result is read back through window.mainApi. Nothing reaches
 * a model: Make with AI and the repeat fix's Make a skill with AI open the
 * Dash Lead in Create and send nothing (the fake CLI's run count stays the
 * same); the OS folder picker is stubbed in the main process.
 */
const fs = require("fs");
const path = require("path");
const F = require("./_flows");
const { test, expect, FX, until } = F;

const nav = (page) => page.locator('nav[aria-label="Settings sections"]');
async function openSkills(page) {
    await F.home(page);
    await page
        .getByRole("button", { name: /^Settings/ })
        .first()
        .click();
    await expect(nav(page)).toBeVisible();
    await nav(page)
        .getByRole("button", { name: /^Skills/ })
        .first()
        .click();
    await expect(skillsPage(page)).toBeVisible();
}
const skillsPage = (page) => page.locator('[data-testid="skills-page"]');
const detail = (page) => page.locator('[data-testid="skill-detail"]');
const footer = (page) =>
    page.locator('[data-testid="settings-footer-actions"]');
const footerButton = (page, name) =>
    footer(page).getByRole("button", { name, exact: true });
// A row in the list: its name, then ": 1 bot" / ": Fix" when it has a tag.
const row = (page, name) =>
    skillsPage(page).getByRole("button", {
        name: new RegExp(`^${name}(:|$)`),
    });
async function openSkill(page, name) {
    await row(page, name).first().click();
    await expect(detail(page)).toContainText(name);
}
async function newSkillMenu(page, item) {
    await skillsPage(page)
        .getByRole("button", { name: /^\+ New skill/ })
        .click();
    await page.getByRole("menuitem", { name: new RegExp(`^${item}`) }).click();
}
const skills = async (page) => (await F.api(page, "skills.list")) || [];
const skillNamed = async (page, name) =>
    (await skills(page)).find((s) => s.name === name) || null;
const teamHas = (s, ws) =>
    !!s && (s.teams || []).some((t) => String(t.workspaceId) === String(ws));

test("SM-K1 Search skills narrows the list", async ({ app: { page } }) => {
    await openSkills(page);
    await expect(row(page, "writing-tests")).toBeVisible();
    await skillsPage(page)
        .getByRole("searchbox", { name: /Search skills/ })
        .or(skillsPage(page).getByPlaceholder("Search skills"))
        .first()
        .fill("catalog");
    await expect(row(page, "catalog-rules")).toBeVisible();
    await expect(row(page, "writing-tests")).toHaveCount(0);
    // Matches "when to use it" too, as skills.list() has it.
    const all = await skills(page);
    const shown = all.filter(
        (s) =>
            s.name.includes("catalog") ||
            String(s.description || "")
                .toLowerCase()
                .includes("catalog")
    );
    expect(shown.length).toBeGreaterThan(0);
    for (const s of shown) await expect(row(page, s.name)).toBeVisible();
});

test("SM-K2 Open a skill: When to use it, Instructions, Used by; a built-in is read only", async ({
    app: { page },
}) => {
    await openSkills(page);
    // Yours and Built-in, each row with its bot count or Fix.
    await expect(
        skillsPage(page).getByText("Yours", { exact: true })
    ).toBeVisible();
    await expect(
        skillsPage(page).getByText("Built-in", { exact: true })
    ).toBeVisible();
    await expect(row(page, "ticket-sizing").first()).toHaveAccessibleName(
        /^ticket-sizing: \d+ bots?$/
    );
    await openSkill(page, "catalog-rules");
    for (const t of ["skill-when", "skill-instructions", "skill-used-by"])
        await expect(
            detail(page).locator(`[data-testid="${t}"]`)
        ).toBeVisible();
    await expect(
        detail(page).getByRole("textbox", { name: "When to use it" })
    ).toHaveValue(/Algolia catalog/);
    await expect(
        detail(page).locator('[data-testid="skill-used-by-row"]')
    ).toContainText("Catalog checker");
    // A built-in: plain text, no fields, no Delete, no Save.
    const builtIn = (await skills(page)).find((s) => s.source === "built-in");
    expect(builtIn, "a built-in skill").toBeTruthy();
    await openSkill(page, builtIn.name);
    await expect(
        detail(page).locator('[data-testid="skill-readonly"]')
    ).toBeVisible();
    await expect(
        detail(page).getByRole("textbox", { name: "When to use it" })
    ).toHaveCount(0);
    await expect(
        detail(page).getByRole("button", { name: "Delete skill" })
    ).toHaveCount(0);
});

test("SM-K3 Edit a skill: Discard drops it, Save keeps it", async ({
    app: { page },
}) => {
    await openSkills(page);
    await openSkill(page, "jira-labels");
    const before = await skillNamed(page, "jira-labels");
    const when = detail(page).getByRole("textbox", { name: "When to use it" });
    const body = detail(page).getByRole("textbox", { name: "Instructions" });
    await when.fill("When filing a DASH ticket (discarded)");
    await footerButton(page, "Discard").click();
    await expect(when).toHaveValue(before.description);
    expect((await skillNamed(page, "jira-labels")).description).toBe(
        before.description
    );
    await when.fill("When filing or triaging a ticket in the DASH project");
    await body.fill("Every ticket gets one of: bug, feature, chore.");
    await footerButton(page, "Save").click();
    await until(async () => {
        const s = await F.api(page, "skills.get", "jira-labels");
        return (
            s &&
            s.description ===
                "When filing or triaging a ticket in the DASH project" &&
            /Every ticket gets one of: bug, feature, chore\./.test(s.body)
        );
    }, "skills.get has the new text");
});

test("SM-K4 + New skill › Make with AI opens the Dash Lead in Create, nothing sent", async ({
    app,
}) => {
    const { page } = app;
    await openSkills(page);
    const runs = app.runs().length;
    await newSkillMenu(page, "Make with AI");
    await expect(F.createWindow(page)).toBeVisible();
    await expect(F.createWindow(page)).toContainText(/skill/i);
    await page.waitForTimeout(1000);
    expect(app.runs().length, "no model run").toBe(runs);
});

test("SM-K5 + New skill › From a bot…: tick a paragraph, Next, Save as skill", async ({
    app: { page },
}) => {
    await openSkills(page);
    await newSkillMenu(page, "From a bot");
    const picker = page.locator('[data-testid="from-bot"]');
    await expect(picker).toBeVisible();
    // "Bot": a native select (dash-react's SelectInput), or its listbox.
    const combo = picker.getByRole("combobox", { name: "Bot" });
    if (await combo.count())
        await combo.selectOption({ label: "Coder · Code Factory" });
    else {
        await picker.getByRole("button", { name: /^Bot/ }).click();
        await page
            .getByRole("listbox")
            .last()
            .getByRole("option", { name: /^Coder/ })
            .first()
            .click();
    }
    // Coder's first paragraph (its instructions, then the fixture's note).
    const para = "Make the planned change";
    const first = picker.getByRole("checkbox").first();
    await first.check();
    await picker.getByRole("button", { name: "Next" }).click();
    const form = page.locator('[data-testid="skill-extract"]');
    await expect(form).toBeVisible();
    await form.getByRole("textbox", { name: "Name" }).fill("planned-change");
    await form
        .getByRole("textbox")
        .nth(1)
        .fill("When making a planned change with tests");
    await expect(form.getByRole("textbox").nth(2)).toHaveValue(
        new RegExp(para)
    );
    await form.getByRole("button", { name: "Save as skill" }).click();
    await until(
        async () => !!(await skillNamed(page, "planned-change")),
        "the skill in skills.list()"
    );
    await until(async () => {
        const coder = await F.bot(page, FX.coder);
        return (
            coder &&
            !String(coder.instructions || "").includes(para) &&
            (coder.skills || []).includes("planned-change")
        );
    }, "the paragraph left Coder's SOUL.md and Coder has the skill");
});

test("SM-K6 + New skill › Import folder… adds the folder's skill", async ({
    app,
}) => {
    const { page, electronApp } = app;
    const dir = path.join(app.ud, "import-me", "pr-descriptions");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
        path.join(dir, "SKILL.md"),
        '---\nname: pr-descriptions\ndescription: "When writing the body of a pull request"\n---\n\nSay what changes for the user first, then how it was tested.\n'
    );
    // The OS folder picker answers with that folder.
    await electronApp.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({
            canceled: false,
            filePaths: [folder],
        });
    }, dir);
    await openSkills(page);
    await newSkillMenu(page, "Import folder");
    await until(
        async () => !!(await skillNamed(page, "pr-descriptions")),
        "the folder's skill in skills.list()"
    );
    await expect(row(page, "pr-descriptions")).toBeVisible();
});

test("SM-K7 + New skill › Find shared text › Make a skill from it, Save", async ({
    app: { page },
}) => {
    // Coder and Tester carry the same paragraph (80+ characters).
    const shared =
        "Run npm test before you hand off. If a test fails, say which one and why, then fix it before you go on.";
    for (const id of [FX.coder, FX.tester]) {
        const b = await F.bot(page, id);
        await F.api(page, "bots.save", {
            id,
            instructions: `${b.instructions}\n\n${shared}`,
        });
    }
    await openSkills(page);
    await newSkillMenu(page, "Find shared text");
    const list = page.locator('[data-testid="shared-text"]');
    await expect(list).toBeVisible();
    await list
        .getByRole("button", { name: "Make a skill from it" })
        .first()
        .click();
    const form = page.locator('[data-testid="skill-extract"]');
    await form.getByRole("textbox", { name: "Name" }).fill("hand-off-tests");
    await form
        .getByRole("textbox")
        .nth(1)
        .fill("Before handing off work that has tests");
    await form.getByRole("button", { name: "Save as skill" }).click();
    await until(
        async () => !!(await skillNamed(page, "hand-off-tests")),
        "the skill in skills.list()"
    );
    await until(async () => {
        for (const id of [FX.coder, FX.tester]) {
            const b = await F.bot(page, id);
            if (String(b.instructions || "").includes("say which one and why"))
                return false;
        }
        return true;
    }, "the shared paragraph left both bots");
});

// Three jobs where Triage's check failed on the first try and passed after
// one fix (dash-core failurePatterns.js): a repeat fix.
function seedRepeatFix(ud) {
    const file = path.join(ud, "dash-bots.json");
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    const store = saved.store || saved;
    store.runs = store.runs || {};
    const runs = [];
    for (let i = 0; i < 3; i++) {
        const goalId = `goal_flow_skills_${i}`;
        const day = `2026-12-1${i + 1}`;
        runs.push(
            {
                startedAt: `${day}T09:00:00.000Z`,
                endedAt: `${day}T09:02:00.000Z`,
                at: `${day}T09:02:00.000Z`,
                status: "completed",
                prompt: "Take the next ticket.",
                checks: { goalId, state: "failed" },
            },
            {
                startedAt: `${day}T09:03:00.000Z`,
                endedAt: `${day}T09:05:00.000Z`,
                at: `${day}T09:05:00.000Z`,
                status: "completed",
                prompt: 'Take the next ticket.\n\n"Ticket has a size and a label" failed: the ticket has no size label.\nFix that, then answer again in full.',
                usage: { inputTokens: 9000, outputTokens: 1200 },
                checks: { goalId, state: "passed" },
            }
        );
    }
    store.runs[FX.triage] = [...(store.runs[FX.triage] || []), ...runs];
    fs.writeFileSync(file, JSON.stringify(saved, null, 2));
}
const openSuggestions = async (page) =>
    ((await F.api(page, "skills.suggestions")) || {}).open || [];

test("SM-K8 Repeat fixes: Review › Make a skill with AI opens the Dash Lead, nothing sent", async ({
    app,
}) => {
    const { page } = app;
    seedRepeatFix(app.ud);
    await F.reload(page);
    expect((await openSuggestions(page)).length).toBeGreaterThan(0);
    await openSkills(page);
    const banner = page.locator('[data-testid="skill-suggestions-banner"]');
    await expect(banner).toContainText("A bot keeps needing the same fix");
    await banner.getByRole("button", { name: "Review" }).click();
    const list = page.locator('[data-testid="skill-suggestions"]');
    await expect(list).toContainText("Ticket has a size and a label");
    const runs = app.runs().length;
    await list
        .getByRole("button", { name: "Make a skill with AI" })
        .first()
        .click();
    await expect(F.createWindow(page)).toBeVisible();
    await page.waitForTimeout(1000);
    expect(app.runs().length, "no model run").toBe(runs);
    // Started: it says so (still open until Triage has a new skill).
    const s = await openSuggestions(page);
    expect(s.some((p) => p.started)).toBe(true);
});

test("SM-K8b Repeat fixes: Review › Dismiss, gone after a reload", async ({
    app,
}) => {
    const { page } = app;
    seedRepeatFix(app.ud);
    await F.reload(page);
    await openSkills(page);
    const banner = page.locator('[data-testid="skill-suggestions-banner"]');
    await banner.getByRole("button", { name: "Review" }).click();
    const list = page.locator('[data-testid="skill-suggestions"]');
    await list.getByRole("button", { name: "Dismiss" }).first().click();
    await until(
        async () => (await openSuggestions(page)).length === 0,
        "the suggestion is dismissed"
    );
    await F.reload(page);
    expect(await openSuggestions(page)).toEqual([]);
    await openSkills(page);
    await expect(banner).toHaveCount(0);
});

test("SM-K9 Used by › Give to a team… › a team", async ({ app: { page } }) => {
    await openSkills(page);
    await openSkill(page, "jira-labels");
    await detail(page).getByRole("button", { name: "Give to a team…" }).click();
    const probe = FX.names.probe.name;
    await page
        .getByRole("menuitem", { name: probe, exact: true })
        .first()
        .click();
    await until(
        async () => teamHas(await skillNamed(page, "jira-labels"), FX.probe),
        "Probe has jira-labels (skills.setTeamSkills)"
    );
    await expect(
        detail(page).getByRole("button", { name: `Remove from ${probe}` })
    ).toBeVisible();
});

test("SM-K10 Used by › Remove from a team, and from a bot", async ({
    app: { page },
}) => {
    await F.api(page, "skills.setTeamSkills", FX.probe, ["jira-labels"]);
    await openSkills(page);
    await openSkill(page, "jira-labels");
    const probe = FX.names.probe.name;
    await detail(page)
        .getByRole("button", { name: `Remove from ${probe}` })
        .click();
    await until(
        async () => !teamHas(await skillNamed(page, "jira-labels"), FX.probe),
        "Probe no longer has jira-labels"
    );
    await openSkill(page, "catalog-rules");
    await detail(page)
        .getByRole("button", { name: "Remove from Catalog checker" })
        .click();
    await until(async () => {
        const b = await F.bot(page, FX.catalog);
        return b && !(b.skills || []).includes("catalog-rules");
    }, "Catalog checker no longer has catalog-rules (bots.get(id).skills)");
});

test("SM-K11 Used by › Open: a bot that has it from its team opens", async ({
    app: { page },
}) => {
    await F.api(page, "skills.setTeamSkills", FX.cf, ["jira-labels"]);
    await openSkills(page);
    await openSkill(page, "jira-labels");
    await detail(page).getByRole("button", { name: "Open Reviewer" }).click();
    await expect(nav(page), "Settings closes").toBeHidden();
    await expect(
        page.locator('[data-testid="bot-page"]').first(),
        "Reviewer's window"
    ).toBeVisible({ timeout: 15000 });
    await expect(
        page.locator('[data-testid="bot-page"]').first()
    ).toContainText("Reviewer");
});

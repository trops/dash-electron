/**
 * 11-profile-switch.spec.js
 *
 * Switching profile with bots at work loses nothing (dash-core dash-profiles
 * PRD, US-6 step 2): a job stopped halfway runs again on the way back and
 * keeps its finished step, and an answer Dash waited for, or stopped, is in
 * its own conversation.
 *
 * Bots run on the fixture's stand-in for Claude: no model. dash-core's
 * windows ask the questions; this calls what their buttons call.
 */
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { launchApp, closeApp } = require("../helpers/electron-app");
const { seedFixture, FX } = require("../helpers/seed-fixture");

const ENV = {
    DASH_PROFILE_FOLDERS: "1",
    DASH_RESTART_CODE: "75",
    // Nothing listens here: no run can reach a real model.
    ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
};
const HOLD = "hold-this-answer";

let app = null;
let page = null;
let root = null;

test.afterEach(async () => {
    await closeApp(app, { tempUserData: root }).catch(() => {});
    if (root) fs.rmSync(root, { recursive: true, force: true });
    app = null;
    root = null;
});

async function open() {
    const started = await launchApp(
        root
            ? { userData: root, env: ENV }
            : { hermetic: true, seedUserData: seedFixture, env: ENV }
    );
    app = started.electronApp;
    page = started.window;
    root = started.tempUserData;
}

const bots = (method, ...args) =>
    page.evaluate(([m, a]) => window.mainApi.bots[m](...a), [method, args]);
const hold = (on) => {
    const file = path.join(root, "fake-claude.hold");
    if (on) fs.writeFileSync(file, HOLD);
    else fs.rmSync(file, { force: true });
};

/**
 * Switch to a profile: once the bots at work finish, or with `stop`, now.
 * `meanwhile` runs while it waits. Returns the bots it was waiting for.
 */
async function switchTo(name, { stop = false, meanwhile = null } = {}) {
    const proc = app.process();
    const ended = new Promise((resolve) => proc.once("exit", resolve));
    const waitingFor = await app.evaluate(async (_electron, n) => {
        const host = globalThis.__dashProfileHost;
        const { profiles } = await host.list();
        const { id } =
            profiles.find((p) => p.name === n) ||
            (await host.create({ name: n }));
        const folders = globalThis.__e2eRequire("./lib/profileFolders.cjs");
        folders.assertCanOpen(id);
        // After this call has answered: the app closes under it.
        const { botController } = globalThis.__e2eRequire(
            "@trops/dash-core/electron"
        );
        const names = botController.listWorking().map((w) => w.name);
        setTimeout(() => host.switchTo(id), 300);
        return names;
    }, name);
    if (stop) {
        await app.evaluate(() => {
            const host = globalThis.__dashProfileHost;
            const timer = setInterval(async () => {
                if (!(await host.switchState())) return;
                clearInterval(timer);
                host.stopAndSwitch();
            }, 50);
        });
    }
    if (meanwhile) {
        await expect
            .poll(() =>
                app.evaluate(() => globalThis.__dashProfileHost.switchState())
            )
            .toMatchObject({
                waitingFor: waitingFor.map((n) => ({ name: n })),
            });
        await meanwhile();
    }
    expect(await ended).toBe(75);
    await closeApp(app, { keepUserData: true }).catch(() => {});
    return waitingFor;
}

const job = async () => (await bots("listJobs", FX.cf))[0];
const stepOf = (j, botId) => j.steps.filter((s) => s.botId === botId).pop();

test("a job stopped halfway runs again on the way back, its finished step reused", async () => {
    await open();
    // Coder hands on to Reviewer; Reviewer is held, so the job is halfway.
    for (const id of [FX.coder, FX.reviewer]) {
        const bot = await bots("get", id);
        await bots("save", { ...bot, checks: null });
        await bots("resumeBot", id);
    }
    fs.writeFileSync(
        path.join(root, "fake-claude.script.json"),
        JSON.stringify([
            {
                match: "CHANGE-IT",
                answer: `Changed it. ${HOLD}\n\n\`\`\`json\n${JSON.stringify({
                    status: "ok",
                    summary: `Changed it. ${HOLD}`,
                })}\n\`\`\``,
            },
        ])
    );
    hold(true);
    await page.evaluate((id) => {
        window.mainApi.bots.run(id, "CHANGE-IT").catch(() => {});
    }, FX.coder);
    await expect
        .poll(
            async () =>
                (((await job()) || {}).steps || []).map(
                    (s) => `${s.botName} ${s.status}`
                ),
            { timeout: 30000 }
        )
        .toEqual(["Coder done", "Reviewer running"]);
    const { id } = await job();

    expect(await switchTo("Work", { stop: true })).toEqual(["Reviewer"]);

    await open();
    expect((await bots("list")).some((b) => b.id === FX.coder)).toBe(false);
    await switchTo("Default");

    await open();
    let back = await bots("getJob", id);
    expect(back.status).toBe("stopped");
    expect(stepOf(back, FX.coder).status).toBe("done");
    expect(stepOf(back, FX.reviewer).status).toBe("stopped");

    hold(false);
    await bots("rerunJob", id, "", {});
    await expect
        .poll(
            async () => {
                back = await bots("getJob", id);
                return (stepOf(back, FX.reviewer) || {}).status;
            },
            { timeout: 30000 }
        )
        .toBe("done");
    expect(stepOf(back, FX.coder).reused).toBeTruthy();
});

test("an answer Dash waited for is in its conversation, and a stopped one says so", async () => {
    await open();
    fs.writeFileSync(
        path.join(root, "fake-claude.script.json"),
        JSON.stringify([{ match: "FIRST", answer: "It waited for this." }])
    );
    await bots("resumeBot", FX.cfLead);
    const saidIn = async (question) => {
        const all = await bots("listCreateRecent");
        for (const { id } of all) {
            const entry = await bots("getCreateRecent", id);
            const said = ((entry || {}).conversation || {}).messages || [];
            const at = said.findIndex((m) => (m.text || "").includes(question));
            if (at >= 0) return said.slice(at + 1).map((m) => m.text);
        }
        return null;
    };
    const askLead = async (question) => {
        hold(true);
        const box = page
            .getByRole("textbox", { name: /^(Message |Ask a follow-up)/ })
            .first();
        // Right after Dash opens, the page can still be settling and miss
        // the first click.
        await expect(async () => {
            if (!(await box.isVisible())) {
                await page
                    .locator('[data-testid="lead-dock"] button')
                    .first()
                    .click();
            }
            await expect(box).toBeVisible({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
        await box.fill(`${question} ${HOLD}`);
        await page
            .getByRole("button", { name: "Send", exact: true })
            .first()
            .click();
        await expect
            .poll(async () => (await bots("listRunning")).length)
            .toBe(1);
    };

    await askLead("FIRST");
    await switchTo("Work", { meanwhile: async () => hold(false) });
    await open();
    expect(await bots("listCreateRecent")).toEqual([]);
    await switchTo("Default");
    await open();
    expect((await saidIn("FIRST"))[0]).toContain("It waited for this.");

    await askLead("SECOND");
    await switchTo("Work", { stop: true });
    await open();
    await switchTo("Default");
    await open();
    expect(await saidIn("SECOND")).toEqual(["Stopped."]);
});

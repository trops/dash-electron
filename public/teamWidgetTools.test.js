/**
 * teamWidgetTools.test.js — the widget hooks the Dash team's Builder and
 * Checker use (create-entry CRE-011, slice 3b-1), and the Widget Builder's
 * IPC handlers delegating to lib/aiBuild.cjs.
 */
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const { tempDir } = require("../scripts/testUtils/tempDir");
const path = require("path");
const {
    createTeamWidgetTools,
    codeProblems,
    helperProblems,
    configProblems,
    connectionProblems,
    scorecardSummary,
} = require("./lib/teamWidgetTools.cjs");

const GOOD_COMPONENT = `import React from "react";
import { Panel, Heading } from "@trops/dash-react";
export default function HelloWidget({ title = "Hello" }) {
    return (
        <Panel>
            <Heading title={title} />
        </Panel>
    );
}
`;
// Trimmed from the AI-built EntityToggleButton: a raw full-panel toggle.
const RAW_TOGGLE_COMPONENT = `import React from "react";
import { Panel, FontAwesomeIcon } from "@trops/dash-react";
export default function HelloWidget({ on, toggle }) {
    return (
        <button type="button" onClick={() => toggle()} className="w-full h-full flex">
            <FontAwesomeIcon icon="lightbulb" />
        </button>
    );
}
`;
const GOOD_CONFIG = `import HelloWidget from "./HelloWidget";
export default {
    component: HelloWidget,
    type: "widget",
    userConfig: { title: { type: "text", defaultValue: "Hello" } },
};
`;

function setup(over = {}) {
    const installed = new Map(Object.entries(over.installed || {}));
    const calls = { build: [], compile: [] };
    const tools = createTeamWidgetTools({
        getRegistry: () => ({ getWidget: (n) => installed.get(n) || null }),
        readWidgetSources: async ({ widgetName }) => {
            const w = installed.get(widgetName);
            return w
                ? {
                      success: true,
                      componentName: w.componentName,
                      componentCode: w.componentCode,
                      configCode: w.configCode,
                  }
                : { success: false, error: `Widget not found: ${widgetName}` };
        },
        getWindows: () => [],
        aiBuild: async (msg) => {
            calls.build.push(msg);
            return (
                over.buildResult || {
                    success: true,
                    widgetName: `@ai-built/${msg.widgetName.toLowerCase()}`,
                }
            );
        },
        compilePreview: async (msg) => {
            calls.compile.push(msg);
            return over.compileResult || { success: true, bundleSource: "x" };
        },
        // A whole-package compile (the install's): records what the folder held.
        compileWidget: async (dir) => {
            calls.packageCompile = (calls.packageCompile || []).concat({
                files: fs.readdirSync(path.join(dir, "widgets")).sort(),
                configs: fs
                    .readdirSync(path.join(dir, "widgets"))
                    .filter((n) => n.endsWith(".dash.js"))
                    .map((n) =>
                        fs.readFileSync(path.join(dir, "widgets", n), "utf8")
                    ),
                hits: fs.existsSync(path.join(dir, "widgets", "Boost.js"))
                    ? fs.readFileSync(
                          path.join(dir, "widgets", "Boost.js"),
                          "utf8"
                      )
                    : null,
            });
            if (over.packageCompileError)
                throw new Error(over.packageCompileError);
            if (over.bundleOut) {
                fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
                fs.writeFileSync(
                    path.join(dir, "dist", "index.cjs.js"),
                    over.bundleOut
                );
            }
            return path.join(dir, "dist", "index.cjs.js");
        },
        getPackagePath: (name) => (over.packagePaths || {})[name] || null,
    });
    return { tools, calls, installed };
}

describe("build", () => {
    // Phase 1b: a draft — installed only once the Checker passes it.
    it("checks a new widget and writes it as a draft", async () => {
        const { tools, calls } = setup();
        const res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.deepEqual(res, {
            success: true,
            widgetName: "draft:HelloWidget",
            package: "@ai-built/hellowidget",
        });
        assert.equal(calls.build.length, 0);
    });

    it("refuses bad names and missing code", async () => {
        const { tools, calls } = setup();
        let res = await tools.build({
            name: "hello widget",
            componentCode: "x",
            configCode: "y",
        });
        assert.match(res.error, /PascalCase/);
        res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
        });
        assert.match(res.error, /Both the component code/);
        assert.equal(calls.build.length, 0);
    });

    it("a raw <button> must be fixed before the build finishes", async () => {
        const { tools } = setup();
        const res = await tools.build({
            name: "HelloWidget",
            componentCode: RAW_TOGGLE_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.equal(res.success, false);
        assert.ok(
            res.problems.some((p) => /^Raw <button> at line 5/.test(p)),
            JSON.stringify(res.problems)
        );
    });

    it("never installs code that fails the Widget Builder's checks", async () => {
        const { tools, calls } = setup();
        const res = await tools.build({
            name: "BadWidget",
            componentCode: GOOD_COMPONENT.replace("<Panel>", "<Modal>").replace(
                "</Panel>",
                "</Modal>"
            ),
            configCode: GOOD_CONFIG,
        });
        assert.equal(res.success, false);
        assert.ok(res.problems.length > 0);
        assert.equal(calls.build.length, 0);
    });

    it("an existing name needs update: true; update needs an @ai-built widget", async () => {
        const existing = {
            "@ai-built/hellowidget": {
                componentName: "HelloWidget",
                componentCode: GOOD_COMPONENT,
                configCode: GOOD_CONFIG,
            },
        };
        let { tools } = setup({ installed: existing });
        let res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.match(res.error, /already exists/);
        ({ tools } = setup());
        res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
            update: true,
        });
        assert.match(res.error, /only widgets the AI built can be updated/);
    });

    it("passes a full provider pick through, ignores anything else", async () => {
        const { tools, calls } = setup();
        await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
            provider: { type: "gmail", providerClass: "mcp" },
        });
        await tools.build({
            name: "OtherWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
            provider: "gmail",
        });
        // …kept for the install, once the Checker passes each.
        await tools.reviewRun(
            "Check draft:HelloWidget.",
            async () => (
                await tools.check({ name: "draft:HelloWidget" }),
                {
                    status: "completed",
                    output: "VERDICT: PASSED",
                }
            )
        );
        await tools.reviewRun(
            "Check draft:OtherWidget.",
            async () => (
                await tools.check({ name: "draft:OtherWidget" }),
                {
                    status: "completed",
                    output: "VERDICT: PASSED",
                }
            )
        );
        await tools.installDraft({ name: "draft:HelloWidget" });
        await tools.installDraft({ name: "draft:OtherWidget" });
        assert.deepEqual(calls.build[0].selectedProvider, {
            type: "gmail",
            providerClass: "mcp",
        });
        assert.equal(calls.build[1].selectedProvider, null);
    });
});

describe("check", () => {
    it("compiles, runs the code checks and the scorecard; keeps the config from before an update", async () => {
        const existing = {
            "@ai-built/hellowidget": {
                componentName: "HelloWidget",
                componentCode: GOOD_COMPONENT,
                configCode: GOOD_CONFIG,
            },
        };
        const { tools, installed } = setup({ installed: existing });
        let res = await tools.check({ name: "@ai-built/hellowidget" });
        assert.equal(res.success, true);
        assert.deepEqual(res.compile, { ok: true });
        assert.deepEqual(res.problems, []);
        assert.ok(res.scorecard.passed >= 0);
        assert.equal(res.previousConfigCode, null);

        const newConfig = GOOD_CONFIG.replace(
            'userConfig: { title: { type: "text", defaultValue: "Hello" } },',
            "userConfig: {},"
        );
        await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: newConfig,
            update: true,
        });
        await tools.reviewRun(
            "Check draft:HelloWidget.",
            async () => (
                await tools.check({ name: "draft:HelloWidget" }),
                {
                    status: "completed",
                    output: "VERDICT: PASSED",
                }
            )
        );
        await tools.installDraft({ name: "draft:HelloWidget" });
        installed.get("@ai-built/hellowidget").configCode = newConfig;
        res = await tools.check({ name: "@ai-built/hellowidget" });
        assert.equal(res.previousConfigCode, GOOD_CONFIG);
        assert.equal(res.configCode, newConfig);
    });

    it("reports a compile failure and a missing widget", async () => {
        const existing = {
            "@ai-built/x": {
                componentName: "X",
                componentCode: GOOD_COMPONENT,
                configCode: GOOD_CONFIG,
            },
        };
        const { tools } = setup({
            installed: existing,
            compileResult: { success: false, error: "Unexpected token" },
        });
        const res = await tools.check({ name: "@ai-built/x" });
        assert.deepEqual(res.compile, { ok: false, error: "Unexpected token" });
        const missing = await tools.check({ name: "@ai-built/nope" });
        assert.equal(missing.success, false);
    });
});

describe("guide (DASH-201: short, generated, required)", () => {
    const checks = require("./lib/widgetChecks.cjs");

    it("returns the short guide and known tool names per provider type", () => {
        const { tools } = setup();
        const g = tools.guide({ providers: ["gmail", "made-up"] });
        assert.match(g.rules, /DASH WIDGET GUIDE/);
        assert.match(g.rules, /PROPS \(generated from dash-react/);
        assert.ok(g.tools.gmail.some((t) => t.name === "search_messages"));
        assert.deepEqual(g.tools["made-up"], []);
    });

    it("fits inline: under 9 KB, provider tools aside", () => {
        const { tools } = setup();
        for (const req of [
            {},
            { providers: ["slack"] },
            { providers: ["jira"], components: ["Panel", "Tag"] },
            // A busy widget's components (the guide takes up to 20).
            {
                providers: ["github"],
                components: [
                    "Panel",
                    "PanelHeader",
                    "SubHeading2",
                    "Caption",
                    "Button",
                    "Button2",
                    "ButtonIcon",
                    "InputText",
                    "SelectInput",
                    "Tag",
                    "StatusBadge",
                    "ListRow",
                    "DataList",
                    "EmptyState",
                    "Skeleton.Text",
                    "AlertBanner",
                    "Tabs",
                    "Tabs.Trigger",
                    "Switch",
                    "StatCard",
                ],
            },
        ]) {
            const g = tools.guide(req);
            assert.ok(
                checks.guideBytes(g.rules) <= 9 * 1024,
                `${JSON.stringify(req)}: ${checks.guideBytes(g.rules)} bytes`
            );
        }
    });

    it("lists exactly the components asked for, with their real props", () => {
        const { tools } = setup();
        const g = tools.guide({ components: ["Tag", "AlertBanner", "Nope"] });
        assert.deepEqual(g.components, ["Tag", "AlertBanner"]);
        assert.match(g.rules, /^- Tag: .*\btext\b/m);
        assert.match(g.rules, /^- AlertBanner: .*\bsize="default"/m);
        assert.doesNotMatch(g.rules, /^- Button2:/m);
    });

    it("hands over the closest example widget's code", () => {
        const { tools } = setup();
        const g = tools.guide({ providers: ["slack"] });
        assert.equal(g.example, "SlackListChannels");
        assert.match(g.rules, /EXAMPLE — SlackListChannels/);
        assert.match(g.rules, /useConnection\("<connection ID>"\)/);
    });

    it("build_widget refuses until the session read the guide", async () => {
        const { tools } = setup();
        const req = {
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
            session: "builder@1",
        };
        const refused = await tools.build(req);
        assert.equal(refused.success, false);
        assert.equal(refused.needsGuide, true);
        assert.match(refused.error, /Read widget_guide first/);
        assert.match(refused.error, /"components":\["Panel","Heading"\]/);
        // Another run's guide doesn't count.
        tools.guide({ session: "builder@0" });
        assert.equal((await tools.build(req)).needsGuide, true);
        tools.guide({ components: ["Panel", "Heading"], session: "builder@1" });
        const built = await tools.build(req);
        assert.equal(built.success, true);
        assert.equal(built.widgetName, "draft:HelloWidget");
    });

    it("a change to a widget is held to the guide too", async () => {
        const { tools } = setup();
        const res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
            edit: {
                mode: "update",
                package: "x",
                componentName: "HelloWidget",
            },
            session: "builder@2",
        });
        assert.equal(res.needsGuide, true);
    });

    it("without a session (an older dash-core) nothing is held", async () => {
        const { tools } = setup();
        const res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.equal(res.success, true);
    });
});

describe("unknown dash-react props (DASH-201)", () => {
    const TAG = (attr) => `import React from "react";
import { Panel, Tag } from "@trops/dash-react";
export default function HelloWidget() {
    return (
        <Panel>
            <Tag ${attr} />
        </Panel>
    );
}
`;
    it("fails <Tag title=…> and names the right prop", () => {
        const p = codeProblems(TAG('title="bug"'));
        assert.equal(p.length, 1);
        assert.match(p[0], /line 6: <Tag> has no "title" prop.*use text/);
    });
    it("passes <Tag text=…> (Tag's label really is text)", () => {
        assert.deepEqual(codeProblems(TAG('text="bug"')), []);
    });
    it("build refuses it, so the Builder retries with the fix", async () => {
        const { tools } = setup();
        const res = await tools.build({
            name: "HelloWidget",
            componentCode: TAG('title="bug"'),
            configCode: GOOD_CONFIG,
        });
        assert.equal(res.success, false);
        assert.ok(res.problems.some((p) => /no "title" prop/.test(p)));
    });
    it("an edit is held only to the unknown props it adds", () => {
        const old = TAG('title="bug"');
        assert.deepEqual(codeProblems(old, "", { previousCode: old }), []);
        const added = old.replace("<Tag ", '<Tag2 tone="x" /><Tag ');
        const withTag2 = added.replace("Panel, Tag }", "Panel, Tag, Tag2 }");
        const p = codeProblems(withTag2, "", { previousCode: old });
        assert.equal(p.length, 1);
        assert.match(p[0], /<Tag2> has no "tone" prop/);
    });
    it("the install gate only warns", () => {
        const warnings = [];
        assert.deepEqual(
            codeProblems(TAG('title="bug"'), "", { warnings }),
            []
        );
        assert.equal(warnings.length, 1);
    });
});

describe("codeProblems", () => {
    it("is empty for good code", () => {
        assert.deepEqual(codeProblems(GOOD_COMPONENT), []);
    });
    it("refuses a widget that starts a bot (TD-005)", () => {
        const code = GOOD_COMPONENT.replace(
            "    return (",
            "    window.mainApi.bots.run('b');\n    return ("
        );
        const p = codeProblems(code);
        assert.ok(p.some((x) => /widgets may not start bots/.test(x)));
    });

    it("refuses hard-coded colors (design guide)", () => {
        const code = GOOD_COMPONENT.replace(
            "<Heading title={title} />",
            '<Heading title={title} />\n            <p className="text-red-500 w-[440px]" style={{ color: "#ff0000" }}>x</p>'
        );
        const p = codeProblems(code);
        for (const s of ["text-red-500", "w-[440px]", "#ff0000"]) {
            assert.ok(
                p.some((x) => x.includes(s) && /hard-coded color/.test(x)),
                s
            );
        }
    });

    it("an edit only counts colors it adds", () => {
        const old = GOOD_COMPONENT.replace(
            "<Heading title={title} />",
            '<Heading title={title} />\n            <p className="text-red-500">x</p>'
        );
        assert.deepEqual(codeProblems(old, "", { previousCode: old }), []);
        const added = old.replace(
            'text-red-500">x',
            'text-red-500 w-[440px]">x'
        );
        const p = codeProblems(added, "", { previousCode: old });
        assert.equal(p.length, 1);
        assert.match(p[0], /w-\[440px\]/);
    });

    it("refuses raw controls and names the dash-react one to use", () => {
        const p = codeProblems(RAW_TOGGLE_COMPONENT);
        assert.equal(p.length, 1, p.join("\n"));
        assert.match(
            p[0],
            /^Raw <button> at line 5: use dash-react's Button.*<Button block/
        );
        const input = GOOD_COMPONENT.replace(
            "<Heading title={title} />",
            '<Heading title={title} />\n            <input type="checkbox" />'
        );
        assert.ok(
            codeProblems(input).some((x) =>
                /^Raw <input> at line \d+: use dash-react's Checkbox/.test(x)
            )
        );
    });

    it("refuses arbitrary variants like [&>*]:m-0", () => {
        const code = GOOD_COMPONENT.replace(
            "<Panel>",
            '<Panel className="[&>*]:m-0">'
        );
        assert.ok(
            codeProblems(code).some((x) => x.includes("[&>*]:m-0")),
            "flagged"
        );
    });

    it("an edit only counts raw controls it adds", () => {
        assert.deepEqual(
            codeProblems(RAW_TOGGLE_COMPONENT, "", {
                previousCode: RAW_TOGGLE_COMPONENT,
            }),
            []
        );
    });

    it("an old raw control doesn't excuse a new one split over lines", () => {
        const old =
            "const W = () => (\n    <button\n        onClick={go}\n    >Go</button>\n);\n";
        const added =
            "const W = () => (\n    <div>\n    <button\n        onClick={go}\n    >Go</button>\n    <button\n        onClick={stop}\n    >Stop</button>\n    </div>\n);\n";
        const p = codeProblems(added, "", { previousCode: old }).filter((x) =>
            /^Raw <button>/.test(x)
        );
        assert.equal(p.length, 1);
    });

    it("refuses api.publishEvent — bots can't hear it (4d-2)", () => {
        const code = GOOD_COMPONENT.replace(
            "    return (",
            "    props.api.publishEvent('askClicked', {});\n    return ("
        );
        const p = codeProblems(code);
        assert.ok(
            p.some((x) =>
                /api\.publishEvent sends the bare event name.*useWidgetEvents/.test(
                    x
                )
            )
        );
        assert.ok(
            !codeProblems(GOOD_COMPONENT).some((x) => /publishEvent/.test(x))
        );
    });
});

describe("the Widget Builder's IPC handlers use lib/aiBuild.cjs", () => {
    const main = fs.readFileSync(path.join(__dirname, "electron.js"), "utf8");
    it("both handlers delegate", () => {
        assert.match(
            main,
            /loggedHandle\("widget:ai-compile-preview", async \(e, message\) =>\s*compilePreview\(message\)/
        );
        assert.match(
            main,
            // After installAllowed (consolidation Phase 1a).
            /loggedHandle\("widget:ai-build", async \(e, message\) => \{[\s\S]{0,900}return aiBuild\(msg, \{ windows \}\);/
        );
    });
    it("botController and the Widget Builder's checks share the team's widget tools", () => {
        assert.match(
            main,
            /teamWidgetToolsInstance = createTeamWidgetTools\(\{/
        );
        assert.match(main, /widgetTools: teamWidgetTools\(\),/);
        assert.match(
            main,
            /"widget:check-draft"[\s\S]{0,120}teamWidgetTools\(\)\.checkDraft\(/
        );
    });
});

// Create build fixes 3: a widget with a connection never asks for keys, and
// a data widget must show loading and errors.
const KEYS_CONFIG = `export default {
    component: "Boost",
    type: "widget",
    providers: [{ type: "algolia", providerClass: "mcp", required: true }],
    userConfig: { adminApiKey: { type: "text", defaultValue: "" } },
};
`;
const KEYS_COMPONENT = `import React from "react";
import { Panel } from "@trops/dash-react";
export default function Boost({ adminApiKey }) {
    const save = () => fetch("https://x.algolia.net/1/rules", { headers: { "X-Algolia-API-Key": adminApiKey } });
    return <Panel />;
}
`;

describe("connection credentials (Create build fixes 3)", () => {
    it("codeProblems names the key setting and the direct call", () => {
        const p = codeProblems(KEYS_COMPONENT, KEYS_CONFIG);
        assert.ok(
            p.some((x) =>
                /setting "adminApiKey" asks for a key the algolia connection already provides/.test(
                    x
                )
            ),
            p.join("\n")
        );
        assert.ok(
            p.some((x) => /line 4: calls algolia directly with fetch/.test(x)),
            p.join("\n")
        );
        assert.deepEqual(codeProblems(GOOD_COMPONENT, GOOD_CONFIG), []);
    });

    it("build refuses it before installing", async () => {
        const { tools, calls } = setup();
        const res = await tools.build({
            name: "Boost",
            componentCode: KEYS_COMPONENT,
            configCode: KEYS_CONFIG,
        });
        assert.equal(res.success, false);
        assert.ok(res.problems.some((x) => /adminApiKey/.test(x)));
        assert.equal(calls.build.length, 0);
    });

    it("check reports it", async () => {
        const { tools } = setup({
            installed: {
                "@ai-built/boost": {
                    componentName: "Boost",
                    componentCode: KEYS_COMPONENT,
                    configCode: KEYS_CONFIG,
                },
            },
        });
        const res = await tools.check({ name: "@ai-built/boost" });
        assert.ok(res.problems.some((x) => /directly with fetch/.test(x)));
    });
});

describe("scorecardSummary must-fix items (Create build fixes 3)", () => {
    it("a data widget missing loading and error states must fix them; style misses are notes", () => {
        const code = `export default function W() { window.mainApi.algolia.search({}); return <div>x</div>; }`;
        const sc = scorecardSummary(code);
        const must = sc.failed.filter((f) => f.mustFix).map((f) => f.item);
        assert.ok(
            must.some((i) => /^Loading state/.test(i)),
            must.join("\n")
        );
        assert.ok(
            must.some((i) => /^Error state/.test(i)),
            must.join("\n")
        );
        assert.equal(must.length, 2);
        assert.ok(
            sc.failed.some((f) => !f.mustFix && /^Title uses/.test(f.item))
        );
    });
    it("a raw <button className=…> is a must-fix, not a note", () => {
        const sc = scorecardSummary(RAW_TOGGLE_COMPONENT);
        assert.ok(
            sc.failed.some((f) => f.mustFix && /^Every button is/.test(f.item)),
            JSON.stringify(sc.failed)
        );
    });
});

describe("checkDraft — the Widget Builder's unsaved code, checked before it's saved", () => {
    function packageDir() {
        const dir = tempDir("zz-pkg-");
        fs.mkdirSync(path.join(dir, "widgets"));
        fs.writeFileSync(path.join(dir, "widgets", "Boost.js"), "old");
        fs.writeFileSync(path.join(dir, "widgets", "Boost.dash.js"), "old cfg");
        fs.writeFileSync(
            path.join(dir, "widgets", "sharedConfig.js"),
            "shared"
        );
        fs.writeFileSync(
            path.join(dir, "dash.json"),
            JSON.stringify({ name: "x", version: "1.0.0" })
        );
        return dir;
    }

    it("compiles the unsaved code inside a copy of its package, runs the checks, keeps the result for the Checker", async () => {
        const pkg = packageDir();
        try {
            const { tools, calls } = setup({
                packagePaths: { "@trops/boost": pkg },
            });
            const res = await tools.checkDraft({
                widgetName: "Boost",
                componentCode: KEYS_COMPONENT,
                configCode: KEYS_CONFIG,
                sourcePackage: "@trops/boost",
            });
            assert.equal(res.success, true);
            assert.equal(res.widgetName, "draft:Boost");
            assert.deepEqual(res.compile, { ok: true });
            // The package's shared file was there; the unsaved code was written.
            assert.deepEqual(calls.packageCompile[0].files, [
                "Boost.dash.js",
                "Boost.js",
                "sharedConfig.js",
            ]);
            assert.equal(calls.packageCompile[0].hits, KEYS_COMPONENT);
            assert.ok(res.problems.some((p) => /adminApiKey/.test(p)));
            // The installed package itself is untouched.
            assert.equal(
                fs.readFileSync(path.join(pkg, "widgets", "Boost.js"), "utf8"),
                "old"
            );
            // The Checker's check_widget reads it by the draft name.
            const again = await tools.check({ name: "draft:Boost" });
            assert.equal(again.widgetName, "draft:Boost");
            assert.deepEqual(again.problems, res.problems);
            assert.equal(again.componentCode, KEYS_COMPONENT);
        } finally {
            fs.rmSync(pkg, { recursive: true, force: true });
        }
    });

    it("a compile failure is the result, not a throw; a new widget has no package to copy", async () => {
        const { tools, calls } = setup({
            packageCompileError:
                "The widget didn't build:\n- Boost.js: Unexpected token",
        });
        const res = await tools.checkDraft({
            widgetName: "Boost",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.equal(res.success, true);
        assert.equal(res.compile.ok, false);
        assert.match(res.compile.error, /Unexpected token/);
        assert.deepEqual(calls.packageCompile[0].files, [
            "Boost.dash.js",
            "Boost.js",
        ]);
    });

    it("a draft's code, compiled or not, for the build's own check of the user's choices", async () => {
        const { tools } = setup();
        await tools.checkDraft({
            widgetName: "Boost",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.deepEqual(tools.draftCode({ name: "draft:Boost" }), {
            success: true,
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.equal(tools.draftCode({ name: "draft:Nope" }).success, false);
    });

    it("its provider calls are held to the user's live tools", async () => {
        const { tools } = setup();
        const asked = [];
        tools.useLiveTools(async (types) => {
            asked.push(types);
            return {
                filesystem: {
                    provider: "My Files",
                    tools: [
                        {
                            name: "read_text_file",
                            inputSchema: {
                                properties: {
                                    path: { type: "string" },
                                    head: { type: "number" },
                                },
                                required: ["path"],
                            },
                        },
                    ],
                },
            };
        });
        const res = await tools.checkDraft({
            widgetName: "Notes",
            componentCode: `export default function Notes() {
  const { callTool } = useMcpProvider("filesystem");
  callTool("read_text_file", { head: 5 });
  callTool("read_text_file", { path: "From /Users/me/notes/list.md" });
  return null;
}`,
            configCode: `export default { name: "Notes", providers: [{ type: "filesystem", providerClass: "mcp", required: true }], userConfig: {} };`,
        });
        assert.deepEqual(asked, [["filesystem"]]);
        const said = res.problems.join("\n");
        assert.match(said, /read_text_file needs path/);
        assert.match(said, /path is written into the code/);
    });

    it("checking a draft that was never staged says so", async () => {
        const { tools } = setup();
        const res = await tools.check({ name: "draft:Nope" });
        assert.equal(res.success, false);
        assert.match(res.error, /hasn't been written or checked yet/);
    });
});

// Create's plan builds install only what the Checker passed (consolidation
// Phase 1b): build_widget writes a draft; installDraft installs a draft the
// Checker passed, exactly as it was checked.
describe("build writes a draft — nothing is installed (Phase 1b)", () => {
    it("a new widget is checked and kept as draft:<Name>, not installed", async () => {
        const { tools, calls } = setup();
        const res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.equal(res.success, true);
        assert.equal(res.widgetName, "draft:HelloWidget");
        assert.equal(res.package, "@ai-built/hellowidget");
        assert.equal(calls.build.length, 0, "nothing installed");
        const checked = await tools.check({ name: "draft:HelloWidget" });
        assert.equal(checked.success, true);
        assert.equal(checked.compile.ok, true);
        assert.deepEqual(checked.problems, []);
    });

    it("code that doesn't build isn't kept: the build says why", async () => {
        const { tools, calls } = setup({
            packageCompileError: "Unexpected token",
        });
        const res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.equal(res.success, false);
        assert.match(res.error, /Unexpected token/);
        assert.equal(calls.build.length, 0);
    });

    it("an update leaves the installed widget alone, and keeps its config for the Checker", async () => {
        const OLD_CONFIG = GOOD_CONFIG.replace(
            'defaultValue: "Hello"',
            'defaultValue: "Old"'
        );
        const { tools, calls } = setup({
            installed: {
                "@ai-built/hellowidget": {
                    componentName: "HelloWidget",
                    componentCode: GOOD_COMPONENT,
                    configCode: OLD_CONFIG,
                },
            },
        });
        const res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
            update: true,
        });
        assert.equal(res.success, true);
        assert.equal(calls.build.length, 0);
        const checked = await tools.check({ name: "draft:HelloWidget" });
        assert.equal(checked.previousConfigCode, OLD_CONFIG);
    });
});

describe("installDraft — only a draft the Checker passed", () => {
    const PROMPT = "Check draft:HelloWidget. Run check_widget …";
    let current = null;
    const verdict = (v) => async () => {
        await current.check({ name: "draft:HelloWidget" });
        return {
            status: "completed",
            output: `Looks fine.\n\nVERDICT: ${v}`,
        };
    };
    async function built(over) {
        const t = setup(over);
        current = t.tools;
        await t.tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
            description: "Says hello",
            provider: { type: "gmail", providerClass: "mcp" },
        });
        return t;
    }

    it("a draft that was never written is refused", async () => {
        const { tools } = setup();
        const res = await tools.installDraft({ name: "draft:Nope" });
        assert.equal(res.success, false);
        assert.match(res.error, /draft:Nope/);
    });

    it("not reviewed yet → refused", async () => {
        const { tools, calls } = await built();
        const res = await tools.installDraft({ name: "draft:HelloWidget" });
        assert.equal(res.success, false);
        assert.match(res.error, /hasn't passed the Checker/);
        assert.equal(calls.build.length, 0);
    });

    it("a draft with problems is refused, naming each one", async () => {
        const { tools, calls } = await built();
        const draft = await tools.check({ name: "draft:HelloWidget" });
        draft.problems.push("read_text_file needs path");
        const res = await tools.installDraft({ name: "draft:HelloWidget" });
        assert.equal(res.success, false);
        assert.match(
            res.error,
            /didn't pass its checks.*What's wrong: read_text_file needs path/
        );
        assert.equal(calls.build.length, 0);
    });

    it("a FAILED review → refused", async () => {
        const { tools, calls } = await built();
        await tools.reviewRun(PROMPT, verdict("FAILED"));
        const res = await tools.installDraft({ name: "draft:HelloWidget" });
        assert.equal(res.success, false);
        assert.equal(calls.build.length, 0);
    });

    it("a PASSED review installs exactly what was checked, as @ai-built/<name>", async () => {
        const { tools, calls } = await built();
        await tools.reviewRun(PROMPT, verdict("PASSED"));
        const res = await tools.installDraft({ name: "draft:HelloWidget" });
        assert.equal(res.success, true);
        assert.equal(res.widgetName, "@ai-built/hellowidget");
        assert.equal(calls.build.length, 1);
        assert.equal(calls.build[0].widgetName, "HelloWidget");
        assert.equal(calls.build[0].componentCode, GOOD_COMPONENT);
        assert.equal(calls.build[0].configCode, GOOD_CONFIG);
        assert.equal(calls.build[0].description, "Says hello");
        assert.deepEqual(calls.build[0].selectedProvider, {
            type: "gmail",
            providerClass: "mcp",
        });
    });

    it("code written again after the review → refused until it's checked again", async () => {
        const { tools, calls } = await built();
        await tools.reviewRun(PROMPT, verdict("PASSED"));
        await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT.replace("Hello", "Hi"),
            configCode: GOOD_CONFIG,
        });
        const res = await tools.installDraft({ name: "draft:HelloWidget" });
        assert.equal(res.success, false);
        assert.equal(calls.build.length, 0);
    });
});

// Review fixes (Phase 1b).
describe("a verdict counts only for the draft the Checker checked", () => {
    const run = (tools, names, v) => async () => {
        for (const name of names) await tools.check({ name });
        return { status: "completed", output: `VERDICT: ${v}` };
    };
    async function two() {
        const t = setup();
        for (const name of ["HelloWidget", "OtherWidget"]) {
            await t.tools.build({
                name,
                componentCode: GOOD_COMPONENT,
                configCode: GOOD_CONFIG,
            });
        }
        return t;
    }
    it("a request naming two drafts records the verdict on the one checked", async () => {
        const { tools } = await two();
        await tools.reviewRun(
            "draft:HelloWidget failed; the Builder rewrote it as draft:OtherWidget — check that",
            run(tools, ["draft:OtherWidget"], "PASSED")
        );
        assert.equal(
            (await tools.installDraft({ name: "draft:HelloWidget" })).success,
            false
        );
        assert.equal(
            (await tools.installDraft({ name: "draft:OtherWidget" })).success,
            true
        );
    });
    it("a run that checked two drafts records nothing", async () => {
        const { tools } = await two();
        await tools.reviewRun(
            "check draft:HelloWidget and draft:OtherWidget",
            run(tools, ["draft:HelloWidget", "draft:OtherWidget"], "PASSED")
        );
        assert.equal(
            (await tools.installDraft({ name: "draft:HelloWidget" })).success,
            false
        );
    });
    it("a run that never checked a draft records nothing", async () => {
        const { tools } = await two();
        await tools.reviewRun(
            "check draft:HelloWidget",
            run(tools, [], "PASSED")
        );
        assert.equal(
            (await tools.installDraft({ name: "draft:HelloWidget" })).success,
            false
        );
    });
});

describe("a draft is installed once", () => {
    it("installing it again doesn't run the install again", async () => {
        const { tools, calls } = setup();
        await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        await tools.reviewRun("Check draft:HelloWidget.", async () => {
            await tools.check({ name: "draft:HelloWidget" });
            return { status: "completed", output: "VERDICT: PASSED" };
        });
        const first = await tools.installDraft({ name: "draft:HelloWidget" });
        const again = await tools.installDraft({ name: "draft:HelloWidget" });
        assert.equal(first.success, true);
        assert.deepEqual(again, {
            success: true,
            widgetName: "@ai-built/hellowidget",
            already: true,
        });
        assert.equal(calls.build.length, 1);
    });
    it("a draft the Widget Builder replaced says so", async () => {
        const { tools } = setup();
        await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        await tools.checkDraft({
            widgetName: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        const res = await tools.installDraft({ name: "draft:HelloWidget" });
        assert.equal(res.success, false);
        assert.match(res.error, /changed in the Widget Builder/);
    });
});

// Consolidation Phase 2b: a cell build shows the user the checked draft,
// running, before anything is installed.
describe("previewDraft — the checked draft's code, for the preview", () => {
    it("hands out exactly the bundle that was checked", async () => {
        const { tools } = setup({ bundleOut: "module.exports = 'built';" });
        await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        const res = tools.previewDraft({ name: "draft:HelloWidget" });
        assert.equal(res.success, true);
        assert.equal(res.bundleSource, "module.exports = 'built';");
        assert.equal(res.componentName, "HelloWidget");
        assert.equal(res.configCode, GOOD_CONFIG);
        // Not part of what the Checker reads.
        assert.equal(
            Object.keys(tools.check({ name: "draft:HelloWidget" })).includes(
                "bundleSource"
            ),
            false
        );
    });
    // Found live: a new widget's config without type: "widget" compiled to a
    // bundle the preview found no widget in ("0 configs found").
    it("compiles the config with the install's fixes", async () => {
        const { tools, calls } = setup({ bundleOut: "x" });
        await tools.checkDraft({
            widgetName: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode:
                'import HelloWidget from "./HelloWidget";\nexport default { name: "HelloWidget", component: HelloWidget };',
        });
        const written = calls.packageCompile.slice(-1)[0].configs[0];
        assert.match(written, /type:\s*"widget"/);
    });
    it("says when the draft is gone or didn't compile", async () => {
        const { tools } = setup({ packageCompileError: "syntax" });
        assert.equal(
            tools.previewDraft({ name: "draft:Nope" }).error,
            "draft:Nope isn't here any more — build it again."
        );
        await tools.checkDraft({
            widgetName: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: GOOD_CONFIG,
        });
        assert.equal(
            tools.previewDraft({ name: "draft:HelloWidget" }).error,
            "That draft didn't compile."
        );
    });
    it("is reachable from the renderer", () => {
        const src = fs.readFileSync(
            path.join(__dirname, "electron.js"),
            "utf8"
        );
        assert.match(
            src,
            /"widget:preview-draft"[\s\S]{0,120}teamWidgetTools\(\)\.previewDraft\(/
        );
        const preload = fs.readFileSync(
            path.join(__dirname, "preload.js"),
            "utf8"
        );
        assert.match(
            preload,
            /previewDraft: \(name\) =>\s*ipcRenderer\.invoke\("widget:preview-draft", \{ name \}\)/
        );
    });
});

describe("settings shape (consolidation Phase 3 live test)", () => {
    const LIST_CONFIG = GOOD_CONFIG.replace(
        'userConfig: { title: { type: "text", defaultValue: "Hello" } }',
        'userConfig: [{ key: "title", label: "Title", type: "text" }]'
    );

    it("connectionProblems: a connection is named, not just its service", () => {
        const mcp = `export default { providers: [{ type: "slack", providerClass: "mcp" }] };`;
        const key = `export default { providers: [{ type: "algolia", providerClass: "credential" }] };`;
        const named = `export default { connections: [{ id: "@acme/slack" }] };`;
        const uses = `const s = useMcpProvider("slack");`;
        assert.match(connectionProblems("", mcp)[0], /without naming it/);
        assert.match(connectionProblems(uses, key)[0], /without naming it/);
        assert.deepEqual(connectionProblems(uses, named), []);
        assert.deepEqual(connectionProblems("", key), []);
        assert.deepEqual(connectionProblems("", undefined), []);
    });

    it("configProblems names a list-shaped userConfig, not the object", () => {
        assert.match(configProblems(LIST_CONFIG)[0], /userConfig is a list/);
        assert.deepEqual(configProblems(GOOD_CONFIG), []);
        assert.deepEqual(configProblems(undefined), []);
    });

    it("a host or a postal address isn't a web address; braces in strings don't confuse it", () => {
        const cfg = (entries) =>
            `export default { component: X, userConfig: { ${entries} } };`;
        assert.deepEqual(
            configProblems(
                cfg(
                    'mqttHost: { type: "text", displayName: "Broker host" }, streetAddress: { type: "text", displayName: "Street" }'
                )
            ),
            []
        );
        const found = configProblems(
            cfg(
                'note: { type: "text", instructions: "use {host" }, serverUrl: { type: "text", pattern: "^https?://.{3,}$", displayName: "Server URL" }'
            )
        );
        assert.equal(found.length, 1);
        assert.match(found[0], /userConfig\.serverUrl/);
    });

    it("a change is held to it only for settings it adds", () => {
        const before =
            'export default { userConfig: { serverUrl: { type: "text", displayName: "Server URL" } } };';
        const after =
            'export default { userConfig: { serverUrl: { type: "text", displayName: "Server URL" }, apiUrl: { type: "text", displayName: "API URL" } } };';
        const found = configProblems(after, before);
        assert.equal(found.length, 1);
        assert.match(found[0], /userConfig\.apiUrl/);
    });

    it("an address or email setting has to say so (type url / email)", () => {
        const cfg = (entries) =>
            `export default { component: X, userConfig: { ${entries} } };`;
        const url = configProblems(
            cfg(
                'haBaseUrl: { type: "text", displayName: "Home Assistant URL", defaultValue: "" }'
            )
        );
        assert.equal(url.length, 1);
        assert.match(url[0], /userConfig\.haBaseUrl .*type: "url"/);
        assert.match(
            configProblems(
                cfg('notify: { type: "text", displayName: "Email to notify" }')
            )[0],
            /type: "email"/
        );
        assert.deepEqual(
            configProblems(
                cfg(
                    'haBaseUrl: { type: "url", displayName: "Home Assistant URL" }, title: { type: "text", displayName: "Title" }'
                )
            ),
            []
        );
    });

    it("the team's build refuses it; the install gate's checks don't", async () => {
        const { tools, calls } = setup();
        const res = await tools.build({
            name: "HelloWidget",
            componentCode: GOOD_COMPONENT,
            configCode: LIST_CONFIG,
        });
        assert.equal(res.success, false);
        assert.ok(res.problems.some((x) => /userConfig is a list/.test(x)));
        assert.equal(calls.build.length, 0);
        assert.deepEqual(codeProblems(GOOD_COMPONENT, LIST_CONFIG), []);
    });
});

describe("imports from Dash's packages have to exist there (widgetImports)", () => {
    const {
        exportedNames,
        packageExports,
        validateImportedNames,
    } = require("./lib/widgetImports.cjs");
    const EXPORTS = {
        "@trops/dash-react": new Set([
            "Panel",
            "Button",
            "Heading",
            "SubHeading",
            "useStatusTokens",
        ]),
        "@trops/dash-core": new Set(["Widget", "useWidgetEvents"]),
    };
    // The Coin Flip widget the Builder wrote, live (2026-10-29).
    const COIN_FLIP = `import React, { useState } from "react";
import { Button, Heading, Panel, SubHeading, Widget } from "@trops/dash-react";
import { useWidgetEvents } from "@trops/dash-core";
import { flip } from "./utils/flip";
export default function CoinFlip() { return <Widget><Panel><Button title="Flip" /></Panel></Widget>; }
`;

    it("a name the package doesn't export fails, and says where it is", () => {
        assert.deepEqual(validateImportedNames(COIN_FLIP, EXPORTS), {
            ok: false,
            errors: [
                {
                    name: "Widget",
                    from: "@trops/dash-react",
                    line: 2,
                    suggestion: "import it from @trops/dash-core",
                },
            ],
        });
    });

    it("right imports, aliases, other packages and local files pass", () => {
        const good = `import { Panel as Box, useStatusTokens } from "@trops/dash-react";
import { Widget } from "@trops/dash-core";
import { format } from "date-fns";
import { flip } from "./flip";`;
        assert.equal(validateImportedNames(good, EXPORTS).ok, true);
    });

    it("a package whose build couldn't be read isn't checked", () => {
        assert.equal(
            validateImportedNames(COIN_FLIP, {
                "@trops/dash-core": EXPORTS["@trops/dash-core"],
            }).ok,
            true
        );
    });

    it("reads a build's own export statements, and what it passes on", () => {
        const build = [
            "import x from 'y';",
            "export * from '@trops/dash-react';",
            "export { FontAwesomeIcon } from '@trops/dash-react';",
            "const prompt = `… export { NotReal };`;",
            "export { Panel, x as Button, y as default };",
        ].join("\n");
        const { names, stars } = exportedNames(build);
        assert.deepEqual([...names].sort(), [
            "Button",
            "FontAwesomeIcon",
            "Panel",
        ]);
        assert.deepEqual(stars, ["@trops/dash-react"]);
        assert.deepEqual(
            [...exportedNames("exports.Widget = W;").names],
            ["Widget"]
        );
        assert.deepEqual(
            packageExports({
                resolve: () => {
                    throw new Error("not installed");
                },
            }),
            {}
        );
    });

    it("a package passing on one it can't read isn't checked", () => {
        const files = {
            "/core/index.esm.js": "export * from 'gone';\nexport { Widget };",
            "/react/index.esm.js": "export { Panel };",
        };
        const out = packageExports({
            resolve: (pkg) =>
                ({
                    "@trops/dash-core": "/core/index.js",
                    "@trops/dash-react": "/react/index.js",
                }[pkg] ||
                (() => {
                    throw new Error("missing");
                })()),
            read: (file) => {
                if (!(file in files)) throw new Error("ENOENT");
                return files[file];
            },
        });
        assert.deepEqual(Object.keys(out), ["@trops/dash-react"]);
    });

    it("the installed packages' lists are there (so the check is on)", () => {
        const real = packageExports();
        assert.ok(real["@trops/dash-react"].has("Panel"));
        assert.ok(real["@trops/dash-core"].has("Widget"));
        assert.ok(!real["@trops/dash-react"].has("Widget"));
        // What they pass on: dash-react from dash-core, icons from dash-react.
        assert.ok(real["@trops/dash-core"].has("Panel"));
        assert.ok(real["@trops/dash-react"].has("faCheck"));
        const good = `import React, { useState } from "react";
import DashReact, {
    Panel, // layout
    Button /* the flip */,
    faCheck,
} from "@trops/dash-react";
import type { Theme } from "@trops/dash-react";
import { Panel as Box, useWidgetEvents } from "@trops/dash-core";
// import { Nope } from "@trops/dash-react";
/* import { AlsoNope } from "@trops/dash-react"; */`;
        assert.deepEqual(validateImportedNames(good), { ok: true, errors: [] });
    });

    it("the Builder and Checker get it; the install gate doesn't", () => {
        const withImports = codeProblems(COIN_FLIP, "", { imports: true });
        assert.ok(
            withImports.some((p) =>
                /line 2: Widget isn't exported by @trops\/dash-react.*import it from @trops\/dash-core/.test(
                    p
                )
            ),
            withImports.join("\n")
        );
        assert.ok(
            !codeProblems(COIN_FLIP, "").some((p) =>
                /isn't exported by/.test(p)
            )
        );
        // A helper file the team writes is checked too; the install gate's isn't.
        const helper = [{ path: "utils/flip.js", content: COIN_FLIP }];
        assert.ok(
            helperProblems(helper, { imports: true }).some((p) =>
                /^utils\/flip\.js: line 2: Widget isn't exported/.test(p)
            )
        );
        assert.ok(
            !helperProblems(helper).some((p) => /isn't exported by/.test(p))
        );
    });
});

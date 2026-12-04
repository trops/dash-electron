/**
 * widgetGuideData — the generated dash-react props (DASH-201).
 *
 *   1. widgetGuideData.js and the skill's props table match what
 *      scripts/build-widget-guide-data.js makes from the dash-react in
 *      node_modules: a new dash-react fails this until it's run again.
 *   2. The props are dash-react's real ones (Tag's label is `text`).
 *   3. Every snippet in the dash-widget-builder skill agrees with them, and
 *      imports only what dash-react exports.
 */
const fs = require("fs");
const path = require("path");
const gen = require("../../scripts/build-widget-guide-data");
const { DASH_REACT_PROPS, GUIDE_EXAMPLES } = require("./widgetGuideData");
const { validateComponentProps } = require("./componentPropsCheck");
const { DASH_REACT_COMPONENTS } = require("./dashReactComponentRegistry");

const SKILL = path.join(
    __dirname,
    "..",
    "..",
    ".claude",
    "skills",
    "dash-widget-builder"
);

describe("generated from dash-react (no drift)", () => {
    test("widgetGuideData.js is up to date", () => {
        expect(fs.readFileSync(gen.OUT, "utf8")).toBe(
            gen.pretty(gen.OUT, gen.generate())
        );
    });
    test("the skill's props table is up to date", () => {
        expect(fs.readFileSync(gen.REFERENCE, "utf8")).toBe(
            gen.pretty(gen.REFERENCE, gen.reference())
        );
    });
});

describe("the props are dash-react's own", () => {
    test("Tag's label is text, not title", () => {
        expect(DASH_REACT_PROPS.Tag.props).toContain("text");
        expect(DASH_REACT_PROPS.Tag.props).not.toContain("title");
    });
    test("AlertBanner takes variant and size; Button2 takes size", () => {
        expect(DASH_REACT_PROPS.AlertBanner.props).toEqual(
            expect.arrayContaining(["variant", "size", "message", "title"])
        );
        expect(DASH_REACT_PROPS.AlertBanner.defaults.size).toBe('"default"');
        expect(DASH_REACT_PROPS.Button2.props).toContain("size");
    });
    test("a pure wrapper takes its base's props (ProgressBar)", () => {
        expect(DASH_REACT_PROPS.ProgressBar.props).toContain("value");
    });
    test("sub-components are listed (Skeleton.Text)", () => {
        expect(DASH_REACT_PROPS["Skeleton.Text"].props).toContain("lines");
    });
    test("every component is a real dash-react export", () => {
        for (const name of Object.keys(DASH_REACT_PROPS)) {
            expect(DASH_REACT_COMPONENTS.has(name.split(".")[0])).toBe(true);
        }
    });
    test("the core widget components all have props", () => {
        for (const name of [
            "Panel",
            "SubHeading2",
            "Button",
            "Button2",
            "Tag",
            "StatusBadge",
            "EmptyState",
            "AlertBanner",
            "ListRow",
            "DataList",
            "InputText",
        ]) {
            expect(DASH_REACT_PROPS[name]).toBeTruthy();
        }
    });
    test("the examples pass the props check", () => {
        expect(GUIDE_EXAMPLES.length).toBeGreaterThan(0);
        for (const e of GUIDE_EXAMPLES) {
            expect(validateComponentProps(e.code).errors).toEqual([]);
        }
    });
});

function snippets(md) {
    const out = [];
    for (const m of md.matchAll(/```[a-z]*\n([\s\S]*?)```/g)) out.push(m[1]);
    const prose = md.replace(/```[\s\S]*?```/g, "");
    for (const m of prose.matchAll(/`(<[A-Z][^`]*)`/g)) out.push(m[1]);
    return out;
}

describe("the skill agrees with the generated props", () => {
    const files = [
        path.join(SKILL, "SKILL.md"),
        ...fs
            .readdirSync(path.join(SKILL, "references"))
            .filter((f) => f.endsWith(".md"))
            .map((f) => path.join(SKILL, "references", f)),
    ];
    test.each(files.map((f) => [path.basename(f), f]))(
        "%s: every dash-react prop it shows is real",
        (_name, file) => {
            const wrong = [];
            for (const code of snippets(fs.readFileSync(file, "utf8"))) {
                // Snippets often skip the import: check every tag as if
                // imported from dash-react (non-dash-react names are skipped
                // — they aren't in the props table).
                const names = [
                    ...new Set(
                        [...code.matchAll(/<([A-Z][\w$]*)/g)].map((m) => m[1])
                    ),
                ].filter((n) => DASH_REACT_COMPONENTS.has(n));
                const body = code.replace(
                    /import\s*\{[^}]*\}\s*from\s*["']@trops\/dash-react["'];?/g,
                    ""
                );
                const src = `import { ${names.join(
                    ", "
                )} } from "@trops/dash-react";\n${body}`;
                for (const e of validateComponentProps(src).errors) {
                    wrong.push(e.suggestion);
                }
            }
            expect(wrong).toEqual([]);
        }
    );
    test.each(files.map((f) => [path.basename(f), f]))(
        "%s: imports only what dash-react exports",
        (_name, file) => {
            const md = fs.readFileSync(file, "utf8");
            const missing = [];
            for (const m of md.matchAll(
                /import\s*\{([^}]*)\}\s*from\s*["']@trops\/dash-react["']/g
            )) {
                for (const part of m[1].split(",")) {
                    const name = part
                        .replace(/\/\/.*$/gm, "")
                        .trim()
                        .split(/\s+as\s+/)[0];
                    if (
                        /^[A-Z]/.test(name) &&
                        !DASH_REACT_COMPONENTS.has(name)
                    ) {
                        missing.push(name);
                    }
                }
            }
            expect(missing).toEqual([]);
        }
    );
});

/**
 * widgetGuide — the short guide widget_guide returns (DASH-201).
 */
const {
    buildWidgetGuide,
    GUIDE_LIMIT,
    CORE_COMPONENTS,
    MAX_COMPONENTS,
    bytes,
    guideComponents,
} = require("./widgetGuide");
const { DASH_REACT_PROPS } = require("./widgetGuideData");

describe("buildWidgetGuide", () => {
    test("fits inline: never over 8.75 KB", () => {
        expect(GUIDE_LIMIT).toBe(8.75 * 1024);
        const many = Object.keys(DASH_REACT_PROPS).slice(0, 60);
        for (const req of [
            {},
            { providers: ["slack"] },
            { providers: ["jira"], components: ["Panel", "Tag", "ListRow"] },
            { components: CORE_COMPONENTS },
            { components: many },
        ]) {
            expect(bytes(buildWidgetGuide(req).text)).toBeLessThanOrEqual(
                GUIDE_LIMIT
            );
        }
    });

    test("has the hard rules", () => {
        const { text } = buildWidgetGuide({});
        expect(text).toMatch(
            /never a raw <button>, <input>, <select> or <textarea>/
        );
        expect(text).toMatch(/No colours of your own/);
        expect(text).toMatch(/No hand-rolled typography/);
        expect(text).toMatch(/userConfig/);
        expect(text).toMatch(/useMcpProvider/);
        // Both kinds of connection, in Dash's own words.
        expect(text).toMatch(/providerClass: "credential"/);
        // The user picks the connection, so its name is never in the code.
        expect(text).toMatch(/name a connection in code/);
    });

    test("lists the props of the components asked for, generated", () => {
        const g = buildWidgetGuide({ components: ["Tag", "Bogus", "Tag"] });
        expect(g.components).toEqual(["Tag"]);
        const line = g.text.split("\n").find((l) => l.startsWith("- Tag:"));
        for (const p of DASH_REACT_PROPS.Tag.props.filter(
            (p) => p !== "className"
        )) {
            expect(line).toMatch(new RegExp(`\\b${p}\\b`));
        }
    });

    test("without components: the core set, and how to ask for others", () => {
        const g = buildWidgetGuide({});
        expect(g.components).toEqual(CORE_COMPONENTS);
        expect(g.text).toMatch(/call widget_guide with components/);
    });

    test("at most MAX_COMPONENTS", () => {
        const all = Object.keys(DASH_REACT_PROPS);
        expect(guideComponents(all)).toHaveLength(MAX_COMPONENTS);
    });

    test("the closest example: the provider's own when it fits", () => {
        const g = buildWidgetGuide({ providers: ["slack"] });
        expect(g.example).toBe("SlackListChannels");
        expect(g.text).toMatch(/EXAMPLE — SlackListChannels/);
    });

    test("no example rather than going over the limit", () => {
        // The 20 components with the most props: no room for an example.
        const big = Object.keys(DASH_REACT_PROPS)
            .sort(
                (a, b) =>
                    DASH_REACT_PROPS[b].props.length -
                    DASH_REACT_PROPS[a].props.length
            )
            .slice(0, MAX_COMPONENTS);
        const g = buildWidgetGuide({ components: big });
        expect(g.example).toBe(null);
        expect(bytes(g.text)).toBeLessThanOrEqual(GUIDE_LIMIT);
    });
});

test("new widgets name their connections: the rules and the example", () => {
    const { text } = buildWidgetGuide({ providers: ["slack"] });
    expect(text).toMatch(/connections: \[\{ id: "<connection ID>"/);
    expect(text).toMatch(/useConnection\(id, "Work"\)/);
    const example = text.slice(text.indexOf("EXAMPLE —"));
    expect(example).toMatch(/useConnection\("<connection ID>"\)/);
    expect(example).not.toMatch(/useMcpProvider/);
});

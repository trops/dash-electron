/**
 * componentPropsCheck — unknown dash-react props fail (DASH-201).
 */
const {
    validateComponentProps,
    dashReactImports,
    closestProp,
} = require("./componentPropsCheck");

const widget = (jsx, names = "Panel, Tag") => `import React from "react";
import { ${names} } from "@trops/dash-react";
export default function W({ label, items }) {
    return (
        <Panel>
            ${jsx}
        </Panel>
    );
}
`;

describe("validateComponentProps", () => {
    test("<Tag title=…> fails, naming text", () => {
        const r = validateComponentProps(widget('<Tag title="bug" />'));
        expect(r.ok).toBe(false);
        expect(r.errors).toEqual([
            expect.objectContaining({
                line: 6,
                component: "Tag",
                prop: "title",
            }),
        ]);
        expect(r.errors[0].suggestion).toMatch(
            /<Tag> has no "title" prop, so it's ignored — use text\. Tag takes: .*\btext\b/
        );
    });

    test("<Tag text=…> passes", () => {
        expect(validateComponentProps(widget('<Tag text="bug" />')).ok).toBe(
            true
        );
    });

    test("key, ref, spreads and expression values are fine", () => {
        const r = validateComponentProps(
            widget(
                '{items.map((l) => <Tag key={l} ref={null} {...{ a: "}" }} text={`${l} {x}`} onClick={() => ({ b: 1 })} />)}'
            )
        );
        expect(r.errors).toEqual([]);
    });

    test("an unknown prop after a multi-line expression is still found", () => {
        const r = validateComponentProps(
            widget(`<Tag
                text={cond ? "a" : "b"}
                onClick={() => {
                    go();
                }}
                tone="x"
            />`)
        );
        expect(r.errors.map((e) => e.prop)).toEqual(["tone"]);
        expect(r.errors[0].line).toBe(11);
    });

    test("aliases and sub-components are checked by their dash-react name", () => {
        const r = validateComponentProps(
            widget(
                '<Chip title="x" /><Skeleton.Text rows={3} />',
                "Panel, Tag as Chip, Skeleton"
            )
        );
        expect(r.errors.map((e) => `${e.component}.${e.prop}`)).toEqual([
            "Tag.title",
            "Skeleton.Text.rows",
        ]);
        expect(r.errors[0].suggestion).toMatch(/^<Chip> has no "title"/);
    });

    test("a component that hands props to the DOM takes HTML attributes", () => {
        const r = validateComponentProps(
            widget(
                '<Panel onMouseEnter={f} aria-label="x" data-id="1" title="t"><span /></Panel>'
            )
        );
        expect(r.errors).toEqual([]);
        const bad = validateComponentProps(widget('<Panel variant="card" />'));
        expect(bad.errors.map((e) => e.prop)).toEqual(["variant"]);
    });

    test("components not from dash-react, and unknown ones, aren't checked", () => {
        const src = `import { Tag } from "./mine";
const Local = () => null;
export default () => <div><Tag title="x" /><Local whatever /></div>;`;
        expect(validateComponentProps(src).errors).toEqual([]);
    });

    test("strings and comments don't count", () => {
        const r = validateComponentProps(
            widget('{/* <Tag title="x" /> */}<Tag text="<Tag title=1 />" />')
        );
        expect(r.errors).toEqual([]);
    });

    test("comparisons aren't read as tags", () => {
        const r = validateComponentProps(
            widget(
                "{items.length <Tag ? 1 : 2}<Tag text={a < b ? 'x' : 'y'} />"
            )
        );
        expect(r.errors).toEqual([]);
    });
});

describe("the DASH Board Tickets widget (DASH-200's evidence)", () => {
    // Its dash-react calls, verbatim from
    // ~/Library/Application Support/Dash/widgets/@ai-built/dashboardtickets.
    // Tag text= and AlertBanner size= are real props (the hand-written
    // reference said otherwise), so they pass; the reference's own advice,
    // <Tag title>, is what renders an empty chip.
    const TICKETS = `import React from "react";
import {
    Panel,
    PanelHeader,
    StatusBadge,
    Button,
    Tag,
    EmptyState,
    Skeleton,
    AlertBanner,
    Caption,
} from "@trops/dash-react";
export default function DASHBoardTickets() {
    return (
        <Panel>
            <PanelHeader title={title} />
            <AlertBanner variant="error" size="compact" message={error} />
            <Skeleton.Text lines={4} />
            <EmptyState title="No tickets match this query" description="" />
            <StatusBadge state={stateFor(tk.category)} label={tk.status} />
            <Button
                size="sm"
                title={isBusy ? "Adding…" : buttonLabel}
                disabled={has || isBusy || !cloudId}
                onClick={() => addLabel(tk)}
            />
            {labels.map((l) => (
                <Tag key={l} text={l} />
            ))}
            <Caption text={caption} />
        </Panel>
    );
}
`;
    test("its props are all real", () => {
        expect(validateComponentProps(TICKETS).errors).toEqual([]);
    });
    test("the reference's advice (<Tag title>) is what gets flagged", () => {
        const r = validateComponentProps(
            TICKETS.replace(
                "<Tag key={l} text={l} />",
                "<Tag key={l} title={l} />"
            )
        );
        expect(r.errors.map((e) => `${e.component}.${e.prop}`)).toEqual([
            "Tag.title",
        ]);
    });
});

describe("helpers", () => {
    test("dashReactImports maps local names to exports", () => {
        expect([
            ...dashReactImports(
                'import { Tag as Chip, Panel } from "@trops/dash-react";'
            ),
        ]).toEqual([
            ["Chip", "Tag"],
            ["Panel", "Panel"],
        ]);
    });
    test("closestProp: the label prop, then case, then spelling", () => {
        expect(closestProp("title", ["text", "onClick"])).toBe("text");
        expect(closestProp("onclick", ["text", "onClick"])).toBe("onClick");
        expect(closestProp("discription", ["description"])).toBe("description");
        expect(closestProp("zzz", ["text"])).toBe(null);
    });
});

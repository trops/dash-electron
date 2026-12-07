/**
 * @jest-environment jsdom
 *
 * AcceptanceScorecard — static-analysis check that the regex passes
 * pin the right items as ✗ given a known-bad widget code, and ✓ given
 * a known-good one. Smoke-tests the React rendering too.
 */
jest.mock("../useBuilderTheme", () => require("../builderThemeStub"));
jest.mock("@trops/dash-react", () => require("../dashReactTestStub"));
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { AcceptanceScorecard, evaluateScorecard } from "./AcceptanceScorecard";
import { ACCEPTANCE_CHECKLIST } from "./widgetConventions";

// Strong "everything wrong" sample. Hits the color-Tailwind rule, the
// raw-button rule, raw <Heading>, no EmptyState / Skeleton / Alert.
// Imports useMcpProvider so the data-fetch-conditional checks (2/3/4/
// 5/15) actually fire — a pure-UI bad widget would resolve those to
// n/a, which would defeat the purpose of this fixture.
const BAD_WIDGET_CODE = `
import React, { useEffect } from "react";
import { Panel, Heading } from "@trops/dash-react";
import { useMcpProvider } from "@trops/dash-core";

export default function BadWidget() {
    const { callTool } = useMcpProvider("slack");
    useEffect(() => {
        callTool("channels_list", {});
    }, []);
    return (
        <Panel>
            <Heading title="Hi" />
            <div className="bg-purple-600 text-white p-2 rounded">
                hardcoded color block
            </div>
            <button className="bg-emerald-500 hover:bg-emerald-400 text-white">
                Refresh
            </button>
            <p className="text-gray-600 italic">No results</p>
        </Panel>
    );
}
`;

// "Mostly good" sample — uses every primitive the rubric prefers.
// Some rubric items (userConfig, compiles-clean, etc.) aren't
// statically checkable; the scorecard marks them n/a, not ✗.
const GOOD_WIDGET_CODE = `
import React, { useState } from "react";
import {
    Panel,
    SubHeading2,
    Button2,
    StatusBadge,
    EmptyState,
    Alert2,
    Skeleton,
} from "@trops/dash-react";
import { useMcpProvider, useWidgetEvents } from "@trops/dash-core";

export default function GoodWidget({ title = "Hello" }) {
    const { isConnected } = useMcpProvider("slack");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    return (
        <Panel>
            <div className="flex flex-col gap-4 h-full overflow-y-auto">
                <SubHeading2 title={title} />
                <StatusBadge state={isConnected ? "success" : "neutral"} compact />
                {error && <Alert2 title="Failed" message={error} />}
                {loading && <Skeleton.Text lines={3} />}
                <EmptyState title="No data" description="Connect a provider." />
                <Button2 title="Refresh" onClick={() => parseMcpResponse({})} />
            </div>
        </Panel>
    );
}
`;

describe("evaluateScorecard — bad widget code", () => {
    const result = evaluateScorecard(BAD_WIDGET_CODE);
    const byIndex = Object.fromEntries(result.map((r) => [r.index, r]));

    test("flags item 0 (raw <Heading> in widget)", () => {
        expect(byIndex[0].pass).toBe(false);
    });

    test("flags item 12 (hardcoded color Tailwind classes)", () => {
        expect(byIndex[12].pass).toBe(false);
        // Surface the actual offending classes for the user.
        expect(byIndex[12].matches.length).toBeGreaterThan(0);
        expect(byIndex[12].matches.some((m) => /bg-purple-600/.test(m))).toBe(
            true
        );
    });

    test("flags item 13 (raw <button className=...>)", () => {
        expect(byIndex[13].pass).toBe(false);
        expect(byIndex[13].matches.length).toBeGreaterThan(0);
    });

    test("flags item 13 when an onClick arrow comes before className (EntityToggleButton)", () => {
        const code = `export default function EntityToggleButton({ on, toggle }) {
    return (
        <button type="button" onClick={() => toggle()} className="w-full h-full">
            {on ? "On" : "Off"}
        </button>
    );
}`;
        const row = evaluateScorecard(code).find((r) => r.index === 13);
        expect(row.pass).toBe(false);
        expect(row.matches[0]).toMatch(/^<button type="button"/);
    });

    test("flags item 3 (EmptyState missing)", () => {
        expect(byIndex[3].pass).toBe(false);
    });

    test("flags item 4 (visible error region missing)", () => {
        expect(byIndex[4].pass).toBe(false);
    });

    test("passes item 5 — the bad fixture DOES wire useMcpProvider, the rule fires because hasDataFetchSurface is true", () => {
        // The bad widget legitimately has a provider hook (useMcpProvider
        // is imported + called). That's NOT the violation; items 2/3/4/15
        // are the real failures because the widget pulls data but
        // shows no loading/empty/error state. This test pins the
        // hasDataFetchSurface gate working as intended.
        expect(byIndex[5].pass).toBe(true);
    });
});

describe("evaluateScorecard — pure-UI widget (no data-fetch surface)", () => {
    // A widget with no @trops/dash-core import, no window.mainApi
    // call, no provider hook — e.g. a clock, calculator, or a
    // freshly-emitted Submit Form starter that hasn't been wired yet.
    // Items 2/3/4/5/15 should resolve to n/a (pass === null), not
    // fail — the rubric items aren't applicable to widgets that
    // don't move data.
    const PURE_UI_CODE = `
import React from "react";
import { Panel, SubHeading2, InputText, Button2 } from "@trops/dash-react";

export default function SubmitFormStarter() {
    return (
        <Panel>
            <div className="flex flex-col gap-4 h-full overflow-y-auto">
                <SubHeading2 title="Compose" />
                <InputText label="Name" />
                <InputText label="Notes" />
                <Button2 title="Submit" />
            </div>
        </Panel>
    );
}
`;
    const result = evaluateScorecard(PURE_UI_CODE);
    const byIndex = Object.fromEntries(result.map((r) => [r.index, r]));

    test("item 2 (loading state) resolves to n/a", () => {
        expect(byIndex[2].pass).toBeNull();
    });

    test("item 3 (empty state) resolves to n/a", () => {
        expect(byIndex[3].pass).toBeNull();
    });

    test("item 4 (error state) resolves to n/a", () => {
        expect(byIndex[4].pass).toBeNull();
    });

    test("item 5 (provider hook) resolves to n/a", () => {
        expect(byIndex[5].pass).toBeNull();
    });

    test("item 15 (empty/loading/error primitives) resolves to n/a", () => {
        expect(byIndex[15].pass).toBeNull();
    });

    test("non-conditional items still fire — item 0 (title) passes, item 12 (no color) passes", () => {
        expect(byIndex[0].pass).toBe(true);
        expect(byIndex[12].pass).toBe(true);
    });

    test("the whole pure-UI starter has zero failures", () => {
        const failed = result.filter((r) => r.pass === false);
        expect(failed.length).toBe(0);
    });
});

describe("evaluateScorecard — good widget code", () => {
    const result = evaluateScorecard(GOOD_WIDGET_CODE);
    const byIndex = Object.fromEntries(result.map((r) => [r.index, r]));

    test("passes item 0 (uses SubHeading2, no raw Heading)", () => {
        expect(byIndex[0].pass).toBe(true);
    });

    test("passes item 1 (root container uses flex-col + gap)", () => {
        expect(byIndex[1].pass).toBe(true);
    });

    test("passes item 3 (EmptyState present)", () => {
        expect(byIndex[3].pass).toBe(true);
    });

    test("passes item 4 (Alert2 used for error region)", () => {
        expect(byIndex[4].pass).toBe(true);
    });

    test("passes item 5 (useMcpProvider hook)", () => {
        expect(byIndex[5].pass).toBe(true);
    });

    test("passes item 12 (no hardcoded color Tailwind)", () => {
        expect(byIndex[12].pass).toBe(true);
        expect(byIndex[12].matches.length).toBe(0);
    });

    test("passes item 13 (no raw <button> tags)", () => {
        expect(byIndex[13].pass).toBe(true);
    });

    test("passes item 15 (EmptyState + Skeleton + Alert all present)", () => {
        expect(byIndex[15].pass).toBe(true);
    });
});

describe("evaluateScorecard — AlertBanner error region", () => {
    // AlertBanner is the light/dark-aware status banner the
    // widget-builder skill now recommends for errors; it must satisfy
    // the same error-region checks as Alert/Alert2.
    const code = GOOD_WIDGET_CODE.replace(/\bAlert2\b/g, "AlertBanner").replace(
        '<AlertBanner title="Failed" message={error} />',
        '<AlertBanner variant="error" size="compact" message={error} />'
    );
    const result = evaluateScorecard(code);
    const byIndex = Object.fromEntries(result.map((r) => [r.index, r]));

    test("passes item 4 (AlertBanner used for error region)", () => {
        expect(code).toContain("<AlertBanner variant=");
        expect(byIndex[4].pass).toBe(true);
    });

    test("passes item 15 (EmptyState + Skeleton + AlertBanner present)", () => {
        expect(byIndex[15].pass).toBe(true);
    });
});

describe("evaluateScorecard — empty / unparseable input", () => {
    test("non-string input does not throw", () => {
        expect(() => evaluateScorecard(null)).not.toThrow();
        expect(() => evaluateScorecard(undefined)).not.toThrow();
        expect(() => evaluateScorecard(42)).not.toThrow();
    });

    test("empty string returns one row per checklist item", () => {
        const result = evaluateScorecard("");
        // One row per ACCEPTANCE_CHECKLIST entry.
        expect(result.length).toBe(ACCEPTANCE_CHECKLIST.length);
    });
});

describe("AcceptanceScorecard component", () => {
    test("renders one row per checklist item", () => {
        render(<AcceptanceScorecard code={BAD_WIDGET_CODE} />);
        for (let i = 0; i < 16; i += 1) {
            expect(
                screen.getByTestId(`acceptance-scorecard-row-${i}`)
            ).toBeInTheDocument();
        }
    });

    test("summary shows pass/fail/n-a counts", () => {
        render(<AcceptanceScorecard code={BAD_WIDGET_CODE} />);
        const summary = screen.getByTestId("acceptance-scorecard-summary");
        expect(summary.textContent).toMatch(/pass/);
        expect(summary.textContent).toMatch(/fail/);
        expect(summary.textContent).toMatch(/n\/a/);
    });

    test("good code yields zero fails (only pass + n/a rows)", () => {
        render(<AcceptanceScorecard code={GOOD_WIDGET_CODE} />);
        const failRows = document.querySelectorAll(
            '[data-testid^="acceptance-scorecard-row-"][data-pass="false"]'
        );
        expect(failRows.length).toBe(0);
    });

    test("fail rows surface the offending substring when expanded", () => {
        render(<AcceptanceScorecard code={BAD_WIDGET_CODE} />);
        // Item 12 is the color-Tailwind rule — has matches we can expand.
        const row = screen.getByTestId("acceptance-scorecard-row-12");
        const button = row.querySelector("button");
        fireEvent.click(button);
        const matches = screen.getByTestId("acceptance-scorecard-matches-12");
        expect(matches.textContent).toMatch(/bg-purple-600/);
    });

    test("safe to render with empty/null code", () => {
        expect(() => render(<AcceptanceScorecard code="" />)).not.toThrow();
        expect(() => render(<AcceptanceScorecard code={null} />)).not.toThrow();
        expect(() =>
            render(<AcceptanceScorecard code={undefined} />)
        ).not.toThrow();
    });
});

describe("AcceptanceScorecard — no AI (consolidation Phase 3b)", () => {
    test("failing rows have no Ask AI button; the headline says to fix them in the Code tab", () => {
        const { container } = render(
            <AcceptanceScorecard code={BAD_WIDGET_CODE} />
        );
        expect(
            container.querySelectorAll('[data-testid$="-send-to-ai"]')
        ).toHaveLength(0);
        expect(
            screen.getByTestId("acceptance-scorecard-summary")
        ).toHaveTextContent(/fix these in the Code tab/);
    });
});

describe("action widgets aren't graded on data states (4d-2)", () => {
    const ACTION = `
import React, { useState } from "react";
import { Panel, Button, SubHeading2 } from "@trops/dash-react";
import { useWidgetEvents } from "@trops/dash-core";
export default function Ask() {
    const { publishEvent } = useWidgetEvents();
    const [sent, setSent] = useState(false);
    return (
        <Panel><div className="flex flex-col gap-2 p-4">
            <SubHeading2 title="Ask" />
            <Button title="Ask" onClick={() => { publishEvent("askClicked", {}); setSent(true); }} />
        </div></Panel>
    );
}`;
    test("importing dash-core for useWidgetEvents leaves loading/empty/error n/a", () => {
        const byIndex = Object.fromEntries(
            evaluateScorecard(ACTION).map((r) => [r.index, r.pass])
        );
        for (const i of [2, 3, 4, 5, 15]) expect(byIndex[i]).toBeNull();
        expect(byIndex[0]).toBe(true);
        expect(byIndex[1]).toBe(true);
    });
    test("a widget calling a provider is still graded", () => {
        const withProvider = ACTION.replace(
            "useWidgetEvents();",
            'useWidgetEvents(); const { callTool } = useMcpProvider("gmail");'
        );
        const byIndex = Object.fromEntries(
            evaluateScorecard(withProvider).map((r) => [r.index, r.pass])
        );
        expect(byIndex[2]).toBe(false);
        expect(byIndex[3]).toBe(false);
    });
});

describe("evaluateScorecard — no scroll inside a scroll (DASH-276)", () => {
    const row = (code) => evaluateScorecard(code)[16];
    test("one scrolling root passes", () => {
        expect(
            row(
                '<div className="flex flex-col gap-4 h-full overflow-y-auto"><Menu /></div>'
            ).pass
        ).toBe(true);
    });
    test("a list that scrolls inside the scrolling root fails", () => {
        const r = row(
            '<div className="h-full overflow-y-auto"><Menu className="flex-1 overflow-y-auto" /></div>'
        );
        expect(r.pass).toBe(false);
        expect(r.matches.length).toBe(2);
    });
});

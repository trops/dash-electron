/**
 * scorecardChecks — the acceptance scorecard's checks, with no React, so
 * the same checks run in the Widget Builder (AcceptanceScorecard.js) and in
 * the main process for the Dash team's Checker (public/lib/widgetChecks.cjs
 * is generated from this file — scripts/build-widget-checks.js).
 */
import {
    ACCEPTANCE_CHECKLIST,
    COLOR_TAILWIND_REGEX,
} from "./widgetConventions";
import { validateNoRawControls } from "../widgetCodeValidator";

/**
 * A widget has a "data-fetch surface" when its source talks to a
 * provider — directly via `@trops/dash-core` hooks, via the
 * `window.mainApi` IPC bridge, or via the recognizable async-fetch
 * patterns those hooks implement.
 *
 * Several scorecard items (loading state, empty state, error state,
 * provider hook used, primitive-based feedback for those states)
 * only make sense for widgets that actually move data. A pure-UI
 * widget — a clock, a calculator, the bare Submit Form template
 * before the user has wired the button to any IPC — should resolve
 * those checks to "n/a" rather than failing. The user opening a
 * Compose-mode starter and seeing 7 red ✗ marks on a widget they
 * haven't even customized is the bug this gate fixes.
 *
 * When the user wires the template into a real widget
 * (Button.onClick → window.mainApi.foo.bar), the emitted code grows
 * a data-fetch surface and the checks fire as intended — at which
 * point the rubric items become actionable instead of noisy.
 *
 * Importing @trops/dash-core alone isn't a data-fetch surface: an action
 * widget imports useWidgetEvents from it just to publish an event, and has
 * no data to load (create-entry phase 4d-2).
 */
function hasDataFetchSurface(code) {
    if (typeof code !== "string") return false;
    return (
        /window\.mainApi\./.test(code) ||
        /\buse(McpProvider|Connection)\s*\(/.test(code) ||
        /\buseWidgetProviders\s*\(/.test(code) ||
        /\buseWebSocketProvider\s*\(/.test(code)
    );
}

// Each entry maps an item index (0-based in ACCEPTANCE_CHECKLIST) to
// a predicate that returns `{ pass: boolean | null, matches: string[] }`.
// `pass === null` renders as a "not statically checkable" indicator —
// either the rubric item isn't expressible as a regex pass, or the
// check is conditionally skipped (e.g. data-fetch items on a pure-UI
// widget).
const CHECKS = {
    // 0 — Title uses SubHeading2.
    0: (code) => {
        const usesSubHeading2 = /<SubHeading2\b/.test(code);
        const usesRawHeading = /<Heading\b/.test(code);
        const usesNumericHeading = /<Heading[23]\b/.test(code);
        // Pass when SubHeading2 OR a numeric Heading is present AND
        // no raw <Heading is used (raw H1 is the actual violation).
        const hasTitle = usesSubHeading2 || usesNumericHeading;
        return {
            pass: hasTitle && !usesRawHeading,
            matches: usesRawHeading
                ? [(code.match(/<Heading[^2-9]/) || [""])[0]]
                : [],
        };
    },
    // 1 — Root container uses the canonical flex-col layout.
    1: (code) => {
        const hasRootLayout = /flex flex-col[^"']*gap-\d/.test(code);
        return { pass: hasRootLayout, matches: [] };
    },
    // 2 — Loading state. Only required when the widget actually has
    //     a data-fetch surface — otherwise n/a. See
    //     hasDataFetchSurface() for the rationale.
    2: (code) => {
        if (!hasDataFetchSurface(code)) return { pass: null, matches: [] };
        const usesSkeleton = /\bSkeleton(\.Text|\.Card)?\b/.test(code);
        const usesIsLoadingBranch = /\bloading\s*\?|\bisLoading\b/.test(code);
        return {
            pass: usesSkeleton || usesIsLoadingBranch,
            matches: [],
        };
    },
    // 3 — Empty state. Only required when the widget has data — a
    //     widget that doesn't fetch a list can't have an empty list.
    3: (code) => {
        if (!hasDataFetchSurface(code)) return { pass: null, matches: [] };
        return {
            pass: /<EmptyState\b/.test(code),
            matches: [],
        };
    },
    // 4 — Error state (visible, not just console). Only required when
    //     there's a provider call that could fail.
    4: (code) => {
        if (!hasDataFetchSurface(code)) return { pass: null, matches: [] };
        return {
            pass: /<Alert\b|<Alert2\b|<Alert3\b|<AlertBanner\b|<ErrorMessage\b/.test(
                code
            ),
            matches: [],
        };
    },
    // 5 — Provider hook (useMcpProvider OR useWidgetProviders). Only
    //     required for widgets that move data — a pure-UI clock or
    //     a freshly-emitted starter template that hasn't been wired
    //     to anything yet legitimately has no provider hook.
    5: (code) => {
        if (!hasDataFetchSurface(code)) return { pass: null, matches: [] };
        const usesMcp = /\buse(McpProvider|Connection)\s*\(/.test(code);
        const usesCredential = /\buseWidgetProviders\s*\(/.test(code);
        return {
            pass: usesMcp || usesCredential,
            matches: [],
        };
    },
    // 6 — parseMcpResponse for MCP, n/a for credential. We pass when
    //     EITHER the call exists OR the widget is credential-only.
    6: (code) => {
        const usesMcp = /\buse(McpProvider|Connection)\s*\(/.test(code);
        if (!usesMcp) return { pass: true, matches: [] };
        return {
            pass: /\bparseMcpResponse\s*\(/.test(code),
            matches: [],
        };
    },
    // 7 — userConfig fields. Static check is limited — the userConfig
    //     lives in the .dash.js sibling, not the widget source. We
    //     mark this "not statically checkable" via a null pass.
    7: () => ({ pass: null, matches: [] }),
    // 8 — No hardcoded userConfigable values. Same caveat as above.
    8: () => ({ pass: null, matches: [] }),
    // 9 — Compiles clean. Not checkable from source-text alone.
    9: () => ({ pass: null, matches: [] }),
    // 10 — Visible padding + gap. Best-effort: at least one gap-* or
    //      space-y-* utility appears.
    10: (code) => {
        return {
            pass: /\bgap-\d+\b|\bspace-y-\d+\b/.test(code),
            matches: [],
        };
    },
    // 11 — useWidgetEvents (when widget participates). Best-effort:
    //      pass when the hook is imported / used, but the rubric also
    //      accepts "doesn't participate", so a widget without it
    //      isn't necessarily broken. Mark null-checkable.
    11: () => ({ pass: null, matches: [] }),
    // 12 — No hardcoded Tailwind color classes. THE big rule.
    12: (code) => {
        const matches = code.match(new RegExp(COLOR_TAILWIND_REGEX, "g"));
        return {
            pass: !matches || matches.length === 0,
            matches: matches ? matches.slice(0, 5) : [],
        };
    },
    // 13 — Every button is a dash-react Button variant.
    13: (code) => {
        // Any raw <button> is the violation — the same check the Widget
        // Builder's code checks run (validateNoRawControls), so an
        // onClick={() => …} before className (whose `>` hid it from the
        // old regex) is caught too. Comments and strings don't count.
        const matches = validateNoRawControls(code)
            .errors.filter((e) => e.tag === "button")
            .map((e) => e.snippet);
        return {
            pass: matches.length === 0,
            matches: matches.slice(0, 5),
        };
    },
    // 14 — Status indicators use StatusBadge or Tag. Best-effort: if
    //      the widget has connection state language ("isConnected",
    //      "status") AND no StatusBadge/Tag, flag it. Otherwise pass.
    14: (code) => {
        const hasConnectionLang =
            /\bisConnected\b|\bisConnecting\b|\bconnectionState\b/.test(code);
        if (!hasConnectionLang) return { pass: true, matches: [] };
        const usesBadgeOrTag = /<StatusBadge\b|<Tag\d?\b/.test(code);
        return { pass: usesBadgeOrTag, matches: [] };
    },
    // 15 — Empty/loading/error use primitives, not plaintext.
    //      Combine the EmptyState/Skeleton/Alert presence into one
    //      flag. Only required when the widget has a data-fetch
    //      surface — otherwise there are no empty/loading/error
    //      states to render. Pairs with items 2/3/4.
    15: (code) => {
        if (!hasDataFetchSurface(code)) return { pass: null, matches: [] };
        const hasEmptyPrim = /<EmptyState\b/.test(code);
        const hasLoadingPrim = /\bSkeleton(\.Text|\.Card)?\b/.test(code);
        const hasErrorPrim = /<Alert(?:\d|Banner)?\b/.test(code);
        return {
            pass: hasEmptyPrim && hasLoadingPrim && hasErrorPrim,
            matches: [],
        };
    },
    // 16 — No scroll area inside the widget (design guide: "No scroll
    //      inside a scroll"). The widget root scrolls, so a second
    //      overflow-auto / overflow-y-auto / overflow-scroll class is a
    //      scroll box nested inside it.
    16: (code) => {
        const matches = code.match(SCROLL_CLASS_REGEX) || [];
        return {
            pass: matches.length <= 1,
            matches: matches.length > 1 ? matches.slice(0, 5) : [],
        };
    },
    // 17–19 — wording, one list, options over prose: judged by the
    //         reviewer, not statically checkable (no entry → null).
};

const SCROLL_CLASS_REGEX = /\boverflow-(?:y-)?(?:auto|scroll)\b/g;

/**
 * Pure function — run all checks against the given widget source.
 * Exposed for unit testing; the React component is a thin shell
 * around it.
 *
 * Returns: array<{ index, item, pass, matches }>. `pass === null`
 * means "rubric item not statically checkable".
 */
export function evaluateScorecard(code) {
    const safe = typeof code === "string" ? code : "";
    return ACCEPTANCE_CHECKLIST.map((item, index) => {
        const check = CHECKS[index];
        const result = check ? check(safe) : { pass: null, matches: [] };
        return {
            index,
            item,
            pass: result.pass,
            matches: result.matches,
        };
    });
}

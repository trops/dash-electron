/**
 * widgetGuide — the Widget Builder's short guide (DASH-201), what the Dash
 * team's widget_guide tool returns instead of the 68 KB SKILL.md (which
 * was too big to show, so it was saved to a file and grepped, and pointed
 * at a props reference that never arrived).
 *
 * It fits inline (GUIDE_LIMIT, under 9 KB before the provider tools): the
 * hard rules, the props of the components the widget uses (generated from
 * dash-react — widgetGuideData.js — never hand-written) and the closest
 * example widget's code. Bundled into public/lib/widgetChecks.cjs for the
 * main process with the checks that hold a build to the same rules.
 */
import { DASH_REACT_PROPS, GUIDE_EXAMPLES } from "./widgetGuideData";

/** The guide's size limit (bytes), provider tool lists aside. */
export const GUIDE_LIMIT = 8.75 * 1024;

/** The most components one guide lists. */
export const MAX_COMPONENTS = 20;

/** The props listed when the widget's components aren't given. */
export const CORE_COMPONENTS = [
    "Panel",
    "PanelHeader",
    "SubHeading2",
    "Paragraph",
    "Caption",
    "Button2",
    "Tag",
    "StatusBadge",
    "ListRow",
    "EmptyState",
    "Skeleton.Text",
    "AlertBanner",
];

export const GUIDE_RULES = `DASH WIDGET GUIDE — build_widget checks every rule below.

FILES
- widgets/<Name>.js: the component (export default function <Name>(props)).
- widgets/<Name>.dash.js: import <Name> from "./<Name>"; export default { component: <Name>, canHaveChildren: false, workspace: "ai-built", type: "widget", userConfig: { key: { type: "text"|"number"|"select"|"url"|"email"|"secret", defaultValue, displayName, instructions, required } }, connections: [{ id: "<connection ID>", required: true }] }.
- Every value the user could change (a query, a channel, a path, a URL, a label) is a userConfig setting, read from props — never written into the code. When changing a widget, keep its settings and events as they are.

UI — @trops/dash-react only
- Every control, card, badge, message and text is a dash-react component: never a raw <button>, <input>, <select> or <textarea>. Plain <div>s only lay things out.
- No colours of your own: no Tailwind colour classes (bg-/text-/border-<colour>-<shade>, hover:/focus: ones), no hex/rgb/hsl, no bracket values (text-[10px]). Colour comes from the components, or useDashTokens() roles as class strings (t.text, t.muted, t.faint, t.surface, t.well, t.hairline, t.accent).
- No hand-rolled typography (font-mono, font-semibold, text-sm/text-base/text-lg …): titles SubHeading2/SubHeading3, body Paragraph, small text Caption, big number Heading2 or StatCard.
- Lists: ListRow inside DataList, or Menu + MenuItem — not hand-built rows. Status: StatusBadge (state + label); categories: Tag (text).
- States: Skeleton.Text while loading, AlertBanner (variant="error") on an error, EmptyState when there's nothing.
- Only the props listed below exist. An unknown prop is silently ignored (an empty chip, a blank title), so build_widget rejects it.
- Less is more: label + control, no hint repeating the screen; chosen items first; "Show N more", never an inner scroll box; options, not free text.

DATA
- connections: the exact connections it's built for, by the IDs given with the tools below. Each is a row the user sets.
- const { callTool, isConnected, tools } = useConnection("<connection ID>") from @trops/dash-core; wait for isConnected and tools.length, then callTool("<tool>", args) with the tool names and inputs below. Results are external: check their shape.
- Several: one entry and one useConnection each (slack.callTool(…)). Two accounts of one: list its ID twice, { id, name: "Work" }, and useConnection(id, "Work").
- No ID given (an API key): providers: [{ type: "<provider>", providerClass: "credential", required: true }]. Changing a widget that uses useMcpProvider: move it to connections when its ID is given.
- Never fetch an API with keys, or name a connection in code by the user's own name for it.
- Events: const { publishEvent } = useWidgetEvents(); publishEvent("thingSelected", data). Widgets never start bots.
- The widget's own data: api.loadState(default) / api.saveState(value).`;

/** UTF-8 size, in the main process and the renderer alike. */
export function bytes(s) {
    return encodeURIComponent(String(s)).replace(/%[0-9A-F]{2}/g, "x").length;
}

/**
 * Props the guide leaves out: styling hooks, test and debug plumbing, aria
 * plumbing, and raw colours (widgets take colour from the theme). They still
 * work; listing them only crowds the example out of GUIDE_LIMIT.
 */
const UNLISTED_PROPS =
    /^(className|testId|debug|backgroundColor|textColor|aria[A-Z]\w*)$/;

function propsLine(name) {
    const entry = DASH_REACT_PROPS[name];
    if (!entry) return null;
    const props = entry.props.filter((p) => !UNLISTED_PROPS.test(p));
    const defaults = entry.defaults || {};
    const shown = props.map((p) =>
        /^"[a-z]{2,12}"$/.test(defaults[p] || "") && p !== "title"
            ? `${p}=${defaults[p]}`
            : p
    );
    return `- ${name}: ${shown.join(", ") || "children"}${
        entry.forwards ? " (+ HTML attributes)" : ""
    }`;
}

/** Component names the guide can describe, from what was asked for. */
export function guideComponents(components = []) {
    const asked = (Array.isArray(components) ? components : [])
        .map((c) => String(c || "").trim())
        .filter((c) => DASH_REACT_PROPS[c]);
    // At most MAX_COMPONENTS, so the guide stays small enough to read.
    return asked.length
        ? [...new Set(asked)].slice(0, MAX_COMPONENTS)
        : CORE_COMPONENTS;
}

/** An example written with useMcpProvider, in the form new widgets use. */
export const namedConnections = (code) =>
    String(code)
        .replace(
            /useMcpProvider\(\s*["'][\w-]+["']\s*\)/g,
            'useConnection("<connection ID>")'
        )
        .replace(/\buseMcpProvider\b/g, "useConnection");

/** The closest example: same provider, then the most components shared. */
export function closestExample({ providers = [], components = [] } = {}) {
    const types = (providers || []).map((p) => String(p).toLowerCase());
    const wanted = new Set(components || []);
    const score = (e) =>
        (types.includes(e.provider) ? 100 : 0) +
        e.components.filter((c) => wanted.has(c)).length;
    return [...GUIDE_EXAMPLES].sort(
        (a, b) => score(b) - score(a) || a.code.length - b.code.length
    );
}

/**
 * The guide: rules, props, then the closest example that fits in
 * GUIDE_LIMIT. Returns { text, components, example }.
 */
export function buildWidgetGuide({ providers = [], components = [] } = {}) {
    const names = guideComponents(components);
    const props = [
        `PROPS (generated from dash-react; key and ref always work${
            components && components.length
                ? ""
                : `. For others, call widget_guide with components: [names]`
        })`,
        ...names.map(propsLine).filter(Boolean),
    ].join("\n");
    const head = `${GUIDE_RULES}\n\n${props}`;
    const room = GUIDE_LIMIT - bytes(head + "\n\n");
    let example = null;
    for (const e of closestExample({ providers, components: names })) {
        const block = `EXAMPLE — ${
            e.name
        } (follow its shape, not its connection)\n${namedConnections(e.code)}`;
        if (bytes(block) <= room) {
            example = { name: e.name, block };
            break;
        }
    }
    return {
        text: example ? `${head}\n\n${example.block}` : head,
        components: names,
        example: example ? example.name : null,
    };
}

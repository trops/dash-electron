/**
 * componentPropsCheck — fails a widget that passes a dash-react component
 * a prop it doesn't take (DASH-201). Such a prop is silently dropped, so
 * the widget renders wrong without an error: `<Tag title="x" />` is an
 * empty chip (Tag's label is `text`).
 *
 * The props come from widgetGuideData.js, generated from dash-react's own
 * code (scripts/build-widget-guide-data.js), never from a hand-written
 * table. Only components imported from @trops/dash-react are checked, and
 * only those whose props are known; a component that hands other props to
 * the DOM (`forwards`) also takes HTML attributes.
 */
import { codeOnly } from "./widgetCodeValidator";
import { DASH_REACT_PROPS } from "./widgetGuideData";

const ALWAYS = new Set(["key", "ref"]);
const HTML_ATTR =
    /^(?:on[A-Z]\w*|aria-[\w-]+|data-[\w-]+|id|style|title|role|tabIndex|href|target|rel|name|htmlFor|autoComplete|maxLength|minLength|min|max|step|readOnly|required|spellCheck|hidden|draggable|lang|dir)$/;
// Props that name the visible text; one component's is another's.
const LABEL_PROPS = ["text", "title", "label", "message"];

/** local name → exported name, for `import { A, B as C } from "@trops/dash-react"`. */
export function dashReactImports(source) {
    const out = new Map();
    const re = /import\s*\{([^}]*)\}\s*from\s*["']@trops\/dash-react["']/g;
    for (const m of String(source || "").matchAll(re)) {
        for (const part of m[1].split(",")) {
            const t = part.trim();
            if (!t) continue;
            const alias = /^([\w$]+)\s+as\s+([\w$]+)$/.exec(t);
            if (alias) out.set(alias[2], alias[1]);
            else out.set(t, t);
        }
    }
    return out;
}

/** The component's props entry for a JSX name (`Tag`, `Skeleton.Text`). */
export function propsFor(exportedName) {
    return DASH_REACT_PROPS[exportedName] || null;
}

function lineOf(source, idx) {
    let n = 1;
    for (let i = 0; i < idx; i++) if (source[i] === "\n") n++;
    return n;
}

/** Index just past the `{…}` starting at i (strings are already blanked). */
function skipBraces(code, i) {
    let depth = 0;
    for (; i < code.length; i++) {
        if (code[i] === "{") depth += 1;
        else if (code[i] === "}") {
            depth -= 1;
            if (depth === 0) return i + 1;
        }
    }
    return i;
}

/** [{ name, index }] of the attributes of the tag whose name ends at i. */
function attributesAt(code, i) {
    const attrs = [];
    while (i < code.length) {
        const c = code[i];
        if (/\s/.test(c)) {
            i += 1;
        } else if (c === ">" || (c === "/" && code[i + 1] === ">")) {
            break;
        } else if (c === "{") {
            i = skipBraces(code, i); // {...spread}
        } else {
            const m = /^[A-Za-z_$][\w$-]*(?::[\w-]+)?/.exec(code.slice(i));
            if (!m) break; // not JSX after all (a comparison, a generic)
            attrs.push({ name: m[0], index: i });
            i += m[0].length;
            while (/\s/.test(code[i] || "")) i += 1;
            if (code[i] !== "=") continue;
            i += 1;
            while (/\s/.test(code[i] || "")) i += 1;
            if (code[i] === "{") i = skipBraces(code, i);
            else if (code[i] === '"' || code[i] === "'") {
                const close = code.indexOf(code[i], i + 1);
                i = close < 0 ? code.length : close + 1;
            } else break;
        }
    }
    return attrs;
}

function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, k) => [k]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            d[i][j] = Math.min(
                d[i - 1][j] + 1,
                d[i][j - 1] + 1,
                d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
        }
    }
    return d[a.length][b.length];
}

/** The prop it most likely meant, or null. */
export function closestProp(prop, accepted) {
    if (LABEL_PROPS.includes(prop)) {
        const label = LABEL_PROPS.find((p) => accepted.includes(p));
        if (label) return label;
    }
    const lc = prop.toLowerCase();
    const same = accepted.find((p) => p.toLowerCase() === lc);
    if (same) return same;
    let best = null;
    let bestD = 3;
    for (const p of accepted) {
        const dd = distance(lc, p.toLowerCase());
        if (dd < bestD) {
            best = p;
            bestD = dd;
        }
    }
    return best;
}

/**
 * Returns { ok, errors: [{ line, component, prop, accepted, suggestion }] }.
 */
export function validateComponentProps(componentCode) {
    if (!componentCode || typeof componentCode !== "string") {
        return { ok: true, errors: [] };
    }
    const imports = dashReactImports(componentCode);
    if (!imports.size) return { ok: true, errors: [] };
    const code = codeOnly(componentCode);
    const errors = [];
    const tag = /<([A-Z][\w$]*)((?:\.[A-Z][\w$]*)?)(?=[\s/>])/g;
    for (const m of code.matchAll(tag)) {
        const exported = imports.get(m[1]);
        if (!exported) continue;
        const name = `${exported}${m[2] || ""}`;
        const entry = propsFor(name);
        if (!entry) continue;
        for (const attr of attributesAt(code, m.index + m[0].length)) {
            const prop = attr.name;
            if (ALWAYS.has(prop) || entry.props.includes(prop)) continue;
            if (entry.forwards && HTML_ATTR.test(prop)) continue;
            const best = closestProp(prop, entry.props);
            const shown = `<${m[1]}${m[2] || ""}>`;
            errors.push({
                line: lineOf(componentCode, attr.index),
                component: name,
                prop,
                accepted: entry.props,
                suggestion: `${shown} has no "${prop}" prop, so it's ignored — ${
                    best ? `use ${best}` : "remove it"
                }. ${name} takes: ${entry.props.join(", ") || "no props"}.`,
            });
        }
    }
    return { ok: errors.length === 0, errors };
}

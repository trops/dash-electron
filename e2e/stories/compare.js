/**
 * The comparison behind the story check (stories.spec.js): what a user sees
 * on a screen, and how a story and the app are paired control by control.
 *
 * Ported from the side-session tool that compared Dash Test with the
 * approved boards (verify.js, 2026-12-08), unchanged in its rules:
 *
 *   - INVENTORY (runs in the page): every button, link, tab, menu item,
 *     heading, field and titled element a user can see (on screen, not
 *     clipped by a scroll box, not covered by a modal or scrim), with its
 *     words, box and style.
 *   - compare(story, app): pairs them by words, nearest same kind first,
 *     and lists MISSING (in the story, not the app), EXTRA (in the app, not
 *     the story), MOVED (> 12 px), RESIZED (> 8 px) and STYLE (font size or
 *     weight, text colour, background, corner radius). Data regions (words
 *     from real data, or written by a bot or the lead: "AI: …") count for
 *     presence only.
 *   - sideBySide(): the story on the left, the app on the right, each
 *     difference outlined (red missing, orange extra, yellow moved, purple
 *     style).
 */
const VIEW = { width: 1440, height: 900 };
const TOL_POS = 12; // px
const TOL_SIZE = 8; // px

// Runs in the page: the controls a user sees.
const INVENTORY = () => {
    const parse = (c) => {
        if (!c) return [0, 0, 0, 0];
        const n = (c.match(/-?[\d.]+/g) || []).map(Number);
        if (c.startsWith("color(srgb"))
            return [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1];
        if (c === "transparent") return [0, 0, 0, 0];
        return [n[0] || 0, n[1] || 0, n[2] || 0, n[3] ?? 1];
    };
    // A solid-colour gradient (linear-gradient(x, c, c)) counts as its first colour.
    const ownBg = (cs) => {
        const img = cs.backgroundImage;
        if (img && img !== "none") {
            const m = img.match(/(rgba?\([^)]*\)|color\(srgb[^)]*\))/);
            if (m) return parse(m[1]);
        }
        return parse(cs.backgroundColor);
    };
    // The colour that is actually behind the element: its own background
    // composited over its ancestors' down to the page.
    const effectiveBg = (el) => {
        const layers = [];
        for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
            const c = ownBg(getComputedStyle(e));
            if (c[3] > 0) layers.push(c);
            if (c[3] >= 1) break;
        }
        let out = [0, 0, 0];
        for (let i = layers.length - 1; i >= 0; i--) {
            const [r, g, b, a] = layers[i];
            out = [
                out[0] * (1 - a) + r * a,
                out[1] * (1 - a) + g * a,
                out[2] * (1 - a) + b * a,
            ];
        }
        return `rgb(${out.map(Math.round).join(", ")})`;
    };
    const vis = (el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return null;
        if (
            r.bottom <= 0 ||
            r.right <= 0 ||
            r.top >= innerHeight ||
            r.left >= innerWidth
        )
            return null;
        const s = getComputedStyle(el);
        if (
            s.visibility === "hidden" ||
            s.display === "none" ||
            +s.opacity === 0
        )
            return null;
        // Clipped away by a scroll box or overflow:hidden ancestor? Only the
        // ancestors that contain it for layout clip it: a fixed element (a
        // modal) escapes them all, an absolute one escapes static ancestors.
        let box = { l: r.left, t: r.top, r: r.right, b: r.bottom };
        let pos = s.position;
        for (
            let e = el.parentElement;
            e && e !== document.body && e !== document.documentElement;
            e = e.parentElement
        ) {
            const cs = getComputedStyle(e);
            if (+cs.opacity === 0) return null;
            if (
                pos === "fixed" &&
                cs.transform === "none" &&
                cs.filter === "none" &&
                cs.contain === "none"
            )
                continue;
            if (
                pos === "absolute" &&
                cs.position === "static" &&
                cs.transform === "none"
            )
                continue;
            if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
                const p = e.getBoundingClientRect();
                box = {
                    l: Math.max(box.l, p.left),
                    t: Math.max(box.t, p.top),
                    r: Math.min(box.r, p.right),
                    b: Math.min(box.b, p.bottom),
                };
                if (box.r - box.l < 2 || box.b - box.t < 2) return null;
            }
            pos = cs.position;
        }
        // Covered by something else (a modal, a scrim, a menu)? Test the middle
        // of the visible part, plus two inner points, so one overlapping corner
        // doesn't hide it.
        const pts = [
            [(box.l + box.r) / 2, (box.t + box.b) / 2],
            [box.l + 3, (box.t + box.b) / 2],
            [box.r - 3, (box.t + box.b) / 2],
        ];
        // A layer you can see through doesn't cover: a click-catcher behind an
        // open menu (no fill), or a light scrim (fill under half opaque, no
        // blur). A modal backdrop (dark or blurred) does.
        const seeThrough = (e) => {
            if (e.innerText && e.innerText.trim()) return false;
            const cs = getComputedStyle(e);
            if (cs.backdropFilter && cs.backdropFilter !== "none") return false;
            if (cs.backgroundImage && cs.backgroundImage !== "none")
                return false;
            return ownBg(cs)[3] < 0.5;
        };
        const seen = pts.some(([x, y]) => {
            if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight)
                return false;
            for (const top of document.elementsFromPoint(x, y)) {
                if (top === el || el.contains(top) || top.contains(el))
                    return true;
                if (!seeThrough(top)) return false;
            }
            return false;
        });
        if (!seen) return null;
        return r;
    };
    // What a user reads: a field shows its value or placeholder; anything
    // else its words. Its accessible name (aria-label / title) is kept as a
    // second name, so "Pause all" on one side pairs with a button whose label
    // is "Pause all bots" on the other.
    const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
    const text = (el) => {
        if (el.tagName === "INPUT" && ["checkbox", "radio"].includes(el.type))
            return (
                clean(
                    el.getAttribute("aria-label") ||
                        (el.labels && el.labels[0] && el.labels[0].innerText)
                ) || el.type
            );
        if (["INPUT", "TEXTAREA"].includes(el.tagName))
            return clean(
                el.value ||
                    el.getAttribute("placeholder") ||
                    el.getAttribute("aria-label")
            );
        // A select shows its chosen option, not every option (DASH-314).
        if (el.tagName === "SELECT") {
            const o = el.selectedOptions && el.selectedOptions[0];
            return clean((o && o.text) || el.getAttribute("aria-label"));
        }
        return (
            clean(el.innerText) ||
            clean(el.getAttribute("aria-label") || el.getAttribute("title"))
        );
    };
    const alt = (el) =>
        clean(el.getAttribute("aria-label") || el.getAttribute("title"));
    const sel =
        'button, a[href], [class*="title"], [class*="heading"], [role="tab"], [role="button"], [role="switch"], [role="menuitem"], [role="option"], [role="checkbox"], [role="radio"], [role="link"], input:not([type="hidden"]), textarea, select, h1, h2, h3, h4';
    const out = [];
    const els = [...document.querySelectorAll(sel)];
    // Plus clickable things that aren't marked up as controls (a menu item
    // drawn as a div with a click handler): the outermost element with a
    // pointer cursor that isn't inside a control already listed.
    const listed = new Set(els);
    for (const el of document.querySelectorAll(
        "body div, body span, body li, body label"
    )) {
        if (getComputedStyle(el).cursor !== "pointer") continue;
        const parent = el.parentElement;
        if (parent && getComputedStyle(parent).cursor === "pointer") continue;
        if (el.closest(sel) || el.querySelector(sel)) continue;
        if (!listed.has(el)) {
            els.push(el);
            listed.add(el);
        }
    }
    for (const el of els) {
        // A titled wrapper around a control we already list adds nothing.
        if (
            el.matches(sel) &&
            !el.matches(
                "button, a[href], [role], input, textarea, select, h1, h2, h3, h4"
            ) &&
            el.querySelector(sel)
        )
            continue;
        const r = vis(el);
        if (!r) continue;
        const t = text(el);
        if (!t) continue;
        const kind = /^H\d$/.test(el.tagName)
            ? "heading"
            : ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)
            ? "input"
            : "control";
        const cs = getComputedStyle(el);
        const own = ownBg(cs);
        const style = {
            size: cs.fontSize,
            weight: cs.fontWeight,
            color: cs.color,
            ownBg: own[3] > 0.02,
            bg: effectiveBg(el),
            radius: cs.borderTopLeftRadius,
            // Not compared: written beside a RESIZED text to say why.
            family: cs.fontFamily,
            tracking: cs.letterSpacing,
        };
        out.push({
            kind,
            text: t.slice(0, 80),
            alt: alt(el).slice(0, 80),
            x: Math.round(r.left),
            y: Math.round(r.top),
            w: Math.round(r.width),
            h: Math.round(r.height),
            style,
        });
    }
    // The same words twice, one inside the other (a row and its title):
    // keep the outer one.
    const within = (a, b) =>
        a.x >= b.x - 1 &&
        a.y >= b.y - 1 &&
        a.x + a.w <= b.x + b.w + 1 &&
        a.y + a.h <= b.y + b.h + 1;
    for (let i = out.length - 1; i >= 0; i--) {
        if (
            out.some(
                (o, j) =>
                    j !== i &&
                    o.text === out[i].text &&
                    within(out[i], o) &&
                    !(within(o, out[i]) && j > i)
            )
        )
            out.splice(i, 1);
    }
    // Plain words on screen (not controls): used only to pair a control on
    // one side with the same words drawn as plain text on the other.
    const texts = [];
    for (const el of document.querySelectorAll("body *")) {
        if (
            !el.childNodes.length ||
            ![...el.childNodes].some(
                (n) => n.nodeType === 3 && n.textContent.trim()
            )
        )
            continue;
        const r = vis(el);
        if (!r) continue;
        const t = (el.innerText || "").replace(/\s+/g, " ").trim();
        if (t && t.length <= 120)
            texts.push({
                kind: "text",
                text: t.slice(0, 80),
                x: Math.round(r.left),
                y: Math.round(r.top),
                w: Math.round(r.width),
                h: Math.round(r.height),
            });
    }
    return { controls: out, texts };
};

// Words compared: lower case, status-icon words and decorative glyphs
// dropped, trailing counts (badges: "Inbox 4", "Code Factory 3") dropped —
// counts are data.
const norm = (t, aliases) => {
    let s = t
        .toLowerCase()
        .replace(/^(warning|error|success|info)\s+/, "")
        .replace(/⌘\s*\w\b/g, " ")
        .replace(/[·•…⌘●+✓✕×▶▾›→←↵⏸◆■❚⧉↺]/g, " ")
        .replace(/(\w)-(?=\w)/g, "$1 ") // write-docs = Write docs
        .replace(/\s+/g, " ")
        .trim()
        .replace(/(\s\d+)+$/, "")
        .trim();
    for (const [from, to] of aliases)
        s = s.split(from.toLowerCase()).join(to.toLowerCase());
    return s;
};

// Colours compared within a small tolerance per channel.
const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
const near = (a, b, tol = 12) => {
    const x = rgb(a),
        y = rgb(b);
    if (x.length < 3 || y.length < 3) return a === b;
    return (
        x.slice(0, 3).every((v, i) => Math.abs(v - y[i]) <= tol) &&
        Math.abs((x[3] ?? 1) - (y[3] ?? 1)) < 0.15
    );
};
function styleDiff(m, a) {
    const d = [];
    if (Math.abs(parseFloat(m.size) - parseFloat(a.size)) > 0.6)
        d.push(`font-size ${m.size} → ${a.size}`);
    if (Math.abs(+m.weight - +a.weight) >= 100)
        d.push(`font-weight ${m.weight} → ${a.weight}`);
    if (!near(m.color, a.color)) d.push(`text ${m.color} → ${a.color}`);
    // Backgrounds only where one side gives the control its own fill; then
    // the colour seen (composited over what's behind) is compared.
    if ((m.ownBg || a.ownBg) && !near(m.bg, a.bg))
        d.push(`background ${m.bg} → ${a.bg}`);
    if (
        (m.ownBg || a.ownBg) &&
        Math.abs(parseFloat(m.radius) - parseFloat(a.radius)) > 2
    )
        d.push(`radius ${m.radius} → ${a.radius}`);
    return d;
}

const asRe = (p) =>
    p instanceof RegExp
        ? p
        : new RegExp(
              `^${String(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
              "i"
          );
// Tested on the words with leading glyphs (✓ ▦ ▶ …) taken off.
const inRegion = (item, pats) => {
    const t = item.text.replace(/^[^\w#/]+/u, "");
    return (pats || []).some((p) => asRe(p).test(t) || asRe(p).test(item.text));
};

// A board that draws only part of the screen (a panel on a blank page)
// gives `scope: { mock: [x, y, w, h], app: [x, y, w, h] }`: only controls
// inside are compared.
const inRect = (it, r) =>
    !r ||
    (it.x + it.w / 2 >= r[0] &&
        it.x + it.w / 2 <= r[0] + r[2] &&
        it.y + it.h / 2 >= r[1] &&
        it.y + it.h / 2 <= r[1] + r[3]);
// With `scope.align` (a page inside a window whose frame another ticket
// owns: App Settings, stories.settings-page.json), places are measured
// from the scope's own corner on each side, and a control may keep its
// distance to either edge: one pinned right (Save, Open) stays in place
// when the frame is wider, and one that spans the page (a section's
// title) is only RESIZED if it isn't pinned to both edges.
const placed = (it, r) =>
    r
        ? {
              ...it,
              _x: it.x - r[0],
              _y: it.y - r[1],
              _rx: r[0] + r[2] - (it.x + it.w),
              _W: r[2],
          }
        : { ...it, _x: it.x, _y: it.y, _rx: null, _W: null };
// In a wider or narrower page, a control laid out in proportion (a field
// in a two-column grid, the Show beside it) keeps its place in proportion.
const scaled = (a, m, v) => (a._W && m._W ? (v * m._W) / a._W : null);
const xOk = (a, m) =>
    Math.abs(a._x - m._x) <= TOL_POS ||
    (a._rx != null && m._rx != null && Math.abs(a._rx - m._rx) <= TOL_POS) ||
    (a._W != null && Math.abs(scaled(a, m, a._x) - m._x) <= TOL_POS);
const wOk = (a, m) =>
    Math.abs(a.w - m.w) <= TOL_SIZE ||
    (a._W != null && Math.abs(scaled(a, m, a.w) - m.w) <= TOL_SIZE) ||
    (a._rx != null &&
        m._rx != null &&
        Math.abs(a._x - m._x) <= TOL_POS &&
        Math.abs(a._rx - m._rx) <= TOL_POS);
function compare(mockAll, appAll, aliases, dataRegions = [], scope = {}) {
    const al = !!scope.align;
    mockAll = {
        controls: mockAll.controls
            .filter((m) => inRect(m, scope.mock))
            .map((m) => placed(m, al && scope.mock)),
        texts: mockAll.texts
            .filter((m) => inRect(m, scope.mock))
            .map((m) => placed(m, al && scope.mock)),
    };
    appAll = {
        controls: appAll.controls
            .filter((a) => inRect(a, scope.app))
            .map((a) => placed(a, al && scope.app)),
        texts: appAll.texts
            .filter((a) => inRect(a, scope.app))
            .map((a) => placed(a, al && scope.app)),
    };
    let mock = mockAll.controls,
        app = appAll.controls;
    const rows = [];
    // Data regions: words that come from real provider data or real jobs.
    // Checked for presence (the region shows controls in the app), not words.
    const isData = (side) => (it) =>
        dataRegions.find((d) =>
            inRegion(it, side === "m" ? d.mock : d.app || d.mock)
        );
    const mData = new Map(),
        aData = new Map();
    mock = mock.filter((m) => {
        const d = isData("m")(m);
        if (d) {
            mData.set(d.name, (mData.get(d.name) || 0) + 1);
            return false;
        }
        return true;
    });
    app = app.filter((a) => {
        const d = isData("a")(a);
        if (d) {
            aData.set(d.name, (aData.get(d.name) || 0) + 1);
            return false;
        }
        return true;
    });
    const regions = [];
    for (const d of dataRegions) {
        const mc = mData.get(d.name) || 0,
            ac = aData.get(d.name) || 0;
        if (!mc) continue; // not on this screen
        regions.push({ name: d.name, mock: mc, app: ac });
        if (!ac) rows.push({ type: "data-missing", name: d.name, mc });
    }
    // Pair by words: every same-words pair, nearest first; a different kind
    // (a heading drawn as a div) only after every same-kind pair.
    const pairs = [];
    const keys = (it) =>
        new Set(
            [norm(it.text, aliases), norm(it.alt || "", aliases)].filter(
                Boolean
            )
        );
    mock.forEach((m, i) => {
        const mk = keys(m);
        app.forEach((a, j) => {
            const ak = keys(a);
            const words =
                mk.has(norm(a.text, aliases)) || ak.has(norm(m.text, aliases));
            if (!words && ![...mk].some((k) => ak.has(k))) return;
            const dist = Math.hypot(a._x - m._x, a._y - m._y);
            // Short common words ("Add", "Open") only pair nearby: far apart
            // they are different controls that happen to share a word.
            if (norm(m.text, aliases).length <= 4 && dist > 200) return;
            // A different kind (a field vs a button) only if about the same size.
            if (
                a.kind !== m.kind &&
                Math.max(a.w, m.w) > 2 * Math.min(a.w, m.w)
            )
                return;
            // Far apart and of very different size: different things.
            if (dist > 100 && Math.max(a.w, m.w) > 3 * Math.min(a.w, m.w))
                return;
            // Same visible words first, then same names; same kind first.
            pairs.push({
                i,
                j,
                d: dist + (a.kind === m.kind ? 0 : 5000) + (words ? 0 : 2000),
            });
        });
    });
    // Icon buttons (no words on screen, e.g. ✕ or ⋯) whose names differ:
    // the same control if they sit in the same place.
    const iconOnly = (it) =>
        !norm(it.text, aliases) ||
        norm(it.text, aliases).length <= 1 ||
        (it.alt && it.text === it.alt && it.w <= 48);
    mock.forEach((m, i) => {
        if (!iconOnly(m)) return;
        app.forEach((a, j) => {
            if (!iconOnly(a)) return;
            const d = Math.hypot(a._x - m._x, a._y - m._y);
            if (d <= 40) pairs.push({ i, j, d: d + 9000 });
        });
    });
    pairs.sort((p, q) => p.d - q.d);
    const mUsed = new Map(),
        aUsed = new Set();
    for (const p of pairs)
        if (!mUsed.has(p.i) && !aUsed.has(p.j)) {
            mUsed.set(p.i, p.j);
            aUsed.add(p.j);
        }
    // Not a control on the other side, but the same words as plain text
    // there (a title drawn as a span): the same thing, so only where it sits
    // is compared.
    // (Not words that are already a paired control's own words.)
    const inside = (t, c) =>
        t.x + t.w / 2 >= c.x &&
        t.x + t.w / 2 <= c.x + c.w &&
        t.y + t.h / 2 >= c.y &&
        t.y + t.h / 2 <= c.y + c.h;
    const poolUsed = new Set();
    const viaText = (item, pool, pairedOnThatSide) => {
        const key = norm(item.text, aliases);
        // Not for two-letter words (avatars "Tr", "Pl"): too easy to pair wrongly.
        if (key.length < 3) return null;
        let best = null,
            bd = Infinity;
        for (const t of pool) {
            if (poolUsed.has(t)) continue;
            if (norm(t.text, aliases) !== key) continue;
            if (pairedOnThatSide.some((c) => inside(t, c))) continue;
            // The same limits as control pairs: short words only nearby, and
            // about the same width.
            if (
                key.length <= 4 &&
                Math.hypot(t._x - item._x, t._y - item._y) > 200
            )
                continue;
            if (Math.max(t.w, item.w) > 2 * Math.min(t.w, item.w)) continue;
            const d = Math.hypot(t._x - item._x, t._y - item._y);
            if (d < bd) {
                bd = d;
                best = t;
            }
        }
        if (best) poolUsed.add(best);
        return best;
    };
    const posRow = (m, a) => {
        const moved = !xOk(a, m) || Math.abs(a._y - m._y) > TOL_POS;
        return moved ? { type: "moved", m, a } : null;
    };
    mock.forEach((m, i) => {
        if (!mUsed.has(i)) {
            const t = viaText(
                m,
                appAll.texts,
                [...aUsed].map((j) => app[j])
            );
            if (t) {
                const r = posRow(m, t);
                if (r) rows.push(r);
                return;
            }
            rows.push({ type: "missing", m });
            return;
        }
        const a = app[mUsed.get(i)];
        const moved = !xOk(a, m) || Math.abs(a._y - m._y) > TOL_POS;
        const resized = !wOk(a, m) || Math.abs(a.h - m.h) > TOL_SIZE;
        if (moved || resized)
            rows.push({ type: moved ? "moved" : "resized", m, a });
        const sd = styleDiff(m.style, a.style);
        if (sd.length) rows.push({ type: "style", m, a, sd });
    });
    app.forEach((a, j) => {
        if (aUsed.has(j)) return;
        const t = viaText(
            a,
            mockAll.texts,
            [...mUsed.keys()].map((i) => mock[i])
        );
        if (t) {
            const r = posRow(t, a);
            if (r) rows.push(r);
            return;
        }
        rows.push({ type: "extra", a });
    });
    return { rows, regions };
}

// The story on the left, the app on the right, each difference outlined.
// Written as a JPEG (a full-size PNG is too big to look at in a PR).
async function sideBySide(browser, storyPng, appPng, rows, file, title) {
    const p = await browser.newPage({
        viewport: { width: VIEW.width * 2 + 24, height: VIEW.height + 40 },
    });
    const box = (r, color) =>
        `<div style="position:absolute;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;outline:3px solid ${color};outline-offset:1px"></div>`;
    const left = rows
        .filter((r) => r.m && r.type !== "style")
        .map((r) => box(r.m, r.type === "missing" ? "#ff3b30" : "#ffd60a"))
        .join("");
    const right = rows
        .filter((r) => r.a)
        .map((r) =>
            box(
                r.a,
                r.type === "extra"
                    ? "#ff9f0a"
                    : r.type === "style"
                    ? "#bf5af2"
                    : "#ffd60a"
            )
        )
        .join("");
    const img = (b) => `data:image/png;base64,${b.toString("base64")}`;
    await p.setContent(`<body style="margin:0;background:#fff;font:14px sans-serif;display:flex;gap:24px">
    <div><div style="height:40px;line-height:40px;padding-left:6px">STORY ${title} (red = missing in app, yellow = moved)</div><div style="position:relative;width:${
        VIEW.width
    }px;height:${VIEW.height}px"><img src="${img(
        storyPng
    )}" style="position:absolute;inset:0">${left}</div></div>
    <div><div style="height:40px;line-height:40px;padding-left:6px">APP, Dash Test (orange = not in the story, yellow = moved, purple = style differs)</div><div style="position:relative;width:${
        VIEW.width
    }px;height:${VIEW.height}px"><img src="${img(
        appPng
    )}" style="position:absolute;inset:0">${right}</div></div></body>`);
    await p.waitForTimeout(300);
    await p.screenshot({ path: file, type: "jpeg", quality: 80 });
    await p.close();
}

const line = (r) =>
    r.type === "missing"
        ? `- MISSING in app: "${r.m.text}" (story at ${r.m.x},${r.m.y} ${r.m.w}×${r.m.h})`
        : r.type === "extra"
        ? `- EXTRA in app (not in the story): "${r.a.text}" at ${r.a.x},${r.a.y}`
        : r.type === "data-missing"
        ? `- MISSING data region: ${r.name} (${r.mc} control(s) in the story, none in the app)`
        : r.type === "style"
        ? `- STYLE: "${r.m.text}": ${r.sd.join("; ")}`
        : `- ${r.type.toUpperCase()}: "${r.m.text}" story ${r.m.x},${r.m.y} ${
              r.m.w
          }×${r.m.h} → app ${r.a.x},${r.a.y} ${r.a.w}×${r.a.h}`;

module.exports = { VIEW, INVENTORY, compare, sideBySide, line };

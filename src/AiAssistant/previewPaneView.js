/**
 * previewPaneView.js — what the Widget Builder's Preview shows when there's
 * no widget to run (DASH-259).
 *
 * Editing a widget whose code isn't in its package (only a built bundle)
 * opened the builder on a blank starter: an empty layout is compiled, so
 * the "can't load its code" view (shown only with no preview at all) and
 * the empty state (hidden whenever the code couldn't be read) both stayed
 * away — the pane was blank and nothing said why.
 *
 * @returns {"source-error" | "empty" | null}  null: the widget (or an
 *   error, or compiling) has the pane
 */
export function previewPaneView({
    sourceError = null,
    previewComponent = null,
    emptyGrid = false,
    previewError = null,
    isCompiling = false,
} = {}) {
    if (previewError || isCompiling) return null;
    if (previewComponent && !emptyGrid) return null;
    return sourceError ? "source-error" : "empty";
}

/**
 * The builder's heading: the widget being edited ("Fs Probe · editing the
 * code"), one whose code couldn't be read ("Fs Probe · its code isn't
 * available" — not "Build by hand", as if starting a new one), or a new
 * widget built by hand.
 */
export function builderHeading(editContext, displayName = "") {
    const name =
        String((editContext && editContext.originalComponentName) || "")
            .split(".")
            .pop()
            .replace(/([a-z0-9])([A-Z])/g, "$1 $2") || displayName;
    if (editContext && editContext.componentCode) {
        return `${name} · editing the code`;
    }
    if (editContext && editContext.sourceError) {
        return `${name || "This widget"} · its code isn't available`;
    }
    return "Build by hand";
}

export default previewPaneView;

/**
 * Where a local widget's config may be, under src/Widgets/:
 *   ./<Package>/<Component>.dash.js
 *   ./<Package>/widgets/<Component>.dash.js   (what `npm run widgetize` makes)
 *
 * @param {string} modulePath a require.context key
 * @returns {{ folder: string, componentName: string }|null} null anywhere else
 */
export function parseLocalWidgetPath(modulePath) {
    const match = modulePath.match(
        /^\.\/([^/]+)\/(?:widgets\/)?([^/]+)\.dash\.js$/
    );
    return match ? { folder: match[1], componentName: match[2] } : null;
}

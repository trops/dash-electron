/**
 * The Widget Builder's badge once a widget is saved (DASH-255 follow-up):
 * an update in place said "Remixed as <package>" though it remixed
 * nothing — the same screen said "updated in place".
 *
 * @param {boolean} isRemixMode  editing a widget you already have
 * @param {string} editMode      "update" (in place) or "remix"
 * @param {string} name          the saved package
 */
export function installedBadgeText(isRemixMode, editMode, name) {
    if (!isRemixMode) return `Installed as ${name}`;
    if (editMode === "update") return `Updated ${name}`;
    return `Remixed as ${name}`;
}

export default installedBadgeText;

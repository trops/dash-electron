/**
 * Is a story difference one John approved (stories.approved.txt)?
 *
 * The same line, to the letter. One allowance: an approved EXTRA control may
 * sit up to 12 px further left or right on the same line (compare.js's own
 * "hasn't moved" distance), because a control after a clock time ("6:26 PM",
 * "11:41 AM") shifts with the digits. Another label, screen or height is
 * still a new difference.
 */
const TOL_X = 12;
const EXTRA = /^(- EXTRA in app \(not in the story\): .+) at (-?\d+),(-?\d+)$/;

function isApproved(line, approvedLines) {
    if (approvedLines.includes(line)) return true;
    const now = EXTRA.exec(line);
    if (!now) return false;
    return approvedLines.some((a) => {
        const was = EXTRA.exec(a);
        return (
            !!was &&
            was[1] === now[1] &&
            was[3] === now[3] &&
            Math.abs(Number(was[2]) - Number(now[2])) <= TOL_X
        );
    });
}

module.exports = { isApproved };

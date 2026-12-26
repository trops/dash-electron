/**
 * Reading a .dash.js config as text, for the packaging scripts
 * (packageZip.js, publishToRegistry.js). They look for `key: "value"`, so
 * examples in comments must not count, nor a userConfig field's `type`.
 */
const acorn = require("acorn");

/** The config without its comments; unchanged if it can't be parsed. */
function withoutComments(source) {
    const comments = [];
    try {
        acorn.parse(source, {
            ecmaVersion: "latest",
            sourceType: "module",
            onComment: (block, text, start, end) => comments.push([start, end]),
        });
    } catch (e) {
        return source;
    }
    return comments.reduceRight(
        (s, [start, end]) => s.slice(0, start) + s.slice(end),
        source
    );
}

/** "widget" or "workspace"; a config that doesn't say is a widget. */
function configType(text) {
    const match = text.match(/\btype\s*:\s*["'](widget|workspace)["']/);
    return match ? match[1] : "widget";
}

module.exports = { withoutComments, configType };

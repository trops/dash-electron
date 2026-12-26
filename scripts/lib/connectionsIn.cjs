const { withoutComments } = require("./dashConfigText.cjs");
const { serviceOfConnection } = require("@trops/dash-core/scanner");

/**
 * A config's `connections` (the ones it names, by ID) as the manifest lists
 * them: { type: its service, connection: the ID, required }.
 */
function connectionsIn(configCode) {
    const block = /\bconnections\s*:\s*\[([\s\S]*?)\]/.exec(
        withoutComments(String(configCode || ""))
    );
    if (!block) return [];
    return [...block[1].matchAll(/\{([^{}]*)\}/g)].flatMap(([, entry]) => {
        const id = (/\bid\s*:\s*["']([^"']+)["']/.exec(entry) || [])[1];
        const name = (/\bname\s*:\s*["']([^"']+)["']/.exec(entry) || [])[1];
        if (!id) return [];
        return [
            {
                type: serviceOfConnection(id),
                required: !/\brequired\s*:\s*false\b/.test(entry),
                providerClass: "mcp",
                connection: id,
                ...(name ? { name } : {}),
            },
        ];
    });
}

module.exports = { connectionsIn };

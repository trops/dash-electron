/**
 * MCP Response Utilities — Algolia
 *
 * Self-contained MCP parsing utilities for the Algolia widget package.
 */

export function extractMcpText(res) {
    if (typeof res === "string") return res;
    if (res?.content && Array.isArray(res.content)) {
        return res.content
            .filter((block) => block.type === "text")
            .map((block) => block.text)
            .join("\n");
    }
    return JSON.stringify(res, null, 2);
}

export function parseMcpJson(res) {
    const text = extractMcpText(res);
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

/**
 * Normalize a search tool's parsed response to `{ hits, nbHits, nbPages }`.
 * A multi-query response is an array of results; the first is used.
 * `nbPages` is null when the server doesn't report it.
 */
export function normalizeSearchResult(parsed) {
    const result =
        Array.isArray(parsed) && parsed[0]?.hits ? parsed[0] : parsed;
    if (result && Array.isArray(result.hits)) {
        return {
            hits: result.hits,
            nbHits: result.nbHits ?? result.hits.length,
            nbPages: result.nbPages ?? null,
        };
    }
    if (Array.isArray(result)) {
        return { hits: result, nbHits: result.length, nbPages: null };
    }
    return null;
}

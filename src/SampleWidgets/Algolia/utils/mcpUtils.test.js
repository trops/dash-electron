/** Pins for reading a search answer in the Algolia Search widget. */
const { normalizeSearchResult } = require("./mcpUtils");

describe("normalizeSearchResult", () => {
    it("reads a single result", () => {
        expect(
            normalizeSearchResult({ hits: [{ objectID: "a" }], nbHits: 40 })
        ).toEqual({ hits: [{ objectID: "a" }], nbHits: 40, nbPages: null });
    });

    it("uses the first of a multi-query response", () => {
        expect(
            normalizeSearchResult([
                { hits: [{ objectID: "a" }], nbHits: 1, nbPages: 1 },
                { hits: [], nbHits: 0 },
            ])
        ).toEqual({ hits: [{ objectID: "a" }], nbHits: 1, nbPages: 1 });
    });

    it("returns null for text that isn't a result", () => {
        expect(normalizeSearchResult("Input validation error")).toBeNull();
    });
});

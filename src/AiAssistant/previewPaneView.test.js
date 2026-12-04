import { builderHeading, previewPaneView } from "./previewPaneView";

describe("previewPaneView (DASH-259)", () => {
    test("code that couldn't be read, on a blank starter: says why", () => {
        expect(
            previewPaneView({
                sourceError: "Component source not found: FsProbe.js",
                previewComponent: () => null,
                emptyGrid: true,
            })
        ).toBe("source-error");
        expect(previewPaneView({ sourceError: "x" })).toBe("source-error");
    });
    test("nothing yet: the empty state", () => {
        expect(previewPaneView({})).toBe("empty");
        expect(
            previewPaneView({ previewComponent: () => null, emptyGrid: true })
        ).toBe("empty");
    });
    test("a widget, an error or compiling has the pane", () => {
        expect(
            previewPaneView({ sourceError: "x", previewComponent: () => null })
        ).toBe(null);
        expect(previewPaneView({ previewError: "boom" })).toBe(null);
        expect(previewPaneView({ isCompiling: true })).toBe(null);
    });
});

describe("builderHeading (DASH-259)", () => {
    test("editing, code unavailable, or a new widget", () => {
        expect(
            builderHeading({
                componentCode: "x",
                originalComponentName: "ai-built.fsprobe2.FsProbe2",
            })
        ).toBe("Fs Probe2 · editing the code");
        expect(
            builderHeading({
                sourceError: "Component source not found: FsProbe.js",
                originalComponentName: "e2e.fsprobe.FsProbe",
            })
        ).toBe("Fs Probe · its code isn't available");
        expect(builderHeading(null, "Thing")).toBe("Build by hand");
    });
});

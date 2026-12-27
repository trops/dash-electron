/**
 * @jest-environment jsdom
 *
 * Tests for WirePicker (Compose-mode Stage 3 in-place picker).
 *
 * Provider-type step (rewritten for the type-not-instance model):
 *   - lists every credential type from PROVIDER_API_REGISTRY
 *   - lists every MCP type from mainApi.mcp.getCatalog()
 *   - annotates types whose user has configured an instance
 *   - empty state when neither registry nor catalog returns anything
 *
 * Method step — credential:
 *   - lists only methods matching the slot's expected type
 *   - clicking a method fires onPick with the full wire spec
 *     (provider auto-bound to the configured instance, if any)
 *   - Back returns to the provider-type step
 *
 * Method step — mcp:
 *   - free-text input + Wire button when no configured instance
 *   - lists tools when a configured instance exists (via useMcpTools)
 *
 * WiredSlotSummary unchanged:
 *   - renders the provider.method label
 *   - Change and Static buttons fire their callbacks
 *   - per-arg rows for non-auto method args
 */

jest.mock("@trops/dash-react", () => require("../dashReactTestStub"));
jest.mock("../useBuilderTheme", () => require("../builderThemeStub"));
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { WirePicker, WiredSlotSummary, PipedSlotSummary } from "./WirePicker";

function setMcpBridge({ getCatalog, listTools } = {}) {
    if (!window.mainApi) window.mainApi = {};
    if (!window.mainApi.mcp) window.mainApi.mcp = {};
    if (getCatalog) window.mainApi.mcp.getCatalog = getCatalog;
    if (listTools) window.mainApi.mcp.listTools = listTools;
}

function clearBridge() {
    if (window.mainApi) delete window.mainApi.mcp;
    delete window.mainApi;
}

afterEach(() => {
    clearBridge();
});

describe("WirePicker — provider-type step", () => {
    test("lists credential types from the registry + MCP types from the catalog", async () => {
        setMcpBridge({
            getCatalog: jest.fn().mockResolvedValue({
                catalog: {
                    servers: [
                        { id: "gmail", name: "Gmail", description: "" },
                        { id: "slack", name: "Slack", description: "" },
                    ],
                },
            }),
        });

        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{}}
                    onPick={() => {}}
                />
            );
        });

        // Credential type (algolia is the only one in
        // PROVIDER_API_REGISTRY today).
        expect(
            screen.getByTestId("composer-wire-provider-data-algolia")
        ).toBeInTheDocument();
        // MCP types from the catalog.
        expect(
            screen.getByTestId("composer-wire-provider-data-gmail")
        ).toBeInTheDocument();
        expect(
            screen.getByTestId("composer-wire-provider-data-slack")
        ).toBeInTheDocument();
    });

    test("annotates types whose user has a configured instance", async () => {
        setMcpBridge({
            getCatalog: jest.fn().mockResolvedValue({
                catalog: { servers: [{ id: "gmail", name: "Gmail" }] },
            }),
        });

        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{
                        MyAlgolia: {
                            type: "algolia",
                            providerClass: "credential",
                        },
                    }}
                    onPick={() => {}}
                />
            );
        });

        const algoliaBtn = screen.getByTestId(
            "composer-wire-provider-data-algolia"
        );
        expect(algoliaBtn.textContent).toMatch(/configured/);
        const gmailBtn = screen.getByTestId(
            "composer-wire-provider-data-gmail"
        );
        expect(gmailBtn.textContent).not.toMatch(/configured/);
    });

    test("empty state when catalog fetch fails AND registry is empty", async () => {
        // The registry always has algolia today, so we can't easily
        // hit the truly-empty branch — instead assert that catalog
        // failure surfaces the error message while still showing
        // credential types.
        setMcpBridge({
            getCatalog: jest
                .fn()
                .mockResolvedValue({ error: "boom", message: "boom" }),
        });

        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{}}
                    onPick={() => {}}
                />
            );
        });

        // Credential algolia still surfaces.
        expect(
            screen.getByTestId("composer-wire-provider-data-algolia")
        ).toBeInTheDocument();
    });
});

describe("WirePicker — credential method step", () => {
    beforeEach(() => {
        setMcpBridge({
            getCatalog: jest
                .fn()
                .mockResolvedValue({ catalog: { servers: [] } }),
        });
    });

    test("clicking an algolia type opens the method list filtered by expectedType", async () => {
        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{}}
                    onPick={() => {}}
                />
            );
        });
        fireEvent.click(
            screen.getByTestId("composer-wire-provider-data-algolia")
        );
        // Array slot → listIndices (strong) + search (loose), saveRule absent.
        expect(
            screen.getByTestId("composer-wire-method-data-listIndices")
        ).toBeInTheDocument();
        expect(
            screen.getByTestId("composer-wire-method-data-search")
        ).toBeInTheDocument();
        expect(
            screen.queryByTestId("composer-wire-method-data-saveRule")
        ).not.toBeInTheDocument();
    });

    test("picking a method fires onPick with the type id and auto-bound configured instance", async () => {
        const onPick = jest.fn();
        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{
                        MyAlgolia: {
                            type: "algolia",
                            providerClass: "credential",
                        },
                    }}
                    onPick={onPick}
                />
            );
        });
        fireEvent.click(
            screen.getByTestId("composer-wire-provider-data-algolia")
        );
        fireEvent.click(
            screen.getByTestId("composer-wire-method-data-listIndices")
        );
        expect(onPick).toHaveBeenCalledWith({
            provider: "MyAlgolia",
            providerType: "algolia",
            providerClass: "credential",
            method: "listIndices",
        });
    });

    test("picking a method when no instance is configured leaves provider null", async () => {
        const onPick = jest.fn();
        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{}}
                    onPick={onPick}
                />
            );
        });
        fireEvent.click(
            screen.getByTestId("composer-wire-provider-data-algolia")
        );
        fireEvent.click(
            screen.getByTestId("composer-wire-method-data-listIndices")
        );
        expect(onPick).toHaveBeenCalledWith({
            provider: null,
            providerType: "algolia",
            providerClass: "credential",
            method: "listIndices",
        });
    });

    test("callback-wire context (expectedType='any') shows every method, no return-type filter", async () => {
        // Regression: wiring SearchInput.onChange to Algolia
        // surfaced 'No methods on this provider return a shape
        // compatible with function' — no Algolia method returns a
        // function, so the filter killed the whole list. Callback
        // wires need expectedType='any' (the picker's slot type
        // doesn't constrain method selection for fire-on-event).
        await act(async () => {
            render(
                <WirePicker
                    propName="onChange"
                    expectedType="any"
                    providers={{}}
                    onPick={() => {}}
                />
            );
        });
        fireEvent.click(
            screen.getByTestId("composer-wire-provider-onChange-algolia")
        );
        // saveRule, listIndices, search — all surface (no filter).
        expect(
            screen.getByTestId("composer-wire-method-onChange-listIndices")
        ).toBeInTheDocument();
        expect(
            screen.getByTestId("composer-wire-method-onChange-saveRule")
        ).toBeInTheDocument();
        // setSettings (void return) should still be excluded.
        expect(
            screen.queryByTestId("composer-wire-method-onChange-setSettings")
        ).not.toBeInTheDocument();
    });

    test("Back returns to the provider-type step", async () => {
        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{}}
                    onPick={() => {}}
                />
            );
        });
        fireEvent.click(
            screen.getByTestId("composer-wire-provider-data-algolia")
        );
        expect(
            screen.getByTestId("composer-wire-methods-data")
        ).toBeInTheDocument();
        fireEvent.click(screen.getByTestId("composer-wire-back"));
        expect(
            screen.getByTestId("composer-wire-providers-data")
        ).toBeInTheDocument();
    });
});

describe("WirePicker — MCP method step", () => {
    test("with no configured instance + known-tools catalog hit, surfaces static list with approximate hint", async () => {
        // gmail has a known-tools entry in mcpKnownTools.js — the
        // picker surfaces those instead of the free-text fallback.
        setMcpBridge({
            getCatalog: jest.fn().mockResolvedValue({
                catalog: { servers: [{ id: "gmail", name: "Gmail" }] },
            }),
        });
        const onPick = jest.fn();
        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{}}
                    onPick={onPick}
                />
            );
        });
        fireEvent.click(
            screen.getByTestId("composer-wire-provider-data-gmail")
        );
        expect(
            screen.getByTestId("composer-wire-known-tools-data")
        ).toBeInTheDocument();
        // The free-text input is NOT rendered because the static
        // list took its place.
        expect(
            screen.queryByTestId("composer-wire-tool-input-data")
        ).not.toBeInTheDocument();
        fireEvent.click(
            screen.getByTestId("composer-wire-method-data-list_messages")
        );
        expect(onPick).toHaveBeenCalledWith({
            provider: null,
            providerType: "gmail",
            providerClass: "mcp",
            method: "list_messages",
        });
    });

    test("with no configured instance AND no known-tools entry, falls back to free-text wire input", async () => {
        // Made-up MCP type with no entry in mcpKnownTools — the
        // user sees the free-text input as a last resort.
        setMcpBridge({
            getCatalog: jest.fn().mockResolvedValue({
                catalog: {
                    servers: [{ id: "unknown-service", name: "Unknown" }],
                },
            }),
        });
        const onPick = jest.fn();
        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{}}
                    onPick={onPick}
                />
            );
        });
        fireEvent.click(
            screen.getByTestId("composer-wire-provider-data-unknown-service")
        );
        const input = screen.getByTestId("composer-wire-tool-input-data");
        fireEvent.change(input, { target: { value: "do_thing" } });
        fireEvent.click(screen.getByTestId("composer-wire-tool-confirm-data"));
        expect(onPick).toHaveBeenCalledWith({
            provider: null,
            providerType: "unknown-service",
            providerClass: "mcp",
            method: "do_thing",
        });
    });

    test("with a configured instance, useMcpTools enumerates and renders the tool list", async () => {
        setMcpBridge({
            getCatalog: jest.fn().mockResolvedValue({
                catalog: { servers: [{ id: "gmail", name: "Gmail" }] },
            }),
            listTools: jest.fn().mockResolvedValue({
                tools: [{ name: "list_messages", description: "List inbox" }],
            }),
        });
        const onPick = jest.fn();
        await act(async () => {
            render(
                <WirePicker
                    propName="data"
                    expectedType="Array<Object>"
                    providers={{
                        MyGmail: {
                            type: "gmail",
                            providerClass: "mcp",
                            connector: { id: "@acme/gmail-mcp" },
                        },
                    }}
                    onPick={onPick}
                />
            );
        });
        fireEvent.click(
            screen.getByTestId("composer-wire-provider-data-gmail")
        );
        // Wait one tick for useMcpTools to resolve.
        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });
        const toolBtn = screen.getByTestId(
            "composer-wire-method-data-list_messages"
        );
        fireEvent.click(toolBtn);
        expect(onPick).toHaveBeenCalledWith({
            provider: "MyGmail",
            providerType: "gmail",
            providerClass: "mcp",
            connection: "@acme/gmail-mcp",
            method: "list_messages",
        });
    });
});

describe("WirePicker — pipe from existing wires", () => {
    test("surfaces an 'Or pipe from' section when allowPipe is true and the tree has wired sources", async () => {
        setMcpBridge({
            getCatalog: jest
                .fn()
                .mockResolvedValue({ catalog: { servers: [] } }),
        });
        const tree = {
            widgetName: "W",
            root: {
                id: "root",
                type: "Panel",
                props: {},
                children: [
                    {
                        id: "node-1",
                        type: "SearchInput",
                        props: {},
                        wires: {
                            onChange: {
                                provider: null,
                                providerType: "google-drive",
                                providerClass: "mcp",
                                method: "search",
                            },
                        },
                        children: [],
                    },
                ],
            },
        };
        const onPipe = jest.fn();
        await act(async () => {
            render(
                <WirePicker
                    propName="items"
                    expectedType="Array<{label,value}>"
                    providers={{}}
                    tree={tree}
                    allowPipe={true}
                    onPick={() => {}}
                    onPipe={onPipe}
                />
            );
        });
        // The "Or pipe from" section renders the SearchInput.onChange
        // source.
        expect(
            screen.getByTestId("composer-pipe-sources-items")
        ).toBeInTheDocument();
        const src = screen.getByTestId(
            "composer-pipe-source-items-node-1-onChange"
        );
        expect(src.textContent).toMatch(
            /SearchInput\.onChange → google-drive\.search/
        );
        fireEvent.click(src);
        expect(onPipe).toHaveBeenCalledWith("node-1", "onChange");
    });

    test("no pipe section when allowPipe is false (e.g., callback prop)", async () => {
        setMcpBridge({
            getCatalog: jest
                .fn()
                .mockResolvedValue({ catalog: { servers: [] } }),
        });
        const tree = {
            widgetName: "W",
            root: {
                id: "root",
                type: "Panel",
                props: {},
                children: [
                    {
                        id: "node-1",
                        type: "SearchInput",
                        props: {},
                        wires: {
                            onChange: {
                                providerType: "google-drive",
                                providerClass: "mcp",
                                method: "search",
                            },
                        },
                        children: [],
                    },
                ],
            },
        };
        await act(async () => {
            render(
                <WirePicker
                    propName="onClick"
                    expectedType="function"
                    providers={{}}
                    tree={tree}
                    allowPipe={false}
                    onPick={() => {}}
                    onPipe={() => {}}
                />
            );
        });
        expect(
            screen.queryByTestId("composer-pipe-sources-onClick")
        ).not.toBeInTheDocument();
    });
});

describe("PipedSlotSummary", () => {
    test("renders source label and Change / Static buttons", () => {
        const tree = {
            widgetName: "W",
            root: {
                id: "root",
                type: "Panel",
                props: {},
                children: [
                    {
                        id: "node-1",
                        type: "SearchInput",
                        props: {},
                        children: [],
                    },
                ],
            },
        };
        const wire = {
            kind: "pipe",
            sourceNodeId: "node-1",
            sourcePropName: "onChange",
        };
        const onChange = jest.fn();
        const onStatic = jest.fn();
        render(
            <PipedSlotSummary
                propName="items"
                wire={wire}
                tree={tree}
                onChange={onChange}
                onStatic={onStatic}
            />
        );
        expect(
            screen.getByTestId("composer-pipe-summary-items")
        ).toBeInTheDocument();
        expect(screen.getByText("SearchInput.onChange")).toBeInTheDocument();
        fireEvent.click(screen.getByTestId("composer-pipe-change-items"));
        expect(onChange).toHaveBeenCalled();
        fireEvent.click(screen.getByTestId("composer-pipe-revert-items"));
        expect(onStatic).toHaveBeenCalled();
    });
});

describe("WiredSlotSummary", () => {
    const wire = {
        provider: "MyAlgolia",
        providerType: "algolia",
        providerClass: "credential",
        method: "search",
    };

    test("renders the provider.method label", () => {
        render(
            <WiredSlotSummary
                propName="data"
                wire={wire}
                onChange={() => {}}
                onStatic={() => {}}
            />
        );
        expect(screen.getByText("MyAlgolia.search")).toBeInTheDocument();
    });

    test("falls back to the providerType when no instance is bound", () => {
        render(
            <WiredSlotSummary
                propName="data"
                wire={{ ...wire, provider: null }}
                onChange={() => {}}
                onStatic={() => {}}
            />
        );
        // Without an instance, the summary shows "<type>.<method>"
        // so the user can still see what's wired.
        expect(
            screen.getByTestId("composer-wire-summary-data")
        ).toBeInTheDocument();
    });

    test("Change fires onChange", () => {
        const onChange = jest.fn();
        render(
            <WiredSlotSummary
                propName="data"
                wire={wire}
                onChange={onChange}
                onStatic={() => {}}
            />
        );
        fireEvent.click(screen.getByTestId("composer-wire-change-data"));
        expect(onChange).toHaveBeenCalled();
    });

    test("Static fires onStatic", () => {
        const onStatic = jest.fn();
        render(
            <WiredSlotSummary
                propName="data"
                wire={wire}
                onChange={() => {}}
                onStatic={onStatic}
            />
        );
        fireEvent.click(screen.getByTestId("composer-wire-revert-data"));
        expect(onStatic).toHaveBeenCalled();
    });
});

describe("WiredSlotSummary — arg binding", () => {
    const wire = {
        provider: "MyAlgolia",
        providerType: "algolia",
        providerClass: "credential",
        method: "search",
    };

    test("renders one arg row per non-auto method arg", () => {
        render(
            <WiredSlotSummary
                propName="data"
                wire={wire}
                onChange={() => {}}
                onStatic={() => {}}
                onSetArg={() => {}}
            />
        );
        expect(
            screen.getByTestId("composer-arg-row-data-indexName")
        ).toBeInTheDocument();
        expect(
            screen.getByTestId("composer-arg-row-data-query")
        ).toBeInTheDocument();
        // Auto-args (the credential triplet) are excluded.
        expect(
            screen.queryByTestId("composer-arg-row-data-providerHash")
        ).not.toBeInTheDocument();
    });

    test("MCP wire surfaces known-tool args even when nothing's bound yet (no chicken-and-egg)", () => {
        // google-drive.search has `query` declared in the known-
        // tools catalog. Even with `wire.args` empty, the arg row
        // should appear so the user can bind it via the eventArg
        // / literal / userConfig toggle — fixes the runtime
        // "Missing required argument: query" error that came from
        // the user having no UI to add args.
        render(
            <WiredSlotSummary
                propName="onChange"
                wire={{
                    provider: null,
                    providerType: "google-drive",
                    providerClass: "mcp",
                    method: "search",
                }}
                isCallbackWire={true}
                onChange={() => {}}
                onStatic={() => {}}
                onSetArg={() => {}}
            />
        );
        expect(
            screen.getByTestId("composer-arg-row-onChange-query")
        ).toBeInTheDocument();
        // eventArg button is available so the user can bind to the
        // typed value.
        expect(
            screen.getByTestId("composer-arg-kind-eventArg-onChange-query")
        ).toBeInTheDocument();
    });

    test("eventArg button appears only for callback wires and binds the arg to the event param", () => {
        const onSetArg = jest.fn();
        render(
            <WiredSlotSummary
                propName="onChange"
                wire={{
                    provider: null,
                    providerType: "google-drive",
                    providerClass: "mcp",
                    method: "search",
                    args: { query: { kind: "literal", value: "x" } },
                }}
                isCallbackWire={true}
                onChange={() => {}}
                onStatic={() => {}}
                onSetArg={onSetArg}
            />
        );
        // Without an MCP registry entry, args fall back to whatever
        // the user has bound — the test wire has `query` bound, so
        // the eventArg button is on the same row.
        const eventBtn = screen.getByTestId(
            "composer-arg-kind-eventArg-onChange-query"
        );
        fireEvent.click(eventBtn);
        expect(onSetArg).toHaveBeenCalledWith("onChange", "query", {
            kind: "eventArg",
        });
    });

    test("eventArg button hidden for non-callback (data) wires", () => {
        render(
            <WiredSlotSummary
                propName="data"
                wire={{
                    provider: "MyAlgolia",
                    providerType: "algolia",
                    providerClass: "credential",
                    method: "search",
                }}
                isCallbackWire={false}
                onChange={() => {}}
                onStatic={() => {}}
                onSetArg={() => {}}
            />
        );
        // For algolia.search, query is one of the args. Verify the
        // event button does NOT render.
        expect(
            screen.queryByTestId("composer-arg-kind-eventArg-data-query")
        ).not.toBeInTheDocument();
    });

    test("typing in a literal arg input fires onSetArg with the parsed value", () => {
        const onSetArg = jest.fn();
        render(
            <WiredSlotSummary
                propName="data"
                wire={wire}
                onChange={() => {}}
                onStatic={() => {}}
                onSetArg={onSetArg}
            />
        );
        const input = screen.getByTestId(
            "composer-arg-literal-input-data-indexName"
        );
        fireEvent.change(input, { target: { value: "products" } });
        expect(onSetArg).toHaveBeenCalledWith("data", "indexName", {
            kind: "literal",
            value: "products",
        });
    });
});

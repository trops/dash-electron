/**
 * AlgoliaSearchWidget
 *
 * Browse indices, search records, and view record details via the Algolia connection.
 * Requires an Algolia connection to be configured.
 *
 * @package Algolia
 */
import { useState, useEffect, useContext, useCallback } from "react";
import {
    Panel,
    SubHeading2,
    SubHeading3,
    Button,
    Button2,
    Button3,
    AlertBanner,
    Caption2,
    InputText,
    SelectInput,
    StatusBadge,
    ThemeContext,
    useStatusTokens,
    readableError,
} from "@trops/dash-react";
import { Widget, useConnection, DashboardContext } from "@trops/dash-core";

import {
    extractMcpText,
    parseMcpJson,
    normalizeSearchResult,
} from "../utils/mcpUtils";

function AlgoliaSearchContent({
    id,
    title,
    defaultIndex,
    hitsPerPage = 10,
    uuid,
}) {
    const { isConnected, isConnecting, error, tools, callTool, status } =
        useConnection("@oomol-lab/open-connector/algolia");
    const { widgetApi } = useContext(DashboardContext);
    const { currentTheme } = useContext(ThemeContext);
    const statusTokens = useStatusTokens();

    const [selectedIndex, setSelectedIndex] = useState(defaultIndex || "");
    const [query, setQuery] = useState("");
    const [results, setResults] = useState(null);
    const [expandedRecord, setExpandedRecord] = useState(null);
    const [loading, setLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState(null);
    const [currentPage, setCurrentPage] = useState(0);
    const [debugData, setDebugData] = useState(null);
    const [showDebug, setShowDebug] = useState(false);

    // The indices this key may list. A search-only key can't list any: then
    // the widget searches its Default Index.
    const [indices, setIndices] = useState([]);
    useEffect(() => {
        if (!isConnected) return undefined;
        let current = true;
        callTool("list_indices_algolia", { hitsPerPage: 100 })
            .then((res) => {
                if (!current) return;
                const items = res?.isError ? null : parseMcpJson(res)?.items;
                const names = (items || []).map((i) => i.name);
                if (defaultIndex && !names.includes(defaultIndex))
                    names.unshift(defaultIndex);
                setIndices(names);
                setSelectedIndex((now) =>
                    names.includes(now) ? now : defaultIndex || names[0] || ""
                );
                if (names.length === 0)
                    setErrorMsg(
                        res?.isError
                            ? readableError(res, "Couldn't list the indices")
                            : null
                    );
            })
            .catch((err) => current && setErrorMsg(readableError(err)));
        return () => {
            current = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isConnected, defaultIndex]);

    const handleSearch = useCallback(
        async (page = 0) => {
            if (!selectedIndex) return;
            setLoading(true);
            setErrorMsg(null);
            setCurrentPage(page);
            try {
                const params = {
                    indexName: selectedIndex,
                    query,
                    page,
                    hitsPerPage: Number(hitsPerPage) || 10,
                };
                const res = await callTool("search_index_algolia", params);
                const extracted = extractMcpText(res);
                const parsed = parseMcpJson(res);
                setDebugData({
                    sentParams: JSON.stringify(params, null, 2),
                    raw: JSON.stringify(res, null, 2),
                    extracted:
                        typeof extracted === "string"
                            ? extracted
                            : JSON.stringify(extracted, null, 2),
                    parsed: JSON.stringify(parsed, null, 2),
                });
                // A tool error (bad arguments, auth, …) comes back as a
                // result with isError — show it instead of "No results".
                const normalized = res?.isError
                    ? null
                    : normalizeSearchResult(parsed);
                if (!normalized) {
                    setResults(null);
                    setErrorMsg(readableError(res, "Search failed"));
                } else {
                    setResults(normalized);
                }
            } catch (err) {
                setErrorMsg(readableError(err));
            } finally {
                setLoading(false);
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [selectedIndex, query, hitsPerPage, callTool]
    );

    const handleIndexChange = (indexName) => {
        setSelectedIndex(indexName);
        setResults(null);
        setExpandedRecord(null);
        setCurrentPage(0);
        if (widgetApi) {
            widgetApi.publishEvent(
                `AlgoliaSearchWidget[${id}].algolia-index-selected`,
                { indexName }
            );
        }
    };

    const handleRecordClick = (record) => {
        const objectID = record.objectID || record.id;
        if (expandedRecord === objectID) {
            setExpandedRecord(null);
        } else {
            setExpandedRecord(objectID);
            if (widgetApi) {
                widgetApi.publishEvent(
                    `AlgoliaSearchWidget[${id}].algolia-record-selected`,
                    { objectID, indexName: selectedIndex, record }
                );
            }
        }
    };

    const hits = results?.hits || [];
    const nbHits = results?.nbHits ?? hits.length;
    // Current servers don't report nbPages — a full page means there may
    // be another one.
    const nbPages = results?.nbPages ?? null;
    const hasNextPage =
        nbPages != null
            ? currentPage < nbPages - 1
            : hits.length >= hitsPerPage;
    const showPager = currentPage > 0 || hasNextPage;

    // Theme tokens: record rows / debug panel sit one step above the Panel
    // surface; object IDs and debug section labels use the accent channel.
    const surfaceClass = currentTheme?.["bg-primary-dark"] || "";
    const borderClass = currentTheme?.["border-primary-dark"] || "";
    const hoverClass = currentTheme?.["hover-bg-primary-dark"] || "";
    const bodyText = currentTheme?.["text-primary-medium"] || "";
    const accentText = currentTheme?.["text-secondary-medium"] || "";
    const debugLabelClass = "text-xs font-semibold mb-0.5";
    const debugBodyClass =
        "whitespace-pre-wrap overflow-auto max-h-40 font-mono";

    const connectionState = isConnected
        ? "success"
        : isConnecting
        ? "pending"
        : error
        ? "error"
        : "neutral";

    return (
        <div className="flex flex-col gap-3 h-full text-sm overflow-y-auto">
            <SubHeading2 title={title} padding={false} />

            {/* Connection Status */}
            <div className="flex items-center gap-2 text-xs">
                <StatusBadge
                    live
                    state={connectionState}
                    label={status}
                    compact
                />
                <Caption2 className="whitespace-nowrap">
                    ({tools.length} tools)
                </Caption2>
            </div>

            {(error || errorMsg) && (
                <AlertBanner
                    variant="error"
                    size="compact"
                    message={error || errorMsg}
                />
            )}

            {/* Index Selector */}
            <div className="space-y-1">
                <SubHeading3 title="Index" padding={false} />
                <SelectInput
                    value={selectedIndex}
                    onChange={(value) => handleIndexChange(value)}
                    disabled={!isConnected || indices.length === 0}
                    placeholder={
                        indices.length === 0
                            ? "No indices available"
                            : "Select an index"
                    }
                    options={indices.map((name) => ({
                        value: name,
                        label: name,
                    }))}
                    inputClassName="text-xs"
                />
            </div>

            {/* Search Bar */}
            <div className="space-y-1">
                <SubHeading3 title="Search" padding={false} />
                <div className="flex gap-2">
                    <InputText
                        type="text"
                        value={query}
                        onChange={(value) => setQuery(value)}
                        onKeyDown={(e) => e.key === "Enter" && handleSearch(0)}
                        placeholder={
                            selectedIndex
                                ? `Search ${selectedIndex}...`
                                : "Select an index first"
                        }
                        disabled={!selectedIndex || !isConnected}
                        className="flex-1"
                        height="h-7"
                        padding="px-2 py-1"
                        inputClassName="text-xs"
                    />
                    <Button
                        onClick={() => handleSearch(0)}
                        disabled={!isConnected || loading || !selectedIndex}
                        size="sm"
                    >
                        {loading ? "..." : "Search"}
                    </Button>
                </div>
            </div>

            {/* Debug Toggle */}
            {debugData && (
                <div className="space-y-1">
                    <Button3
                        title={showDebug ? "Hide Debug" : "Debug"}
                        onClick={() => setShowDebug((v) => !v)}
                        size="sm"
                    />
                    {showDebug && (
                        <div
                            className={`border rounded p-2 space-y-2 max-h-96 overflow-y-auto ${surfaceClass} ${borderClass}`}
                        >
                            {debugData.sentParams && (
                                <div>
                                    <div
                                        className={`${debugLabelClass} ${statusTokens.warning.icon}`}
                                    >
                                        Sent Params
                                    </div>
                                    <Caption2 block className={debugBodyClass}>
                                        {debugData.sentParams}
                                    </Caption2>
                                </div>
                            )}
                            <div className={`border-t pt-2 ${borderClass}`}>
                                <div
                                    className={`${debugLabelClass} ${accentText}`}
                                >
                                    Raw MCP Response
                                </div>
                                <Caption2 block className={debugBodyClass}>
                                    {debugData.raw}
                                </Caption2>
                            </div>
                            <div className={`border-t pt-2 ${borderClass}`}>
                                <div
                                    className={`${debugLabelClass} ${accentText}`}
                                >
                                    Extracted Text
                                </div>
                                <Caption2 block className={debugBodyClass}>
                                    {debugData.extracted}
                                </Caption2>
                            </div>
                            <div className={`border-t pt-2 ${borderClass}`}>
                                <div
                                    className={`${debugLabelClass} ${accentText}`}
                                >
                                    Parsed JSON
                                </div>
                                <Caption2 block className={debugBodyClass}>
                                    {debugData.parsed}
                                </Caption2>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Results */}
            {results && (
                <div className="space-y-2">
                    <Caption2
                        block
                        className="flex items-center justify-between"
                    >
                        <span>
                            {nbHits.toLocaleString()} result
                            {nbHits !== 1 ? "s" : ""}
                        </span>
                        {showPager && (
                            <span>
                                Page {currentPage + 1}
                                {nbPages != null ? ` of ${nbPages}` : ""}
                            </span>
                        )}
                    </Caption2>

                    <div className="space-y-1 max-h-96 overflow-y-auto">
                        {hits.length === 0 ? (
                            <Caption2 block className="italic p-2">
                                No results found.
                            </Caption2>
                        ) : (
                            hits.map((hit, i) => {
                                const oid = hit.objectID || hit.id || i;
                                const isExpanded = expandedRecord === oid;
                                const displayTitle =
                                    hit.title ||
                                    hit.name ||
                                    hit.label ||
                                    hit.objectID ||
                                    `Record ${i + 1}`;
                                const displaySubtitle =
                                    hit.description ||
                                    hit.subtitle ||
                                    hit.content?.substring(0, 100) ||
                                    "";

                                return (
                                    <div
                                        key={oid + "-" + i}
                                        className={`rounded overflow-hidden ${surfaceClass}`}
                                    >
                                        <button
                                            onClick={() =>
                                                handleRecordClick(hit)
                                            }
                                            className={`w-full text-left px-2 py-1.5 text-xs transition-colors ${hoverClass}`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <span
                                                    className={`font-mono text-xs shrink-0 ${accentText}`}
                                                >
                                                    {oid}
                                                </span>
                                                <span
                                                    className={`truncate ${bodyText}`}
                                                >
                                                    {displayTitle}
                                                </span>
                                            </div>
                                            {displaySubtitle && (
                                                <Caption2
                                                    block
                                                    className="truncate mt-0.5"
                                                >
                                                    {displaySubtitle}
                                                </Caption2>
                                            )}
                                        </button>
                                        {isExpanded && (
                                            <div
                                                className={`px-2 pb-2 border-t ${borderClass}`}
                                            >
                                                <Caption2
                                                    block
                                                    className="whitespace-pre-wrap overflow-auto max-h-48 mt-1 font-mono"
                                                >
                                                    {JSON.stringify(
                                                        hit,
                                                        null,
                                                        2
                                                    )}
                                                </Caption2>
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* Pagination */}
                    {showPager && (
                        <div className="flex items-center justify-center gap-2 pt-1">
                            <Button2
                                onClick={() => handleSearch(currentPage - 1)}
                                disabled={currentPage === 0 || loading}
                                size="sm"
                            >
                                Prev
                            </Button2>
                            <Caption2>
                                {currentPage + 1}
                                {nbPages != null ? ` / ${nbPages}` : ""}
                            </Caption2>
                            <Button2
                                onClick={() => handleSearch(currentPage + 1)}
                                disabled={!hasNextPage || loading}
                                size="sm"
                            >
                                Next
                            </Button2>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export const AlgoliaSearchWidget = ({
    title = "Algolia Search",
    defaultIndex = "",
    hitsPerPage = 10,
    ...props
}) => {
    return (
        <Widget {...props} width="w-full" height="h-full">
            <Panel>
                <AlgoliaSearchContent
                    id={props.id}
                    title={title}
                    defaultIndex={defaultIndex}
                    hitsPerPage={hitsPerPage}
                    uuid={props.uuid}
                />
            </Panel>
        </Widget>
    );
};

/**
 * FilesystemDirectoryViewer
 *
 * Tree-style directory browser. Unlike `FilesystemWidget` (which
 * navigates one directory at a time with a breadcrumb), this widget
 * shows a nested expandable tree of folders rooted at a configured
 * path. Clicking a folder expands/collapses (lazy-loading children
 * on first expand); clicking a file publishes `fileSelected` so
 * paired widgets (file preview, code viewer) can react.
 *
 * Lazy expansion matters: a full recursive directory list of a
 * deep path would block the MCP for seconds AND drown the user in
 * thousands of rows. Each folder is fetched only when the user
 * opens it. `maxDepth` is a defensive cap — folders past that depth
 * still expand, but show a "depth limit" hint instead of recursing
 * automatically on mount.
 *
 * Calls the Filesystem MCP `list_directory` tool, reuses the same
 * `[DIR]/[FILE]` text parsing the FilesystemWidget does, and
 * publishes a `fileSelected` event with the absolute path so paired
 * widgets get a stable handle to read.
 *
 * @package Filesystem
 */
import { useState, useEffect, useCallback, useRef, useContext } from "react";
import {
    Panel,
    SubHeading2,
    FontAwesomeIcon,
    Button2,
    AlertBanner,
    Caption2,
    ThemeContext,
    useStatusTokens,
} from "@trops/dash-react";
import { Widget, useConnection, useWidgetEvents } from "@trops/dash-core";
import { extractMcpText, isMcpError } from "../utils/mcpUtils";

function parseDirectoryEntries(text) {
    if (typeof text !== "string") return [];
    return text
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const isDir = line.startsWith("[DIR]") || line.endsWith("/");
            const name = line
                .replace(/^\[DIR\]\s*/, "")
                .replace(/^\[FILE\]\s*/, "")
                .replace(/\/$/, "");
            return { name, isDir };
        });
}

function joinPath(base, name) {
    if (!base || base === "/") return `/${name}`;
    return `${base.replace(/\/+$/, "")}/${name}`;
}

function fileIcon(name) {
    const lower = (name || "").toLowerCase();
    if (lower.endsWith(".pdf")) return "file-pdf";
    if (
        lower.endsWith(".png") ||
        lower.endsWith(".jpg") ||
        lower.endsWith(".jpeg") ||
        lower.endsWith(".gif") ||
        lower.endsWith(".svg")
    )
        return "file-image";
    if (
        lower.endsWith(".zip") ||
        lower.endsWith(".tar") ||
        lower.endsWith(".gz")
    )
        return "file-zipper";
    if (
        lower.endsWith(".js") ||
        lower.endsWith(".ts") ||
        lower.endsWith(".jsx") ||
        lower.endsWith(".tsx") ||
        lower.endsWith(".py") ||
        lower.endsWith(".rb") ||
        lower.endsWith(".go")
    )
        return "file-code";
    if (lower.endsWith(".md") || lower.endsWith(".txt")) return "file-lines";
    return "file";
}

/**
 * One folder/file row in the tree. Recursive — child folders render
 * their own DirectoryNode. Children state is lifted into a map keyed
 * by full path so collapsed-state survives parent re-renders, and so
 * the same folder appearing twice (rare but possible with symlinks)
 * doesn't double-fetch.
 */
function DirectoryNode({
    path,
    name,
    depth,
    maxDepth,
    expanded,
    childrenByPath,
    loadingPaths,
    errorByPath,
    selectedPath,
    onToggle,
    onSelectFile,
}) {
    const { currentTheme } = useContext(ThemeContext);
    const statusTokens = useStatusTokens();
    // Theme-driven row + icon colors so the tree follows light/dark.
    const rowHover = currentTheme?.["hover-bg-primary-dark"] || "";
    const bodyText = currentTheme?.["text-primary-medium"] || "";
    const mutedIcon = `${bodyText} opacity-70`;
    const selectedSurface = `${currentTheme?.["bg-secondary-dark"] || ""} ${
        currentTheme?.["text-secondary-light"] || ""
    } ${currentTheme?.["border-secondary-medium"] || ""}`;
    const indent = { paddingLeft: `${Math.min(depth, 6) * 12}px` };
    const isLoading = loadingPaths.has(path);
    const err = errorByPath[path];
    const children = childrenByPath[path];
    const overDepth = depth >= maxDepth;

    return (
        <div>
            <button
                type="button"
                onClick={() => onToggle(path)}
                style={indent}
                className={`w-full text-left px-2 py-1 text-xs flex items-center gap-2 rounded ${rowHover}`}
            >
                <FontAwesomeIcon
                    icon={
                        isLoading
                            ? "spinner"
                            : expanded
                            ? "chevron-down"
                            : "chevron-right"
                    }
                    className={`${bodyText} opacity-50 shrink-0 ${
                        isLoading ? "animate-spin" : ""
                    }`}
                />
                <FontAwesomeIcon
                    icon={expanded ? "folder-open" : "folder"}
                    className={`${statusTokens.warning.icon} shrink-0`}
                />
                <span className={`truncate flex-1 ${bodyText}`}>{name}</span>
            </button>
            {expanded && err && (
                <div
                    style={{ paddingLeft: `${Math.min(depth + 1, 7) * 12}px` }}
                    className={`text-xs px-2 py-1 ${statusTokens.error.icon}`}
                >
                    {err}
                </div>
            )}
            {expanded && overDepth && !children && (
                <Caption2
                    block
                    style={{ paddingLeft: `${Math.min(depth + 1, 7) * 12}px` }}
                    className="italic px-2 py-1"
                >
                    depth limit ({maxDepth}). Increase Max depth in widget
                    settings to load deeper.
                </Caption2>
            )}
            {expanded &&
                children &&
                children.length === 0 &&
                !isLoading &&
                !err && (
                    <Caption2
                        block
                        style={{
                            paddingLeft: `${Math.min(depth + 1, 7) * 12}px`,
                        }}
                        className="italic px-2 py-1"
                    >
                        empty
                    </Caption2>
                )}
            {expanded && children && children.length > 0 && (
                <div>
                    {children.map((entry) => {
                        const childPath = joinPath(path, entry.name);
                        if (entry.isDir) {
                            return (
                                <DirectoryNode
                                    key={childPath}
                                    path={childPath}
                                    name={entry.name}
                                    depth={depth + 1}
                                    maxDepth={maxDepth}
                                    expanded={Boolean(
                                        childrenByPath[childPath] !== undefined
                                    )}
                                    childrenByPath={childrenByPath}
                                    loadingPaths={loadingPaths}
                                    errorByPath={errorByPath}
                                    selectedPath={selectedPath}
                                    onToggle={onToggle}
                                    onSelectFile={onSelectFile}
                                />
                            );
                        }
                        const isSelected = selectedPath === childPath;
                        return (
                            <button
                                key={childPath}
                                type="button"
                                onClick={() =>
                                    onSelectFile(childPath, entry.name)
                                }
                                style={{
                                    paddingLeft: `${
                                        Math.min(depth + 1, 7) * 12 + 14
                                    }px`,
                                }}
                                className={`w-full text-left px-2 py-1 text-xs flex items-center gap-2 rounded border ${
                                    isSelected
                                        ? selectedSurface
                                        : `border-transparent ${rowHover}`
                                }`}
                            >
                                <FontAwesomeIcon
                                    icon={fileIcon(entry.name)}
                                    className={`${
                                        isSelected ? "" : mutedIcon
                                    } shrink-0`}
                                />
                                <span
                                    className={`truncate flex-1 ${
                                        isSelected ? "" : bodyText
                                    }`}
                                >
                                    {entry.name}
                                </span>
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

function FilesystemDirectoryViewerContent({ title, rootPath, maxDepth }) {
    const { isConnected, isConnecting, error, callTool, status } =
        useConnection("@modelcontextprotocol/server-filesystem");
    const { publishEvent } = useWidgetEvents();
    const { currentTheme } = useContext(ThemeContext);
    const statusTokens = useStatusTokens();

    // `childrenByPath` is the tree's authoritative state. Setting a
    // key collapses naturally to "fetched + expanded"; deleting a key
    // collapses + drops the children. Avoids managing a separate
    // expanded-set + cache.
    const [childrenByPath, setChildrenByPath] = useState({});
    const [loadingPaths, setLoadingPaths] = useState(() => new Set());
    const [errorByPath, setErrorByPath] = useState({});
    const [selectedPath, setSelectedPath] = useState(null);

    const publishRef = useRef(publishEvent);
    publishRef.current = publishEvent;

    const fetchDir = useCallback(
        async (path) => {
            if (!isConnected) return;
            setLoadingPaths((prev) => {
                const next = new Set(prev);
                next.add(path);
                return next;
            });
            setErrorByPath((prev) => {
                if (!(path in prev)) return prev;
                const next = { ...prev };
                delete next[path];
                return next;
            });
            try {
                const res = await callTool("list_directory", { path });
                const text = extractMcpText(res);
                const mcpErr = isMcpError(res, text);
                if (mcpErr) {
                    setErrorByPath((prev) => ({ ...prev, [path]: mcpErr }));
                    return;
                }
                const entries = parseDirectoryEntries(text);
                setChildrenByPath((prev) => ({ ...prev, [path]: entries }));
            } catch (err) {
                setErrorByPath((prev) => ({
                    ...prev,
                    [path]: err?.message || "list_directory failed",
                }));
            } finally {
                setLoadingPaths((prev) => {
                    const next = new Set(prev);
                    next.delete(path);
                    return next;
                });
            }
        },
        [isConnected, callTool]
    );

    // Auto-load the root on first connect.
    useEffect(() => {
        if (isConnected && rootPath && childrenByPath[rootPath] === undefined) {
            fetchDir(rootPath);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isConnected, rootPath]);

    const handleToggle = useCallback(
        (path) => {
            // If the path is currently expanded (has children entry),
            // collapse by deleting the key. Otherwise fetch + expand.
            setChildrenByPath((prev) => {
                if (prev[path] !== undefined) {
                    const next = { ...prev };
                    delete next[path];
                    return next;
                }
                return prev;
            });
            if (childrenByPath[path] === undefined) {
                fetchDir(path);
            }
        },
        [childrenByPath, fetchDir]
    );

    const handleSelectFile = useCallback((path, name) => {
        setSelectedPath(path);
        publishRef.current("fileSelected", { path, name });
    }, []);

    return (
        <div className="flex flex-col gap-4 h-full text-sm overflow-y-auto">
            <SubHeading2 title={title} />

            {/* Connection status. */}
            <div className="flex items-center gap-2 text-xs">
                <span
                    className={`inline-block w-2 h-2 rounded-full ${
                        !isConnected && !isConnecting
                            ? currentTheme?.["bg-primary-medium"] || ""
                            : isConnecting
                            ? `${statusTokens.warning.solidBg} animate-pulse`
                            : error
                            ? statusTokens.error.solidBg
                            : loadingPaths.size > 0
                            ? `${statusTokens.info.solidBg} animate-pulse`
                            : statusTokens.success.solidBg
                    }`}
                />
                <Caption2 className="font-mono">{status}</Caption2>
                {rootPath && (
                    <Caption2 className="opacity-70 truncate">
                        ({rootPath})
                    </Caption2>
                )}
            </div>

            {error && (
                <AlertBanner variant="error" size="compact" message={error} />
            )}

            {/* No-path / not-connected / root-error / tree states.
                Each is mutually exclusive so the user always sees a
                concrete next step. */}
            {!isConnected && (
                <Caption2 block className="italic">
                    Connect the Filesystem provider in Settings to browse files.
                    The provider's allowed directories control which paths can
                    be opened.
                </Caption2>
            )}

            {isConnected && !rootPath && (
                <Caption2 block className="italic">
                    Set Root path in this widget's settings to an absolute
                    directory the Filesystem provider has access to (e.g.
                    `/Users/me/projects` on macOS).
                </Caption2>
            )}

            {isConnected && rootPath && errorByPath[rootPath] && (
                <AlertBanner variant="error" size="compact">
                    Could not list <span className="font-mono">{rootPath}</span>
                    : {errorByPath[rootPath]}
                </AlertBanner>
            )}

            {isConnected && rootPath && !errorByPath[rootPath] && (
                <div className="flex-1 min-h-0 overflow-y-auto">
                    <DirectoryNode
                        path={rootPath}
                        name={rootPath}
                        depth={0}
                        maxDepth={maxDepth}
                        expanded={childrenByPath[rootPath] !== undefined}
                        childrenByPath={childrenByPath}
                        loadingPaths={loadingPaths}
                        errorByPath={errorByPath}
                        selectedPath={selectedPath}
                        onToggle={handleToggle}
                        onSelectFile={handleSelectFile}
                    />
                </div>
            )}

            {/* Footer: refresh-root button. Useful when files change
                under the widget — the lazy-load cache doesn't auto-
                invalidate. */}
            {isConnected && rootPath && (
                <div className="flex items-center justify-between gap-2 text-xs">
                    <Caption2>
                        {Object.keys(childrenByPath).length === 0
                            ? "not yet loaded"
                            : `${
                                  Object.keys(childrenByPath).length
                              } folder(s) loaded`}
                    </Caption2>
                    <Button2
                        type="button"
                        size="sm"
                        onClick={() => {
                            // Drop the entire cache + re-fetch root.
                            // Folders the user had expanded will need
                            // to be re-opened — acceptable tradeoff
                            // for a fully fresh view.
                            setChildrenByPath({});
                            setErrorByPath({});
                            fetchDir(rootPath);
                        }}
                        disabled={loadingPaths.size > 0}
                    >
                        {loadingPaths.size > 0 ? "Loading…" : "Refresh"}
                    </Button2>
                </div>
            )}
        </div>
    );
}

export const FilesystemDirectoryViewer = ({
    title = "Files",
    rootPath = "",
    maxDepth = 3,
    ...props
}) => {
    return (
        <Widget {...props} width="w-full" height="h-full">
            <Panel>
                <FilesystemDirectoryViewerContent
                    title={title}
                    rootPath={(rootPath || "").trim()}
                    maxDepth={Math.max(1, Number(maxDepth) || 3)}
                />
            </Panel>
        </Widget>
    );
};

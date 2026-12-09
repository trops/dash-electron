const { contextBridge, ipcRenderer } = require("electron");
const { defaultMainApi, botApi } = require("@trops/dash-core/electron");

const extendedApi = {
    ...defaultMainApi,
    // Bot Factory renderer bridge (mirrors defaultMainApi.llm / .scheduler).
    bots: botApi,
    popout: {
        // opts (optional): { view: "bots", botId, tab } — open in the Bots
        // view on a bot (bot-teams TEAM-011 B3). Validated in main.
        open: (workspaceId, opts = {}) =>
            ipcRenderer.invoke("popout-open", { ...opts, workspaceId }),
        // An already-open popout asked to show a bot. Returns an unsubscribe.
        onShowBots: (callback) => {
            const listener = (_e, payload) => callback(payload);
            ipcRenderer.on("popout-show-bots", listener);
            return () =>
                ipcRenderer.removeListener("popout-show-bots", listener);
        },
        setTitle: (workspaceId, title) =>
            ipcRenderer.invoke("popout-set-title", { workspaceId, title }),
    },
    // A job in its own window (DASH-308): the job sheet's Pop out.
    jobPopout: {
        open: (jobId) => ipcRenderer.invoke("job-popout-open", { jobId }),
    },
    widgetPopout: {
        open: (workspaceId, widgetId) =>
            ipcRenderer.invoke("widget-popout-open", {
                workspaceId,
                widgetId,
            }),
        setTitle: (workspaceId, widgetId, title) =>
            ipcRenderer.invoke("widget-popout-set-title", {
                workspaceId,
                widgetId,
                title,
            }),
    },
    algolia: {
        ...defaultMainApi.algolia,
        listIndices: (msg) => ipcRenderer.invoke("algolia-list-indices", msg),
        browseObjectsToFile: (msg) =>
            ipcRenderer.invoke("algolia-browse-objects", msg),
        search: (msg) => ipcRenderer.invoke("algolia-search", msg),
        partialUpdateObjectsFromDirectory: (msg) =>
            ipcRenderer.invoke("algolia-partial-update-objects", msg),
        getSettings: (msg) => ipcRenderer.invoke("algolia-get-settings", msg),
        setSettings: (msg) => ipcRenderer.invoke("algolia-set-settings", msg),
        getAnalyticsForQuery: (msg) =>
            ipcRenderer.invoke("algolia-analytics-for-query", msg),
        searchRules: (msg) => ipcRenderer.invoke("algolia-search-rules", msg),
        saveRule: (msg) => ipcRenderer.invoke("algolia-save-rule", msg),
        deleteRule: (msg) => ipcRenderer.invoke("algolia-delete-rule", msg),
    },
    clientCache: {
        invalidate: (appId, providerName) =>
            ipcRenderer.invoke("client-cache-invalidate", {
                appId,
                providerName,
            }),
        invalidateAll: () => ipcRenderer.invoke("client-cache-invalidate-all"),
    },
    responseCache: {
        clear: () => ipcRenderer.invoke("response-cache-clear"),
        stats: () => ipcRenderer.invoke("response-cache-stats"),
    },
    workspaceSilent: {
        save: (appId, data) =>
            ipcRenderer.invoke("workspace-save-silent", { appId, data }),
        notifySaved: () => ipcRenderer.invoke("workspace:notify-saved"),
    },
    widgetBuilder: {
        compilePreview: (
            widgetName,
            componentCode,
            configCode,
            sourcePackage,
            files,
            selectedProvider
        ) =>
            ipcRenderer.invoke("widget:ai-compile-preview", {
                widgetName,
                componentCode,
                configCode,
                sourcePackage,
                // Multi-file payload (Phase 2). When present, the main
                // process writes every file before compiling so esbuild
                // can resolve sibling imports. Optional —
                // componentCode/configCode alone still work for legacy
                // single-file widgets.
                files,
                // A provider type+class to snap the config's
                // `providers: [...]` to, or null (the Widget Builder
                // passes null — it has no provider pick since Phase 3b).
                // Shape: { type, providerClass } or { sentinel: "none" } or null
                // (no instance name — instance binding is handled at
                // runtime by the preview-area dropdown).
                selectedProvider,
            }),
        aiBuild: (
            widgetName,
            componentCode,
            configCode,
            description,
            cellContext,
            appId,
            remixMeta,
            files,
            selectedProvider,
            updateOriginal,
            checkName
        ) =>
            ipcRenderer.invoke("widget:ai-build", {
                widgetName,
                componentCode,
                configCode,
                description,
                cellContext,
                appId,
                remixMeta,
                // Multi-file payload (Phase 2): each entry is
                // { path, content } relative to the package root. When
                // present and non-empty, the main process writes ALL
                // listed files instead of just the legacy
                // componentCode+configCode pair. componentCode/configCode
                // are still passed alongside for the post-install
                // category injection + ComponentManager registration
                // path which keys off the primary widget.
                files,
                // A provider type+class to snap the config's
                // `providers: [...]` to, or null (the Widget Builder
                // passes null since Phase 3b). Shape: { type,
                // providerClass } or { sentinel: "none" } or null.
                selectedProvider,
                // "Update original" on a widget from one of the user's own
                // packages: that package's name — it's rebuilt and
                // reinstalled in place, not copied to @ai-built.
                updateOriginal: updateOriginal || null,
                // The name its code was checked under ("draft:<Name>"): only
                // that exact checked code is installed.
                checkName: checkName || null,
            }),
        // The unsaved code, checked before it's saved: compiled inside a
        // copy of its package, code checks + checklist; the Checker reads
        // it as "draft:<Name>".
        checkDraft: (message) =>
            ipcRenderer.invoke("widget:check-draft", message),
        // A team draft's compiled code, for the preview before it's installed
        // (Create's cell builds): { success, bundleSource, componentName,
        // configCode }.
        previewDraft: (name) =>
            ipcRenderer.invoke("widget:preview-draft", { name }),
        readSources: (widgetName, componentName) =>
            ipcRenderer.invoke("widget:read-sources", {
                widgetName,
                componentName,
            }),
    },
    aiAssistant: {
        // Probes Claude CLI availability, esbuild native helper
        // availability, and @ai-built/ directory writability. Returns
        // a structured object with per-check ok/error/diagnostics so
        // the UI can show a banner with the actual problem instead of
        // letting the user hit an opaque ENOENT mid-compile.
        healthCheck: () => ipcRenderer.invoke("ai-assistant:health-check"),
        // Returns an absolute scratch directory the renderer can hand
        // to llm.sendMessage as `cwd` for one-shot LLM calls (like
        // the Compose-mode Suggest button). Spawning the CLI in a
        // scratch dir prevents the dash-electron project's CLAUDE.md
        // and skill folders from auto-loading and making the model
        // conversational — we want JSON-only structured output.
        // Idempotent: the dir is created on first call and reused.
        composerScratchDir: () =>
            ipcRenderer.invoke("ai-assistant:composer-scratch-dir"),
    },
    drafts: {
        // Auto-saved widget builds. See public/widgetDrafts.cjs.
        list: () => ipcRenderer.invoke("drafts:list"),
        get: (id) => ipcRenderer.invoke("drafts:get", { id }),
        // Optional `files` — when provided, the main process
        // materializes them under the draft's @ai-built/<name>-draft-<id>/
        // dir on disk and stores the absolute packageDir on the draft
        // so Resume / Install / Open-in-Editor can read code from
        // disk instead of from JSON strings.
        save: (draft, files) =>
            ipcRenderer.invoke("drafts:save", { draft, files }),
        delete: (id) => ipcRenderer.invoke("drafts:delete", { id }),
        openInEditor: (id) => ipcRenderer.invoke("drafts:openInEditor", { id }),
    },
    debug: {
        open: () => ipcRenderer.invoke("debug-window-open"),
        close: () => ipcRenderer.invoke("debug-window-close"),
        getApiCatalog: () => ipcRenderer.invoke("debug-api-catalog"),
        onLogEntry: (callback) => {
            const handler = (_event, entry) => callback(entry);
            ipcRenderer.on("debug:log-entry", handler);
            return () => ipcRenderer.removeListener("debug:log-entry", handler);
        },
    },
    // Just-in-time consent (Phase 1). The main process emits
    // `widget:permission-required` when a widget's call hits the gate
    // without a grant; the renderer subscribes via onRequired and
    // replies via respond.
    permissions: {
        onRequired: (callback) => {
            const handler = (_event, payload) => callback(payload);
            ipcRenderer.on("widget:permission-required", handler);
            return () =>
                ipcRenderer.removeListener(
                    "widget:permission-required",
                    handler
                );
        },
        // Main gave up waiting (the prompt timed out); drop that request.
        onExpired: (callback) => {
            const handler = (_event, payload) => callback(payload);
            ipcRenderer.on("widget:permission-expired", handler);
            return () =>
                ipcRenderer.removeListener(
                    "widget:permission-expired",
                    handler
                );
        },
        respond: (requestId, decision) =>
            ipcRenderer.send("widget:permission-response", {
                requestId,
                decision,
            }),
    },
    // Slice-2 widget-MCP user grants. The runtime gate reads these — a
    // widget with a manifest but no grant is denied (fail-closed).
    widgetMcp: {
        getGrant: (widgetId) =>
            ipcRenderer.invoke("widget-mcp:get-grant", widgetId),
        setGrant: (widgetId, perms) =>
            ipcRenderer.invoke("widget-mcp:set-grant", widgetId, perms),
        revoke: (widgetId) => ipcRenderer.invoke("widget-mcp:revoke", widgetId),
        revokeServer: (widgetId, serverName) =>
            ipcRenderer.invoke(
                "widget-mcp:revoke-server",
                widgetId,
                serverName
            ),
        listAll: () => ipcRenderer.invoke("widget-mcp:list-all"),
        // Subscribe to "freshly installed widget needs consent" events
        // emitted by widgetRegistry's install handlers.
        onConsentRequired: (callback) => {
            const handler = (_event, payload) => callback(payload);
            ipcRenderer.on("widget:mcp-consent-required", handler);
            return () =>
                ipcRenderer.removeListener(
                    "widget:mcp-consent-required",
                    handler
                );
        },
    },
    // Slice-3 widget mount-token registry. WidgetFactory calls
    // registerMount at React mount, gets a server-generated token,
    // and uses it to build a per-mount bound API (`makeBoundApi`)
    // exposed via WidgetContext. Gates resolve widget identity from
    // the token rather than trusting renderer-supplied widgetId.
    // instanceId ("<dashboardId>:<uuid>") names the placed widget so it
    // gets its own MCP grant (DASH-46); null for none.
    framework: {
        registerMount: (widgetId, instanceId = null) =>
            ipcRenderer.invoke(
                "framework:register-widget-mount",
                widgetId,
                instanceId
            ),
        unregisterMount: (token) =>
            ipcRenderer.invoke("framework:unregister-widget-mount", token),
    },
};

// Expose the context bridge for renderer -> main communication
contextBridge.exposeInMainWorld("mainApi", extendedApi);

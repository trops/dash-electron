/**
 * electron.js
 *
 * The main brain!
 *
 * This is where we will place all of the listeners. This is very important.
 */

// Suppress EPIPE errors on stdout/stderr (common when running under concurrently)
process.stdout?.on?.("error", (err) => {
    if (err.code === "EPIPE") return;
    throw err;
});
process.stderr?.on?.("error", (err) => {
    if (err.code === "EPIPE") return;
    throw err;
});

// Main-process crash safety net. Installed BEFORE any other top-level
// imports so it catches require()-time crashes too.
//
// Without this Electron's default behavior on an uncaught exception is to
// log to stderr and either keep running with corrupted state or quit
// silently — either way the user sees a black window with no actionable
// feedback. We:
//   1. Write a structured record to the same JSONL log used everywhere
//      else (lazy require so a bug in logger.js itself doesn't black-hole
//      the report).
//   2. Show a dialog.showErrorBox so the user knows something went wrong
//      and which version + log file to share with support. Suppressed
//      under DASH_E2E so test runs don't block on a modal.
//   3. Do NOT call app.quit() — Electron's default is to keep running,
//      and recoverable IPC failures are far more common than fatal ones.
//
// Pinned by Phase 2 of the MVP launch audit (P1 #8).
function reportMainProcessCrash(kind, err) {
    const safeMessage =
        (err && (err.stack || err.message || String(err))) || "(no detail)";
    // Try the structured logger first; fall back to console.error.
    try {
        const logger = require("./logger");
        if (logger && typeof logger.error === "function") {
            logger.error(`[main:${kind}]`, safeMessage);
        } else {
            console.error(`[main:${kind}]`, safeMessage);
        }
    } catch {
        console.error(`[main:${kind}]`, safeMessage);
    }
    // Dialog is best-effort: it requires the `app` ready state on some
    // platforms. Skipped under E2E so tests aren't blocked by a modal.
    if (process.env.DASH_E2E === "1") return;
    try {
        const { dialog: _dialog, app: _app } = require("electron");
        const version = (_app && _app.getVersion && _app.getVersion()) || "?";
        _dialog.showErrorBox(
            "Dash hit an unexpected error",
            `Version ${version}\n\n` +
                `${kind}: ${safeMessage}\n\n` +
                `Dash will keep running. If this repeats, please share the ` +
                `daily log file from your user data directory.`
        );
    } catch {
        // Dialog isn't available yet (early startup) — the log entry is
        // the durable record either way.
    }
}

process.on("uncaughtException", (err) => {
    reportMainProcessCrash("uncaughtException", err);
});
process.on("unhandledRejection", (reason) => {
    reportMainProcessCrash("unhandledRejection", reason);
});

// Load .env before any dash-core imports so controllers can read env vars
try {
    require("dotenv").config({
        path: require("path").join(__dirname, "..", ".env"),
    });
} catch (e) {
    // dotenv may not be available in packaged builds — that's fine
}

// E2E test hook: Playwright's `electronApp.evaluate(fn)` wraps `fn` in a
// fresh Function whose lexical scope loses the per-module `require`. We
// expose this script's `require` on globalThis so e2e helpers can resolve
// modules from inside the evaluate sandbox. Gated by DASH_E2E so it has
// zero effect in normal or packaged runs.
if (process.env.DASH_E2E === "1") {
    globalThis.__e2eRequire = require;
}

const path = require("path");
const { pathToFileURL } = require("url");
const {
    app,
    BrowserWindow,
    ipcMain,
    dialog,
    Menu,
    autoUpdater,
    session,
    clipboard,
} = require("electron");
// Before anything reads userData: open the chosen profile's own folder
// (off unless DASH_PROFILE_FOLDERS=1).
const profileFolders = require("./lib/profileFolders.cjs");
// One Dash at a time on the same data: another could write in the middle of a
// move or a switch. The one that's open comes to the front instead.
const oneAtATime = process.env.DASH_PROFILE_FOLDERS === "1";
if (oneAtATime && !app.requestSingleInstanceLock()) {
    app.exit(0);
    return;
}
// Today's profiles get a folder each, once, before any of Dash starts: then
// this start does only that, and restarts.
if (require("./lib/profileMoveStart.cjs").moveFirst({ app, dialog })) return;
const openedProfile = profileFolders.openAtStart(app, process.env, {
    appId: require("./appIdentifier").resolveAppIdentifier(
        process.env,
        readPackageName()
    ),
});
let profileCopies = null;
if (openedProfile) {
    // dash-core reads both as it loads: what's the computer's, and what its
    // pages can ask of the profiles.
    globalThis.__dashDataFolders = openedProfile.shared;
    profileCopies = require("./lib/profileCopies.cjs").createProfileCopies({
        folders: profileFolders,
        core: () => require("@trops/dash-core/electron"),
        appId: openedProfile.appId,
        getWindow: () => mainWindow,
    });
    globalThis.__dashProfileHost =
        require("./lib/profileHost.cjs").createProfileHost({
            folders: profileFolders,
            copies: profileCopies,
            shell: () => require("electron").shell,
            profileSwitch: () => profileSwitch,
        });
}
const { createProfileRestart } = require("./lib/profileRestart.cjs");
const { createProfileSwitch } = require("./lib/profileSwitch.cjs");
const { createCloseQuestions } = require("./lib/closeQuestions.cjs");
const widgetDrafts = require("./widgetDrafts.cjs");
const {
    applyWindowHardening,
    applySessionHardening,
} = require("./electronSecurity");

// Handle Squirrel install/uninstall/update events on Windows
if (require("electron-squirrel-startup")) app.quit();

// Fix esbuild binary path in packaged app (asar archive).
// In a universal macOS build, @electron/universal splits the app into
// app-arm64.asar + app-x64.asar with a bootstrap app.asar that calls
// app.setAppPath() to the arch-specific asar. The unpacked native binaries
// live at {asar}.unpacked/ (e.g., app-arm64.asar.unpacked/).
// esbuild's require.resolve() returns an asar-internal path that spawn()
// can't execute, so we point ESBUILD_BINARY_PATH to the unpacked binary.
//
// It stays process-wide (DASH-188): esbuild has no per-call binary option and
// reads ESBUILD_BINARY_PATH from process.env once, when its module first
// loads (lib/main.js keeps it in a module-scope variable), and dash-core's
// widget compiler loads esbuild lazily. Bots never inherit it: dash-core's
// runEnv() drops it (and ELECTRON_*) from the environment of every bot
// command, command check, repo check and setup command.
if (!process.env.ESBUILD_BINARY_PATH) {
    const appPath = app.getAppPath();
    if (appPath.endsWith(".asar")) {
        const fs = require("fs");
        const platform =
            process.platform === "win32"
                ? `win32-${process.arch}`
                : `${process.platform}-${process.arch}`;
        const unpackedDir = appPath + ".unpacked";
        const binPath = path.join(
            unpackedDir,
            "node_modules",
            "@esbuild",
            platform,
            "bin",
            process.platform === "win32" ? "esbuild.exe" : "esbuild"
        );
        process.env.ESBUILD_BINARY_PATH = binPath;
        // Diagnostic logging for packaged app debugging
        const exists = fs.existsSync(binPath);
        console.log(`[esbuild] appPath: ${appPath}`);
        console.log(`[esbuild] Binary path: ${binPath}`);
        console.log(`[esbuild] Binary exists: ${exists}`);
        if (!exists) {
            try {
                const esbuildDir = path.join(
                    unpackedDir,
                    "node_modules",
                    "@esbuild"
                );
                if (fs.existsSync(esbuildDir)) {
                    const contents = fs.readdirSync(esbuildDir);
                    console.log(`[esbuild] @esbuild contents:`, contents);
                } else {
                    console.log(
                        `[esbuild] @esbuild dir not found at: ${esbuildDir}`
                    );
                }
            } catch (e) {
                console.log(`[esbuild] Diagnostic error:`, e.message);
            }
        }
    }
}

// Use process.defaultApp or NODE_ENV check which are available before app is ready
const isDev = process.defaultApp || process.env.NODE_ENV === "development";
// The dev server the window loads in development. The e2e action flows
// (e2e/flows) run their own on another port, so they can run beside a
// dev Dash that already holds 3000.
const DEV_URL = (process.env.DASH_DEV_URL || "http://localhost:3000").replace(
    /\/+$/,
    ""
);
const pe = require("pluggable-electron/main");
const logger = require("./logger");
const algoliaOps = require("./algoliaOps.cjs");
const {
    validate: validateIpc,
    SCHEMAS: IPC_SCHEMAS,
} = require("./lib/ipcValidators.cjs");
const {
    parseBotsOptions,
    popoutHashRoute,
    jobHashRoute,
} = require("./lib/popoutRoute.cjs");
const { isNoUpdateYet } = require("./lib/updateCheckError.cjs");
// The Widget Builder's compile + install (also used by the Dash team).
const { compilePreview, aiBuild } = require("./lib/aiBuild.cjs");
const { createTeamWidgetTools } = require("./lib/teamWidgetTools.cjs");
const { installGate } = require("./lib/installGate.cjs");

const { updateElectronApp } = require("update-electron-app");

// Auto-update: checks update.electronjs.org every 10 minutes
// Only runs in production (packaged app), no-ops in development
let updaterReady = false;
if (!isDev) {
    updateElectronApp({
        repo: "trops/dash-electron",
        updateInterval: "10 minutes",
        notifyUser: false,
        logger: {
            log: (...args) => logger.info("[auto-update]", ...args),
            warn: (...args) => logger.warn("[auto-update]", ...args),
            error: (...args) => logger.error("[auto-update]", ...args),
            info: (...args) => logger.info("[auto-update]", ...args),
        },
    });
    updaterReady = true;
    logger.info(
        `[auto-update] Initialized — repo: trops/dash-electron, feed: https://update.electronjs.org/trops/dash-electron/${
            process.platform
        }-${process.arch}/${app.getVersion()}`
    );
}

// --- Update state tracking ---
let updateState = "idle"; // idle | checking | downloaded
let manualCheckInProgress = false;

// Restarts Dash into another profile's folder; profileSwitch (below) waits
// for the bots first. dash-core's pages reach it through __dashProfileHost.
const profileRestart = createProfileRestart({
    app,
    folders: profileFolders,
    updateReady: () => updateState === "downloaded",
    installUpdate: () => autoUpdater.quitAndInstall(),
    onError: (err) => logger.error("[profiles] switch failed", err.message),
});
if (process.env.DASH_E2E === "1") {
    globalThis.__profileRestart = profileRestart;
}

// The main window's page; ?startPaused=1 opens every dashboard with its
// widgets paused (dash-core widgetGuard.js).
function mainPageUrl(startPaused = false) {
    const url = isDev
        ? `${DEV_URL}/`
        : pathToFileURL(path.join(__dirname, "../build/index.html")).href;
    return startPaused ? `${url}?startPaused=1` : url;
}

// Help › Start Without Widgets: a way out when a widget froze the page.
// The page may not answer, so it's asked here (not in the page), then
// dropped and loaded fresh once it's gone.
let restartingWithoutWidgets = false;
function startWithoutWidgets() {
    if (restartingWithoutWidgets) return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const choice = dialog.showMessageBoxSync(mainWindow, {
        type: "warning",
        buttons: ["Reload without widgets", "Cancel"],
        defaultId: 0,
        cancelId: 1,
        title: "Start without widgets",
        message: "Reload Dash with every widget paused?",
        detail: "Use this if a widget froze Dash. Unsaved dashboard edits will be lost.",
    });
    if (choice !== 0 || !mainWindow || mainWindow.isDestroyed()) return;
    const contents = mainWindow.webContents;
    const load = () => {
        restartingWithoutWidgets = false;
        contents.loadURL(mainPageUrl(true));
    };
    if (contents.isCrashed()) {
        load();
        return;
    }
    restartingWithoutWidgets = true;
    contents.once("render-process-gone", load);
    // Never leave the listener waiting for an unrelated crash later.
    setTimeout(() => {
        if (!restartingWithoutWidgets) return;
        contents.removeListener("render-process-gone", load);
        restartingWithoutWidgets = false;
    }, 10000);
    contents.forcefullyCrashRenderer();
}

// --- macOS Application Menu ---
function buildMenu() {
    const appName = app.name || "Dash";

    // Dynamic update menu item based on state
    let updateMenuItem;
    if (updateState === "downloaded") {
        updateMenuItem = {
            label: "Restart to Update",
            click: () => autoUpdater.quitAndInstall(),
        };
    } else if (updateState === "checking") {
        updateMenuItem = {
            label: "Checking for Updates...",
            enabled: false,
        };
    } else {
        updateMenuItem = {
            label: updaterReady
                ? "Check for Updates..."
                : "Check for Updates (unavailable)",
            enabled: updaterReady,
            ...(updaterReady && {
                click: () => {
                    manualCheckInProgress = true;
                    updateState = "checking";
                    buildMenu();
                    // Safety timeout: reset stale checking state after 30s
                    if (manualCheckTimeout) clearTimeout(manualCheckTimeout);
                    manualCheckTimeout = setTimeout(() => {
                        if (manualCheckInProgress) {
                            logger.warn(
                                "[AutoUpdater] Manual check timed out after 30s"
                            );
                            resetManualCheck();
                            updateState = "idle";
                            buildMenu();
                        }
                    }, 30000);
                    autoUpdater.checkForUpdates();
                },
            }),
        };
    }

    const template = [
        {
            label: appName,
            submenu: [
                { role: "about" },
                { type: "separator" },
                updateMenuItem,
                { type: "separator" },
                { role: "hide" },
                { role: "hideOthers" },
                { role: "unhide" },
                { type: "separator" },
                { role: "quit" },
            ],
        },
        {
            label: "Edit",
            submenu: [
                { role: "undo" },
                { role: "redo" },
                { type: "separator" },
                { role: "cut" },
                { role: "copy" },
                { role: "paste" },
                { role: "selectAll" },
            ],
        },
        {
            label: "View",
            submenu: [
                { role: "reload" },
                { role: "forceReload" },
                { role: "toggleDevTools" },
                { type: "separator" },
                { role: "resetZoom" },
                { role: "zoomIn" },
                { role: "zoomOut" },
                { type: "separator" },
                { role: "togglefullscreen" },
                { type: "separator" },
                {
                    label: "Do Not Disturb",
                    type: "checkbox",
                    checked: notificationController
                        ? notificationController.getPreferences().doNotDisturb
                        : false,
                    click: (menuItem) => {
                        if (notificationController) {
                            notificationController.setGlobal({
                                doNotDisturb: menuItem.checked,
                            });
                            if (mainWindow && !mainWindow.isDestroyed()) {
                                mainWindow.webContents.send(
                                    "notification:dnd-changed",
                                    menuItem.checked
                                );
                            }
                        }
                    },
                },
            ],
        },
        {
            label: "Window",
            submenu: [
                { role: "minimize" },
                { role: "zoom" },
                { type: "separator" },
                { role: "front" },
            ],
        },
        {
            role: "help",
            submenu: [
                {
                    label: "Start Without Widgets",
                    click: () => startWithoutWidgets(),
                },
            ],
        },
    ];

    const menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(menu);
}

// --- autoUpdater event listeners (work alongside update-electron-app) ---
let manualCheckTimeout = null;

function resetManualCheck() {
    manualCheckInProgress = false;
    if (manualCheckTimeout) {
        clearTimeout(manualCheckTimeout);
        manualCheckTimeout = null;
    }
}

if (!isDev) {
    autoUpdater.on("checking-for-update", () => {
        logger.info("[AutoUpdater] Checking for updates...");
        updateState = "checking";
        buildMenu();
    });

    autoUpdater.on("update-available", (_event) => {
        logger.info("[AutoUpdater] Update available");
        updateState = "checking"; // stays checking until downloaded
        buildMenu();
        if (manualCheckInProgress) {
            dialog.showMessageBox({
                title: "Update Available",
                message: "A new version is being downloaded.",
                detail: "The update will be applied when the download finishes.",
                buttons: ["OK"],
            });
        }
    });

    autoUpdater.on("update-not-available", () => {
        logger.info(
            `[AutoUpdater] No update available — current version: ${app.getVersion()}`
        );
        updateState = "idle";
        buildMenu();
        const wasManual = manualCheckInProgress;
        resetManualCheck();
        if (wasManual) {
            dialog.showMessageBox({
                title: "No Updates",
                message: "You're up to date!",
                detail: `${
                    app.name
                } ${app.getVersion()} is the latest version.`,
                buttons: ["OK"],
            });
        }
    });

    autoUpdater.on("update-downloaded", (_event, releaseNotes, releaseName) => {
        logger.info(
            `[AutoUpdater] Update downloaded — release: ${
                releaseName || "unknown"
            }`
        );
        updateState = "downloaded";
        buildMenu();
        resetManualCheck();
        dialog
            .showMessageBox({
                title: "Update Ready",
                message: "A new version has been downloaded.",
                detail: `${
                    releaseName || "A new version"
                } is ready to install. Restart ${
                    app.name
                } to apply the update.`,
                buttons: ["Restart Now", "Later"],
                defaultId: 0,
                cancelId: 1,
            })
            .then(({ response }) => {
                if (response === 0) {
                    autoUpdater.quitAndInstall();
                }
            });
    });

    autoUpdater.on("error", (err) => {
        // The update service has nothing for us yet (its 404, which
        // Squirrel reports as an error): not a failure.
        if (isNoUpdateYet(err)) {
            logger.info(
                `[AutoUpdater] No update available yet: ${err?.message || ""}`
            );
            updateState = "idle";
            buildMenu();
            const wasManual = manualCheckInProgress;
            resetManualCheck();
            if (wasManual) {
                dialog.showMessageBox({
                    title: "No Updates",
                    message: "No update available yet.",
                    detail: `${
                        app.name
                    } ${app.getVersion()} couldn't find a newer version right now. If a new release was just announced, try again in a few minutes.`,
                    buttons: ["OK"],
                });
            }
            return;
        }
        logger.error(
            `[AutoUpdater] Error: ${err?.message || "unknown error"}`,
            err?.stack
        );
        updateState = "idle";
        buildMenu();
        const wasManual = manualCheckInProgress;
        resetManualCheck();
        if (wasManual) {
            dialog.showMessageBox({
                title: "Update Error",
                message: "Could not check for updates.",
                detail: err?.message || "An unknown error occurred.",
                buttons: ["OK"],
            });
        }
    });
}

// Core controllers and events from dash-core
const dashCore = require("@trops/dash-core/electron");

const {
    // Controller functions (core)
    showDialog,
    fileChosenError,
    isEncryptionAvailable,
    listWorkspacesForApplication,
    saveWorkspaceForApplication,
    deleteWorkspaceForApplication,
    listThemesForApplication,
    saveThemeForApplication,
    deleteThemeForApplication,
    convertJsonToCsvFile,
    saveToFile,
    readFromFile,
    saveSettingsForApplication,
    getSettingsForApplication,
    getDataDirectory,
    setDataDirectory,
    migrateDataDirectory,
    parseXMLStream,
    parseCSVStream,
    readLinesFromFile,
    transformFile,
    readJSONFromFile,
    readDataFromURL,
    saveProvider,
    listProviders,
    getProvider,
    deleteProvider,
    // Dashboard config
    exportDashboardConfig,
    selectDashboardFile,
    importDashboardConfig,
    installDashboardFromRegistry,
    checkCompatibility,
    prepareDashboardForPublish,
    collectDashboardDependencies,
    getDashboardPublishPlan,
    getDashboardPreview,
    checkDashboardUpdatesForApp,
    getProviderSetupManifest,
    getDashboardPublishPreview,
    getDashboardPackageConfig,
    // Dashboard ratings
    saveDashboardRating,
    getDashboardRating,
    listDashboardRatings,
    deleteDashboardRating,
    // Registry auth
    initiateDeviceFlow,
    pollForToken,
    getRegistryAuthStatus,
    getRegistryProfile,
    updateRegistryProfile,
    getRegistryPackages,
    updateRegistryPackage,
    deleteRegistryPackage,
    clearRegistryToken,
    publishToRegistry,
    // Publisher signing key
    getOrCreateLocalKey,
    describeLocalKey,
    revokeLocalKey,
    // Onboarding (Phase 3A)
    getOnboardingStatus,
    markOnboardingCompleted,
    // Export Everything (Phase 4A)
    exportEverythingForApplication,
    // Profiles
    profileController,
    activeProfile,
    profileAutoSave,
    // Session
    removeRecentDashboard,
    clearRecentDashboards,
    getSessionState,
    saveSessionState,
    clearSessionState,
    // Template controllers (now in dash-core)
    listIndices,
    partialUpdateObjectsFromDirectory,
    createBatchesFromFile,
    browseObjectsToFile,
    searchIndex,
    describeImage,
    saveMenuItemForApplication,
    listMenuItemsForApplication,
    deleteMenuItemForApplication,
    // Theme registry
    prepareThemeForPublish,
    installThemeFromRegistry,
    getThemePublishPreview,
    // Widget registry publish
    prepareWidgetForPublish,
    inspectWidgetPackage,
    scanWidgetDefaults,
    // Namespaced controllers
    mcpController,
    llmController,
    cliController,
    registryController,
    themeRegistryController,
    notificationController,
    issueController,
    goalController,
    flowController,
    flowHandlers,
    schedulerController,
    webSocketController,
    // Theme from URL
    themeFromUrlController,
    paletteToThemeMapper,
    extractionCacheController,
    themeFromUrlErrors,
    // MCP Dash Server (hosted server for external LLM clients)
    mcpDashServerController,
    // Bot Factory
    botController,
    providerController,
    // Utils
    clientCache,
    responseCache,
    // Events
    events: coreEvents,
    // Widget system
    widgetRegistry,
    // Setup helpers
    setupCacheHandlers,
} = dashCore;

// Event constants (all from dash-core)
const {
    SECURE_STORE_ENCRYPTION_CHECK,
    WORKSPACE_LIST,
    WORKSPACE_SAVE,
    WORKSPACE_DELETE,
    LAYOUT_LIST,
    THEME_SAVE,
    THEME_DELETE,
    DATA_JSON_TO_CSV_FILE,
    DATA_JSON_TO_CSV_STRING,
    DATA_SAVE_TO_FILE,
    DATA_READ_FROM_FILE,
    SETTINGS_GET,
    SETTINGS_SAVE,
    SETTINGS_GET_DATA_DIR,
    SETTINGS_SET_DATA_DIR,
    SETTINGS_MIGRATE_DATA_DIR,
    CHOOSE_FILE,
    CHOOSE_FILE_ERROR,
    CHOOSE_FILE_COMPLETE,
    PARSE_XML_STREAM,
    PARSE_CSV_STREAM,
    READ_LINES,
    TRANSFORM_FILE,
    READ_JSON,
    READ_DATA_URL,
    PROVIDER_SAVE,
    PROVIDER_LIST,
    PROVIDER_LIST_SUMMARIES,
    PROVIDER_GET,
    PROVIDER_DELETE,
    PROVIDER_APPROVE_RUN,
    PROVIDER_MARK_SET_UP,
    MCP_START_SERVER,
    MCP_STOP_SERVER,
    MCP_LIST_TOOLS,
    MCP_CALL_TOOL,
    MCP_LIST_RESOURCES,
    MCP_READ_RESOURCE,
    MCP_SERVER_STATUS,
    MCP_GET_CATALOG,
    MCP_GET_KNOWN_EXTERNAL,
    MCP_SEARCH_APPS,
    MCP_RUN_AUTH,
    MCP_AUTHORIZE,
    REGISTRY_FETCH_INDEX,
    REGISTRY_SEARCH,
    REGISTRY_GET_PACKAGE,
    REGISTRY_CHECK_UPDATES,
    REGISTRY_SEARCH_DASHBOARDS,
    REGISTRY_SEARCH_THEMES,
    REGISTRY_PUBLISH_WIDGET,
    REGISTRY_INSPECT_WIDGET_PACKAGE,
    REGISTRY_SCAN_WIDGET_DEFAULTS,
    REGISTRY_PREVIEW_FETCH,
    REGISTRY_FETCH_PACKAGE_MANIFEST,
    THEME_PUBLISH,
    THEME_INSTALL_FROM_REGISTRY,
    THEME_PUBLISH_PREVIEW,
    ALGOLIA_LIST_INDICES,
    ALGOLIA_PARTIAL_UPDATE_OBJECTS,
    ALGOLIA_CREATE_BATCH,
    ALGOLIA_BROWSE_OBJECTS,
    ALGOLIA_SEARCH,
    ALGOLIA_ANALYTICS_FOR_QUERY,
    OPENAI_DESCRIBE_IMAGE,
    LLM_SEND_MESSAGE,
    LLM_ABORT_REQUEST,
    LLM_LIST_CONNECTED_TOOLS,
    LLM_CHECK_CLI_AVAILABLE,
    LLM_CLEAR_CLI_SESSION,
    LLM_CLI_SESSION_STATUS,
    LLM_CLI_END_SESSION,
    LLM_LIST_MODELS,
    LLM_MODEL_LIST_STATUS,
    LLM_MODEL_LIST_CHECK,
    LLM_MODEL_LIST_SEEN,
    LLM_MODEL_USAGE,
    LLM_MODEL_MOVE,
    MENU_ITEMS_LIST,
    MENU_ITEMS_SAVE,
    MENU_ITEMS_DELETE,
    DASHBOARD_CONFIG_EXPORT,
    DASHBOARD_CONFIG_IMPORT,
    DASHBOARD_CONFIG_SELECT_FILE,
    DASHBOARD_CONFIG_INSTALL,
    DASHBOARD_CONFIG_COMPATIBILITY,
    DASHBOARD_CONFIG_PUBLISH,
    DASHBOARD_CONFIG_COLLECT_DEPENDENCIES,
    DASHBOARD_CONFIG_PUBLISH_PLAN,
    DASHBOARD_CONFIG_PREVIEW,
    DASHBOARD_CONFIG_CHECK_UPDATES,
    DASHBOARD_CONFIG_PROVIDER_SETUP,
    DASHBOARD_CONFIG_PUBLISH_PREVIEW,
    DASHBOARD_CONFIG_PACKAGE_CONFIG,
    DASHBOARD_RATING_SAVE,
    DASHBOARD_RATING_GET,
    DASHBOARD_RATING_LIST,
    DASHBOARD_RATING_DELETE,
    REGISTRY_AUTH_INITIATE_LOGIN,
    REGISTRY_AUTH_POLL_TOKEN,
    REGISTRY_AUTH_GET_STATUS,
    REGISTRY_AUTH_GET_PROFILE,
    REGISTRY_AUTH_LOGOUT,
    REGISTRY_AUTH_PUBLISH,
    REGISTRY_AUTH_UPDATE_PROFILE,
    REGISTRY_AUTH_GET_PACKAGES,
    REGISTRY_AUTH_UPDATE_PACKAGE,
    REGISTRY_AUTH_DELETE_PACKAGE,
    PUBLISHER_KEY_GET_OR_CREATE,
    PUBLISHER_KEY_DESCRIBE,
    PUBLISHER_KEY_REVOKE,
    ONBOARDING_GET_STATUS,
    ONBOARDING_MARK_COMPLETED,
    EXPORT_EVERYTHING,
    PROFILE_LIST,
    PROFILE_GET_ACTIVE,
    PROFILE_CREATE,
    PROFILE_RENAME,
    PROFILE_DELETE,
    PROFILE_SWITCH,
    PROFILE_DUPLICATE,
    PROFILE_LIST_CONTENTS,
    PROFILE_SET_MEMBERSHIP,
    PROFILE_PREVIEW_SAVE,
    PROFILE_SAVE_FILE,
    PROFILE_PUBLISH_WIDGET,
    PROFILE_PREVIEW_LOAD,
    PROFILE_APPLY_LOAD,
    PROFILE_SAVE_ACCOUNT,
    PROFILE_LIST_ACCOUNT,
    PROFILE_PREVIEW_LOAD_ACCOUNT,
    PROFILE_DELETE_ACCOUNT,
    PROFILE_SYNC_STATUS,
    PROFILE_PLAN_BUILT_PUBLISH,
    PROFILE_PUBLISH_BUILT,
    PROFILE_SET_AUTO_SAVE,
    PROFILE_SET_KEYS_PHRASE,
    PROFILE_UNLOCK_KEYS,
    SESSION_REMOVE_RECENT,
    SESSION_CLEAR_RECENTS,
    SESSION_GET_STATE,
    SESSION_SAVE_STATE,
    SESSION_CLEAR_STATE,
    ISSUES_RECORD,
    ISSUES_RESOLVE_WORKED,
    ISSUES_LIST,
    ISSUES_COUNTS,
    ISSUES_RESOLVE,
    ISSUES_RESOLVE_ASSET,
    ISSUES_CLEAR_RESOLVED,
    ISSUES_MUTE,
    ISSUES_UNMUTE,
    GOALS_LIST,
    GOALS_GET,
    GOALS_FOR_CONVERSATION,
    GOALS_TASK_ACTION,
    GOALS_CLOSE,
    GOALS_DELETE,
    NOTIFICATION_SEND,
    NOTIFICATION_GET_PREFERENCES,
    NOTIFICATION_SET_PREFERENCES,
    NOTIFICATION_SET_GLOBAL,
    SCHEDULER_REGISTER_TASK,
    SCHEDULER_REMOVE_TASK,
    SCHEDULER_REMOVE_TASKS,
    SCHEDULER_GET_TASKS,
    SCHEDULER_UPDATE_TASK,
    SCHEDULER_ENABLE_TASK,
    SCHEDULER_DISABLE_TASK,
    SCHEDULER_GET_PENDING,
    WS_CONNECT,
    WS_DISCONNECT,
    WS_SEND,
    WS_STATUS,
    WS_GET_ALL,
    THEME_EXTRACT_FROM_URL,
    THEME_MAP_PALETTE_TO_THEME,
    MCP_DASH_SERVER_START,
    MCP_DASH_SERVER_STOP,
    MCP_DASH_SERVER_STATUS,
    MCP_DASH_SERVER_GET_TOKEN,
    MCP_DASH_SERVER_LIST_TOOLS,
    MCP_DASH_SERVER_SET_TOOL_ON,
    MCP_OTHER_COMPUTERS_GET,
    MCP_OTHER_COMPUTERS_SET_ON,
    MCP_OTHER_COMPUTERS_ADD,
    MCP_OTHER_COMPUTERS_REMOVE,
    MCP_OTHER_COMPUTERS_NEW_KEY,
    MCP_OTHER_COMPUTERS_GET_KEY,
    BOTS_LIST,
    BOTS_GET,
    BOTS_SAVE,
    BOTS_DELETE,
    BOTS_RUN,
    BOTS_STOP,
    BOTS_TEST,
    BOTS_APPROVE,
    BOTS_LIST_APPROVALS,
    BOTS_GET_BUDGETS,
    BOTS_SET_BUDGET,
    BOTS_GET_SPEND,
    BOTS_RESUME_BUDGET,
    BOTS_BUDGET_STATUS,
    BOTS_SPENDING_SUMMARY,
    BOTS_AUDIT_LOG,
    BOTS_TAKE_OPEN_REQUEST,
    BOTS_LIST_RUNNING,
    BOTS_PAUSE_ALL,
    BOTS_RESUME_ALL,
    BOTS_PAUSE_BOT,
    BOTS_RESUME_BOT,
    BOTS_GET_PAUSE_STATE,
    BOTS_LIST_TOOL_SOURCES,
    BOTS_LIST_CLAUDE_CONNECTORS,
    BOTS_USE_CLAUDE_CLI,
    BOTS_CONNECTOR_GIVEN_UP,
    BOTS_GET_GRANTS,
    BOTS_REVOKE_GRANT,
    BOTS_LIST_ALWAYS_ALLOWED,
    BOTS_FORGET_ALWAYS_ALLOWED,
    BOTS_CHANGE_ALWAYS_ALLOWED,
    BOTS_ENSURE_LEAD,
    BOTS_SET_LEAD_ENABLED,
    BOTS_GET_TEAM_SETTINGS,
    BOTS_GET_TEAM_VALUES,
    BOTS_SET_TEAM_VALUES,
    BOTS_DISMISS_LEAD_INTRO,
    BOTS_BUILTIN_INSTRUCTIONS,
    BOTS_DISMISS_LAYERS_NOTICE,
    BOTS_GET_SETTINGS,
    BOTS_SET_SETTINGS,
    BOTS_ASK_LEAD,
    BOTS_LIST_LEADS,
    BOTS_LIST_DASH_TEAM,
    BOTS_LIST_MCP_TASKS,
    BOTS_LIST_JOBS,
    BOTS_GET_JOB,
    BOTS_STOP_JOB,
    BOTS_DELETE_JOB,
    BOTS_RERUN_STEP,
    BOTS_LIST_MCP_ROUTES,
    BOTS_LIST_MCP_TASK_TEAMS,
    BOTS_SET_TAKES_MCP_TASKS,
    BOTS_SET_ASKS_TASK_PASSPHRASE,
    BOTS_SET_ONE_JOB_AT_A_TIME,
    BOTS_SET_USES_HANDOFFS,
    BOTS_CHECK_SETUP,
    BOTS_CHECK_PACKAGES_LIST,
    BOTS_CHECK_PACKAGES_SEARCH,
    BOTS_CHECK_PACKAGE_INSTALL,
    BOTS_CHECK_PACKAGE_REMOVE,
    BOTS_SUGGEST_CHECKS,
    BOTS_DRAFT_CHECK,
    BOTS_TRY_CHECK,
    BOTS_SAVE_CHECK,
    BOTS_TEAM_CHECKS,
    BOTS_RESOLVE_TEAM_CHECK,
    BOTS_REPOS_WITHOUT_CHECKS,
    BOTS_SET_UP_REPO_CHECKS,
    BOTS_TEST_TEAM,
    BOTS_SET_TEST_ITEM,
    BOTS_MCP_BOT_SETTINGS,
    BOTS_SET_ASKS_BOT_PASSPHRASE,
    BOTS_SET_TAKES_MCP_BOTS,
    BOTS_GET_APPROVAL_WAIT_HOURS,
    BOTS_SET_APPROVAL_WAIT_HOURS,
    BOTS_TASK_PASSPHRASE_STATE,
    BOTS_TASK_PASSPHRASE_REVEAL,
    BOTS_TASK_PASSPHRASE_SET,
    BOTS_TASK_PASSPHRASE_REMOVE,
    BOTS_UNLOCK_MCP_TASKS,
    BOTS_START_PLAN_BUILD,
    BOTS_STOP_PLAN_BUILD,
    BOTS_GET_PLAN_BUILD,
    BOTS_FIX_PLAN_BUILD,
    BOTS_RETRY_PLAN_BUILD,
    BOTS_RESUME_PLAN_BUILD,
    BOTS_APPROVE_PLAN_STEP,
    BOTS_REVISE_PLAN_STEP,
    BOTS_REMOVE_PLAN_BUILD,
    CREATE_RECENT_LIST,
    CREATE_RECENT_GET,
    CREATE_RECENT_SAVE,
    CREATE_RECENT_REMOVE,
    BOTS_GET_RUNS,
    BOTS_GET_LATEST_RESULT,
    BOTS_LIST_RECENT_RUNS,
    BOTS_LAST_RUNS,
    BOTS_EXPORT_TEAM,
    BOTS_PREVIEW_TEAM_IMPORT,
    BOTS_INSTALL_TEAM,
    BOTS_PREVIEW_PUBLISH,
    BOTS_PUBLISH,
    BOTS_SEARCH_REGISTRY,
    BOTS_PREVIEW_REGISTRY_INSTALL,
    BOTS_INSTALL_FROM_REGISTRY,
    BOTS_ADD_WIDGET,
    BOTS_BIND_WIDGET,
} = coreEvents;

// Bot Factory background mode (Slice 6b): system tray, powerSaveBlocker, and
// login-item management so scheduled bots keep running with the window closed.
const { createBotTray, updateBotTray, destroyBotTray } = require("./botTray");
const { backgroundPlan } = require("./botBackground");
const { createBotNotifier } = require("./botNotify");
const { resolveAppIdentifier } = require("./appIdentifier");
// package.json sits one level above public/electron.js (the "main" entry) in
// dev and inside the packaged app.asar. Missing → resolveAppIdentifier's
// default applies.
function readPackageName() {
    try {
        return require("../package.json").name;
    } catch (_e) {
        return null;
    }
}

// Widget System
const { setupWidgetRegistryHandlers } = widgetRegistry;

// Slice-2 widget-MCP user-grant store. Use the /electron subpath —
// the bare "@trops/dash-core" resolves to the renderer bundle which
// assumes window/document.
const { setupWidgetMcpGrantsHandlers } =
    require("@trops/dash-core/electron").widgetMcpGrantsController;

// Slice-3 widget mount-token registry — the trusted source of widget
// identity at the IPC boundary. WidgetFactory calls
// `framework:register-widget-mount` at mount and bakes the returned
// token into its bound API; gates resolve widgetId from the token.
const { setupWidgetMountTokenHandlers } =
    require("@trops/dash-core/electron").widgetMountTokenController;

// JIT consent (Phase 1) — main process listens for renderer's
// permission-response IPC and routes to dash-core's jitConsent module.
const { setupJitConsentHandlers } =
    require("@trops/dash-core/electron").jitConsent;

/**
 * Create the main window of the application
 */

let windows = new Set();

// The Dash team's widget hooks — build, check, guide — shared by the team's
// bots and the Widget Builder's checks of unsaved code (CRE-011; Widget
// Builder edit fixes). Made on first use.
/** The Dash team's Checker bot, or null (not set up). */
async function dashTeamChecker() {
    try {
        const team = (await botController.listDashTeam()) || [];
        return team.find((b) => b && b.role === "checker") || null;
    } catch (_e) {
        return null;
    }
}

let teamWidgetToolsInstance = null;
function teamWidgetTools() {
    if (!teamWidgetToolsInstance) {
        teamWidgetToolsInstance = createTeamWidgetTools({
            getRegistry: () =>
                require("@trops/dash-core/electron").widgetRegistry.getWidgetRegistry(),
            readWidgetSources: (args) =>
                require("@trops/dash-core/electron").widgetRegistry.readWidgetSources(
                    args
                ),
            getWindows: () => windows,
        });
    }
    return teamWidgetToolsInstance;
}
let mainWindow = null;

// Phase 2B unsaved-changes guard: set to true once the user has
// explicitly chosen to discard their in-flight dashboard edits in the
// "Unsaved changes" dialog. The close/quit handlers re-fire after
// `mainWindow.destroy()` / `app.quit()`; this flag breaks the recursion.
let forceQuitConfirmed = false;
let popoutWindows = new Map(); // workspaceId string → BrowserWindow
let widgetPopoutWindows = new Map(); // "workspaceId:widgetId" → BrowserWindow
let jobPopoutWindows = new Map(); // jobId → BrowserWindow (DASH-308)
let debugWindow = null; // Debug Console BrowserWindow

/**
 * Get the BrowserWindow that sent an IPC event.
 * Falls back to mainWindow if the sender can't be resolved.
 */
function getSenderWindow(e) {
    return BrowserWindow.fromWebContents(e.sender) || mainWindow;
}

// Track whether IPC handlers have been registered (they must only be registered once)
let ipcHandlersRegistered = false;

function createWindow() {
    // Create the browser window.
    mainWindow = new BrowserWindow({
        icon: path.join(__dirname, "..", "assets", "icons", "icon-256.png"),
        width: 1920,
        height: 1080,
        minWidth: 1024,
        minHeight: 768,
        fullscreen: false,
        // Dash's own background (dash-react --bg) from the first frame, and
        // hidden until the page has painted — otherwise the window opens on
        // Electron's default gray before the app draws.
        backgroundColor: "#0d1017",
        show: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            // Disable Blink's auxclick feature so middle-click on a
            // link can't open a new window via paths that bypass our
            // setWindowOpenHandler. Defense-in-depth.
            disableBlinkFeatures: "Auxclick",
        },
    });
    applyWindowHardening(mainWindow);
    const shownWindow = mainWindow;
    const revealWindow = () => {
        if (!shownWindow.isDestroyed() && !shownWindow.isVisible()) {
            shownWindow.show();
        }
    };
    shownWindow.once("ready-to-show", revealWindow);
    // Never leave Dash invisible if the first paint doesn't come (a page
    // that failed to load still shows its error).
    setTimeout(revealWindow, 5000);

    mainWindow.loadURL(mainPageUrl());

    if (isDev && process.env.DASH_DEVTOOLS === "true") {
        mainWindow.webContents.once("dom-ready", () => {
            mainWindow.webContents.openDevTools({ mode: "detach" });
        });
    }

    // Only register ipcMain.handle() once — they persist across window recreation
    if (!ipcHandlersRegistered) {
        ipcHandlersRegistered = true;

        // Apps connected by their API, through OpenConnector (DASH-351). The
        // helper is in every packaged app and runs on Dash's own binary as
        // Node, on first use. A dev checkout has it once
        // `npm run build:open-connector-node` ran (`npm run dev` does);
        // without it, those apps aren't offered.
        const connectorServer = path.join(
            app.isPackaged
                ? process.resourcesPath
                : path.join(__dirname, "..", "build-sidecar"),
            "open-connector-node",
            "server.mjs"
        );
        dashCore.setupConnectorIpc?.({
            ipcMain,
            app,
            safeStorage: require("electron").safeStorage,
            ...(require("fs").existsSync(connectorServer)
                ? { scriptPath: connectorServer }
                : {}),
        });
        // The AI providers the user adds, such as their own model server
        // (dash-core DASH-356, DASH-360).
        dashCore.setupAiProviderIpc?.({
            ipcMain,
            app,
            safeStorage: require("electron").safeStorage,
        });

        // --- Dialog ---
        logger.loggedHandle(CHOOSE_FILE, async (e, message) => {
            return showDialog(
                getSenderWindow(e),
                message,
                message.allowFile,
                message.extensions
            );
        });
        logger.loggedHandle(CHOOSE_FILE_COMPLETE, (e, message) => {
            console.log("choose file complete ", e, message);
        });
        logger.loggedHandle(CHOOSE_FILE_ERROR, (e, message) =>
            fileChosenError(getSenderWindow(e), message)
        );

        // --- Secure Storage ---
        logger.loggedHandle(SECURE_STORE_ENCRYPTION_CHECK, (e, message) =>
            isEncryptionAvailable(getSenderWindow(e), message)
        );

        // --- Algolia (template-specific) ---
        // All handlers accept { providerHash, dashboardAppId, providerName }
        // and resolve credentials on the main process side.
        //
        // Phase 5A (P1 #14): payload shape validation at the handler edge.
        // `validated(channel, handler)` rejects malformed input before the
        // body runs so a compromised renderer can't smuggle `dir:
        // "/etc/passwd"` or `indexName: "../.."` through to the Algolia
        // client. Schemas are defined in public/lib/ipcValidators.cjs.
        const validated = (channel, handler) => {
            return async (e, payload) => {
                const schema = IPC_SCHEMAS[channel];
                if (!schema) {
                    throw new Error(
                        `[ipc:${channel}] no validation schema registered`
                    );
                }
                const r = validateIpc(schema, payload, channel);
                if (!r.ok) throw new Error(r.error);
                return handler(e, r.value);
            };
        };
        logger.loggedHandle(
            ALGOLIA_LIST_INDICES,
            responseCache.cachedHandler(
                "algolia-list-indices",
                validated(
                    "algolia-list-indices",
                    async (
                        e,
                        { providerHash, dashboardAppId, providerName }
                    ) => {
                        try {
                            const client = await clientCache.getClient(
                                providerHash,
                                dashboardAppId,
                                providerName
                            );
                            const { items } = await client.listIndices();
                            const filtered = items.filter(
                                (item) =>
                                    item.name.substring(0, 7) !== "sitehub"
                            );
                            const senderWin = getSenderWindow(e);
                            senderWin?.webContents?.send(
                                "algolia-list-indices-complete",
                                filtered
                            );
                            return filtered;
                        } catch (err) {
                            const senderWin = getSenderWindow(e);
                            senderWin?.webContents?.send(
                                "algolia-list-indices-error",
                                { error: err.message }
                            );
                            throw err;
                        }
                    }
                )
            )
        );
        logger.loggedHandle(
            ALGOLIA_PARTIAL_UPDATE_OBJECTS,
            validated(
                "algolia-partial-update-objects",
                async (
                    e,
                    {
                        dashboardAppId,
                        providerName,
                        indexName,
                        dir,
                        createIfNotExists,
                    }
                ) => {
                    const result = getProvider(
                        null,
                        dashboardAppId,
                        providerName
                    );
                    if (result.error) throw new Error(result.message);
                    const { appId, apiKey, key } = result.provider.credentials;
                    partialUpdateObjectsFromDirectory(
                        getSenderWindow(e),
                        appId,
                        apiKey || key,
                        indexName,
                        dir,
                        createIfNotExists
                    );
                }
            )
        );
        logger.loggedHandle(
            ALGOLIA_CREATE_BATCH,
            validated("algolia-create-batch", (e, message) => {
                const { filepath, batchFilepath, batchSize } = message;
                createBatchesFromFile(
                    getSenderWindow(e),
                    filepath,
                    batchFilepath,
                    batchSize
                );
            })
        );
        logger.loggedHandle(
            ALGOLIA_BROWSE_OBJECTS,
            validated(
                "algolia-browse-objects",
                async (
                    e,
                    {
                        dashboardAppId,
                        providerName,
                        indexName,
                        toFilename,
                        query,
                    }
                ) => {
                    const result = getProvider(
                        null,
                        dashboardAppId,
                        providerName
                    );
                    if (result.error) throw new Error(result.message);
                    const { appId, apiKey, key } = result.provider.credentials;
                    browseObjectsToFile(
                        getSenderWindow(e),
                        appId,
                        apiKey || key,
                        indexName,
                        toFilename,
                        query
                    );
                }
            )
        );
        logger.loggedHandle(
            ALGOLIA_SEARCH,
            validated(
                "algolia-search",
                async (
                    e,
                    { dashboardAppId, providerName, indexName, query, options }
                ) => {
                    const result = getProvider(
                        null,
                        dashboardAppId,
                        providerName
                    );
                    if (result.error) throw new Error(result.message);
                    const { appId, apiKey, key } = result.provider.credentials;
                    return searchIndex(
                        getSenderWindow(e),
                        appId,
                        apiKey || key,
                        indexName,
                        query,
                        options
                    );
                }
            )
        );

        // --- Algolia Settings (use clientCache for cached client) ---
        logger.loggedHandle(
            "algolia-get-settings",
            responseCache.cachedHandler(
                "algolia-get-settings",
                validated(
                    "algolia-get-settings",
                    async (
                        e,
                        {
                            providerHash,
                            dashboardAppId,
                            providerName,
                            indexName,
                        }
                    ) => {
                        const client = await clientCache.getClient(
                            providerHash,
                            dashboardAppId,
                            providerName
                        );
                        return await algoliaOps.getSettings(client, {
                            indexName,
                        });
                    }
                )
            )
        );

        logger.loggedHandle(
            "algolia-set-settings",
            validated(
                "algolia-set-settings",
                async (
                    e,
                    {
                        providerHash,
                        dashboardAppId,
                        providerName,
                        indexName,
                        settings,
                    }
                ) => {
                    const client = await clientCache.getClient(
                        providerHash,
                        dashboardAppId,
                        providerName
                    );
                    const result = await algoliaOps.setSettings(client, {
                        indexName,
                        settings,
                    });
                    responseCache.invalidatePrefix("algolia-get-settings:");
                    return result;
                }
            )
        );

        // --- Algolia Query Rules CRUD (slice 17d.6) ---
        // Read-side cached; mutations invalidate the search-rules cache so
        // the next searchRules call returns fresh data. The install-time
        // permission gate (slice 17d.2) is what makes the destructive
        // saveRule / deleteRule safe to expose — every @ai-built/* widget
        // that calls them prompts the user before installing.
        logger.loggedHandle(
            "algolia-search-rules",
            responseCache.cachedHandler(
                "algolia-search-rules",
                validated(
                    "algolia-search-rules",
                    async (
                        e,
                        {
                            providerHash,
                            dashboardAppId,
                            providerName,
                            indexName,
                            query,
                            hitsPerPage,
                            page,
                        }
                    ) => {
                        const client = await clientCache.getClient(
                            providerHash,
                            dashboardAppId,
                            providerName
                        );
                        return await algoliaOps.searchRules(client, {
                            indexName,
                            query,
                            hitsPerPage,
                            page,
                        });
                    }
                )
            )
        );

        logger.loggedHandle(
            "algolia-save-rule",
            validated(
                "algolia-save-rule",
                async (
                    e,
                    {
                        providerHash,
                        dashboardAppId,
                        providerName,
                        indexName,
                        rule,
                    }
                ) => {
                    const client = await clientCache.getClient(
                        providerHash,
                        dashboardAppId,
                        providerName
                    );
                    const result = await algoliaOps.saveRule(client, {
                        indexName,
                        rule,
                    });
                    responseCache.invalidatePrefix("algolia-search-rules:");
                    return result;
                }
            )
        );

        logger.loggedHandle(
            "algolia-delete-rule",
            validated(
                "algolia-delete-rule",
                async (
                    e,
                    {
                        providerHash,
                        dashboardAppId,
                        providerName,
                        indexName,
                        objectID,
                    }
                ) => {
                    const client = await clientCache.getClient(
                        providerHash,
                        dashboardAppId,
                        providerName
                    );
                    const result = await algoliaOps.deleteRule(client, {
                        indexName,
                        objectID,
                    });
                    responseCache.invalidatePrefix("algolia-search-rules:");
                    return result;
                }
            )
        );

        logger.loggedHandle(
            ALGOLIA_ANALYTICS_FOR_QUERY,
            responseCache.cachedHandler(
                "algolia-analytics",
                validated(
                    "algolia-analytics",
                    async (
                        e,
                        { dashboardAppId, providerName, indexName, query }
                    ) => {
                        try {
                            const result = getProvider(
                                null,
                                dashboardAppId,
                                providerName
                            );
                            if (result.error) throw new Error(result.message);
                            const { appId, apiKey, key } =
                                result.provider.credentials;
                            const resolvedApiKey = apiKey || key;
                            const endpoint =
                                typeof query === "string"
                                    ? query
                                    : query.endpoint;
                            const { endpoint: _, ...params } =
                                typeof query === "object" ? query : {};

                            console.log(
                                `[Algolia Analytics] ${endpoint} for index "${indexName}"`
                            );

                            const url = new URL(
                                `https://analytics.algolia.com/2/${endpoint}`
                            );
                            url.searchParams.set("index", indexName);
                            Object.entries(params).forEach(([key, value]) => {
                                if (value != null)
                                    url.searchParams.set(key, String(value));
                            });

                            const resp = await fetch(url.toString(), {
                                headers: {
                                    "X-Algolia-Application-Id": appId,
                                    "X-Algolia-API-Key": resolvedApiKey,
                                },
                            });
                            if (!resp.ok) {
                                const text = await resp.text();
                                console.error(
                                    `[Algolia Analytics] ${resp.status}: ${text}`
                                );
                                // Algolia answers with a JSON body
                                // ({"message": "...", "status": 403});
                                // hand back its message, not the raw body.
                                let message = text;
                                try {
                                    const body = JSON.parse(text);
                                    message =
                                        body?.message || body?.error || text;
                                } catch {
                                    /* plain-text body */
                                }
                                return {
                                    error: true,
                                    status: resp.status,
                                    message,
                                };
                            }
                            return await resp.json();
                        } catch (err) {
                            console.error(
                                `[Algolia Analytics] Error: ${
                                    err.message || err
                                }`
                            );
                            return {
                                error: true,
                                message: err.message || String(err),
                            };
                        }
                    }
                )
            )
        );

        // --- Workspaces ---
        logger.loggedHandle(WORKSPACE_LIST, (e, message) =>
            listWorkspacesForApplication(getSenderWindow(e), message.appId)
        );
        logger.loggedHandle(WORKSPACE_SAVE, async (e, message) => {
            const result = await saveWorkspaceForApplication(
                getSenderWindow(e),
                message.appId,
                message.data
            );
            // A failed write returns { error } — nothing was saved, so don't
            // tell other windows it was.
            if (result && result.error) return result;
            // Broadcast to all windows so popouts can refresh
            for (const win of windows) {
                if (!win.isDestroyed()) {
                    win.webContents.send("workspace:saved");
                }
            }
            return result;
        });

        // Silent workspace save — no broadcast (used by widget builder)
        logger.loggedHandle("workspace-save-silent", async (e, message) => {
            return await saveWorkspaceForApplication(
                getSenderWindow(e),
                message.appId,
                message.data
            );
        });
        // Notify ONLY the sender window that workspace was saved
        logger.loggedHandle("workspace:notify-saved", (e) => {
            const senderWin = getSenderWindow(e);
            if (senderWin && !senderWin.isDestroyed()) {
                senderWin.webContents.send("workspace:saved");
            }
        });
        logger.loggedHandle(WORKSPACE_DELETE, (e, message) =>
            deleteWorkspaceForApplication(
                getSenderWindow(e),
                message.appId,
                message.workspaceId
            )
        );

        // --- Menu Items (template-specific) ---
        logger.loggedHandle(MENU_ITEMS_LIST, (e, message) =>
            listMenuItemsForApplication(getSenderWindow(e), message.appId)
        );
        logger.loggedHandle(MENU_ITEMS_SAVE, (e, message) =>
            saveMenuItemForApplication(
                getSenderWindow(e),
                message.appId,
                message.menuItem
            )
        );
        logger.loggedHandle(MENU_ITEMS_DELETE, (e, message) =>
            deleteMenuItemForApplication(
                getSenderWindow(e),
                message.appId,
                message.menuItemId
            )
        );

        // --- Themes ---
        logger.loggedHandle("theme-list", (e, message) => {
            return listThemesForApplication(getSenderWindow(e), message.appId);
        });
        logger.loggedHandle(THEME_SAVE, (e, message) =>
            saveThemeForApplication(
                getSenderWindow(e),
                message.appId,
                message.themeName,
                message.themeObject
            )
        );
        logger.loggedHandle(THEME_DELETE, (e, message) =>
            deleteThemeForApplication(
                getSenderWindow(e),
                message.appId,
                message.themeKey
            )
        );

        // --- Theme from URL (with extraction cache) ---
        const {
            UrlTimeoutError,
            UrlUnreachableError,
            ExtractionFailedError,
            ThemeExtractionError,
        } = themeFromUrlErrors;

        const LOAD_TIMEOUT_MS = 15000;

        logger.loggedHandle(THEME_EXTRACT_FROM_URL, async (e, message) => {
            const { url, forceRefresh = false } = message;

            try {
                const data = await extractionCacheController.get(
                    url,
                    async () => {
                        // scanWindow is exempt from applyWindowHardening:
                        // it installs its own scan-specific
                        // will-navigate handler below that blocks ALL
                        // navigation (including same-origin auth
                        // redirects), which is stricter than the
                        // generic same-origin-only rule used elsewhere.
                        const scanWindow = new BrowserWindow({
                            width: 1280,
                            height: 900,
                            show: false,
                            webPreferences: {
                                nodeIntegration: false,
                                contextIsolation: true,
                                disableBlinkFeatures: "Auxclick",
                            },
                        });

                        let destroyed = false;
                        const destroyScanWindow = () => {
                            if (!destroyed) {
                                destroyed = true;
                                scanWindow.destroy();
                            }
                        };

                        try {
                            // Block navigation away from the target URL (e.g. auth redirects)
                            scanWindow.webContents.on(
                                "will-navigate",
                                (event) => {
                                    event.preventDefault();
                                }
                            );

                            // Load URL with timeout and did-fail-load handling
                            await new Promise((resolve, reject) => {
                                const timeout = setTimeout(() => {
                                    reject(
                                        new UrlTimeoutError(
                                            `Page load timed out after ${LOAD_TIMEOUT_MS}ms for ${url}`
                                        )
                                    );
                                }, LOAD_TIMEOUT_MS);

                                scanWindow.webContents.on(
                                    "did-fail-load",
                                    (event, errorCode, errorDescription) => {
                                        clearTimeout(timeout);
                                        const desc =
                                            errorDescription ||
                                            `Error code ${errorCode}`;
                                        if (
                                            errorDescription?.includes(
                                                "TIMED_OUT"
                                            )
                                        ) {
                                            reject(
                                                new UrlTimeoutError(
                                                    `Page load failed: ${desc}`
                                                )
                                            );
                                        } else {
                                            reject(
                                                new UrlUnreachableError(
                                                    `Page load failed: ${desc}`
                                                )
                                            );
                                        }
                                    }
                                );

                                scanWindow
                                    .loadURL(url)
                                    .then(() => {
                                        clearTimeout(timeout);
                                        resolve();
                                    })
                                    .catch((err) => {
                                        clearTimeout(timeout);
                                        reject(
                                            new UrlUnreachableError(
                                                `Failed to load ${url}: ${err.message}`,
                                                { cause: err }
                                            )
                                        );
                                    });
                            });

                            // Extract HTML, CSS, computed styles (legacy), and broad DOM color scan from the page
                            // Inner try-catch in the injected script handles CSP and runtime errors
                            const extracted = await scanWindow.webContents
                                .executeJavaScript(`
                                (function() {
                                    try {
                                        var htmlContent = document.documentElement.outerHTML;

                                        // Gather all CSS text from stylesheets
                                        var cssContent = '';
                                        try {
                                            for (var s = 0; s < document.styleSheets.length; s++) {
                                                try {
                                                    var rules = document.styleSheets[s].cssRules;
                                                    for (var r = 0; r < rules.length; r++) {
                                                        cssContent += rules[r].cssText + '\\n';
                                                    }
                                                } catch (e) {}
                                            }
                                        } catch (e) {}

                                        // Legacy: extract computed styles from key elements (backwards compat)
                                        var selectors = ['body', 'header', 'nav', 'main', 'footer', 'a', 'button', 'h1', 'h2'];
                                        var computedStyles = {};
                                        for (var si = 0; si < selectors.length; si++) {
                                            var sel = selectors[si];
                                            var elSel = document.querySelector(sel);
                                            if (!elSel) continue;
                                            var csSel = window.getComputedStyle(elSel);
                                            computedStyles[sel] = {
                                                color: csSel.color,
                                                backgroundColor: csSel.backgroundColor,
                                                borderColor: csSel.borderColor,
                                            };
                                        }

                                        // Broad DOM color scan — frequency-based
                                        var DEFAULT_COLORS = {
                                            'rgba(0, 0, 0, 0)': 1, 'transparent': 1,
                                            'rgb(0, 0, 0)': 1, 'rgb(255, 255, 255)': 1
                                        };
                                        var colorFreq = {};
                                        var elements = document.body ? document.body.querySelectorAll('*') : [];
                                        var limit = Math.min(elements.length, 500);
                                        for (var i = 0; i < limit; i++) {
                                            var el = elements[i];
                                            if (el.offsetWidth === 0 && el.offsetHeight === 0) continue;
                                            var cs = window.getComputedStyle(el);
                                            var props = ['color', 'backgroundColor', 'borderColor'];
                                            for (var p = 0; p < props.length; p++) {
                                                var val = cs[props[p]];
                                                if (val && !DEFAULT_COLORS[val]) {
                                                    colorFreq[val] = (colorFreq[val] || 0) + 1;
                                                }
                                            }
                                            if (el instanceof SVGElement) {
                                                var fill = cs.fill;
                                                var stroke = cs.stroke;
                                                if (fill && fill !== 'none' && !DEFAULT_COLORS[fill]) {
                                                    colorFreq[fill] = (colorFreq[fill] || 0) + 1;
                                                }
                                                if (stroke && stroke !== 'none' && !DEFAULT_COLORS[stroke]) {
                                                    colorFreq[stroke] = (colorFreq[stroke] || 0) + 1;
                                                }
                                            }
                                        }
                                        var domColors = Object.keys(colorFreq)
                                            .map(function(key) { return { color: key, count: colorFreq[key] }; })
                                            .sort(function(a, b) { return b.count - a.count; })
                                            .slice(0, 50);

                                        return { success: true, htmlContent: htmlContent, cssContent: cssContent, computedStyles: computedStyles, domColors: domColors };
                                    } catch (e) {
                                        return { success: false, error: { type: 'EXTRACTION_FAILED', message: e.message } };
                                    }
                                })();
                            `);

                            if (!extracted || !extracted.success) {
                                const errMsg =
                                    extracted?.error?.message ||
                                    "Script execution failed";
                                throw new ExtractionFailedError(
                                    `executeJavaScript failed: ${errMsg}`
                                );
                            }

                            return themeFromUrlController.extractColorsFromUrl({
                                htmlContent: extracted.htmlContent,
                                cssContent: extracted.cssContent,
                                computedStyles: extracted.computedStyles,
                                domColors: extracted.domColors,
                                baseUrl: url,
                            });
                        } finally {
                            destroyScanWindow();
                        }
                    },
                    { forceRefresh }
                );

                return { success: true, data };
            } catch (err) {
                if (err instanceof ThemeExtractionError) {
                    return {
                        success: false,
                        error: {
                            type: err.type,
                            message: err.userMessage,
                        },
                    };
                }
                // Unexpected error — wrap as generic extraction failure
                return {
                    success: false,
                    error: {
                        type: "EXTRACTION_FAILED",
                        message: "Failed to extract colors from this site.",
                    },
                };
            }
        });

        logger.loggedHandle(THEME_MAP_PALETTE_TO_THEME, (e, message) => {
            const { palette, overrides } = message;
            return paletteToThemeMapper.generateThemeFromPalette(
                palette,
                overrides
            );
        });

        // --- Layouts ---
        logger.loggedHandle(LAYOUT_LIST, (e, message) =>
            listLayoutsForApplication(getSenderWindow(e), message.appId)
        );

        // --- Data ---
        logger.loggedHandle(DATA_JSON_TO_CSV_FILE, (e, message) =>
            convertJsonToCsvFile(
                getSenderWindow(e),
                message.appId,
                message.jsonObject,
                message.filename
            )
        );
        logger.loggedHandle(DATA_JSON_TO_CSV_STRING, (e, message) =>
            convertJsonToCsvFile(
                getSenderWindow(e),
                message.appId,
                message.jsonObject
            )
        );
        logger.loggedHandle(PARSE_XML_STREAM, (e, message) => {
            const { filepath, outpath, start } = message;
            parseXMLStream(getSenderWindow(e), filepath, outpath, start);
        });
        logger.loggedHandle(PARSE_CSV_STREAM, (e, message) => {
            const {
                filepath,
                outpath,
                delimiter,
                headers,
                objectIdKey,
                limit,
            } = message;
            parseCSVStream(
                getSenderWindow(e),
                filepath,
                outpath,
                delimiter,
                objectIdKey,
                headers,
                limit
            );
        });
        logger.loggedHandle(READ_LINES, (e, message) => {
            const { filepath, lineCount } = message;
            readLinesFromFile(getSenderWindow(e), filepath, lineCount);
        });
        logger.loggedHandle(READ_JSON, (e, message) => {
            const { filepath, objectCount } = message;
            readJSONFromFile(getSenderWindow(e), filepath, objectCount);
        });
        logger.loggedHandle(TRANSFORM_FILE, (e, message) => {
            const { filepath, outFilepath, mappingFunctionBody, args } =
                message;
            transformFile(
                getSenderWindow(e),
                filepath,
                outFilepath,
                mappingFunctionBody,
                args
            );
        });
        logger.loggedHandle(DATA_SAVE_TO_FILE, (e, message) =>
            saveToFile(
                getSenderWindow(e),
                message.data,
                message.filename,
                message.append,
                message.returnEmpty,
                message.widgetId,
                message.token
            )
        );
        logger.loggedHandle(DATA_READ_FROM_FILE, (e, message) =>
            readFromFile(
                getSenderWindow(e),
                message.filename,
                message.returnEmpty,
                message.widgetId,
                message.token
            )
        );
        logger.loggedHandle(READ_DATA_URL, (e, message) =>
            readDataFromURL(
                getSenderWindow(e),
                message.url,
                message.toFilepath,
                message.widgetId,
                message.token
            )
        );

        // --- Settings ---
        logger.loggedHandle(SETTINGS_GET, (e, message) =>
            getSettingsForApplication(getSenderWindow(e))
        );
        logger.loggedHandle(SETTINGS_SAVE, (e, message) =>
            saveSettingsForApplication(getSenderWindow(e), message.data)
        );
        logger.loggedHandle(SETTINGS_GET_DATA_DIR, (e, message) =>
            getDataDirectory(getSenderWindow(e))
        );
        logger.loggedHandle(SETTINGS_SET_DATA_DIR, (e, message) =>
            setDataDirectory(getSenderWindow(e), message.dataDirectory)
        );
        logger.loggedHandle(SETTINGS_MIGRATE_DATA_DIR, (e, message) =>
            migrateDataDirectory(
                getSenderWindow(e),
                message.oldDirectory,
                message.newDirectory
            )
        );

        // --- OpenAI (template-specific) ---
        logger.loggedHandle(OPENAI_DESCRIBE_IMAGE, (e, message) => {
            describeImage(
                getSenderWindow(e),
                message.imageUrl,
                message.apiKey,
                message.prompt
            );
        });

        // --- Providers ---
        logger.loggedHandle(PROVIDER_SAVE, (e, message) =>
            saveProvider(
                getSenderWindow(e),
                message.appId,
                message.providerName,
                message.providerType,
                message.credentials,
                message.providerClass,
                message.mcpConfig,
                message.allowedTools,
                message.wsConfig,
                message.isDefaultForType,
                message.renamedFrom
            )
        );
        logger.loggedHandle(PROVIDER_LIST, (e, message) =>
            listProviders(getSenderWindow(e), message.appId)
        );
        // What the user has, from providers.json — nothing decrypted.
        if (
            PROVIDER_LIST_SUMMARIES &&
            providerController.listProviderSummaries
        ) {
            logger.loggedHandle(PROVIDER_LIST_SUMMARIES, (e, message) =>
                providerController.listProviderSummaries(
                    getSenderWindow(e),
                    message.appId
                )
            );
        }
        logger.loggedHandle(PROVIDER_GET, (e, message) =>
            getProvider(getSenderWindow(e), message.appId, message.providerName)
        );
        logger.loggedHandle(PROVIDER_DELETE, (e, message) =>
            deleteProvider(
                getSenderWindow(e),
                message.appId,
                message.providerName
            )
        );
        // A program that came with a loaded profile: the user's OK lets it
        // run (Providers › Allow).
        // Signed in on this Mac: a profile's provider is set up.
        logger.loggedHandle(PROVIDER_MARK_SET_UP, (e, message) =>
            providerController.markProviderSetUp(
                getSenderWindow(e),
                message && message.appId,
                message && message.providerName
            )
        );
        logger.loggedHandle(PROVIDER_APPROVE_RUN, (e, message) =>
            providerController.approveProviderRun(
                getSenderWindow(e),
                message && message.appId,
                message && message.providerName
            )
        );

        // --- MCP ---
        // A screen (dashboard, widget preview) starting or letting go of a
        // server: counted, so one closing never stops another's.
        logger.loggedHandle(MCP_START_SERVER, (e, message) =>
            (mcpController.startServerForScreen || mcpController.startServer)(
                getSenderWindow(e),
                message.serverName,
                message.mcpConfig,
                message.credentials,
                message.workspaceId,
                message.pathScope,
                message.appId
            )
        );
        logger.loggedHandle(MCP_STOP_SERVER, (e, message) =>
            (mcpController.stopServerForScreen || mcpController.stopServer)(
                getSenderWindow(e),
                message.serverName,
                message.workspaceId
            )
        );
        logger.loggedHandle(MCP_LIST_TOOLS, (e, message) =>
            mcpController.listTools(
                getSenderWindow(e),
                message.serverName,
                message.workspaceId
            )
        );
        logger.loggedHandle(MCP_CALL_TOOL, (e, message) =>
            mcpController.callTool(
                getSenderWindow(e),
                message.serverName,
                message.toolName,
                message.args,
                message.allowedTools,
                message.widgetId,
                message.workspaceId,
                message.token
            )
        );
        logger.loggedHandle(MCP_LIST_RESOURCES, (e, message) =>
            mcpController.listResources(
                getSenderWindow(e),
                message.serverName,
                message.workspaceId
            )
        );
        logger.loggedHandle(MCP_READ_RESOURCE, (e, message) =>
            mcpController.readResource(
                getSenderWindow(e),
                message.serverName,
                message.uri,
                message.workspaceId
            )
        );
        logger.loggedHandle(MCP_SERVER_STATUS, (e, message) =>
            mcpController.getServerStatus(
                getSenderWindow(e),
                message.serverName,
                message.workspaceId
            )
        );
        logger.loggedHandle(MCP_GET_CATALOG, (e) =>
            mcpController.getCatalog(getSenderWindow(e))
        );
        logger.loggedHandle(MCP_GET_KNOWN_EXTERNAL, () =>
            mcpController.getKnownExternalCatalog()
        );
        // Not in a dash-core from before Connections (DASH-351).
        if (MCP_SEARCH_APPS)
            logger.loggedHandle(MCP_SEARCH_APPS, (e, message) =>
                mcpController.searchApps(message.query)
            );
        logger.loggedHandle(MCP_RUN_AUTH, (e, message) =>
            mcpController.runAuth(
                getSenderWindow(e),
                message.mcpConfig,
                message.credentials,
                message.authCommand
            )
        );
        logger.loggedHandle(MCP_AUTHORIZE, (e, message) =>
            mcpController.authorizeServer(
                getSenderWindow(e),
                message.serverName,
                message.mcpConfig,
                message.credentials,
                message.appId
            )
        );

        // --- MCP Dash Server (hosted server for external LLM clients) ---
        logger.loggedHandle(MCP_DASH_SERVER_START, (e, message) =>
            mcpDashServerController.startServer(getSenderWindow(e), message)
        );
        logger.loggedHandle(MCP_DASH_SERVER_STOP, (e) =>
            mcpDashServerController.stopServer(getSenderWindow(e))
        );
        logger.loggedHandle(MCP_DASH_SERVER_STATUS, (e) =>
            mcpDashServerController.getStatus(getSenderWindow(e))
        );
        logger.loggedHandle(MCP_DASH_SERVER_GET_TOKEN, (e) =>
            mcpDashServerController.getOrCreateToken(getSenderWindow(e))
        );
        // Settings › MCP Server › Tools: which tools clients are offered (DASH-37).
        logger.loggedHandle(MCP_DASH_SERVER_LIST_TOOLS, (e) =>
            mcpDashServerController.listTools(getSenderWindow(e))
        );
        logger.loggedHandle(MCP_DASH_SERVER_SET_TOOL_ON, (e, msg) =>
            mcpDashServerController.setToolOn(
                getSenderWindow(e),
                msg && msg.name,
                !!(msg && msg.on)
            )
        );
        // Settings › MCP Server › Other computers (DASH-371), on a dash-core
        // that has it.
        if (MCP_OTHER_COMPUTERS_GET) {
            logger.loggedHandle(MCP_OTHER_COMPUTERS_GET, () =>
                mcpDashServerController.getOtherComputers()
            );
            logger.loggedHandle(MCP_OTHER_COMPUTERS_SET_ON, (e, msg) =>
                mcpDashServerController.setOtherComputersOn(!!(msg && msg.on))
            );
            logger.loggedHandle(MCP_OTHER_COMPUTERS_ADD, (e, msg) =>
                mcpDashServerController.addOtherComputer(msg || {})
            );
            logger.loggedHandle(MCP_OTHER_COMPUTERS_REMOVE, (e, msg) =>
                mcpDashServerController.removeOtherComputer(msg && msg.id)
            );
            logger.loggedHandle(MCP_OTHER_COMPUTERS_NEW_KEY, (e, msg) =>
                mcpDashServerController.newOtherComputerKey(msg && msg.id)
            );
            logger.loggedHandle(MCP_OTHER_COMPUTERS_GET_KEY, (e, msg) =>
                mcpDashServerController.getOtherComputerKey(msg && msg.id)
            );
        }

        // --- WebSocket ---
        logger.loggedHandle(WS_CONNECT, (e, message) =>
            webSocketController.connect(
                getSenderWindow(e),
                message.providerName,
                message.config,
                message.widgetId,
                message.token
            )
        );
        logger.loggedHandle(WS_DISCONNECT, (e, message) =>
            webSocketController.disconnect(
                getSenderWindow(e),
                message.providerName
            )
        );
        logger.loggedHandle(WS_SEND, (e, message) =>
            webSocketController.send(
                getSenderWindow(e),
                message.providerName,
                message.data
            )
        );
        logger.loggedHandle(WS_STATUS, (e, message) =>
            webSocketController.getStatus(
                getSenderWindow(e),
                message.providerName
            )
        );
        logger.loggedHandle(WS_GET_ALL, (e) =>
            webSocketController.getAll(getSenderWindow(e))
        );

        // --- LLM ---
        logger.loggedHandle(LLM_SEND_MESSAGE, (e, msg) =>
            llmController.sendMessage(getSenderWindow(e), msg.requestId, msg)
        );
        logger.loggedHandle(LLM_ABORT_REQUEST, (e, msg) =>
            llmController.abortRequest(getSenderWindow(e), msg.requestId)
        );
        logger.loggedHandle(LLM_LIST_CONNECTED_TOOLS, () =>
            mcpController.listConnectedServers()
        );
        logger.loggedHandle(LLM_CHECK_CLI_AVAILABLE, () =>
            cliController.isAvailable()
        );
        logger.loggedHandle(LLM_CLEAR_CLI_SESSION, (e, msg) =>
            cliController.clearSession(msg.widgetUuid)
        );
        logger.loggedHandle(LLM_CLI_SESSION_STATUS, (e, msg) =>
            cliController.getSessionStatus(msg.widgetUuid)
        );
        logger.loggedHandle(LLM_CLI_END_SESSION, (e, msg) =>
            cliController.endSession(msg.widgetUuid)
        );
        logger.loggedHandle(LLM_LIST_MODELS, (e, msg) =>
            llmController.listModels(
                getSenderWindow(e),
                msg.providerId,
                msg.apiKey
            )
        );
        // The fresh model list (dash-core electron/llm/modelList.js): when it
        // was checked, Check now, and the new-model note seen.
        logger.loggedHandle(LLM_MODEL_LIST_STATUS, () =>
            botController.modelListStatus()
        );
        logger.loggedHandle(LLM_MODEL_LIST_CHECK, () =>
            botController.checkModelList()
        );
        logger.loggedHandle(LLM_MODEL_LIST_SEEN, () =>
            botController.modelListSeen()
        );
        logger.loggedHandle(LLM_MODEL_USAGE, () => botController.modelUsage());
        logger.loggedHandle(LLM_MODEL_MOVE, (e, msg) =>
            botController.moveRetiredModel(msg.from, msg.to, msg.opts || {})
        );

        // --- Registry ---
        logger.loggedHandle(REGISTRY_FETCH_INDEX, (e, forceRefresh) =>
            registryController.fetchRegistryIndex(forceRefresh)
        );
        logger.loggedHandle(REGISTRY_SEARCH, (e, query, filters) =>
            registryController.searchRegistry(query, filters)
        );
        logger.loggedHandle(REGISTRY_GET_PACKAGE, (e, packageName) =>
            registryController.getPackage(packageName)
        );
        logger.loggedHandle(REGISTRY_CHECK_UPDATES, (e, installedWidgets) =>
            registryController.checkUpdates(installedWidgets)
        );
        logger.loggedHandle(REGISTRY_SEARCH_DASHBOARDS, (e, query, filters) =>
            registryController.searchDashboards(query, filters)
        );
        logger.loggedHandle(REGISTRY_SEARCH_THEMES, (e, query, filters) =>
            registryController.searchThemes(query, filters)
        );
        logger.loggedHandle(REGISTRY_PUBLISH_WIDGET, (e, msg) =>
            prepareWidgetForPublish(msg.appId, msg.packageId, msg.options)
        );
        logger.loggedHandle(REGISTRY_INSPECT_WIDGET_PACKAGE, (e, msg) =>
            inspectWidgetPackage(msg.packageId)
        );
        logger.loggedHandle(REGISTRY_SCAN_WIDGET_DEFAULTS, (e, msg) =>
            scanWidgetDefaults(msg.packageId)
        );
        logger.loggedHandle(
            REGISTRY_PREVIEW_FETCH,
            (e, packageName, componentName) =>
                registryController.fetchPackageSource(
                    packageName,
                    componentName
                )
        );
        logger.loggedHandle(REGISTRY_FETCH_PACKAGE_MANIFEST, (e, packageName) =>
            registryController.fetchPackageManifest(packageName)
        );

        // --- Theme Registry ---
        logger.loggedHandle(THEME_PUBLISH, (e, msg) =>
            themeRegistryController.prepareThemeForPublish(
                getSenderWindow(e),
                msg.appId,
                msg.themeKey,
                msg.options
            )
        );
        logger.loggedHandle(THEME_INSTALL_FROM_REGISTRY, (e, msg) =>
            themeRegistryController.installThemeFromRegistry(
                getSenderWindow(e),
                msg.appId,
                msg.packageName
            )
        );
        logger.loggedHandle(THEME_PUBLISH_PREVIEW, (e, msg) =>
            themeRegistryController.getThemePublishPreview(
                msg.appId,
                msg.themeKey
            )
        );

        // --- Dashboard Config ---
        logger.loggedHandle(DASHBOARD_CONFIG_EXPORT, (e, message) =>
            exportDashboardConfig(
                getSenderWindow(e),
                message.appId,
                message.workspaceId,
                message.options,
                widgetRegistry.getWidgetRegistry()
            )
        );
        logger.loggedHandle(DASHBOARD_CONFIG_SELECT_FILE, (e) =>
            selectDashboardFile(getSenderWindow(e))
        );
        logger.loggedHandle(DASHBOARD_CONFIG_IMPORT, (e, message) =>
            importDashboardConfig(
                getSenderWindow(e),
                message.appId,
                widgetRegistry.getWidgetRegistry(),
                {
                    filePath: message.filePath,
                    name: message.name,
                    menuId: message.menuId,
                    themeKey: message.themeKey,
                }
            )
        );
        logger.loggedHandle(DASHBOARD_CONFIG_INSTALL, (e, message) =>
            installDashboardFromRegistry(
                getSenderWindow(e),
                message.appId,
                message.packageName,
                widgetRegistry.getWidgetRegistry(),
                message.options || {}
            )
        );
        logger.loggedHandle(DASHBOARD_CONFIG_COMPATIBILITY, (e, msg) =>
            checkCompatibility(
                msg.dashboardWidgets,
                widgetRegistry.getWidgetRegistry()
            )
        );
        logger.loggedHandle(DASHBOARD_CONFIG_PUBLISH, (e, message) =>
            prepareDashboardForPublish(
                getSenderWindow(e),
                message.appId,
                message.workspaceId,
                message.options,
                widgetRegistry.getWidgetRegistry()
            )
        );
        logger.loggedHandle(
            DASHBOARD_CONFIG_COLLECT_DEPENDENCIES,
            (e, message) =>
                collectDashboardDependencies(
                    message.appId,
                    message.workspaceId,
                    widgetRegistry.getWidgetRegistry(),
                    message.options
                )
        );
        logger.loggedHandle(DASHBOARD_CONFIG_PUBLISH_PLAN, (e, message) =>
            getDashboardPublishPlan(
                message.appId,
                message.workspaceId,
                widgetRegistry.getWidgetRegistry(),
                message.options
            )
        );
        logger.loggedHandle(DASHBOARD_CONFIG_PREVIEW, (e, message) =>
            getDashboardPreview(
                message.packageName,
                widgetRegistry.getWidgetRegistry()
            )
        );
        logger.loggedHandle(DASHBOARD_CONFIG_CHECK_UPDATES, (e, message) =>
            checkDashboardUpdatesForApp(message.appId)
        );
        logger.loggedHandle(DASHBOARD_CONFIG_PROVIDER_SETUP, (e, message) =>
            getProviderSetupManifest(message.appId, message.requiredProviders)
        );
        // A registry dashboard's config without installing it — starters
        // (create-entry 5b).
        logger.loggedHandle(DASHBOARD_CONFIG_PACKAGE_CONFIG, (e, message) =>
            getDashboardPackageConfig(message && message.packageName)
        );
        logger.loggedHandle(DASHBOARD_CONFIG_PUBLISH_PREVIEW, (e, message) =>
            getDashboardPublishPreview(
                message.appId,
                message.workspaceId,
                widgetRegistry.getWidgetRegistry()
            )
        );

        // --- Dashboard Ratings ---
        logger.loggedHandle(DASHBOARD_RATING_SAVE, (e, message) =>
            saveDashboardRating(
                message.appId,
                message.packageName,
                message.rating
            )
        );
        logger.loggedHandle(DASHBOARD_RATING_GET, (e, message) =>
            getDashboardRating(message.appId, message.packageName)
        );
        logger.loggedHandle(DASHBOARD_RATING_LIST, (e, message) =>
            listDashboardRatings(message.appId)
        );
        logger.loggedHandle(DASHBOARD_RATING_DELETE, (e, message) =>
            deleteDashboardRating(message.appId, message.packageName)
        );

        // --- Registry Auth ---
        logger.loggedHandle(REGISTRY_AUTH_INITIATE_LOGIN, () =>
            initiateDeviceFlow()
        );
        logger.loggedHandle(REGISTRY_AUTH_POLL_TOKEN, async (e, message) => {
            const result = await pollForToken(message.deviceCode);
            if (result?.userId) logger.setUserId(result.userId);
            return result;
        });
        logger.loggedHandle(REGISTRY_AUTH_GET_STATUS, () =>
            getRegistryAuthStatus()
        );
        logger.loggedHandle(REGISTRY_AUTH_GET_PROFILE, () =>
            getRegistryProfile()
        );
        logger.loggedHandle(REGISTRY_AUTH_LOGOUT, () => {
            logger.setUserId(null);
            return clearRegistryToken();
        });
        logger.loggedHandle(REGISTRY_AUTH_PUBLISH, (e, message) =>
            publishToRegistry(message.zipPath, message.manifest)
        );
        logger.loggedHandle(REGISTRY_AUTH_UPDATE_PROFILE, (e, message) =>
            updateRegistryProfile(message)
        );
        logger.loggedHandle(REGISTRY_AUTH_GET_PACKAGES, () =>
            getRegistryPackages()
        );
        logger.loggedHandle(REGISTRY_AUTH_UPDATE_PACKAGE, (e, message) =>
            updateRegistryPackage(message.scope, message.name, message.updates)
        );
        logger.loggedHandle(REGISTRY_AUTH_DELETE_PACKAGE, (e, message) =>
            deleteRegistryPackage(message.scope, message.name)
        );

        // --- Publisher Signing Key ---
        logger.loggedHandle(PUBLISHER_KEY_GET_OR_CREATE, () =>
            getOrCreateLocalKey()
        );
        logger.loggedHandle(PUBLISHER_KEY_DESCRIBE, () => describeLocalKey());
        logger.loggedHandle(PUBLISHER_KEY_REVOKE, () => revokeLocalKey());

        // --- Onboarding (Phase 3A) ---
        logger.loggedHandle(ONBOARDING_GET_STATUS, () => getOnboardingStatus());
        logger.loggedHandle(ONBOARDING_MARK_COMPLETED, (e, message) =>
            markOnboardingCompleted(message || {})
        );

        // --- Export Everything (Phase 4A) ---
        logger.loggedHandle(EXPORT_EVERYTHING, (e, message) =>
            exportEverythingForApplication(
                getSenderWindow(e),
                message?.appId,
                message?.options || {}
            )
        );

        // --- Profiles ---
        logger.loggedHandle(PROFILE_LIST, (e, message) =>
            profileController.listProfiles(message?.appId)
        );
        logger.loggedHandle(PROFILE_GET_ACTIVE, (e, message) =>
            profileController.getActiveProfile(message?.appId)
        );
        logger.loggedHandle(PROFILE_CREATE, (e, message) =>
            profileController.createProfile(message?.appId, message?.name)
        );
        logger.loggedHandle(PROFILE_RENAME, (e, message) =>
            profileController.renameProfile(
                message?.appId,
                message?.profileId,
                message?.name
            )
        );
        logger.loggedHandle(PROFILE_DELETE, (e, message) =>
            profileController.deleteProfile(message?.appId, message?.profileId)
        );
        logger.loggedHandle(PROFILE_DUPLICATE, (e, message) =>
            profileController.duplicateProfile(
                message?.appId,
                message?.profileId,
                message?.name
            )
        );
        logger.loggedHandle(PROFILE_LIST_CONTENTS, (e, message) =>
            profileController.listContents(message?.appId, message?.profileId)
        );
        logger.loggedHandle(PROFILE_SET_MEMBERSHIP, (e, message) =>
            profileController.setMembership(
                message?.appId,
                message?.profileId,
                message?.kind,
                message?.id,
                !!message?.include
            )
        );
        logger.loggedHandle(PROFILE_PREVIEW_SAVE, (e, message) =>
            profileController.previewSave(
                message?.appId,
                message?.profileId,
                message?.options || {}
            )
        );
        // The save dialog is shown from the main process.
        logger.loggedHandle(PROFILE_SAVE_FILE, (e, message) =>
            profileController.saveProfileFile(
                getSenderWindow(e) || mainWindow,
                message?.appId,
                message?.profileId,
                message?.options || {}
            )
        );
        // Publish one of a profile's widgets to the user's account.
        logger.loggedHandle(PROFILE_PUBLISH_WIDGET, (e, message) =>
            profileController.publishWidget(
                getSenderWindow(e) || mainWindow,
                message?.appId,
                message?.profileId,
                message?.packageName,
                message?.options || {}
            )
        );
        // Load a profile file: the open dialog is shown from the main
        // process; the renderer only gets back a token for the file.
        logger.loggedHandle(PROFILE_PREVIEW_LOAD, (e, message) =>
            profileController.previewLoad(
                getSenderWindow(e) || mainWindow,
                message?.appId
            )
        );
        logger.loggedHandle(PROFILE_APPLY_LOAD, (e, message) =>
            profileController.applyLoad(
                message?.appId,
                message?.token,
                message?.choices || {}
            )
        );
        // Profiles kept in the signed-in user's registry account.
        logger.loggedHandle(PROFILE_SAVE_ACCOUNT, (e, message) =>
            profileController.saveProfileToAccount(
                getSenderWindow(e) || mainWindow,
                message?.appId,
                message?.profileId,
                message?.options || {}
            )
        );
        logger.loggedHandle(PROFILE_LIST_ACCOUNT, (e, message) =>
            profileController.listAccountProfiles(message?.appId)
        );
        // Like PROFILE_PREVIEW_LOAD: the renderer gets back a token, then
        // PROFILE_APPLY_LOAD loads it.
        logger.loggedHandle(PROFILE_PREVIEW_LOAD_ACCOUNT, (e, message) =>
            profileController.previewLoadFromAccount(
                getSenderWindow(e) || mainWindow,
                message?.appId,
                message?.accountId
            )
        );
        logger.loggedHandle(PROFILE_DELETE_ACCOUNT, (e, message) =>
            profileController.deleteAccountProfile(
                message?.appId,
                message?.accountId
            )
        );
        // The out-of-sync check: each profile kept in the account compared
        // with it (shown in the updates dialog).
        logger.loggedHandle(PROFILE_SYNC_STATUS, (e, message) =>
            profileController.syncStatus(message?.appId)
        );
        // The Widget Builder's prompt after Install: publish the widget
        // just built (private unless the user picks public).
        logger.loggedHandle(PROFILE_PLAN_BUILT_PUBLISH, (e, message) =>
            profileController.planBuiltPublish(
                message?.appId,
                message?.packageName
            )
        );
        // How a profile kept in the account saves itself (auto-save).
        logger.loggedHandle(PROFILE_SET_AUTO_SAVE, (e, message) =>
            profileController.setAutoSave(
                message?.appId,
                message?.profileId,
                message?.setting || {}
            )
        );
        // "Include keys and passwords": the phrase that locks or unlocks a
        // profile's keys rides on plain ipcMain.handle — loggedHandle copies
        // arguments to the debug console, and the phrase must never reach a
        // log.
        ipcMain.handle(PROFILE_SET_KEYS_PHRASE, (e, message) =>
            profileController.setKeysPhrase(
                message?.appId,
                message?.profileId,
                typeof message?.phrase === "string" ? message.phrase : "",
                message?.remember === true,
                message?.target === "file" ? "file" : "account"
            )
        );
        ipcMain.handle(PROFILE_UNLOCK_KEYS, (e, message) =>
            profileController.unlockKeys(
                message?.appId,
                message?.token,
                typeof message?.phrase === "string" ? message.phrase : ""
            )
        );
        logger.loggedHandle(PROFILE_PUBLISH_BUILT, (e, message) =>
            profileController.publishBuilt(
                getSenderWindow(e) || mainWindow,
                message?.appId,
                message?.packageName,
                message?.options || {}
            )
        );
        // Switching changes every list and which bots run, so every window
        // reloads to re-read everything for the new profile.
        logger.loggedHandle(PROFILE_SWITCH, (e, message) => {
            const result = profileController.switchProfile(
                message?.appId,
                message?.profileId,
                { botController }
            );
            if (result.success) {
                setImmediate(() => {
                    for (const win of BrowserWindow.getAllWindows()) {
                        if (!win.isDestroyed()) win.webContents.reload();
                    }
                });
            }
            return result;
        });

        // --- Session ---
        logger.loggedHandle(SESSION_REMOVE_RECENT, (e, message) =>
            removeRecentDashboard(message.workspaceId)
        );
        logger.loggedHandle(SESSION_CLEAR_RECENTS, () =>
            clearRecentDashboards()
        );
        logger.loggedHandle(SESSION_GET_STATE, () => getSessionState());
        logger.loggedHandle(SESSION_SAVE_STATE, (e, message) =>
            saveSessionState(message.openTabIds, message.activeTabId)
        );
        logger.loggedHandle(SESSION_CLEAR_STATE, () => clearSessionState());

        // --- Widget System ---
        setupWidgetRegistryHandlers();
        // Every package install runs the widget code checks on the staged
        // package first; a failure refuses it (consolidation Phase 1a).
        widgetRegistry.setInstallGate(installGate);
        // Check installed widgets once, and again when they change (Phase 1a-2):
        // one that fails is flagged on the Widgets page and keeps working; one
        // found on disk that isn't registered is registered only if it passes.
        widgetRegistry
            .getWidgetRegistry()
            .checkInstalled()
            .then((s) => {
                // Packages found on disk are registered only now — tell
                // the screen, as an install would.
                for (const name of s.registered) {
                    const config = widgetRegistry
                        .getWidgetRegistry()
                        .getWidget(name);
                    for (const win of BrowserWindow.getAllWindows()) {
                        if (!win.isDestroyed()) {
                            win.webContents.send("widget:installed", {
                                widgetName: name,
                                config,
                            });
                        }
                    }
                }
                if (
                    s.checked.length ||
                    s.registered.length ||
                    s.refused.length
                ) {
                    console.log(
                        `[install-gate] startup check: ${s.checked.length} checked, ${s.failed.length} flagged, ${s.registered.length} found and registered, ${s.refused.length} found and refused`
                    );
                }
            })
            .catch((e) =>
                console.warn("[install-gate] startup check failed:", e.message)
            );
        // Grants from declared permissions are keyed by provider type;
        // dash-core saves them under the user's provider names (the key
        // tool calls are checked against), so it needs the provider list.
        setupWidgetMcpGrantsHandlers({
            listProviders: () =>
                (
                    providerController.listProviders(
                        mainWindow,
                        resolveAppIdentifier(process.env, readPackageName())
                    )?.providers || []
                ).map(({ name, type, providerClass }) => ({
                    name,
                    type,
                    providerClass,
                })),
        });
        setupWidgetMountTokenHandlers();
        setupJitConsentHandlers();

        // Ensure @ai-built/ directory exists for the widget builder CLI
        try {
            const registry = widgetRegistry.getWidgetRegistry();
            const cachePath = registry.getCachePath();
            const aiBuiltDir = path.join(cachePath, "@ai-built");
            require("fs").mkdirSync(aiBuiltDir, { recursive: true });
        } catch (_) {
            // Non-fatal — directory will be created on first widget build
        }

        // --- Cache Management ---
        setupCacheHandlers();

        // --- Popout Windows ---
        logger.loggedHandle("popout-open", (e, message) => {
            const wsId = String(message.workspaceId);
            // Optional: open in the Bots view on a bot (the Bot monitor).
            // Validated here — only a known view, id and tab reach the URL.
            const bots = parseBotsOptions(message);
            const existing = popoutWindows.get(wsId);
            if (existing && !existing.isDestroyed()) {
                existing.focus();
                if (bots) {
                    existing.webContents.send("popout-show-bots", {
                        botId: bots.botId,
                        tab: bots.tab,
                    });
                }
                return { focused: true };
            }
            createPopoutWindow(wsId, bots);
            return { opened: true };
        });
        logger.loggedHandle("popout-set-title", (e, message) => {
            const wsId = String(message.workspaceId);
            const win = popoutWindows.get(wsId);
            if (win && !win.isDestroyed()) {
                win.setTitle(message.title);
            }
        });

        // --- Widget Popout Windows ---
        logger.loggedHandle("widget-popout-open", (e, message) => {
            const key = `${message.workspaceId}:${message.widgetId}`;
            const existing = widgetPopoutWindows.get(key);
            if (existing && !existing.isDestroyed()) {
                existing.focus();
                return { focused: true };
            }
            createWidgetPopoutWindow(message.workspaceId, message.widgetId);
            return { opened: true };
        });
        logger.loggedHandle("widget-popout-set-title", (e, message) => {
            const key = `${message.workspaceId}:${message.widgetId}`;
            const win = widgetPopoutWindows.get(key);
            if (win && !win.isDestroyed()) {
                win.setTitle(message.title);
            }
        });
        // --- Job Windows (DASH-308) ---
        // The job sheet's Pop out: the job in its own window (the
        // JobWindow board). Only a job id reaches the window's URL.
        logger.loggedHandle("job-popout-open", (e, message) => {
            const hashRoute = jobHashRoute(message && message.jobId);
            if (!hashRoute) return { error: "Not a job." };
            const existing = jobPopoutWindows.get(message.jobId);
            if (existing && !existing.isDestroyed()) {
                existing.focus();
                return { focused: true };
            }
            createJobPopoutWindow(message.jobId, hashRoute);
            return { opened: true };
        });
        // --- Debug Console Window ---
        logger.loggedHandle("debug-window-open", () => {
            if (debugWindow && !debugWindow.isDestroyed()) {
                debugWindow.focus();
                return { focused: true };
            }
            createDebugWindow();
            return { opened: true };
        });
        logger.loggedHandle("debug-window-close", () => {
            destroyDebugWindow();
            return { closed: true };
        });
        logger.loggedHandle("debug-api-catalog", () => {
            return logger.getApiCatalog();
        });

        // --- Issues: what went wrong in widgets, bots and providers ---
        issueController.init({
            getWindows: () => BrowserWindow.getAllWindows(),
        });
        logger.loggedHandle(ISSUES_RECORD, (e, input) =>
            issueController.record(input)
        );
        logger.loggedHandle(ISSUES_RESOLVE_WORKED, (e, input) =>
            issueController.resolveWorked(input)
        );
        logger.loggedHandle(ISSUES_LIST, (e, filter) =>
            issueController.list(filter || {})
        );
        logger.loggedHandle(ISSUES_COUNTS, () => issueController.counts());
        logger.loggedHandle(ISSUES_RESOLVE, (e, msg) =>
            issueController.resolve(msg && msg.id)
        );
        logger.loggedHandle(ISSUES_RESOLVE_ASSET, (e, asset) =>
            issueController.resolveAsset(asset)
        );
        logger.loggedHandle(ISSUES_CLEAR_RESOLVED, () =>
            issueController.clearResolved()
        );
        logger.loggedHandle(ISSUES_MUTE, (e, msg) =>
            issueController.mute(msg && msg.id)
        );
        logger.loggedHandle(ISSUES_UNMUTE, (e, msg) =>
            issueController.unmute(msg && msg.id)
        );

        // --- Goals: what a dashboard's bots are working on (goals ledger) ---
        goalController.init({
            getWindows: () => BrowserWindow.getAllWindows(),
        });
        logger.loggedHandle(GOALS_LIST, (e, msg) =>
            goalController.list(msg && msg.workspaceId)
        );
        logger.loggedHandle(GOALS_GET, (e, msg) =>
            goalController.get(msg && msg.goalId)
        );
        logger.loggedHandle(GOALS_FOR_CONVERSATION, (e, msg) =>
            goalController.forConversation(msg && msg.conversationId)
        );
        logger.loggedHandle(GOALS_TASK_ACTION, (e, msg) =>
            goalController.taskAction(msg && msg.taskId, msg && msg.action)
        );
        logger.loggedHandle(GOALS_CLOSE, (e, msg) =>
            goalController.close(msg && msg.goalId)
        );
        logger.loggedHandle(GOALS_DELETE, (e, msg) =>
            goalController.delete((msg && msg.goalIds) || [])
        );

        // --- A bot's checks: the runner that moves its jobs, and the checks
        // window's calls (Write it with AI, read-only tools, pick a folder) ---
        flowController.init({
            getWindows: () => BrowserWindow.getAllWindows(),
        });
        for (const [channel, handle] of Object.entries(
            flowHandlers({ dialog, getMainWindow: () => mainWindow })
        )) {
            logger.loggedHandle(channel, (e, msg) => handle(msg || {}));
        }

        // --- Notifications ---
        logger.loggedHandle(NOTIFICATION_SEND, (e, payload) =>
            notificationController.send(mainWindow, payload)
        );
        logger.loggedHandle(NOTIFICATION_GET_PREFERENCES, () =>
            notificationController.getPreferences()
        );
        logger.loggedHandle(
            NOTIFICATION_SET_PREFERENCES,
            (e, { widgetId, prefs }) =>
                notificationController.setPreferences(widgetId, prefs)
        );
        logger.loggedHandle(NOTIFICATION_SET_GLOBAL, (e, settings) =>
            notificationController.setGlobal(settings)
        );

        // --- Scheduler ---
        logger.loggedHandle(SCHEDULER_REGISTER_TASK, (e, payload) =>
            schedulerController.registerTask(payload)
        );
        logger.loggedHandle(SCHEDULER_REMOVE_TASK, (e, taskId) =>
            schedulerController.removeTask(taskId)
        );
        logger.loggedHandle(SCHEDULER_REMOVE_TASKS, (e, widgetId) =>
            schedulerController.removeTasks(widgetId)
        );
        logger.loggedHandle(SCHEDULER_GET_TASKS, (e, widgetId) =>
            schedulerController.getTasks(widgetId)
        );
        logger.loggedHandle(SCHEDULER_UPDATE_TASK, (e, { taskId, updates }) =>
            schedulerController.updateTask(taskId, updates)
        );
        logger.loggedHandle(SCHEDULER_ENABLE_TASK, (e, taskId) =>
            schedulerController.enableTask(taskId)
        );
        logger.loggedHandle(SCHEDULER_DISABLE_TASK, (e, taskId) =>
            schedulerController.disableTask(taskId)
        );
        logger.loggedHandle(SCHEDULER_GET_PENDING, (e, widgetId) =>
            schedulerController.getPendingResults(widgetId)
        );

        // --- Bot Factory ---
        logger.loggedHandle(BOTS_LIST, () => botController.list());
        logger.loggedHandle(BOTS_GET, (e, { botId }) =>
            botController.get(botId)
        );
        logger.loggedHandle(BOTS_SAVE, (e, { definition }) => {
            const saved = botController.save(definition);
            syncBackgroundMode();
            return saved;
        });
        logger.loggedHandle(BOTS_DELETE, (e, { botId }) => {
            const result = botController.delete(botId);
            syncBackgroundMode();
            return result;
        });
        logger.loggedHandle(
            BOTS_RUN,
            async (
                e,
                { botId, prompt, continueConversation, planId, workspaceId }
            ) => {
                // A reply in the Bots view continues the bot's conversation;
                // a Dash team run inside a Create plan gets its memory (4e-1);
                // a bot on several teams runs for the team it was run from
                // (DASH-347).
                const run = () =>
                    botController.run(botId, prompt, {
                        continueConversation: !!continueConversation,
                        planId: planId || null,
                        workspaceId:
                            workspaceId != null ? String(workspaceId) : null,
                    });
                // The Checker's verdict on a Widget Builder draft is read
                // from its own run, here — the install trusts nothing else.
                const checker = await dashTeamChecker();
                return checker && checker.id === botId
                    ? teamWidgetTools().reviewRun(prompt, run)
                    : run();
            }
        );
        // Bots view (TEAM-011): a bot's run history.
        logger.loggedHandle(BOTS_GET_RUNS, (e, msg) =>
            botController.getRuns(msg && msg.botId, {
                limit: msg && msg.limit,
            })
        );
        // Team dashboards (TD-002): the latest result a bot sent, so a
        // widget that opens later still shows it.
        logger.loggedHandle(BOTS_GET_LATEST_RESULT, (e, msg) =>
            botController.getLatestResult(msg && msg.eventType)
        );
        // Team export/import (TEAM-006/007, slice 1): a dashboard's team as
        // a .team.json — save, pick + check, and install (re-validated).
        logger.loggedHandle(BOTS_EXPORT_TEAM, (e, msg) =>
            botController.exportTeam(msg && msg.workspaceId, msg && msg.meta)
        );
        logger.loggedHandle(BOTS_PREVIEW_TEAM_IMPORT, (e, msg) =>
            botController.previewTeamImport(msg && msg.workspaceId)
        );
        logger.loggedHandle(BOTS_INSTALL_TEAM, (e, msg) =>
            botController.installTeam(
                msg && msg.workspaceId,
                msg && msg.manifest,
                (msg && msg.choices) || {},
                (msg && msg.roles) || null,
                // Its settings, filled in on the review screen (DASH-57).
                (msg && msg.values) || null
            )
        );
        // Registry publish (TEAM-006 slice 3a): a bot or a team, rebuilt and
        // signed in the main process.
        logger.loggedHandle(BOTS_PREVIEW_PUBLISH, (e, opts) =>
            botController.previewPublish(opts || {})
        );
        logger.loggedHandle(BOTS_PUBLISH, (e, opts) =>
            botController.publish(opts || {})
        );
        // Registry install (TEAM-007 slice 3b): find, preview (download +
        // verify + check, kept in the main process), install the picked bots.
        logger.loggedHandle(BOTS_SEARCH_REGISTRY, (e, opts) =>
            botController.searchBotPackages(opts || {})
        );
        logger.loggedHandle(BOTS_PREVIEW_REGISTRY_INSTALL, (e, msg) =>
            botController.previewRegistryInstall(
                msg && msg.workspaceId,
                msg && msg.packageRef
            )
        );
        logger.loggedHandle(BOTS_INSTALL_FROM_REGISTRY, (e, msg) =>
            botController.installFromRegistry(
                msg && msg.workspaceId,
                msg && msg.previewId,
                (msg && msg.choices) || {},
                (msg && msg.roles) || null,
                (msg && msg.values) || null
            )
        );
        // Bot widgets on the dashboard (TEAM-012): place one, or link one to
        // a bot on the dashboard's team.
        logger.loggedHandle(BOTS_ADD_WIDGET, (e, msg) =>
            botController.addBotWidget(msg && msg.workspaceId, {
                kind: msg && msg.kind,
                botId: msg && msg.botId,
            })
        );
        logger.loggedHandle(BOTS_BIND_WIDGET, (e, msg) =>
            botController.bindBotWidget(
                msg && msg.workspaceId,
                msg && msg.widgetId,
                msg && msg.botId
            )
        );
        logger.loggedHandle(BOTS_LIST_RECENT_RUNS, (e, msg) =>
            botController.listRecentRuns({ limit: msg && msg.limit })
        );
        // Each bot's latest run — the dock's Bots contacts (TEAM-015).
        logger.loggedHandle(BOTS_LAST_RUNS, () => botController.lastRuns());
        logger.loggedHandle(BOTS_STOP, (e, { botId }) =>
            botController.stop(botId)
        );
        // Test a bot from its form, saved or not (bot-test-run).
        logger.loggedHandle(BOTS_TEST, (e, msg) => {
            const testId = msg && msg.testId;
            // Its window closed: the form that follows it is gone.
            const stop = () => botController.stop(testId);
            if (e && e.sender && e.sender.once)
                e.sender.once("destroyed", stop);
            return Promise.resolve(
                botController.test(msg && msg.definition, {
                    testId,
                    prompt: msg && msg.prompt,
                    keep: !(msg && msg.keep === false),
                })
            ).finally(() => {
                if (e && e.sender && e.sender.removeListener)
                    e.sender.removeListener("destroyed", stop);
            });
        });
        logger.loggedHandle(BOTS_APPROVE, (e, { approvalId, decision }) =>
            botController.approve(approvalId, decision)
        );
        logger.loggedHandle(BOTS_LIST_APPROVALS, () =>
            botController.listApprovals()
        );
        logger.loggedHandle(BOTS_GET_BUDGETS, () => botController.getBudgets());
        logger.loggedHandle(BOTS_SET_BUDGET, (e, { scope, id, monthlyUsd }) =>
            botController.setBudget(scope, id, monthlyUsd)
        );
        logger.loggedHandle(BOTS_GET_SPEND, (e, { month }) =>
            botController.getSpend(month)
        );
        logger.loggedHandle(BOTS_RESUME_BUDGET, (e, { botId }) =>
            botController.resumeBudget(botId)
        );
        // Every bot's budget picture — the Bots panel (US-019).
        logger.loggedHandle(BOTS_BUDGET_STATUS, () =>
            botController.budgetStatus()
        );
        // This month's spending — the Spending view and budget fields (US-019).
        logger.loggedHandle(BOTS_SPENDING_SUMMARY, () =>
            botController.spendingSummary()
        );
        // The saved audit log — Manage › Bots › Log (US-003 AC5, US-014 AC9).
        logger.loggedHandle(BOTS_AUDIT_LOG, (e, filters) =>
            botController.auditLog(filters || {})
        );
        // The bot a clicked notification asked to open (US-018 AC5).
        logger.loggedHandle(BOTS_TAKE_OPEN_REQUEST, () =>
            botController.takeOpenRequest()
        );

        // --- Bot Factory background / pause controls (Slice 6b) ---
        logger.loggedHandle(BOTS_LIST_RUNNING, () =>
            botController.listRunning()
        );
        logger.loggedHandle(BOTS_PAUSE_ALL, () => {
            const state = botController.pauseAll();
            updateBotTray();
            return state;
        });
        logger.loggedHandle(BOTS_RESUME_ALL, () => {
            const state = botController.resumeAll();
            updateBotTray();
            return state;
        });
        logger.loggedHandle(BOTS_PAUSE_BOT, (e, { botId }) => {
            const state = botController.pauseBot(botId);
            updateBotTray();
            return state;
        });
        logger.loggedHandle(BOTS_RESUME_BOT, (e, { botId }) => {
            const state = botController.resumeBot(botId);
            updateBotTray();
            return state;
        });
        logger.loggedHandle(BOTS_GET_PAUSE_STATE, () =>
            botController.getPauseState()
        );
        // The user's Dash MCP providers a bot can use (names/status only —
        // no credentials cross to the renderer).
        logger.loggedHandle(BOTS_LIST_TOOL_SOURCES, (e, msg) =>
            botController.listToolSources((msg && msg.workspaceId) || null)
        );
        // The connectors in the user's Claude account (Claude connector
        // providers), from their signed-in Claude Code CLI. Names, status
        // and tools only.
        logger.loggedHandle(BOTS_LIST_CLAUDE_CONNECTORS, (e, msg) =>
            botController.listClaudeConnectors({
                refresh: !!(msg && msg.refresh),
                // Reconnect: a fresh check that connects again, waits longer.
                ...(msg && msg.reconnect ? { reconnect: msg.reconnect } : {}),
            })
        );
        // A connector's details: the Claude Code to use; a connector Dash
        // has stopped trying (and Try once more now).
        logger.loggedHandle(BOTS_USE_CLAUDE_CLI, (e, msg) =>
            botController.useClaudeCli((msg && msg.path) || null)
        );
        logger.loggedHandle(BOTS_CONNECTOR_GIVEN_UP, (e, msg) =>
            botController.setConnectorGivenUp(
                msg && msg.server,
                !!(msg && msg.on)
            )
        );
        // Remembered approvals ("Always allow"): list + revoke per bot.
        logger.loggedHandle(BOTS_GET_GRANTS, (e, msg) =>
            botController.getGrants(msg && msg.botId)
        );
        logger.loggedHandle(BOTS_REVOKE_GRANT, (e, msg) =>
            botController.revokeGrant(
                msg && msg.botId,
                msg && msg.serverName,
                msg && msg.toolName
            )
        );
        // Everything a bot may do without asking (provider tools and
        // always-allowed web fetches), and Ask again for one of them.
        logger.loggedHandle(BOTS_LIST_ALWAYS_ALLOWED, (e, msg) =>
            botController.listAlwaysAllowed(msg && msg.botId)
        );
        logger.loggedHandle(BOTS_FORGET_ALWAYS_ALLOWED, (e, msg) =>
            botController.forgetAlwaysAllowed(
                msg && msg.botId,
                (msg && msg.row) || {}
            )
        );
        // A provider's remembered tools: anywhere in its files, back to
        // their folders, or all of them ahead of time (DASH-30, DASH-29).
        logger.loggedHandle(BOTS_CHANGE_ALWAYS_ALLOWED, (e, msg) =>
            botController.changeAlwaysAllowed(msg && msg.botId, {
                provider: msg && msg.provider,
                action: msg && msg.action,
            })
        );
        // Team leads (bot-teams TEAM-002 / TEAM-003).
        logger.loggedHandle(BOTS_ENSURE_LEAD, (e, msg) =>
            botController.ensureLead({
                workspaceId: msg && msg.workspaceId,
                dashboardName: msg && msg.dashboardName,
            })
        );
        logger.loggedHandle(BOTS_SET_LEAD_ENABLED, (e, msg) =>
            botController.setLeadEnabled({
                workspaceId: msg && msg.workspaceId,
                enabled: !!(msg && msg.enabled),
                dashboardName: msg && msg.dashboardName,
            })
        );
        logger.loggedHandle(BOTS_GET_TEAM_SETTINGS, (e, msg) =>
            botController.getTeamSettings(msg && msg.workspaceId)
        );
        // A team's settings, used as {name} by its bots (DASH-57).
        logger.loggedHandle(BOTS_GET_TEAM_VALUES, (e, msg) =>
            botController.teamValues(msg && msg.workspaceId)
        );
        logger.loggedHandle(BOTS_SET_TEAM_VALUES, (e, msg) =>
            botController.setTeamValues(
                msg && msg.workspaceId,
                (msg && msg.change) || {}
            )
        );
        logger.loggedHandle(BOTS_DISMISS_LEAD_INTRO, (e, msg) =>
            botController.dismissLeadIntro(msg && msg.workspaceId)
        );
        // A bot's built-in instructions, for its settings (bot-teams TEAM-017).
        logger.loggedHandle(BOTS_BUILTIN_INSTRUCTIONS, (e, msg) =>
            botController.builtinInstructions((msg && msg.botId) || null)
        );
        logger.loggedHandle(BOTS_DISMISS_LAYERS_NOTICE, (e, msg) =>
            botController.dismissLayersNotice(msg && msg.botId)
        );
        logger.loggedHandle(BOTS_GET_SETTINGS, () =>
            botController.getBotSettings()
        );
        logger.loggedHandle(BOTS_SET_SETTINGS, (e, msg) => {
            const saved = botController.setBotSettings(msg && msg.patch);
            syncBackgroundMode();
            return saved;
        });
        logger.loggedHandle(BOTS_ASK_LEAD, (e, msg) =>
            botController.askLead(msg && msg.botId, msg && msg.question, {
                continueConversation: !!(msg && msg.continueConversation),
                // Only the AI Assistant's direct-to-lead picker (TEAM-013) and
                // Create's Ask box "To:" (create-entry 5e-2a) label their
                // runs; any other value is dropped.
                via:
                    msg && (msg.via === "assistant" || msg.via === "create")
                        ? msg.via
                        : null,
                // The lead-workspace conversation asking (release 5): the
                // bots the lead asks record it on their runs.
                conversationId:
                    msg &&
                    typeof msg.conversationId === "string" &&
                    msg.conversationId.length <= 128
                        ? msg.conversationId
                        : null,
                // What was typed, when the question carries more: its job is
                // named for it (DASH-370).
                shown:
                    msg && typeof msg.shown === "string" && msg.shown
                        ? msg.shown
                        : null,
            })
        );
        // AI Assistant "To:" picker: team leads by dashboard (TEAM-013).
        logger.loggedHandle(BOTS_LIST_LEADS, () => botController.listLeads());
        // The Dash team's role bots for the Bots page (create-entry CRE-011).
        logger.loggedHandle(BOTS_LIST_DASH_TEAM, () =>
            botController.listDashTeam()
        );
        // Jobs (DASH-28, DASH-31): each chain of work through a team lead.
        logger.loggedHandle(BOTS_LIST_JOBS, (e, msg) =>
            botController.listJobs({
                workspaceId:
                    msg &&
                    msg.workspaceId !== null &&
                    msg.workspaceId !== undefined
                        ? String(msg.workspaceId)
                        : null,
                // Only jobs still going (the nav's count), and how many.
                open: !!(msg && msg.open),
                // Without questions to a lead (DASH-370).
                work: !!(msg && msg.work),
                limit:
                    msg && Number(msg.limit) > 0
                        ? Math.min(Number(msg.limit), 1000)
                        : null,
            })
        );
        logger.loggedHandle(BOTS_GET_JOB, (e, msg) =>
            botController.getJob(msg && msg.jobId)
        );
        logger.loggedHandle(BOTS_STOP_JOB, (e, msg) =>
            botController.stopJob(msg && msg.jobId)
        );
        logger.loggedHandle(BOTS_DELETE_JOB, (e, msg) =>
            botController.deleteJob(msg && msg.jobId)
        );
        // A failed job's "Run again from <bot>" (DASH-122).
        logger.loggedHandle(BOTS_RERUN_STEP, (e, msg) =>
            botController.rerunStep(
                msg && msg.jobId,
                msg && msg.stepId,
                msg && msg.note
            )
        );
        // Tasks via MCP (bot-teams TEAM-016): a team's tasks and switch, the
        // Dash Lead's routing log, and the task passphrase.
        logger.loggedHandle(BOTS_LIST_MCP_TASKS, (e, msg) =>
            botController.listMcpTasks({
                teamId:
                    msg &&
                    msg.workspaceId !== null &&
                    msg.workspaceId !== undefined
                        ? String(msg.workspaceId)
                        : null,
                limit: Math.min(
                    Math.max(Number(msg && msg.limit) || 20, 1),
                    50
                ),
            })
        );
        logger.loggedHandle(BOTS_LIST_MCP_ROUTES, (e, msg) =>
            botController.listMcpRoutes({
                limit: Math.min(
                    Math.max(Number(msg && msg.limit) || 20, 1),
                    50
                ),
            })
        );
        logger.loggedHandle(BOTS_LIST_MCP_TASK_TEAMS, () =>
            botController.listMcpTaskTeams()
        );
        logger.loggedHandle(BOTS_SET_TAKES_MCP_TASKS, (e, msg) =>
            botController.setTakesMcpTasks(
                msg && msg.workspaceId,
                !!(msg && msg.on)
            )
        );
        logger.loggedHandle(BOTS_SET_ASKS_TASK_PASSPHRASE, (e, msg) =>
            botController.setAsksTaskPassphrase(
                msg && msg.workspaceId,
                !!(msg && msg.on)
            )
        );
        // A team runs one job at a time (DASH-81): its switch on the team page.
        logger.loggedHandle(BOTS_SET_ONE_JOB_AT_A_TIME, (e, msg) =>
            botController.setOneJobAtATime(
                msg && msg.workspaceId,
                !!(msg && msg.on)
            )
        );
        // A team's bots use the standard handoff (DASH-101): its switch on the team page.
        logger.loggedHandle(BOTS_SET_USES_HANDOFFS, (e, msg) =>
            botController.setUsesHandoffs(
                msg && msg.workspaceId,
                !!(msg && msg.on)
            )
        );
        // The bot handoff fundamentals: the team's setup, checked (DASH-108).
        logger.loggedHandle(BOTS_CHECK_SETUP, (e, msg) =>
            botController.checkSetup(msg && msg.workspaceId)
        );
        // The bot handoff fundamentals: check packages here (DASH-106).
        logger.loggedHandle(BOTS_CHECK_PACKAGES_LIST, (e, msg) =>
            botController.listCheckPackages()
        );
        logger.loggedHandle(BOTS_CHECK_PACKAGES_SEARCH, (e, msg) =>
            botController.searchCheckPackages({
                query: (msg && msg.query) || "",
            })
        );
        logger.loggedHandle(BOTS_CHECK_PACKAGE_INSTALL, (e, msg) =>
            botController.installCheckPackage(msg && msg.ref, {
                version: (msg && msg.version) || null,
            })
        );
        logger.loggedHandle(BOTS_CHECK_PACKAGE_REMOVE, (e, msg) =>
            botController.removeCheckPackage(msg && msg.ref)
        );
        // The bot handoff fundamentals: the Add check screen (DASH-110).
        logger.loggedHandle(BOTS_SUGGEST_CHECKS, (e, msg) =>
            botController.suggestChecks(msg && msg.botId)
        );
        logger.loggedHandle(BOTS_DRAFT_CHECK, (e, msg) =>
            botController.draftCheck(msg && msg.botId, msg && msg.ask)
        );
        logger.loggedHandle(BOTS_TRY_CHECK, (e, msg) =>
            botController.tryCheck(msg && msg.botId, msg && msg.draft)
        );
        logger.loggedHandle(BOTS_SAVE_CHECK, (e, msg) =>
            botController.saveCheck(msg && msg.botId, {
                draft: msg && msg.draft,
                where: msg && msg.where,
                repo: msg && msg.repo,
                stepName: msg && msg.stepName,
                addStep: !(msg && msg.addStep === false),
            })
        );
        logger.loggedHandle(BOTS_TEAM_CHECKS, (e, msg) =>
            botController.teamChecks(msg && msg.workspaceId)
        );
        logger.loggedHandle(BOTS_RESOLVE_TEAM_CHECK, (e, msg) =>
            botController.resolveTeamCheck(
                msg && msg.workspaceId,
                msg && msg.name,
                msg && msg.choice
            )
        );
        logger.loggedHandle(BOTS_REPOS_WITHOUT_CHECKS, (e, msg) =>
            botController.reposWithoutChecks(msg && msg.workspaceId)
        );
        logger.loggedHandle(BOTS_SET_UP_REPO_CHECKS, (e, msg) =>
            botController.setUpRepoChecks(
                msg && msg.workspaceId,
                msg && msg.repoKey
            )
        );
        // The bot handoff fundamentals: self-tests (DASH-109).
        logger.loggedHandle(BOTS_TEST_TEAM, (e, msg) =>
            botController.testTeam(msg && msg.workspaceId)
        );
        logger.loggedHandle(BOTS_SET_TEST_ITEM, (e, msg) =>
            botController.setTestItem(msg && msg.workspaceId, msg && msg.item)
        );
        // Bots made and changed over MCP (DASH-37): the passphrase, and which teams.
        logger.loggedHandle(BOTS_MCP_BOT_SETTINGS, () =>
            botController.getMcpBotSettings()
        );
        logger.loggedHandle(BOTS_SET_ASKS_BOT_PASSPHRASE, (e, msg) =>
            botController.setAsksBotPassphrase(!!(msg && msg.on))
        );
        logger.loggedHandle(BOTS_SET_TAKES_MCP_BOTS, (e, msg) =>
            botController.setTakesMcpBots(
                msg && msg.workspaceId,
                !!(msg && msg.on)
            )
        );
        // How long a job started over MCP waits on a tool approval (DASH-32).
        logger.loggedHandle(BOTS_GET_APPROVAL_WAIT_HOURS, (e, msg) =>
            botController.approvalWaitHours(msg && msg.workspaceId)
        );
        logger.loggedHandle(BOTS_SET_APPROVAL_WAIT_HOURS, (e, msg) =>
            botController.setApprovalWaitHours(
                msg && msg.workspaceId,
                msg && msg.hours
            )
        );
        logger.loggedHandle(BOTS_TASK_PASSPHRASE_STATE, () =>
            botController.getTaskPassphraseState()
        );
        // The phrase goes in (Set) and out (Show) on plain ipcMain.handle:
        // loggedHandle copies arguments and results to the debug console,
        // and the passphrase must never reach a log.
        ipcMain.handle(BOTS_TASK_PASSPHRASE_REVEAL, () =>
            botController.revealTaskPassphrase()
        );
        ipcMain.handle(BOTS_TASK_PASSPHRASE_SET, (e, msg) =>
            botController.setTaskPassphrase(
                msg && typeof msg.text === "string" ? msg.text : ""
            )
        );
        logger.loggedHandle(BOTS_TASK_PASSPHRASE_REMOVE, () =>
            botController.removeTaskPassphrase()
        );
        logger.loggedHandle(BOTS_UNLOCK_MCP_TASKS, () =>
            botController.unlockMcpTasks()
        );
        // Building an approved plan (create-entry CRE-004, phase 4d).
        logger.loggedHandle(BOTS_START_PLAN_BUILD, (e, msg) =>
            botController.startPlanBuild(
                msg && msg.plan,
                (msg && msg.opts) || {}
            )
        );
        logger.loggedHandle(BOTS_STOP_PLAN_BUILD, (e, msg) =>
            botController.stopPlanBuild(msg && msg.buildId)
        );
        logger.loggedHandle(BOTS_GET_PLAN_BUILD, (e, msg) =>
            botController.getPlanBuild(msg && msg.buildId)
        );
        // After a build (4d-3, CRE-004 AC4/AC5): Let Builder fix it, Try
        // again, run what waited for a provider, Remove what was built.
        logger.loggedHandle(BOTS_FIX_PLAN_BUILD, (e, msg) =>
            botController.fixPlanBuild(msg && msg.buildId, msg && msg.stepId)
        );
        logger.loggedHandle(BOTS_RETRY_PLAN_BUILD, (e, msg) =>
            botController.retryPlanBuild(msg && msg.buildId, msg && msg.stepId)
        );
        logger.loggedHandle(BOTS_RESUME_PLAN_BUILD, (e, msg) =>
            botController.resumePlanBuild(msg && msg.buildId)
        );
        // A cell build's preview (consolidation Phase 2b).
        logger.loggedHandle(BOTS_APPROVE_PLAN_STEP, (e, msg) =>
            botController.approvePlanStep(
                msg && msg.buildId,
                msg && msg.stepId,
                (msg && msg.inputs) || {}
            )
        );
        // Mark a spot: the picture is taken from the window that sent it.
        logger.loggedHandle(BOTS_REVISE_PLAN_STEP, (e, msg) =>
            botController.revisePlanStep(
                msg && msg.buildId,
                msg && msg.stepId,
                msg && msg.note,
                (msg && msg.marks) || null,
                e && e.sender
            )
        );
        logger.loggedHandle(BOTS_REMOVE_PLAN_BUILD, (e, msg) =>
            botController.removePlanBuild(msg && msg.buildId)
        );
        // Create's Recent (create-entry CRE-007 AC2, phase 4e-1).
        logger.loggedHandle(CREATE_RECENT_LIST, () =>
            botController.listCreateRecent()
        );
        logger.loggedHandle(CREATE_RECENT_GET, (e, msg) =>
            botController.getCreateRecent(msg && msg.id)
        );
        logger.loggedHandle(CREATE_RECENT_SAVE, (e, msg) =>
            botController.saveCreateRecent((msg && msg.entry) || {})
        );
        logger.loggedHandle(CREATE_RECENT_REMOVE, (e, msg) =>
            botController.removeCreateRecent(msg && msg.id, {
                deleteGoals: !!(msg && msg.deleteGoals),
            })
        );

        // --- Widget Event IPC Bridge ---
        // Broadcasts widget pub/sub events to all windows except the sender.
        // Also caches the most recent payload for each eventType so that
        // windows opened later (e.g. widget popouts) can replay the last
        // known state on subscription.
        const lastWidgetEvents = new Map();
        ipcMain.on("widget-event:publish", (e, message) => {
            if (message && message.eventType) {
                lastWidgetEvents.set(message.eventType, {
                    content: message.content,
                    timestamp: Date.now(),
                });
            }
            for (const win of windows) {
                if (!win.isDestroyed() && win.webContents !== e.sender) {
                    win.webContents.send("widget-event:broadcast", message);
                }
            }
            // Event-bus bridge (P1-2b, FR-009): hand the event to the Bot
            // Factory so bots subscribed to this eventType run automatically.
            // Guarded — a bridge failure must never disrupt widget pub/sub.
            if (message && message.eventType) {
                try {
                    botController.handleEvent({
                        eventType: message.eventType,
                        content: message.content,
                        // Publishing dashboard — copies of a dashboard reuse
                        // widget ids, so subscriptions match on it too.
                        workspaceId: message.workspaceId,
                    });
                } catch (err) {
                    console.error(
                        "[electron] botController.handleEvent failed:",
                        err && err.message
                    );
                }
            }
        });
        ipcMain.handle("widget-event:get-last-events", () => {
            const out = {};
            for (const [eventType, entry] of lastWidgetEvents.entries()) {
                out[eventType] = entry;
            }
            return out;
        });

        // --- Widget Builder: Drafts ---
        // Auto-saved widgets that haven't been installed yet. The
        // renderer calls these from WidgetBuilderModal so an in-flight
        // widget survives a crash, modal close, or app restart.
        // Storage is widget-drafts.json in the user's Dashboard dir;
        // see public/widgetDrafts.cjs for the contract.
        // Settings › App info (dash-core mainApi.app.getVersion).
        logger.loggedHandle("app:get-version", () => app.getVersion());
        // Copy buttons (dash-core mainApi.clipboard.writeText). Electron 44
        // removed `clipboard` from renderers and preloads (DASH-352), so the
        // copy happens here. Plain ipcMain.handle, like the profile phrase
        // channels: loggedHandle's debug broadcast would show the copied
        // text, and people copy keys.
        ipcMain.handle("clipboard:write-text", (_e, text) => {
            clipboard.writeText(typeof text === "string" ? text : "");
            return true;
        });
        // macOS: System Settings › Privacy & Security › Local Network — the
        // fix when macOS blocked Dash from a server on the local network.
        // The address is fixed here; the renderer can't name another.
        logger.loggedHandle("app:open-local-network-settings", async () => {
            if (process.platform !== "darwin") return false;
            try {
                await require("electron").shell.openExternal(
                    "x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork"
                );
                return true;
            } catch (_e) {
                return false;
            }
        });
        logger.loggedHandle("drafts:list", () => widgetDrafts.listDrafts());
        logger.loggedHandle("drafts:get", (e, { id }) => {
            const draft = widgetDrafts.getDraft(id);
            if (!draft) return null;
            // For v2 drafts (disk-backed), fold the on-disk code into
            // the response so the renderer can repopulate the modal's
            // in-pane editor without a second IPC round-trip. Legacy
            // v1 drafts still carry componentCode/configCode in the
            // JSON payload — we only override when packageDir exists.
            if (draft.packageDir) {
                const code = widgetDrafts.readPackageDirCode(
                    draft.packageDir,
                    draft.componentName
                );
                return {
                    ...draft,
                    componentCode: code.componentCode || draft.componentCode,
                    configCode: code.configCode || draft.configCode,
                    files: code.files.length
                        ? code.files
                        : Array.isArray(draft.files)
                        ? draft.files
                        : [],
                };
            }
            return draft;
        });
        logger.loggedHandle("drafts:save", (e, { draft, files }) => {
            // When the renderer ships files alongside the draft (the
            // common path — auto-save fires on each parseable AI
            // response), materialize them to disk under the draft's
            // package dir. This keeps disk as the single source of
            // truth for the in-progress code, so VS Code (Open in
            // Editor, future PR) sees the same content the modal
            // does, and Install can register-in-place without
            // re-compiling from JSON strings.
            let packageDir = draft?.packageDir || null;
            if (Array.isArray(files) && files.length > 0 && draft?.id) {
                packageDir = widgetDrafts.materializePackageDir(
                    draft.id,
                    draft.componentName || draft.name,
                    files
                );
            }
            return widgetDrafts.saveDraft({
                ...draft,
                ...(packageDir ? { packageDir } : {}),
            });
        });
        logger.loggedHandle("drafts:delete", (e, { id }) => {
            widgetDrafts.deleteDraft(id);
            return { ok: true };
        });
        // Open the draft's package dir in the user's editor. Tries
        // `code <dir>` (VS Code CLI) first; if that's not on PATH we
        // fall back to shell.openPath which uses the OS default for a
        // directory (Finder on macOS, File Explorer on Windows). The
        // caller is responsible for closing the modal afterward.
        logger.loggedHandle("drafts:openInEditor", async (e, { id }) => {
            const draft = widgetDrafts.getDraft(id);
            if (!draft) return { success: false, error: "draft not found" };
            if (!draft.packageDir) {
                return {
                    success: false,
                    error: "draft has no on-disk files yet",
                };
            }
            const fs2 = require("fs");
            if (!fs2.existsSync(draft.packageDir)) {
                return {
                    success: false,
                    error: `package dir missing: ${draft.packageDir}`,
                };
            }
            const { spawn } = require("child_process");
            const { shell } = require("electron");
            // Try VS Code CLI. Spawn in detached mode so it outlives
            // this process — VS Code starts and we go back to handling
            // other IPCs.
            let editorOpened = false;
            try {
                await new Promise((resolve) => {
                    let settled = false;
                    const settle = (v) => {
                        if (settled) return;
                        settled = true;
                        resolve(v);
                    };
                    const child = spawn("code", [draft.packageDir], {
                        detached: true,
                        stdio: "ignore",
                    });
                    child.once("error", () => settle(false));
                    child.once("spawn", () => {
                        editorOpened = true;
                        child.unref();
                        settle(true);
                    });
                    // Don't hang forever on a spawn that neither errors
                    // nor spawns (rare, but possible on Windows when
                    // the launcher is half-installed).
                    setTimeout(() => settle(false), 1500);
                });
            } catch {
                /* fall through to shell.openPath */
            }
            if (!editorOpened) {
                try {
                    const err = await shell.openPath(draft.packageDir);
                    if (err) {
                        return {
                            success: false,
                            error: err || "openPath failed",
                        };
                    }
                } catch (err2) {
                    return {
                        success: false,
                        error: err2?.message || String(err2),
                    };
                }
            }
            // Mark the draft as externally edited so the modal can
            // route a future Resume to "reopen the editor" instead of
            // dropping the user back into the AI iteration loop.
            widgetDrafts.saveDraft({ ...draft, mode: "external" });
            return {
                success: true,
                mode: editorOpened ? "code-cli" : "system-default",
                packageDir: draft.packageDir,
            };
        });
        // No drafts:install: a draft is installed from the Widget Builder
        // (Resume), after its checks (consolidation Phase 1a).

        // --- AI Assistant: Health Check ---
        // Probes whether the bits the AI Assistant + Widget Builder need
        // are actually working: the Claude CLI (chat backend), esbuild's
        // native helper (widget compiler), and writability of the
        // @ai-built/ install dir. The renderer calls this on panel mount
        // so it can show a yellow banner with concrete diagnostics
        // BEFORE the user tries to compile and hits an opaque ENOENT.
        logger.loggedHandle("ai-assistant:health-check", async () => {
            const result = {
                cli: { ok: null, error: null, binaryPath: null },
                compiler: {
                    ok: null,
                    error: null,
                    code: null,
                    diagnostics: null,
                },
                aiBuiltDir: { ok: null, error: null, path: null },
            };
            try {
                const dashCore = require("@trops/dash-core/electron");
                // CLI probe
                try {
                    const status =
                        await dashCore.cliController?.isAvailable?.();
                    result.cli.ok = !!status?.available;
                    result.cli.binaryPath = status?.binaryPath || null;
                    if (!result.cli.ok)
                        result.cli.error = "Claude CLI not found in PATH";
                } catch (err) {
                    result.cli.ok = false;
                    result.cli.error = err.message;
                }
                // Compiler probe (esbuild)
                try {
                    const probe =
                        await dashCore.widgetCompiler?.healthCheck?.();
                    result.compiler.ok = !!probe?.ok;
                    result.compiler.error = probe?.error || null;
                    result.compiler.code = probe?.code || null;
                    result.compiler.diagnostics = probe?.diagnostics || null;
                } catch (err) {
                    result.compiler.ok = false;
                    result.compiler.error = err.message;
                }
                // @ai-built/ writability probe
                try {
                    const registry =
                        dashCore.widgetRegistry?.getWidgetRegistry?.();
                    const aiBuiltDir = require("path").join(
                        registry.getCachePath(),
                        "@ai-built"
                    );
                    result.aiBuiltDir.path = aiBuiltDir;
                    const fs = require("fs");
                    if (!fs.existsSync(aiBuiltDir)) {
                        fs.mkdirSync(aiBuiltDir, { recursive: true });
                    }
                    fs.accessSync(aiBuiltDir, fs.constants.W_OK);
                    result.aiBuiltDir.ok = true;
                } catch (err) {
                    result.aiBuiltDir.ok = false;
                    result.aiBuiltDir.error = err.message;
                }
            } catch (err) {
                console.error("[ai-assistant:health-check] failed:", err);
            }
            return result;
        });

        // Scratch cwd for one-shot LLM calls in the Compose-mode
        // Suggest flow. Returning a tmp-located path keeps the
        // Claude CLI from auto-loading dash-electron's CLAUDE.md +
        // skills folder, which otherwise primes the model to be
        // conversational about widget-building when we want strict
        // JSON output. Idempotent: created on first call, reused.
        logger.loggedHandle("ai-assistant:composer-scratch-dir", async () => {
            const os = require("os");
            const fsp = require("fs").promises;
            const dir = path.join(os.tmpdir(), "dash-composer-suggest");
            try {
                await fsp.mkdir(dir, { recursive: true });
            } catch (err) {
                console.error(
                    "[ai-assistant:composer-scratch-dir] mkdir failed:",
                    err
                );
            }
            return dir;
        });

        // The Widget Builder's compile + install live in lib/aiBuild.cjs so
        // the Dash team's Builder can use them too (create-entry CRE-011).

        // --- AI Widget Builder: Preview Compile ---
        // Compiles widget code and returns the bundle source for live preview.
        // Does NOT install — just compile and return.
        logger.loggedHandle("widget:ai-compile-preview", async (e, message) =>
            compilePreview(message)
        );

        // --- AI Widget Builder: check the unsaved code ---
        // Compiled inside a copy of its package and run through the code
        // checks before anything is saved; kept as "draft:<Name>" for the
        // Checker (Widget Builder edit fixes).
        logger.loggedHandle("widget:check-draft", async (e, message) =>
            teamWidgetTools().checkDraft(message || {})
        );
        // A checked draft's compiled code, for the user's preview before it's
        // installed (Create's cell builds, consolidation Phase 2b).
        logger.loggedHandle("widget:preview-draft", async (e, message) =>
            teamWidgetTools().previewDraft(message || {})
        );

        // --- AI Widget Builder: Install ---
        // Compiles AI-generated widget code and installs to @ai-built/ scope.
        // Called from the Widget Builder modal UI — the LLM never touches the filesystem.
        // Only the exact code that passed the checks and the Checker is
        // installed (consolidation Phase 1a); the package's code checks run
        // again on the final package as it's installed (the install gate).
        logger.loggedHandle("widget:ai-build", async (e, message) => {
            const msg = message || {};
            const checker = await dashTeamChecker();
            const allowed = teamWidgetTools().installAllowed({
                checkName: msg.checkName,
                installName: msg.widgetName,
                componentCode: msg.componentCode,
                files: msg.files,
                checkerUnavailable: !checker
                    ? "the Checker isn't set up"
                    : checker.paused
                    ? `the ${checker.name || "Checker"} is paused`
                    : null,
            });
            if (!allowed.ok) return { success: false, error: allowed.error };
            if (allowed.reviewSkipped) {
                console.log(
                    `[install-gate] ${msg.widgetName} passed its code checks; the Checker's review was skipped: ${allowed.reviewSkipped}`
                );
            }
            return aiBuild(msg, { windows });
        });
    } // end ipcHandlersRegistered guard

    windows.add(mainWindow);
    logger.logLifecycle("window-created");

    // Phase 2B unsaved-changes guard for window close. The renderer
    // mirrors the dashboard's dirty state to globalThis.__dashboardIsDirty
    // (see dash-core/.../DashboardStage.js). On close, we read it via
    // executeJavaScript, and if dirty we preventDefault, show a native
    // dialog, and only destroy the window when the user picks Discard.
    // E2E runs bypass to avoid blocking on a modal dialog.
    mainWindow.on("close", async (e) => {
        if (forceQuitConfirmed) return; // user already discarded
        if (process.env.DASH_E2E === "1") return; // tests bypass
        if (!mainWindow || mainWindow.isDestroyed()) return;
        let dirty = false;
        try {
            dirty = await mainWindow.webContents.executeJavaScript(
                "Boolean(globalThis.__dashboardIsDirty)",
                true
            );
        } catch (err) {
            // executeJavaScript can throw if the renderer is mid-teardown.
            // Better to let the user close in that case than to block.
            logger.warn("[unsaved-guard] close-check failed", err.message);
            return;
        }
        if (!dirty) return;
        e.preventDefault();
        const choice = dialog.showMessageBoxSync(mainWindow, {
            type: "warning",
            buttons: ["Discard changes and close", "Keep editing"],
            defaultId: 1,
            cancelId: 1,
            title: "Unsaved changes",
            message: "You have unsaved dashboard edits.",
            detail: "Closing the window now will discard them.",
        });
        if (choice === 0) {
            forceQuitConfirmed = true;
            mainWindow.destroy();
        } else {
            profileRestart.cancel();
        }
    });

    mainWindow.on("closed", () => {
        windows.delete(mainWindow);
        mainWindow = null;
    });
}

function createPopoutWindow(workspaceId, bots = null) {
    const popoutWin = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 640,
        minHeight: 480,
        fullscreen: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            disableBlinkFeatures: "Auxclick",
        },
    });
    applyWindowHardening(popoutWin);

    const hashRoute = popoutHashRoute(workspaceId, bots);
    popoutWin.loadURL(
        isDev
            ? `${DEV_URL}${hashRoute}`
            : `${
                  pathToFileURL(path.join(__dirname, "../build/index.html"))
                      .href
              }${hashRoute}`
    );

    windows.add(popoutWin);
    popoutWindows.set(String(workspaceId), popoutWin);

    popoutWin.on("closed", () => {
        windows.delete(popoutWin);
        popoutWindows.delete(String(workspaceId));
    });

    return popoutWin;
}

function createWidgetPopoutWindow(workspaceId, widgetId) {
    const popoutWin = new BrowserWindow({
        width: 800,
        height: 600,
        minWidth: 400,
        minHeight: 300,
        fullscreen: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            disableBlinkFeatures: "Auxclick",
        },
    });
    applyWindowHardening(popoutWin);

    const hashRoute = `#/popout-widget/${workspaceId}/${widgetId}`;
    popoutWin.loadURL(
        isDev
            ? `${DEV_URL}${hashRoute}`
            : `${
                  pathToFileURL(path.join(__dirname, "../build/index.html"))
                      .href
              }${hashRoute}`
    );

    const key = `${workspaceId}:${widgetId}`;
    windows.add(popoutWin);
    widgetPopoutWindows.set(key, popoutWin);

    popoutWin.on("closed", () => {
        windows.delete(popoutWin);
        widgetPopoutWindows.delete(key);
    });

    return popoutWin;
}

function createJobPopoutWindow(jobId, hashRoute) {
    const popoutWin = new BrowserWindow({
        width: 1280,
        height: 860,
        minWidth: 640,
        minHeight: 480,
        fullscreen: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            disableBlinkFeatures: "Auxclick",
        },
    });
    applyWindowHardening(popoutWin);

    popoutWin.loadURL(
        isDev
            ? `${DEV_URL}${hashRoute}`
            : `${
                  pathToFileURL(path.join(__dirname, "../build/index.html"))
                      .href
              }${hashRoute}`
    );

    windows.add(popoutWin);
    jobPopoutWindows.set(jobId, popoutWin);

    popoutWin.on("closed", () => {
        windows.delete(popoutWin);
        jobPopoutWindows.delete(jobId);
    });

    return popoutWin;
}

function createDebugWindow() {
    if (debugWindow && !debugWindow.isDestroyed()) {
        debugWindow.focus();
        return debugWindow;
    }

    debugWindow = new BrowserWindow({
        width: 960,
        height: 640,
        minWidth: 600,
        minHeight: 400,
        title: "Dash — Debug Console",
        fullscreen: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            disableBlinkFeatures: "Auxclick",
        },
    });
    applyWindowHardening(debugWindow);

    const hashRoute = "#/debug-console";
    debugWindow.loadURL(
        isDev
            ? `${DEV_URL}${hashRoute}`
            : `${
                  pathToFileURL(path.join(__dirname, "../build/index.html"))
                      .href
              }${hashRoute}`
    );

    // Wire up the logger broadcast
    logger.setDebugWindow(debugWindow);

    // Send buffered entries once the window is ready
    debugWindow.webContents.once("dom-ready", () => {
        const buffer = logger.getRingBuffer();
        for (const entry of buffer) {
            if (debugWindow && !debugWindow.isDestroyed()) {
                debugWindow.webContents.send("debug:log-entry", entry);
            }
        }
    });

    windows.add(debugWindow);

    debugWindow.on("closed", () => {
        windows.delete(debugWindow);
        logger.setDebugWindow(null);
        debugWindow = null;
    });

    return debugWindow;
}

function destroyDebugWindow() {
    if (debugWindow && !debugWindow.isDestroyed()) {
        debugWindow.close();
    }
    logger.setDebugWindow(null);
    debugWindow = null;
}

app.whenReady().then(() => {
    applySessionHardening(session.defaultSession);

    // Recent dashboards, open tabs and the MCP Dash server ask for the
    // active profile without being handed an appId — record it first.
    activeProfile.setAppId(
        resolveAppIdentifier(process.env, readPackageName())
    );

    pe.init({
        confirmInstall: async (plugins) => {
            const answer = await dialog.showMessageBox({
                message: `Are you sure you want to install the plugins ${plugins.join(
                    ", "
                )}`,
                buttons: ["Ok", "Cancel"],
                cancelId: 1,
            });
            return answer.response == 0;
        },
        pluginsPath: path.join(app.getPath("userData"), "plugins"),
    });

    console.log("plugins path", path.join(app.getPath("userData"), "plugins"));

    // Initialize logger
    logger.init(() => {
        const result = getDataDirectory(mainWindow);
        return (
            result?.dataDirectory ||
            path.join(app.getPath("userData"), "Dashboard")
        );
    });

    // Fetch initial auth status for logging
    const authStatus = getRegistryAuthStatus();
    if (authStatus?.authenticated) {
        logger.setUserId(authStatus.userId);
    }

    // Clean old logs (>30 days)
    logger.cleanOldLogs(30);

    logger.logLifecycle("app-ready", { version: app.getVersion() });
    if (openedProfile?.problem) {
        logger.warn("[profiles]", openedProfile.problem);
    }
    if (openedProfile) {
        profileFolders
            .finishDeleting((dir) => require("electron").shell.trashItem(dir))
            .then((id) => id && profileCopies.forget(id))
            .catch((err) =>
                logger.error("[profiles] not in the Trash yet", err.message)
            );
    }

    buildMenu();
    createWindow();

    // --- Scheduler lifecycle ---
    schedulerController.init({
        getWindows: () => BrowserWindow.getAllWindows(),
        notificationController,
        getMainWindow: () => mainWindow,
    });
    schedulerController.start();

    // --- Profiles: auto-save to the account (watches the setup files;
    // saves only profiles the user set to save themselves) ---
    profileAutoSave.start(() => mainWindow);
    app.on("will-quit", () => profileAutoSave.stop());
    // Issues waiting to be written go to disk before the app closes.
    app.on("will-quit", () => issueController.flush());

    // --- Bot Factory lifecycle ---
    botController.init({
        // Failed runs and budget at 80% / over as OS notifications
        // (US-018 AC5, US-019 AC3); a click opens the bot.
        notify: createBotNotifier({
            notificationController,
            isDashFocused: () => !!BrowserWindow.getFocusedWindow(),
            openBot: openBotFromNotification,
        }),
        getWindows: () => BrowserWindow.getAllWindows(),
        getMainWindow: () => mainWindow,
        mcpController,
        providerController,
        // Not raw process.env: in dev, dotenv leaves REACT_APP_IDENTIFIER as the
        // literal "$npm_package_name", which pointed bots at an empty data dir.
        appId: resolveAppIdentifier(process.env, readPackageName()),
        // The Dash team's Builder and Checker build and check widgets with
        // the Widget Builder's own compile, install and checks (CRE-011).
        widgetTools: teamWidgetTools(),
    });
    // A bot saved over MCP (DASH-37) keeps background mode right, like one
    // saved from the form.
    botController.setAfterSave(() => syncBackgroundMode());

    // --- Bot Factory background mode: tray + login item (Slice 6b) ---
    // Skipped under E2E so Playwright drives a normal quit-on-close window.
    if (process.env.DASH_E2E !== "1") {
        createBotTray({
            botController,
            notificationController,
            getMainWindow: () => mainWindow,
            openDash: () => showMainWindow(),
            openBot: openBotFromNotification,
            keepAwake: () => currentBackgroundPlan().keepAwake,
            onQuit: () => {
                const quit = () => {
                    forceQuitConfirmed = true;
                    destroyBotTray();
                    app.quit();
                };
                if (holdQuitForRunningBots(quit)) quit();
            },
        });
        syncLoginItem();
    }

    // --- MCP Dash Server auto-start ---
    mcpDashServerController.autoStart(mainWindow).catch((err) => {
        console.error("[electron] MCP Dash Server auto-start failed:", err);
    });

    const { powerMonitor } = require("electron");
    powerMonitor.on("suspend", () => schedulerController.handleSuspend());
    powerMonitor.on("resume", () => {
        schedulerController.handleResume();
        botController.handleResume();
    });
    // Keep-awake only holds on AC power (US-018 AC4).
    powerMonitor.on("on-ac", () => updateBotTray());
    powerMonitor.on("on-battery", () => updateBotTray());
});

// --- Bot Factory background-mode helpers (Slice 6b) ---

/** Show + focus the main window, recreating it if it was closed. */
/**
 * A bot notification was clicked: ask the dock to open that bot, and bring
 * Dash up — reopening its window if it was closed (US-018 AC5). A new window
 * takes the request once its dock is up.
 */
function openBotFromNotification(botId) {
    try {
        botController.requestOpen(botId);
    } catch (_e) {
        // Opening Dash still helps.
    }
    showMainWindow();
}

function showMainWindow() {
    if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
    } else {
        createWindow();
    }
}

function isOnBattery() {
    try {
        const { powerMonitor } = require("electron");
        return typeof powerMonitor.isOnBatteryPower === "function"
            ? powerMonitor.isOnBatteryPower()
            : !!powerMonitor.onBatteryPower;
    } catch (_e) {
        // Unknown: treat as on battery, so keep-awake doesn't drain it.
        return true;
    }
}

/** Background mode now, from the bots and their settings (US-018 AC1-AC4). */
function currentBackgroundPlan() {
    try {
        return backgroundPlan({
            bots: botController.list(),
            settings: botController.getBotSettings(),
            onBattery: isOnBattery(),
        });
    } catch (_e) {
        return { stayInTray: false, openAtLogin: false, keepAwake: false };
    }
}

/**
 * Keep the OS login item in sync with background mode (US-018 AC3): a hidden
 * login item while a bot has a schedule and "Start Dash at login" is on, and
 * none otherwise. macOS + Windows only; skipped under E2E.
 */
function syncLoginItem() {
    if (process.env.DASH_E2E === "1") return;
    if (process.platform !== "darwin" && process.platform !== "win32") return;
    const want = currentBackgroundPlan().openAtLogin;
    try {
        // Only touch the login item on an actual transition — a redundant call
        // (e.g. false→false on every launch with no scheduled bots) still hits
        // the OS and, on unsigned/dev builds, logs a native "Operation not
        // permitted" error.
        if (app.getLoginItemSettings().openAtLogin === want) return;
        app.setLoginItemSettings({ openAtLogin: want, openAsHidden: true });
    } catch (err) {
        logger.warn("[botTray] setLoginItemSettings failed", err.message);
    }
}

/** Refresh the tray, power blocker and login item after bots or settings change. */
function syncBackgroundMode() {
    if (process.env.DASH_E2E === "1") return;
    updateBotTray();
    syncLoginItem();
}

// Quitting while bots are mid-run (US-018 AC6): set once the user has
// chosen to stop them (or they finished), so the re-fired quit goes through.
let botRunsQuitConfirmed = false;

/**
 * Ask before quitting while bots are mid-run (US-018 AC6): stop them —
 * saved as "Interrupted" — and quit, quit when they finish, or cancel.
 * Synchronous, so a caller in `before-quit` can still preventDefault.
 * @param {() => void} quit         quits for real once the runs are dealt with
 * @param {() => void} [onCancel]   e.g. reopen a window that was closed
 * @returns {boolean} true when quitting can go ahead now
 */
function holdQuitForRunningBots(quit, onCancel = null) {
    if (botRunsQuitConfirmed || process.env.DASH_E2E === "1") return true;
    const choice = closeQuestions.askAboutBots({
        verb: "quit",
        detail: (names) =>
            names.length === 1
                ? "If you stop it now, its run is saved as Interrupted."
                : `${names.join(
                      ", "
                  )}.\n\nIf you stop them now, their runs are saved as Interrupted.`,
    });
    if (choice === "none") return true;
    if (choice === "cancel") {
        profileRestart.cancel();
        if (onCancel) onCancel();
        return false;
    }
    closeQuestions.settle(choice).then((goOn) => {
        if (!goOn) return;
        botRunsQuitConfirmed = true;
        quit();
    });
    return false;
}

// What's asked, and waited for, before Dash closes.
const closeQuestions = createCloseQuestions({
    dialog,
    botController,
    getMainWindow: () => mainWindow,
    getWindows: () => BrowserWindow.getAllWindows(),
    warn: (...args) => logger.warn(...args),
});

// Opens another profile (dash-profiles PRD, US-6 step 2). dash-core's page
// has asked everything by then, so the quit's own questions are skipped.
const profileSwitch = createProfileSwitch({
    questions: closeQuestions,
    folders: profileFolders,
    restart: profileRestart,
    allowQuit: (allowed) => {
        botRunsQuitConfirmed = allowed;
        forceQuitConfirmed = allowed;
    },
    onError: (err) => logger.error("[profiles] switch failed", err.message),
});

// Phase 2B unsaved-changes guard for app quit (Cmd+Q / File → Quit /
// dock context-menu quit). Same shape as the window `close` handler
// above. The renderer-side dirty flag is read via executeJavaScript;
// E2E runs bypass; once the user discards, `forceQuitConfirmed` short-
// circuits subsequent fires triggered by app.quit()/before-quit cycling.
app.on("before-quit", async (e) => {
    // Bots mid-run come first, before any await — preventDefault only
    // holds while this handler is still synchronous.
    if (!holdQuitForRunningBots(() => app.quit())) {
        e.preventDefault();
        return;
    }
    if (forceQuitConfirmed) return;
    if (process.env.DASH_E2E === "1") return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    let dirty = false;
    try {
        dirty = await mainWindow.webContents.executeJavaScript(
            "Boolean(globalThis.__dashboardIsDirty)",
            true
        );
    } catch (err) {
        logger.warn("[unsaved-guard] quit-check failed", err.message);
        return;
    }
    if (!dirty) return;
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(mainWindow, {
        type: "warning",
        buttons: ["Discard changes and quit", "Keep editing"],
        defaultId: 1,
        cancelId: 1,
        title: "Unsaved changes",
        message: "You have unsaved dashboard edits.",
        detail: "Quitting now will discard them.",
    });
    if (choice === 0) {
        forceQuitConfirmed = true;
        app.quit();
    } else {
        profileRestart.cancel();
    }
});

app.on("window-all-closed", () => {
    logger.logLifecycle("window-all-closed");

    // Bot Factory background mode (Slice 6b, US-018 / FR-016): if any bot has a
    // schedule and "Keep bots running" is on, keep Dash resident in the tray with its bot scheduler + MCP
    // servers warm — skip the teardown/quit below — so scheduled runs still
    // fire and can use their tools while no window is open. A tray "Quit" sets
    // forceQuitConfirmed, so it always falls through to a real quit.
    let background = false;
    if (process.env.DASH_E2E !== "1" && !forceQuitConfirmed) {
        background = currentBackgroundPlan().stayInTray;
    }
    if (background) {
        updateBotTray();
        return;
    }

    // Closing the last window quits on Windows/Linux — ask first when bots
    // are mid-run (US-018 AC6), before their MCP servers are stopped below.
    // Cancel brings the window back rather than leaving Dash invisible.
    if (
        process.platform !== "darwin" &&
        !holdQuitForRunningBots(
            () => app.quit(),
            () => createWindow()
        )
    ) {
        return;
    }

    schedulerController.stop();
    mcpController.stopAllServers().catch((err) => {
        console.error("[electron] Error stopping MCP servers:", err);
    });
    // No window passed: Dash is closing, the user didn't turn the server off,
    // so it stays saved as on and comes back with the next window.
    mcpDashServerController.stopServer(null).catch((err) => {
        console.error("[electron] Error stopping MCP Dash Server:", err);
    });
    webSocketController.disconnectAll().catch((err) => {
        console.error("[electron] Error closing WebSocket connections:", err);
    });
    clientCache.clear();
    responseCache.clear();

    // Close all popout windows
    for (const [, win] of popoutWindows) {
        if (!win.isDestroyed()) win.close();
    }
    popoutWindows.clear();

    // Close all job windows (DASH-308)
    for (const [, win] of jobPopoutWindows) {
        if (win && !win.isDestroyed()) win.close();
    }
    jobPopoutWindows.clear();

    // Close all widget popout windows
    for (const [, win] of widgetPopoutWindows) {
        if (!win.isDestroyed()) win.close();
    }
    widgetPopoutWindows.clear();

    // Close debug window
    destroyDebugWindow();

    if (process.platform !== "darwin") {
        windows.delete(mainWindow);
        mainWindow = null;
        app.quit();
    }
});

app.on("second-instance", () => {
    if (oneAtATime && app.isReady()) showMainWindow();
});

app.on("activate", () => {
    logger.logLifecycle("app-activated");
    if (windows.size === 0) {
        createWindow();
        // Closing the last window stopped it (window-all-closed); start it
        // again if it was on (DASH-371). Still running in the background:
        // this changes nothing.
        mcpDashServerController.autoStart(mainWindow).catch((err) => {
            console.error("[electron] MCP Dash Server restart failed:", err);
        });
    }
});

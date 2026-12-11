import { registerPinPolicyCommands, prepareProjectPinsForActivation } from "./utils/extensionPins";
import { EXTENSION_PIN_POLICY } from "../sharedUtils/extensionPinFeatureFlag";
import * as vscode from "vscode";
import { registerProviders } from "./providers/registerProviders";
import { GlobalProvider } from "./globalProvider";
import { registerCommands } from "./activationHelpers/contextAware/commands";
import { registerBacktranslationCommands } from "./smartEdits/registerBacktranslationCommands";
import { registerProjectManager } from "./projectManager";
import {
    temporaryMigrationScript_checkMatthewNotebook,
    migration_changeDraftFolderToFilesFolder,
    migration_chatSystemMessageSetting,
    migration_chatSystemMessageToMetadata,
    migration_lineNumbersSettings,
    migration_editHistoryFormat,
    migration_addMilestoneCells,
    migration_reorderMisplacedParatextCells,
    migration_addGlobalReferences,
    migration_verseRangeLabelsAndPositions,
    migration_recoverMissingMergedChildren,
    migration_repairVerseRangeDuplication,
    migration_repairSubtitleOverlapOverwrite,
    migration_cellIdsToUuid,
    migration_recoverTempFilesAndMergeDuplicates,
    mergeDuplicateCellsAcrossWorkspace,
} from "./projectManager/utils/migrationUtils";
import { createIndexWithContext } from "./activationHelpers/contextAware/contentIndexes/indexes";
import { StatusBarItem } from "vscode";
import { initNativeSqlite } from "./utils/nativeSqlite";
import { ensureSqliteNativeBinary } from "./utils/sqliteNativeBinaryManager";
import { initFts5Sqlite } from "./utils/fts5Sqlite";
import { isDatabaseReady } from "./utils/sqliteDatabaseFactory";
import { isOnline } from "./utils/connectivityChecker";
import { registerStartupFlowCommands } from "./providers/StartupFlow/registerCommands";
import { registerPreflightCommand } from "./providers/StartupFlow/preflight";
import { NotebookMetadataManager } from "./utils/notebookMetadataManager";
import { waitForExtensionActivation } from "./utils/vscode";
import { FrontierAPI } from "../webviews/codex-webviews/src/StartupFlow/types";
import { registerCommandsBefore } from "./activationHelpers/contextAware/commandsBefore";
import {
    registerWelcomeViewProvider,
    showWelcomeViewIfNeeded,
} from "./providers/WelcomeView/register";
import { SyncManager } from "./projectManager/syncManager";
import { MetadataManager, registerMetadataCommands } from "./utils/metadataManager";
import {
    registerSplashScreenProvider,
    showSplashScreen,
    updateSplashScreenTimings,
    updateSplashScreenSync,
    closeSplashScreen,
} from "./providers/SplashScreen/register";
import { openCellLabelImporter } from "./cellLabelImporter/cellLabelImporter";
import { openCodexMigrationTool } from "./codexMigrationTool/codexMigrationTool";
import { CodexCellEditorProvider } from "./providers/codexCellEditorProvider/codexCellEditorProvider";
import { checkForUpdatesOnStartup, registerUpdateCommands } from "./utils/updateChecker";
import { initializeStateStore } from "./stateStore";
import {
    initializeGlobalUserSettings,
    migrateAudioSettingsFromLocalProject,
} from "./utils/globalUserSettings";
import { runOnce } from "./utils/oneTimeMigrations";
import { fileExists } from "./utils/webviewUtils";
import { checkIfProjectIsInitialized } from "./projectManager/utils/projectUtils";
import { CommentsMigrator } from "./utils/commentsMigrationUtils";
import { initializeABTesting } from "./utils/abTestingSetup";
import {
    migration_addValidationsForUserEdits,
    migration_moveTimestampsToMetadataData,
    migration_promoteCellTypeToTopLevel,
    migration_addImporterTypeToMetadata,
    migration_hoistDocumentContextToNotebookMetadata,
} from "./projectManager/utils/migrationUtils";
import { repairHtmlStructureArtifacts } from "./projectManager/utils/htmlStructureRepairMigration";
import { migrateBiblicaTranslationsCommand } from "./projectManager/utils/biblicaMigration/biblicaMigrationRunner";
import {
    forceResolveHtmlStructureAcrossProjectCommand,
    resolveHtmlStructureAcrossProjectCommand,
} from "./projectManager/utils/htmlStructureResolveAll";
import { initializeAudioProcessor } from "./utils/audioProcessor";
import { initializeAudioMerger } from "./utils/audioMerger";
import { initializeAudioExtractor } from "./utils/audioExtractor";
import { initializeAudioExporter } from "./exportHandler/audioExporter";
import {
    checkTools,
    getFallbackToolsNotice,
    getToolsEligibleForOptimization,
    getUnavailableTools,
    type OptimizedToolKey,
} from "./utils/toolsManager";
import {
    initToolPreferences,
    resetTemporaryBuiltinModesOnStartup,
    setNativeGitAvailable,
    getGitToolMode,
    getSqliteToolMode,
    getAudioToolMode,
} from "./utils/toolPreferences";
import { downloadFFmpeg } from "./utils/ffmpegManager";
import { updateNativeToolStatus } from "./utils/nativeToolStatus";
import { MissingToolsWarningProvider } from "./providers/MissingToolsWarning/MissingToolsWarningProvider";
import { cleanupOrphanedProjectFiles } from "./utils/fileUtils";
// markUserAsUpdatedInRemoteList is now called in performProjectUpdate before window reload
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const DEBUG_MODE = false;
function debug(...args: any[]): void {
    if (DEBUG_MODE) {
        console.log("[Extension]", ...args);
    }
}

export interface ActivationTiming {
    step: string;
    duration: number;
    startTime: number;
}

const activationTimings: ActivationTiming[] = [];
let currentStepTimer: NodeJS.Timeout | null = null;
let currentStepStartTime: number | null = null;
let currentStepName: string | null = null;
let lastStepEndTime: number | null = null;

function trackTiming(step: string, stepStartTime: number): number {
    const stepEndTime = globalThis.performance.now();
    const duration = stepEndTime - stepStartTime; // Duration of THIS step only

    activationTimings.push({ step, duration, startTime: stepStartTime });
    debug(`[Activation] ${step}: ${duration.toFixed(2)}ms`);

    // Stop any previous real-time timer
    if (currentStepTimer) {
        clearInterval(currentStepTimer);
        currentStepTimer = null;
    }

    // Update splash screen with latest timing information
    updateSplashScreenTimings(activationTimings);

    lastStepEndTime = stepEndTime;
    return stepEndTime; // Return the END time for the next step to use as its start time
}

function startRealtimeStep(stepName: string): number {
    const startTime = globalThis.performance.now();

    // Stop any previous timer
    if (currentStepTimer) {
        clearInterval(currentStepTimer);
    }

    currentStepName = stepName;
    currentStepStartTime = startTime;

    // Add initial timing entry
    activationTimings.push({ step: stepName, duration: 0, startTime });
    updateSplashScreenTimings(activationTimings);

    // Start real-time updates every 100ms
    currentStepTimer = setInterval(() => {
        if (currentStepStartTime && currentStepName) {
            const currentDuration = globalThis.performance.now() - currentStepStartTime;

            // Update the last timing entry with current duration
            const lastIndex = activationTimings.length - 1;
            if (lastIndex >= 0 && activationTimings[lastIndex].step === currentStepName) {
                activationTimings[lastIndex].duration = currentDuration;
                updateSplashScreenTimings(activationTimings);
            }
        }
    }, 100) as unknown as NodeJS.Timeout;

    return startTime;
}

function finishRealtimeStep(): number {
    if (currentStepTimer) {
        clearInterval(currentStepTimer);
        currentStepTimer = null;
    }

    if (currentStepStartTime && currentStepName) {
        const finalDuration = globalThis.performance.now() - currentStepStartTime;

        // Update the last timing entry with final duration
        const lastIndex = activationTimings.length - 1;
        if (lastIndex >= 0 && activationTimings[lastIndex].step === currentStepName) {
            activationTimings[lastIndex].duration = finalDuration;
            updateSplashScreenTimings(activationTimings);
            debug(`[Activation] ${currentStepName}: ${finalDuration.toFixed(2)}ms`);
        }
    }

    currentStepName = null;
    currentStepStartTime = null;

    return globalThis.performance.now();
}

/**
 * Pin-match gate: returns true when the running version of codex-editor does
 * not match the project's pinned version, meaning activation must halt at the
 * gate while the Conductor switches profiles.
 *
 * Reads pins via the Conductor's effective pin resolution (admin intent →
 * remote → local). The Conductor command is always available because
 * workbench contributions activate before extensions.
 */
async function failsPinMatchGate(activationStart: number): Promise<boolean> {
    const EXTENSION_ID = "project-accelerate.codex-editor-extension";

    // Ask the Conductor whether the pinned version is installed in the active
    // profile. Using getPinMismatches (which calls getInstalled()) rather than
    // checking the running extension version means dev extensions that shadow
    // the installed VSIX don't cause a false mismatch — the gate answers
    // "would the right version be running if there were no dev extension?"
    let mismatches: Array<{ extensionId: string; pinnedVersion: string; runningVersion: string | null }> | undefined;
    try {
        mismatches = await vscode.commands.executeCommand(
            "codex.conductor.getPinMismatches"
        );
    } catch {
        // Conductor command not available in older Codex builds
        return false;
    }
    if (!mismatches || mismatches.length === 0) return false;

    const myMismatch = mismatches.find(
        m => m.extensionId.toLowerCase() === EXTENSION_ID.toLowerCase()
    );
    if (!myMismatch) return false;

    console.log(`[Extension] Pin mismatch (conductor): installed=${myMismatch.runningVersion ?? "none"} != pinned=${myMismatch.pinnedVersion}. Halting at pin-match gate.`);
    trackTiming("Starting Project Synchronization (Version Pin Enforcement)", activationStart);
    return true;
}
let autoCompleteStatusBarItem: StatusBarItem;
// let commitTimeout: any;
// const COMMIT_DELAY = 5000; // Delay in milliseconds
let notebookMetadataManager: NotebookMetadataManager;
let authApi: FrontierAPI | undefined;
let savedTabLayout: any[] = [];
const TAB_LAYOUT_KEY = "codexEditor.tabLayout";
const FALLBACK_NOTICE_STATE_KEY = "codex.fallbackToolsNotice";
const FALLBACK_NOTICE_DISMISSALS = 10;

interface FallbackNoticeState {
    fallbackSignature: string;
    dismissalsRemaining: number;
}

async function prepareFallbackToolsNotice(
    context: vscode.ExtensionContext,
    toolCheckResult: Awaited<ReturnType<typeof checkTools>>,
    projectLoadedSuccessfully: boolean,
): Promise<string | null> {
    if (!projectLoadedSuccessfully) {
        return null;
    }

    const notice = getFallbackToolsNotice(toolCheckResult);
    const storageLocation = context.globalStorageUri.fsPath;
    const previousState = context.globalState.get<FallbackNoticeState>(FALLBACK_NOTICE_STATE_KEY);

    if (!notice) {
        await context.globalState.update(FALLBACK_NOTICE_STATE_KEY, undefined);
        console.info(
            `[FallbackToolsNotice] Cleared ${FALLBACK_NOTICE_STATE_KEY} in globalState ` +
            `(global storage: ${storageLocation})`,
        );
        return null;
    }

    if (previousState?.fallbackSignature !== notice) {
        const resetState: FallbackNoticeState = {
            fallbackSignature: notice,
            dismissalsRemaining: 0,
        };
        await context.globalState.update(FALLBACK_NOTICE_STATE_KEY, resetState);
        console.info(
            `[FallbackToolsNotice] Stored ${FALLBACK_NOTICE_STATE_KEY} in globalState ` +
            `(global storage: ${storageLocation}): ${JSON.stringify(resetState)}`,
        );
        return notice;
    }

    if (previousState.dismissalsRemaining > 0) {
        const nextState: FallbackNoticeState = {
            ...previousState,
            dismissalsRemaining: previousState.dismissalsRemaining - 1,
        };
        await context.globalState.update(FALLBACK_NOTICE_STATE_KEY, nextState);
        console.info(
            `[FallbackToolsNotice] Suppressed notice; stored ${FALLBACK_NOTICE_STATE_KEY} ` +
            `(global storage: ${storageLocation}): ${JSON.stringify(nextState)}`,
        );
        return null;
    }

    console.info(
        `[FallbackToolsNotice] Showing notice; stored ${FALLBACK_NOTICE_STATE_KEY} ` +
        `(global storage: ${storageLocation}): ${JSON.stringify(previousState)}`,
    );
    return notice;
}

async function snoozeFallbackNotice(
    context: vscode.ExtensionContext,
    notice: string,
): Promise<void> {
    const state: FallbackNoticeState = {
        fallbackSignature: notice,
        dismissalsRemaining: FALLBACK_NOTICE_DISMISSALS,
    };
    await context.globalState.update(FALLBACK_NOTICE_STATE_KEY, state);
    console.info(
        `[FallbackToolsNotice] Snoozed for ${FALLBACK_NOTICE_DISMISSALS} restarts; stored ${FALLBACK_NOTICE_STATE_KEY} ` +
        `(global storage: ${context.globalStorageUri.fsPath}): ${JSON.stringify(state)}`,
    );
}

async function applyOptimizedTools(
    context: vscode.ExtensionContext,
    tools: OptimizedToolKey[],
): Promise<void> {
    if (tools.length === 0) {
        return;
    }

    const { enableOptimizedTools } = await import("./utils/optimizedToolsManager");
    const result = await enableOptimizedTools(context, getAuthApi(), tools);
    const getToolLabel = (tool: OptimizedToolKey): string => ({
        sqlite: "Search",
        git: "Sync",
        ffmpeg: "Audio",
    }[tool]);
    const enabled = result.enabled.map(getToolLabel).join(", ");
    const failed = result.failed
        .map(({ tool, reason }) => `${getToolLabel(tool)} (${reason})`)
        .join(", ");

    if (result.failed.length === 0 && result.enabled.length > 0) {
        vscode.window.showInformationMessage(
            `Optimized tools enabled for ${enabled}.`,
        );
        return;
    }

    if (result.enabled.length > 0) {
        vscode.window.showWarningMessage(
            `Optimized tools enabled for ${enabled}; could not enable ${failed}.`,
        );
        return;
    }

    vscode.window.showErrorMessage(
        `Could not enable optimized tools: ${failed}.`,
    );
}

// Helper to save tab layout and persist to globalState
async function saveTabLayout(context: vscode.ExtensionContext) {
    const layout = vscode.window.tabGroups.all.map((group, groupIndex) => ({
        isActive: group.isActive,
        tabs: group.tabs.map((tab) => {
            // Try to get URI and viewType for all tab types
            let uri: string | undefined = undefined;
            let viewType: string | undefined = undefined;
            if ((tab as any).input) {
                uri =
                    (tab as any).input?.uri?.toString?.() ||
                    (tab as any).input?.resource?.toString?.();
                viewType = (tab as any).input?.viewType;
            }
            return {
                label: tab.label,
                uri,
                viewType,
                isActive: tab.isActive,
                isPinned: tab.isPinned,
                groupIndex,
            };
        }),
    }));
    savedTabLayout = layout;
    await context.globalState.update(TAB_LAYOUT_KEY, layout);
}

// Helper to restore tab layout from globalState
async function restoreTabLayout(context: vscode.ExtensionContext) {
    const layout = context.globalState.get<any[]>(TAB_LAYOUT_KEY) || [];
    // Collect tabs: open non-codex editors first, then codex editors sequentially
    const nonCodexOps: Array<() => Promise<void>> = [];
    const codexTabs: Array<{ uri: string; groupIndex: number; viewType: string; }> = [];

    for (const group of layout) {
        for (const tab of group.tabs) {
            if (!tab.uri) continue;
            const uriStr = tab.uri as string;
            const viewType = tab.viewType as string | undefined;
            const groupIndex = tab.groupIndex as number;

            if (viewType === "codex.cellEditor") {
                codexTabs.push({ uri: uriStr, groupIndex, viewType });
            } else {
                nonCodexOps.push(async () => {
                    try {
                        const uri = vscode.Uri.parse(uriStr);
                        // Check if file exists before trying to open
                        if (!(await fileExists(uri))) {
                            return; // Skip missing files
                        }

                        if (viewType && viewType !== "default") {
                            await vscode.commands.executeCommand(
                                "vscode.openWith",
                                uri,
                                viewType,
                                { viewColumn: groupIndex + 1 }
                            );
                        } else {
                            const doc = await vscode.workspace.openTextDocument(uri);
                            await vscode.window.showTextDocument(doc, groupIndex + 1);
                        }
                    } catch {
                        // Ignore missing files
                    }
                });
            }
        }
    }

    // Open all non-codex editors in parallel
    for (const op of nonCodexOps) {
        await op();
    }

    // Sort codex tabs so .source files open before .codex for the same basename
    codexTabs.sort((a, b) => {
        const aPath = a.uri.toLowerCase();
        const bPath = b.uri.toLowerCase();
        const aIsSource = aPath.endsWith(".source");
        const bIsSource = bPath.endsWith(".source");
        if (aIsSource !== bIsSource) return aIsSource ? -1 : 1;
        return aPath.localeCompare(bPath);
    });

    // Sequentially open Codex editors and wait for readiness
    const provider = CodexCellEditorProvider.getInstance();
    for (const tab of codexTabs) {
        try {
            const uri = vscode.Uri.parse(tab.uri);

            // Check if file exists before trying to open
            if (!(await fileExists(uri))) {
                continue; // Skip missing files
            }

            await vscode.commands.executeCommand(
                "vscode.openWith",
                uri,
                tab.viewType,
                { viewColumn: tab.groupIndex + 1 }
            );

            if (provider) {
                // Wait for the specific webview to be ready (with timeout)
                await provider.waitForWebviewReady(tab.uri, 4000);
            }
        } catch {
            // Ignore missing files
        }
        // Yield to allow controllerchange to settle between openings
        await new Promise((r) => setTimeout(r, 10));
    }
    // Optionally, focus the previously active tab/group
    // Clear the saved layout after restore
    await context.globalState.update(TAB_LAYOUT_KEY, undefined);
}

export async function activate(context: vscode.ExtensionContext) {
    registerPinPolicyCommands(context);
    try {
        if (!await prepareProjectPinsForActivation()) { return; }
    } catch (error) {
        void vscode.window.showErrorMessage(`Project pin preparation failed: ${String(error)}`);
        return;
    }
    const activationStart = globalThis.performance.now();

    // Ensure OS temp directory exists in test/web environments (mock FS may not have /tmp)
    try {
        const tmp = os.tmpdir();
        const tmpUri = vscode.Uri.file(tmp);
        await vscode.workspace.fs.createDirectory(tmpUri);
    } catch (e) {
        console.warn("[Extension] Could not ensure temp directory exists:", e);
    }

    initToolPreferences(context);
    await resetTemporaryBuiltinModesOnStartup();

    // Clear the stream-only video session cache (stored outside the project) so
    // "Loaded" videos re-stream after a reload, like the in-memory audio cache.
    try {
        const { clearVideoStreamCache } = await import("./utils/videoStreamCache");
        await clearVideoStreamCache(context);
    } catch (e) {
        console.warn("[Extension] Could not clear video stream cache:", e);
    }

    // Per-user audio preferences (autoDownloadAudioOnOpen,
    // autoRecordOnMicClick, recordingCountdownSeconds) live in globalState.
    // Initialize before any provider reads them; the per-workspace migration
    // runs lazily below.
    initializeGlobalUserSettings(context);

    // Construct the singleton cellId state store (file-backed under
    // globalStorageUri). Must run before providers register so that any
    // subsequent initializeStateStore() calls inside providers reuse the
    // same instance.
    try {
        await initializeStateStore(context);
    } catch (e) {
        console.error("[Extension] Failed to initialize cellId state store:", e);
    }

    // Issue #984: copy legacy per-user audio prefs from the git-synced
    // localProjectSettings.json into per-user globalState (first project
    // wins per machine) and strip the keys so they stop syncing.
    try {
        const folders = vscode.workspace.workspaceFolders ?? [];
        for (const folder of folders) {
            await migrateAudioSettingsFromLocalProject(folder.uri);
        }
    } catch (e) {
        console.warn(
            "[Extension] Failed to migrate per-user audio settings from local project settings:",
            e
        );
    }

    // One-shot cleanup of orphaned rows inside the project-accelerate.shared-state-store
    // extension's globalState. Historically codex-editor wrote `sourceCellMap` (full
    // source-cell content keyed by reference) and `cellId` to that store; the writers
    // were removed long ago (sourceCellMap in 0.6.1, cellId in the local-store
    // migration), but the data has been sitting in state.vscdb ever since, triggering
    // the mainThreadStorage >5 MB warning and bloating activation memory.
    //
    // The flag lives in globalStorageUri/migrations.json so the cleanup runs exactly
    // once per machine (and retries on the next activation if it threw). The ID is
    // bumped to V2 because V1 only wiped `cellId` (negligible) and missed the real
    // offender, `sourceCellMap`.
    try {
        await runOnce(context, "sharedStateStoreOrphanCleanupV2", async () => {
            const ext = vscode.extensions.getExtension("project-accelerate.shared-state-store");
            if (!ext) return;
            const api = await ext.activate();
            if (!api || typeof api.updateStoreState !== "function") return;
            // Setting value to undefined causes the underlying
            // globalState.update(key, undefined) to delete the key from the row.
            const orphanKeys = ["cellId", "sourceCellMap"] as const;
            for (const key of orphanKeys) {
                try {
                    api.updateStoreState({ key, value: undefined });
                } catch (innerErr) {
                    console.warn(
                        `[Extension] Failed to wipe '${key}' from shared-state-store:`,
                        innerErr
                    );
                }
            }
        });
    } catch (e) {
        console.warn(
            "[Extension] sharedStateStoreOrphanCleanupV2 cleanup failed; will retry on next activation.",
            e
        );
    }

    // Save tab layout and close all editors before showing splash screen
    try {
        await saveTabLayout(context);
        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    } catch (e) {
        console.error("Error saving/closing tabs before splash screen:", e);
    }

    // Initialize audio utilities with the extension context so they can
    // resolve the extension-owned FFmpeg binary path on demand.
    initializeAudioProcessor(context);
    initializeAudioMerger(context);
    initializeAudioExtractor(context);
    initializeAudioExporter(context);

    // Register and show splash screen immediately before anything else
    try {
        // Register splash screen as the very first action
        const splashStart = activationStart;
        registerSplashScreenProvider(context);
        showSplashScreen(activationStart);
        trackTiming("Initializing Splash Screen", splashStart);
    } catch (error) {
        console.error("Error showing splash screen:", error);
        // Continue with activation even if splash screen fails
    }

    // Check for metadata.json early — this determines if we're in a Codex project
    const workspaceFolders = vscode.workspace.workspaceFolders;
    let metadataExists = false;
    if (workspaceFolders && workspaceFolders.length > 0) {
        const metadataUri = vscode.Uri.joinPath(workspaceFolders[0].uri, "metadata.json");
        try {
            await vscode.workspace.fs.stat(metadataUri);
            metadataExists = true;
        } catch {
            metadataExists = false;
        }
    }

    // Pin-match gate: before heavy initialization, halt if our running version
    // doesn't match the project's pin so the Conductor can switch profiles.
    if (!EXTENSION_PIN_POLICY.ignoreProjectPins && metadataExists && await failsPinMatchGate(activationStart)) {
        updateSplashScreenSync(0, "Applying extension version pins...");
        return;
    }

    let stepStart = activationStart;

    try {
        // Configure editor layout
        const layoutStart = globalThis.performance.now();
        // Use maximizeEditorHideSidebar directly to create a clean, focused editor experience on startup
        // note: there may be no active editor yet, so we need to see if the welcome view is needed initially
        await vscode.commands.executeCommand("workbench.action.maximizeEditorHideSidebar");
        stepStart = trackTiming("Configuring Editor Layout", layoutStart);

        // Setup pre-activation commands
        const preCommandsStart = globalThis.performance.now();
        await executeCommandsBefore(context);
        stepStart = trackTiming("Setting up Pre-activation Commands", preCommandsStart);

        // Initialize metadata manager
        const metadataStart = globalThis.performance.now();
        notebookMetadataManager = NotebookMetadataManager.getInstance(context);
        await notebookMetadataManager.initialize();
        stepStart = trackTiming("Loading Project Metadata", metadataStart);

        // Comments migration is now manual via command palette: "Codex: Migrate Legacy Comments"
        // Repair still runs at startup to fix any corrupted data
        const migrationStart = globalThis.performance.now();
        if (metadataExists && workspaceFolders) {
            try {
                const commentsFilePath = vscode.Uri.joinPath(workspaceFolders[0].uri, ".project", "comments.json");
                CommentsMigrator.repairExistingCommentsFile(commentsFilePath, true).catch(() => {
                    // Silent fallback - don't block startup if repair fails
                });
            } catch (error) {
                console.error("[Extension] Error during startup comments repair:", error);
            }
        }
        stepStart = trackTiming("Repairing Comments", migrationStart);

        // Initialize Frontier API first - needed before startup flow.
        // This is a realtime step because frontier-auth downloads the Git runtime
        // on first activation, which can take significant time on slow connections.
        startRealtimeStep("Downloading Git Runtime");
        const extension = await waitForExtensionActivation(
            "frontier-rnd.frontier-authentication",
            120_000, // 2 minutes — the Git binary download can be slow
        );
        if (extension?.isActive) {
            authApi = extension.exports;
        }
        const gitAvailable = authApi?.isGitBinaryAvailable?.() ?? false;
        setNativeGitAvailable(gitAvailable);
        const gitMode = getGitToolMode();
        const effectiveBackend = gitMode === "builtin" ? "isomorphic-git (forced)" : gitAvailable ? "dugite (native)" : "isomorphic-git (no binary)";
        console.log(`[codex] Git backend mode: ${gitMode}, effective: ${effectiveBackend}`);
        stepStart = finishRealtimeStep();

        // If metadata.json is missing but the workspace has a .git with a remote,
        // try to recover metadata.json from git history / remote.
        if (!metadataExists && workspaceFolders && workspaceFolders.length > 0) {
            const recoveryStart = globalThis.performance.now();
            try {
                const wsPath = workspaceFolders[0].uri.fsPath;
                const gitFolderUri = vscode.Uri.joinPath(workspaceFolders[0].uri, ".git");
                await vscode.workspace.fs.stat(gitFolderUri);

                const { listRemotes } = await import("./utils/dugiteGit");
                const remotes = await listRemotes(wsPath);
                if (remotes.length > 0) {
                    const { recoverMetadataFromGit } = await import("./projectManager/utils/projectUtils");
                    const recovered = await recoverMetadataFromGit(wsPath);
                    if (recovered) {
                        metadataExists = true;
                        console.log("[Extension] Recovered metadata.json from git — startup flow will handle UI");
                    } else {
                        console.warn(
                            "[Extension] metadata.json is missing and could not be recovered from the remote repository. " +
                            "The startup flow will prompt the user to re-create the project configuration."
                        );
                    }
                }
            } catch {
                // No .git folder or git binary unavailable — skip recovery
            }
            trackTiming("Metadata Recovery Check", recoveryStart);
        }

        // Ensure git repo exists and config files are up-to-date.
        // If metadata.json exists but .git doesn't (e.g., project created while git was
        // unavailable), auto-initialize git now that the binary may be available.
        const gitConfigStart = globalThis.performance.now();
        if (metadataExists) {
            try {
                const { ensureGitRepoInitialized, ensureGitConfigsAreUpToDate } = await import("./projectManager/utils/projectUtils");
                await ensureGitRepoInitialized();
                await ensureGitConfigsAreUpToDate();
                console.log("[Extension] Git configuration files updated on startup");
            } catch (error) {
                console.error("[Extension] Error updating git config files on startup:", error);
            }
        }
        stepStart = trackTiming("Updating Git Configuration", gitConfigStart);

        // Run independent initialization steps in parallel (excluding auth which is needed by startup flow)
        const parallelInitStart = globalThis.performance.now();
        await Promise.all([
            // Register project manager first to ensure it's available
            registerProjectManager(context),
            // Register welcome view provider
            registerWelcomeViewProvider(context),
        ]);
        stepStart = trackTiming("Setting up Basic Components", parallelInitStart);

        // Register startup flow commands after auth is available
        const startupStart = globalThis.performance.now();
        await registerStartupFlowCommands(context);
        registerPreflightCommand(context);

        // Register remote updating commands (for admins to force project updating)
        const { registerRemoteUpdatingCommands } = await import("./commands/remoteUpdatingCommands");
        registerRemoteUpdatingCommands(context);

        // Register project swap commands (for instance admins to swap repositories)
        const { registerProjectSwapCommands } = await import("./commands/projectSwapCommands");
        registerProjectSwapCommands(context);

        stepStart = trackTiming("Configuring Startup Workflow", startupStart);

        // Check connectivity once so we can skip network-dependent downloads when offline.
        const networkAvailable = await isOnline();
        if (!networkAvailable) {
            console.log("[Extension] Offline — will skip tool downloads and use cached binaries if available");
        }

        // Set up the SQLite backend.
        // Always try to load the native binary (so it's available if the user
        // toggles back to "auto"). Then, if the preference is "builtin" OR if
        // native failed, also initialize fts5-sql-bundle so the active backend
        // is ready to go.
        const sqliteBinaryStart = globalThis.performance.now();
        const sqliteMode = getSqliteToolMode();
        let nativeLoaded = false;
        try {
            const binaryPath = await ensureSqliteNativeBinary(context);
            if (binaryPath) {
                initNativeSqlite(binaryPath);
                console.log("[SQLite] Native module initialized successfully");
                nativeLoaded = true;
            }
        } catch (nativeError: any) {
            console.warn("[SQLite] Failed to set up native binary:", nativeError?.message || nativeError);
        }

        if (sqliteMode === "builtin" || !nativeLoaded) {
            try {
                await initFts5Sqlite(context);
                const reason = sqliteMode === "builtin" ? "user preference" : "native unavailable";
                console.log(`[SQLite] fts5-sql-bundle (WASM) initialized (${reason})`);
            } catch (fallbackError: any) {
                if (!nativeLoaded) {
                    console.error("[SQLite] Both native and fts5 fallback failed:", fallbackError?.message || fallbackError);
                } else {
                    console.warn("[SQLite] fts5-sql-bundle init failed (native available as fallback):", fallbackError?.message || fallbackError);
                }
            }
        }
        stepStart = trackTiming("Setting up search tools", sqliteBinaryStart);

        // Download FFmpeg if not already present.
        // downloadFFmpeg checks local cache first, only
        // hitting the network if the binary isn't present on disk.
        const audioToolsStart = globalThis.performance.now();
        try {
            updateSplashScreenSync(0, "Setting up audio tools...");
            await downloadFFmpeg(context);
        } catch (error) {
            if (!networkAvailable) {
                console.log("[Extension] Offline — audio tools not cached locally, audio features unavailable until online");
            } else {
                console.error("[Extension] Error downloading audio tools:", error);
            }
        }
        stepStart = trackTiming("Setting up audio tools", audioToolsStart);

        // Run a fresh tool availability check after all download attempts
        const toolCheckStart = globalThis.performance.now();
        let toolCheckResult: Awaited<ReturnType<typeof checkTools>>;
        let unavailableTools: string[];
        try {
            toolCheckResult = await checkTools(context, authApi);
            unavailableTools = getUnavailableTools(toolCheckResult);
        } catch (error) {
            console.error("[Extension] checkTools() threw unexpectedly:", error);
            toolCheckResult = {
                git: false,
                nativeGitAvailable: false,
                sqlite: false,
                nativeSqliteAvailable: false,
                ffmpeg: false,
                platformUnsupported: { git: false, sqlite: false, ffmpeg: false },
                nativePlatformSupported: { git: false, sqlite: false, ffmpeg: false },
            };
            unavailableTools = getUnavailableTools(toolCheckResult);
        }
        stepStart = trackTiming("Checking tool availability", toolCheckStart);

        if (metadataExists && workspaceFolders?.[0]) {
            try {
                await updateNativeToolStatus(
                    workspaceFolders[0].uri,
                    toolCheckResult,
                    authApi,
                );
            } catch (error) {
                console.warn("[Extension] Could not update native tool status in metadata:", error);
            }
        }

        const toolState = (nativeAvailable: boolean, mode: string): string => {
            const forced = mode === "force-builtin";
            const builtin = mode === "builtin";
            if (nativeAvailable && !builtin && !forced) return "native";
            if (nativeAvailable && forced)             return "available but forced to fallback";
            if (nativeAvailable && builtin)            return "available but using fallback";
            if (!nativeAvailable && forced)            return "missing and forced to fallback";
            /* !nativeAvailable && (auto | builtin) */ return "missing and using fallback";
        };
        console.info(
            `[Extension] Tools status — ` +
            `git: ${toolState(toolCheckResult.nativeGitAvailable, getGitToolMode())}, ` +
            `sqlite: ${toolState(toolCheckResult.nativeSqliteAvailable, getSqliteToolMode())}, ` +
            `ffmpeg: ${toolState(toolCheckResult.ffmpeg, getAudioToolMode())}`
        );

        // We used to display a blocking "Missing Tools" webview at this point
        // whenever any tool failed to download. That startup interruption is
        // now suppressed for all tools: the extension continues with its
        // fallback implementations (isomorphic-git for sync, fts5 WASM for
        // sqlite, wavUtils for audio) and the user can inspect or retry via
        // the "Tools Status" command in the command palette at any time.
        if (unavailableTools.length > 0) {
            console.warn(
                "[Extension] Unavailable tools after download attempts (continuing with fallbacks):",
                unavailableTools.join(", ")
            );
        }

        // Critical guard: if sqlite is genuinely broken (neither the native
        // binary nor the fts5 WASM fallback is ready), the extension cannot
        // function. Surface a lightweight notification and abort activation
        // rather than silently producing a broken editor.
        if (!toolCheckResult.sqlite) {
            console.error(
                "[Extension] SQLite is unavailable (both native and fts5 fallback failed) — aborting activation"
            );
            vscode.window.showErrorMessage(
                "Codex could not initialize its search backend. Open the Command Palette and run \"Status\" to view tool status and retry the download.",
                "View Tools Status"
            ).then((choice) => {
                if (choice === "View Tools Status") {
                    vscode.commands.executeCommand("codex-editor.openToolsStatus");
                }
            });
            return;
        }

        // Check for pending update (swap) downloads (after workspace is ready)
        if (workspaceFolders && workspaceFolders.length > 0) {
            checkPendingSwapDownloads(workspaceFolders[0].uri).catch(err => {
                console.error("[Extension] Error checking pending update (swap) downloads:", err);
            });
        }

        vscode.workspace.getConfiguration().update("workbench.startupEditor", "none", true);

        // Initialize extension based on workspace state
        const pendingOpenSourceUploader = context.globalState.get<boolean>("pendingOpenSourceUploader");
        const workspaceStart = globalThis.performance.now();
        if (workspaceFolders && workspaceFolders.length > 0) {
            if (!vscode.workspace.isTrusted) {

                vscode.window
                    .showWarningMessage(
                        "This workspace needs to be trusted before Codex Editor can fully activate.",
                        "Trust Workspace"
                    )
                    .then((selection) => {
                        if (selection === "Trust Workspace") {
                            vscode.commands.executeCommand("workbench.action.trustWorkspace");
                        }
                    });
                return;
            }

            // Check for pending project creation after reload
            const pendingCreate = context.globalState.get("pendingProjectCreate");
            if (pendingCreate) {
                const pendingName = context.globalState.get<string>("pendingProjectCreateName");
                const pendingProjectId = context.globalState.get<string>("pendingProjectCreateId");
                const pendingSourceLangStr = context.globalState.get<string>("pendingProjectCreateSourceLanguage");
                const pendingTargetLangStr = context.globalState.get<string>("pendingProjectCreateTargetLanguage");
                const pendingCategory =
                    context.globalState.get<string>("pendingProjectCreateCategory") || "Translation";
                console.debug("[Extension] Resuming project creation for:", pendingName, "with projectId:", pendingProjectId);

                // Clear flags immediately to prevent re-triggering on subsequent reloads
                await context.globalState.update("pendingProjectCreate", undefined);
                await context.globalState.update("pendingProjectCreateName", undefined);
                await context.globalState.update("pendingProjectCreateId", undefined);
                await context.globalState.update("pendingProjectCreateSourceLanguage", undefined);
                await context.globalState.update("pendingProjectCreateTargetLanguage", undefined);
                await context.globalState.update("pendingProjectCreateCategory", undefined);
                await context.globalState.update("pendingOpenSourceUploader", undefined);

                // Only create the project if metadata.json doesn't already exist.
                // A stale pendingProjectCreate flag (e.g. from a failed folder creation or
                // multi-window race) should NOT re-trigger creation on an existing project.
                const pendingMetadataUri = vscode.Uri.joinPath(workspaceFolders[0].uri, "metadata.json");
                let pendingMetadataExists = false;
                try {
                    await vscode.workspace.fs.stat(pendingMetadataUri);
                    pendingMetadataExists = true;
                } catch {
                    // metadata.json doesn't exist, safe to create
                }

                if (pendingMetadataExists) {
                    console.debug("[Extension] Skipping pending project creation — metadata.json already exists (stale flag)");
                } else {
                    try {
                        const { createNewProject } = await import("./utils/projectCreationUtils/projectCreationUtils");
                        const sourceLanguage = pendingSourceLangStr ? JSON.parse(pendingSourceLangStr) : undefined;
                        const targetLanguage = pendingTargetLangStr ? JSON.parse(pendingTargetLangStr) : undefined;
                        await createNewProject({
                            projectName: pendingName,
                            projectId: pendingProjectId,
                            sourceLanguage,
                            targetLanguage,
                            projectCategory: pendingCategory,
                        });

                        if (sourceLanguage?.refName && targetLanguage?.refName) {
                            const workspaceUri = workspaceFolders[0].uri;
                            import("./copilotSettings/copilotSettings").then(({ generateChatSystemMessage }) =>
                                generateChatSystemMessage(sourceLanguage, targetLanguage, workspaceUri).then(async (msg) => {
                                    if (msg) {
                                        const { MetadataManager } = await import("./utils/metadataManager");
                                        await MetadataManager.setChatSystemMessage(msg, workspaceUri);
                                        console.debug("[Extension] Pre-generated chat system message during project creation");
                                    }
                                })
                            ).catch((err) => {
                                console.debug("[Extension] Background system message generation failed (non-critical):", err);
                            });
                        }
                    } catch (error) {
                        console.error("Failed to resume project creation:", error);
                        vscode.window.showErrorMessage("Failed to create project after reload.");
                    }
                }

                // Re-check metadataExists after pending project creation so downstream
                // initialization (indexes, backtranslation commands, etc.) uses the correct value.
                if (!metadataExists) {
                    const freshMetadataUri = vscode.Uri.joinPath(workspaceFolders[0].uri, "metadata.json");
                    try {
                        await vscode.workspace.fs.stat(freshMetadataUri);
                        metadataExists = true;
                    } catch {
                        // still doesn't exist
                    }
                }

                // The Startup Flow panel may have opened (via preflight) before the
                // pending project was created, leaving it stuck on the "Restore
                // Project Configuration" screen with stale state.  Tell it to
                // re-read metadata.json and auto-close if the project is now ready.
                vscode.commands.executeCommand("codex-project-manager.refreshStartupFlowState");
            }

            const metadataUri = vscode.Uri.joinPath(workspaceFolders[0].uri, "metadata.json");

            if (metadataExists) {
                // Ensure all installed extension versions are recorded in metadata
                // This handles: 1) Adding missing versions (e.g., frontierAuthentication added after project creation)
                //               2) Updating to newer versions (never downgrades)
                try {
                    await MetadataManager.ensureExtensionVersionsRecorded(workspaceFolders[0].uri);
                } catch (error) {
                    console.warn("[Extension] Error ensuring extension version requirements:", error);
                }

                try {
                    await MetadataManager.ensureCurrentUserVersionRecorded(workspaceFolders[0].uri);
                } catch (error) {
                    console.warn("[Extension] Error recording user codex version:", error);
                }
            }

            trackTiming("Initializing Workspace", workspaceStart);

            await initializeExtension(context, metadataExists);

            // Ensure local project settings exist when a Codex project is open
            if (metadataExists) {
                try {
                    // Only ensure settings once a repo is fully initialized (avoid during clone checkout)
                    try {
                        const projectUri = workspaceFolders[0].uri;
                        const gitDir = vscode.Uri.joinPath(projectUri, ".git");
                        await vscode.workspace.fs.stat(gitDir);
                        const { afterProjectDetectedEnsureLocalSettings } = await import("./projectManager/utils/projectUtils");
                        await afterProjectDetectedEnsureLocalSettings(projectUri);
                    } catch {
                        // No .git yet; skip until project is fully initialized/opened
                    }
                } catch (e) {
                    console.warn("[Extension] Failed to ensure local project settings exist:", e);
                }
            }

            if (!metadataExists) {
                const watchStart = globalThis.performance.now();
                await watchForInitialization(context, metadataUri);
                trackTiming("Watching for Initialization", watchStart);
            }
        } else {
            vscode.commands.executeCommand("codex-project-manager.showProjectOverview");
            trackTiming("Initializing Workspace", workspaceStart);
        }

        // Register remaining components in parallel
        const coreComponentsStart = globalThis.performance.now();

        if (metadataExists) {
            registerBacktranslationCommands(context);
        }
        await Promise.all([
            registerProviders(context),
            registerCommands(context),
        ]);

        // Register metadata commands for frontier-authentication to call
        // This implements the "single writer" principle - only codex-editor writes to metadata.json
        registerMetadataCommands(context);

        // Initialize A/B testing registry (always-on)
        initializeABTesting();

        // If this activation follows a "create for upload" project creation, open the source uploader
        if (pendingOpenSourceUploader) {
            await vscode.commands.executeCommand("codex-project-manager.openSourceUpload");
        }

        // Track total time for core components
        stepStart = trackTiming("Loading Core Components", coreComponentsStart);

        // Initialize status bar
        const statusBarStart = globalThis.performance.now();
        autoCompleteStatusBarItem = vscode.window.createStatusBarItem(
            vscode.StatusBarAlignment.Right,
            100
        );
        autoCompleteStatusBarItem.text = "$(sync~spin) Auto-completing...";
        autoCompleteStatusBarItem.hide();
        context.subscriptions.push(autoCompleteStatusBarItem);

        if (!toolCheckResult.git) {
            const gitStatusBarItem = vscode.window.createStatusBarItem(
                vscode.StatusBarAlignment.Left,
                0
            );
            gitStatusBarItem.text = "$(warning) Offline (missing sync tools)";
            gitStatusBarItem.tooltip =
                "Git sync tools could not be downloaded. Sync and collaboration features are unavailable. Download the Codex application from codexeditor.app for full support.";
            gitStatusBarItem.backgroundColor = new vscode.ThemeColor(
                "statusBarItem.warningBackground"
            );
            gitStatusBarItem.show();
            context.subscriptions.push(gitStatusBarItem);
        }

        stepStart = trackTiming("Initializing Status Bar", statusBarStart);

        // Show activation summary
        const totalDuration = globalThis.performance.now() - activationStart;
        // Don't add "Total Activation Time" to timings array since it's already calculated above
        debug(`[Activation] Total Activation Time: ${totalDuration.toFixed(2)}ms`);

        // Sort timings by duration (descending) and format the message
        const sortedTimings = [...activationTimings].sort((a, b) => b.duration - a.duration);
        const summaryMessage = [
            `Codex Editor activated in ${totalDuration.toFixed(2)}ms`,
            "",
            "Top 5 longest steps:",
            ...sortedTimings.slice(0, 5).map((t) => `${t.step}: ${t.duration.toFixed(2)}ms`),
        ].join("\n");

        console.info(summaryMessage);

        // Only run migrations in actual Codex projects — they write completion flags
        // to .vscode/settings.json even when no project files exist
        if (metadataExists) {
            // NOTE: migration_chatSystemMessageSetting() now runs BEFORE sync (see line ~768)
            await temporaryMigrationScript_checkMatthewNotebook();
            await migration_changeDraftFolderToFilesFolder();
            await migration_lineNumbersSettings(context);
            await migration_moveTimestampsToMetadataData(context);
            await migration_promoteCellTypeToTopLevel(context);
            await migration_editHistoryFormat(context);
            await migration_addImporterTypeToMetadata(context);
            await migration_hoistDocumentContextToNotebookMetadata(context);
            await migration_addMilestoneCells(context);
            await migration_reorderMisplacedParatextCells(context);
            await migration_addGlobalReferences(context);
            await migration_cellIdsToUuid(context);
            await migration_recoverTempFilesAndMergeDuplicates(context);

            // One-shot audio metadata schema migrations (currently: v1 backfills
            // `selectedAudioId`/`selectionTimestamp` on legacy pre-Aug-18-2025
            // cells). Gated by `audioSchemaVersion` in `localProjectSettings.json`
            // (per-machine, gitignored), so this is a no-op on already-migrated
            // machines.
            try {
                const wf = vscode.workspace.workspaceFolders?.[0];
                if (wf) {
                    const { runAudioSchemaMigrationsForWorkspace } = await import("./utils/audioAttachmentsMigrationUtils");
                    await runAudioSchemaMigrationsForWorkspace(wf);
                }
            } catch (err) {
                console.error("[extension] runAudioSchemaMigrationsForWorkspace failed:", err);
            }
        }

        // Remove leftover files from features that have been removed
        await cleanupOrphanedProjectFiles();

        // After migrations complete, trigger sync directly
        // (All migrations have finished executing since they're awaited sequentially)
        let projectLoadedSuccessfully = false;
        try {
            const hasCodexProject = await checkIfProjectIsInitialized();
            if (hasCodexProject) {
                const workspaceFolderPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

                const { ensureGitDisabledInSettings, validateAndFixProjectMetadata } = await import("./projectManager/utils/projectUtils");
                await ensureGitDisabledInSettings();
                debug("✅ [PRE-SYNC] Disabled VS Code Git before sync operations");

                // Auto-fix metadata structure (scope, name) on startup
                try {
                    if (vscode.workspace.workspaceFolders?.[0]) {
                        await validateAndFixProjectMetadata(vscode.workspace.workspaceFolders[0].uri);
                        debug("✅ [PRE-SYNC] Validated and fixed project metadata structure");
                    }
                } catch (e) {
                    console.error("Error validating metadata on startup:", e);
                }

                const authApi = getAuthApi();
                if (authApi && typeof (authApi as any).getAuthStatus === "function") {
                    const authStatus = authApi.getAuthStatus();
                    if (authStatus.isAuthenticated) {
                        // Validate and fix projectId/projectName AFTER migrations complete
                        // This ensures projectName updates aren't overwritten by migrations
                        const workspaceFolders = vscode.workspace.workspaceFolders;
                        if (workspaceFolders && workspaceFolders.length > 0) {
                            try {
                                const { validateAndFixProjectId } = await import("./utils/projectIdValidator");
                                await validateAndFixProjectId(workspaceFolders[0].uri);
                            } catch (validationError) {
                                console.error("[Extension] Error validating projectId after migrations:", validationError);
                            }
                        }

                        // Check if this is an update workspace
                        const pendingUpdateSync = context.globalState.get<any>("codex.pendingUpdateSync");
                        const isUpdateWorkspace =
                            !!pendingUpdateSync &&
                            typeof pendingUpdateSync.projectPath === "string" &&
                            typeof workspaceFolderPath === "string" &&
                            path.normalize(pendingUpdateSync.projectPath) === path.normalize(workspaceFolderPath);

                        const syncManager = SyncManager.getInstance();
                        if (isUpdateWorkspace && pendingUpdateSync?.commitMessage) {
                            await syncManager.executeSync(String(pendingUpdateSync.commitMessage), true, context, false);
                            await context.globalState.update("codex.pendingUpdateSync", undefined);
                            if (pendingUpdateSync?.showSuccessMessage) {
                                const projectName = pendingUpdateSync?.projectName || "Project";
                                const backupFileName = pendingUpdateSync?.backupFileName;
                                vscode.window.showInformationMessage(
                                    backupFileName
                                        ? `Project "${projectName}" has been updated and synced successfully! Backup saved to: ${backupFileName}`
                                        : `Project "${projectName}" has been updated and synced successfully!`
                                );
                            }
                        } else {
                            await syncManager.executeSync("Initial workspace sync", true, context, false);
                        }
                    }
                }
                projectLoadedSuccessfully = true;
            }
        } catch (error) {
            console.error("❌ [POST-MIGRATIONS] Error triggering sync after migrations:", error);
        }

        const fallbackToolsNotice = await prepareFallbackToolsNotice(
            context,
            toolCheckResult,
            projectLoadedSuccessfully,
        );
        const optimizedToolKeys = getToolsEligibleForOptimization(toolCheckResult)
            .filter((tool) => tool !== "git" || !!getAuthApi()?.retryGitBinaryDownload);
        const postActivationStart = globalThis.performance.now();
        await executeCommandsAfter(context, fallbackToolsNotice, optimizedToolKeys);
        trackTiming("Running Post-activation Tasks", postActivationStart);

        // Register update commands and check for updates (non-blocking)
        registerUpdateCommands(context);

        // Version checking removed from this extension

        // Don't close splash screen yet - we still have sync operations to show
        // The splash screen will be closed after all operations complete
    } catch (error) {
        console.error("Error during extension activation:", error);
        vscode.window.showErrorMessage(`Failed to activate Codex Editor: ${error}`);
    }

    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor.openCellLabelImporter", () =>
            openCellLabelImporter(context)
        )
    );
    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor.openCodexMigrationTool", () =>
            openCodexMigrationTool(context)
        )
    );
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.repairHtmlStructureArtifacts",
            repairHtmlStructureArtifacts
        )
    );
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.migrateBiblicaTranslations",
            async () => {
                let author = "anonymous";
                try {
                    const userInfo = await getAuthApi()?.getUserInfo();
                    author = userInfo?.username || author;
                } catch {
                    // Fall back to anonymous when not signed in.
                }
                await migrateBiblicaTranslationsCommand(author);
            }
        )
    );
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.resolveHtmlStructureAcrossProject",
            async () => {
                let author = "anonymous";
                try {
                    const userInfo = await getAuthApi()?.getUserInfo();
                    author = userInfo?.username || author;
                } catch {
                    // Fall back to anonymous when not signed in.
                }
                await resolveHtmlStructureAcrossProjectCommand(author);
            }
        )
    );
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.forceResolveHtmlStructureAcrossProject",
            async () => {
                let author = "anonymous";
                try {
                    const userInfo = await getAuthApi()?.getUserInfo();
                    author = userInfo?.username || author;
                } catch {
                    // Fall back to anonymous when not signed in.
                }
                await forceResolveHtmlStructureAcrossProjectCommand(author);
            }
        )
    );
    let toolsStatusProvider: MissingToolsWarningProvider | undefined;
    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor.openToolsStatus", async () => {
            if (!toolsStatusProvider) {
                toolsStatusProvider = new MissingToolsWarningProvider(context, () => {
                    toolsStatusProvider = undefined;
                });
            }
            await toolsStatusProvider.showToolsStatus();
        })
    );
    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor.advancedToolSettings", async () => {
            if (!toolsStatusProvider) {
                return;
            }
            toolsStatusProvider.enableReinstallMode();
        })
    );

    // Command: Migrate validations for user edits across project
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.migrateValidationsForUserEdits",
            async () => {
                await migration_addValidationsForUserEdits();
            }
        )
    );

    // Command: Fix verse range labels and positions (manual migration, not run by default)
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.runVerseRangeLabelsAndPositionsMigration",
            async () => {
                try {
                    await migration_verseRangeLabelsAndPositions();
                } catch (error) {
                    const msg = error instanceof Error ? error.message : String(error);
                    console.error("Verse range migration failed:", error);
                    await vscode.window.showErrorMessage(
                        `Verse range migration failed: ${msg}`
                    );
                }
            }
        )
    );

    // Command: Recover missing merged children (one-off recovery for the resolver
    // tie-break bug; idempotent and prompts before writing).
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.recoverMissingMergedChildren",
            async () => {
                try {
                    await migration_recoverMissingMergedChildren();
                } catch (error) {
                    const msg = error instanceof Error ? error.message : String(error);
                    console.error("Missing merged children recovery failed:", error);
                    await vscode.window.showErrorMessage(
                        `Missing merged children recovery failed: ${msg}`
                    );
                }
            }
        )
    );

    // Command: Merge duplicate cells (manual, on-demand). Normalizes legacy cell ids to
    // their canonical UUID form and merges duplicate cells across all notebooks. Not gated
    // by the run-once migration flag, so it can repair legacy/UUID paratext twins that have
    // re-appeared via sync. Idempotent — safe to run any time.
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.mergeDuplicateCells",
            async () => {
                try {
                    const { filesScanned, filesChanged } =
                        await mergeDuplicateCellsAcrossWorkspace();
                    if (filesChanged > 0) {
                        await vscode.window.showInformationMessage(
                            `Merged duplicate cells: updated ${filesChanged} of ${filesScanned} file(s). Reload the window if an editor still shows duplicates.`
                        );
                    } else {
                        await vscode.window.showInformationMessage(
                            `No duplicate cells found (${filesScanned} file(s) checked).`
                        );
                    }
                } catch (error) {
                    const msg = error instanceof Error ? error.message : String(error);
                    console.error("Merge duplicate cells failed:", error);
                    await vscode.window.showErrorMessage(`Merge duplicate cells failed: ${msg}`);
                }
            }
        )
    );

    // Command: Repair verse-range duplication (one-off recovery for issue #848 — verse-RANGE
    // cells coexisting with SINGLE-verse cells; idempotent and prompts before writing).
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.repairVerseRangeDuplication",
            async () => {
                try {
                    await migration_repairVerseRangeDuplication();
                } catch (error) {
                    const msg = error instanceof Error ? error.message : String(error);
                    console.error("Verse-range duplication repair failed:", error);
                    await vscode.window.showErrorMessage(
                        `Verse-range duplication repair failed: ${msg}`
                    );
                }
            }
        )
    );

    // Command: Repair subtitle cells overwritten by a sub-cue (one-off recovery for issue #1144 —
    // a target import let the last overlapping cue replace a cell's translation and timestamps;
    // idempotent and prompts before writing).
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.repairSubtitleOverlapOverwrite",
            async () => {
                try {
                    await migration_repairSubtitleOverlapOverwrite();
                } catch (error) {
                    const msg = error instanceof Error ? error.message : String(error);
                    console.error("Subtitle sub-cue overwrite repair failed:", error);
                    await vscode.window.showErrorMessage(
                        `Subtitle sub-cue overwrite repair failed: ${msg}`
                    );
                }
            }
        )
    );

    // Command: Migrate legacy comments (manual migration, not run by default)
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor-extension.runCommentsMigration",
            async () => {
                const workspaceFolders = vscode.workspace.workspaceFolders;
                if (!workspaceFolders || workspaceFolders.length === 0) {
                    await vscode.window.showWarningMessage("No workspace folder open.");
                    return;
                }
                try {
                    const migrated = await CommentsMigrator.migrateProjectComments(workspaceFolders[0].uri);
                    const commentsFilePath = vscode.Uri.joinPath(workspaceFolders[0].uri, ".project", "comments.json");
                    await CommentsMigrator.repairExistingCommentsFile(commentsFilePath, true);
                    if (migrated) {
                        await vscode.window.showInformationMessage("Comments migration completed successfully.");
                    } else {
                        await vscode.window.showInformationMessage("No comments migration needed.");
                    }
                } catch (error) {
                    const msg = error instanceof Error ? error.message : String(error);
                    console.error("Comments migration failed:", error);
                    await vscode.window.showErrorMessage(
                        `Comments migration failed: ${msg}`
                    );
                }
            }
        )
    );

    // Comments-related commands
    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor-extension.focusCommentsView", () => {
            return vscode.commands.executeCommand("comments-sidebar.focus");
        })
    );

    // Parallel Passages with Replace mode command
    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor-extension.openParallelPassagesWithReplace", async () => {
            // Set pending enable replace flag first, then focus the view
            // The webview will receive the message when it's ready via onWebviewReady hook
            const provider = GlobalProvider.getInstance().getProvider("search-passages-sidebar");
            if (provider && "setPendingEnableReplace" in provider) {
                (provider as { setPendingEnableReplace: () => void; }).setPendingEnableReplace();
            }
            await vscode.commands.executeCommand("search-passages-sidebar.focus");
        })
    );

    // In-Tab Search (Cmd+F) - Opens floating search bar in CodexCellEditor
    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor-extension.toggleInTabSearch", async () => {
            const cellEditorProvider = CodexCellEditorProvider.getInstance();
            if (cellEditorProvider) {
                cellEditorProvider.toggleInTabSearch();
            }
        })
    );

    // Parallel Passages (Cmd+Shift+F) - Opens the sidebar for cross-file semantic search
    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor-extension.openParallelPassagesAllFiles", async () => {
            await vscode.commands.executeCommand("search-passages-sidebar.focus");
        })
    );

    // Ensure sync commands exist in all environments (including tests)
    try {
        const cmds = await vscode.commands.getCommands(true);
        if (!cmds.includes("extension.scheduleSync")) {
            const { SyncManager } = await import("./projectManager/syncManager");
            context.subscriptions.push(
                vscode.commands.registerCommand("extension.scheduleSync", (message: string) => {
                    const syncManager = SyncManager.getInstance();
                    syncManager.scheduleSyncOperation(message);
                })
            );
        }
    } catch (err) {
        console.warn("Failed to ensure scheduleSync registration", err);
    }

    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor-extension.navigateToCellInComments", (cellId: string) => {
            // Get the comments provider and send reload message
            const commentsProvider = GlobalProvider.getInstance().getProvider("comments-sidebar") as any;
            if (commentsProvider && commentsProvider._view) {
                // Send a reload message directly to the webview with the cellId
                commentsProvider._view.webview.postMessage({
                    command: "reload",
                    data: {
                        cellId: cellId,
                    }
                });
            }
        })
    );

    // Batch transcription command
    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor-extension.generateTranscriptions", async () => {
            const countInput = await vscode.window.showInputBox({
                prompt: "How many cells to transcribe?",
                placeHolder: "e.g., 5",
                validateInput: (val) => (val && !isNaN(Number(val)) && Number(val) >= 1 ? undefined : "Enter a positive number"),
            });
            if (!countInput) return;
            const count = Math.max(1, Math.floor(Number(countInput)));

            const provider = GlobalProvider.getInstance().getProvider("codex-cell-editor") as CodexCellEditorProvider | undefined;
            if (!provider) {
                vscode.window.showErrorMessage("Open a Codex cell editor to run this command.");
                return;
            }

            provider.postMessageToWebviews({ type: "startBatchTranscription", content: { count } } as any);
            vscode.window.showInformationMessage(`Starting transcription for up to ${count} cells...`);
        })
    );

    // Register the missing comments-sidebar.reload command
    context.subscriptions.push(
        vscode.commands.registerCommand("codex-editor-extension.comments-sidebar.reload", (options: any) => {
            const commentsProvider = GlobalProvider.getInstance().getProvider("comments-sidebar") as any;
            if (!commentsProvider) return;

            if (commentsProvider._view) {
                // Webview is live — post directly (VS Code queues until JS is ready)
                commentsProvider._view.webview.postMessage({
                    command: "reload",
                    data: options,
                });
            } else {
                // Webview hasn't been created yet; queue data for delivery
                // once the webview initializes and sends getCurrentCellId
                commentsProvider.setPendingReloadData(options);
            }
        }),
        vscode.commands.registerCommand(
            "codex-editor-extension.promptSystemMessageReview",
            async (reason?: "sourceLanguageChanged" | "targetLanguageChanged" | "both") => {
                const { openSystemMessageReview } = await import(
                    "./copilotSettings/systemMessageReview"
                );
                await openSystemMessageReview(reason ?? "both");
            }
        )
    );




}

async function initializeExtension(context: vscode.ExtensionContext, metadataExists: boolean) {
    const initStart = globalThis.performance.now();

    debug("Initializing extension");

    if (metadataExists) {
        // Break down index creation
        const totalIndexStart = globalThis.performance.now();

        // Use real-time progress for context index setup since it can take a while
        // Note: SQLiteIndexManager handles its own detailed progress tracking
        if (isDatabaseReady()) {
            startRealtimeStep("AI learning your project structure");
            await createIndexWithContext(context);
            finishRealtimeStep();
        } else {
            console.warn("[Extension] Skipping content index creation — no SQLite backend available");
        }

        // Don't track "Total Index Creation" since it would show cumulative time
        // The individual steps above already show the breakdown
        const totalIndexDuration = globalThis.performance.now() - totalIndexStart;
        debug(`[AI Learning] Total AI learning preparation: ${totalIndexDuration.toFixed(2)}ms`);

        // Skip version check during splash screen - will be performed before sync
        updateSplashScreenSync(50, "Finalizing initialization...");

        // Skip sync during splash screen - will be performed after workspace loads
        updateSplashScreenSync(100, "Initialization complete");
        debug("✅ [SPLASH SCREEN PHASE] Extension initialization complete, sync will run after workspace loads");
    }

    // Calculate and log total initialize extension time but don't add to main timing array
    // since it's a summary of the sub-steps already tracked
    const totalInitDuration = globalThis.performance.now() - initStart;
    debug(`[Activation] Total Initialize Extension: ${totalInitDuration.toFixed(2)}ms`);
}

let watcher: vscode.FileSystemWatcher | undefined;

async function watchForInitialization(context: vscode.ExtensionContext, metadataUri: vscode.Uri) {
    watcher = vscode.workspace.createFileSystemWatcher("**/*");

    const checkInitialization = async () => {
        let metadataExists = false;
        try {
            await vscode.workspace.fs.stat(metadataUri);
            metadataExists = true;
        } catch {
            metadataExists = false;
        }

        if (metadataExists) {
            watcher?.dispose();
            await initializeExtension(context, metadataExists);
            registerBacktranslationCommands(context);
        }
    };

    watcher.onDidCreate(checkInitialization);
    watcher.onDidChange(checkInitialization);
    watcher.onDidDelete(checkInitialization);

    context.subscriptions.push(watcher);
}

async function executeCommandsBefore(context: vscode.ExtensionContext) {
    // Start status bar command non-blocking
    void vscode.commands.executeCommand("workbench.action.toggleStatusbarVisibility");

    // Batch all config updates with Promise.all instead of sequential awaits
    const config = vscode.workspace.getConfiguration();
    await Promise.all([
        config.update("workbench.statusBar.visible", false, true),
        config.update("breadcrumbs.filePath", "last", true),
        config.update("breadcrumbs.enabled", false, true), // hide breadcrumbs for now... it shows the file name which cannot be localized
        config.update("workbench.editor.editorActionsLocation", "hidden", true),
        config.update("workbench.editor.showTabs", "none", true), // Hide tabs during splash screen
        config.update("window.autoDetectColorScheme", true, true),
        config.update("workbench.editor.revealIfOpen", true, true),
        config.update("workbench.layoutControl.enabled", false, true),
        config.update("workbench.tips.enabled", false, true),
        config.update("workbench.editor.limit.perEditorGroup", false, true),
        config.update("workbench.editor.limit.value", 4, true),
    ]);

    registerCommandsBefore(context);
}

async function executeCommandsAfter(
    context: vscode.ExtensionContext,
    fallbackToolsNotice: string | null,
    optimizedToolKeys: OptimizedToolKey[],
) {
    try {
        // Update splash screen for post-activation tasks
        updateSplashScreenSync(90, "Configuring editor settings...");

        await vscode.commands.executeCommand(
            "codex-editor-extension.setEditorFontToTargetLanguage"
        );
    } catch (error) {
        console.warn("Failed to set editor font, possibly due to network issues:", error);
    }

    // Configure auto-save in settings
    await vscode.workspace
        .getConfiguration()
        .update("files.autoSave", "afterDelay", vscode.ConfigurationTarget.Global);
    await vscode.workspace
        .getConfiguration()
        .update("files.autoSaveDelay", 1000, vscode.ConfigurationTarget.Global);

    // Final splash screen update and close
    updateSplashScreenSync(100, "Finalizing setup...");

    // Close splash screen and then check if we need to show the welcome view
    closeSplashScreen(async () => {
        debug(
            "[Extension] Splash screen closed, checking if welcome view needs to be shown"
        );
        // Show tabs again after splash screen closes
        await vscode.workspace
            .getConfiguration()
            .update("workbench.editor.showTabs", "multiple", true);
        // Restore tab layout after splash screen closes
        await restoreTabLayout(context);

        if (fallbackToolsNotice) {
            console.info("[Extension] Showing fallback tools startup notice:", fallbackToolsNotice);
            const warningMessage = optimizedToolKeys.length > 0
                ? vscode.window.showWarningMessage(
                    fallbackToolsNotice,
                    "Use Optimized Tools",
                    "Don't show for 10 restarts",
                    "Dismiss",
                )
                : vscode.window.showWarningMessage(
                    fallbackToolsNotice,
                    "Don't show for 10 restarts",
                    "Dismiss",
                );
            void Promise.resolve(warningMessage).then(async (choice) => {
                if (choice === "Use Optimized Tools") {
                    await applyOptimizedTools(context, optimizedToolKeys);
                } else if (choice === "Don't show for 10 restarts") {
                    await snoozeFallbackNotice(context, fallbackToolsNotice);
                }
            }).catch((error: unknown) => {
                console.warn("[FallbackToolsNotice] Could not process notification action:", error);
            });
        }

        // Check if we need to show the welcome view after initialization
        await showWelcomeViewIfNeeded();
    });

    await vscode.commands.executeCommand("workbench.action.evenEditorWidths");

    // Check for updates in the background after everything else is ready
    checkForUpdatesOnStartup(context).catch(error => {
        console.error('[Extension] Error during startup update check:', error);
    });
}

/**
 * Check if there are pending update (swap) downloads and automatically download files
 * This runs when a project opens that was previously paused for downloads
 */
async function checkPendingSwapDownloads(projectUri: vscode.Uri): Promise<void> {
    try {
        const { getSwapPendingState, checkPendingDownloadsComplete, clearSwapPendingState, downloadPendingSwapFiles, saveSwapPendingState, performProjectSwap } =
            await import("./providers/StartupFlow/performProjectSwap");

        const pendingState = await getSwapPendingState(projectUri.fsPath);

        if (!pendingState || pendingState.swapState !== "pending_downloads") {
            return; // No pending update (swap) downloads
        }

        console.log("[Extension] Found pending update (swap) downloads, starting automatic download...");

        // Check if downloads are already complete
        const { complete: alreadyComplete, remaining } = await checkPendingDownloadsComplete(projectUri.fsPath);

        if (alreadyComplete) {
            // Already done - show continue modal
            await promptContinueSwap(projectUri, pendingState);
            return;
        }

        // Show progress and automatically download the files
        const totalFiles = pendingState.filesNeedingDownload.length;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: "Downloading media for project update...",
            cancellable: true
        }, async (progress, token) => {
            // Show initial count in message
            progress.report({ message: `0/${totalFiles} files` });
            // Set up cancellation handler
            let cancelled = false;
            token.onCancellationRequested(() => {
                cancelled = true;
            });

            const result = await downloadPendingSwapFiles(projectUri.fsPath, progress);

            if (cancelled) {
                vscode.window.showInformationMessage(
                    `Download paused. ${result.downloaded}/${result.total} files downloaded. Reopen project to resume.`
                );
                return;
            }

            console.log(`[Extension] Download complete: ${result.downloaded}/${result.total}, failed: ${result.failed.length}`);

            if (result.failed.length > 0) {
                // Some downloads failed - show warning and let user decide
                const action = await vscode.window.showWarningMessage(
                    `Downloaded ${result.downloaded}/${result.total} files. ${result.failed.length} file(s) failed to download. Continue with update anyway?`,
                    { modal: true },
                    "Continue Update",
                    "Retry",
                    "Cancel Update"
                );

                if (action === "Retry") {
                    // Reopen to retry
                    vscode.commands.executeCommand("workbench.action.reloadWindow");
                } else if (action === "Continue Update") {
                    await promptContinueSwap(projectUri, pendingState);
                } else {
                    await cancelSwap(projectUri, pendingState);
                }
            } else {
                // All downloads successful
                await promptContinueSwap(projectUri, pendingState);
            }
        });

    } catch (error) {
        console.error("[Extension] Error checking pending update (swap) downloads:", error);
    }
}

/**
 * Show modal to continue or cancel update (swap) after downloads complete
 */
async function promptContinueSwap(projectUri: vscode.Uri, pendingState: any): Promise<void> {
    const { saveSwapPendingState, performProjectSwap, clearSwapPendingState } =
        await import("./providers/StartupFlow/performProjectSwap");

    const newProjectName = pendingState.newProjectUrl.split('/').pop()?.replace('.git', '') || 'new project';

    const action = await vscode.window.showInformationMessage(
        `All required media files have been downloaded. Ready to continue the project update to "${newProjectName}".`,
        { modal: true },
        "Continue Update"
    );

    if (action === "Continue Update") {
        // Re-validate update (swap) is still active before executing
        try {
            const { checkProjectSwapRequired } = await import("./utils/projectSwapManager");
            const recheck = await checkProjectSwapRequired(projectUri.fsPath, undefined, true);
            if (recheck.remoteUnreachable) {
                await vscode.window.showWarningMessage(
                    "Server Unreachable\n\n" +
                    "The update cannot be completed because the server is not reachable. " +
                    "Please check your internet connection or try again later.\n\n" +
                    "The pending update state has been preserved and will resume when connectivity is restored.",
                    { modal: true },
                    "OK"
                );
                return; // Don't clear pending state - preserve for when connectivity returns
            }
            if (recheck.userAlreadySwapped && recheck.activeEntry) {
                // User already completed this update (swap) - clear pending state and inform
                const { clearSwapPendingState: clearPending } = await import("./providers/StartupFlow/performProjectSwap");
                await clearPending(projectUri.fsPath);

                const swapTargetLabel =
                    recheck.activeEntry.newProjectName || recheck.activeEntry.newProjectUrl || "the new project";
                await vscode.window.showWarningMessage(
                    `Already Updated\n\n` +
                    `You have already updated to ${swapTargetLabel}.\n\n` +
                    `This project is deprecated but can still be opened.`,
                    { modal: true },
                    "OK"
                );
                return;
            }
            if (!recheck.required || !recheck.activeEntry || recheck.activeEntry.swapUUID !== pendingState.swapUUID) {
                // Update local metadata with merged data
                if (recheck.swapInfo) {
                    try {
                        const { sortSwapEntries, orderEntryFields } = await import("./utils/projectSwapManager");
                        await MetadataManager.safeUpdateMetadata(
                            projectUri,
                            (meta: any) => {
                                if (!meta.meta) { meta.meta = {}; }
                                const sorted = sortSwapEntries(recheck.swapInfo!.swapEntries || []);
                                meta.meta.projectSwap = { swapEntries: sorted.map(orderEntryFields) };
                                return meta;
                            }
                        );
                    } catch { /* non-fatal */ }
                }

                // Clean up localProjectSwap.json
                try {
                    const { deleteLocalProjectSwapFile } = await import("./utils/localProjectSettings");
                    await deleteLocalProjectSwapFile(projectUri);
                } catch { /* non-fatal */ }

                const { clearSwapPendingState } = await import("./providers/StartupFlow/performProjectSwap");
                await clearSwapPendingState(projectUri.fsPath);

                await vscode.window.showWarningMessage(
                    "Update Cancelled\n\n" +
                    "The project update has been cancelled or is no longer required.",
                    { modal: true },
                    "OK"
                );
                return;
            }
        } catch {
            // Non-fatal - proceed with update (swap) if re-check fails
        }

        // Mark as ready and trigger update (swap)
        await saveSwapPendingState(projectUri.fsPath, {
            ...pendingState,
            swapState: "ready_to_swap"
        });

        // Perform the update (swap)
        const projectName = projectUri.fsPath.split(/[\\/]/).pop() || "project";

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: "Completing project update...",
            cancellable: false
        }, async (progress) => {
            const newPath = await performProjectSwap(
                progress,
                projectName,
                projectUri.fsPath,
                pendingState.newProjectUrl,
                pendingState.swapUUID,
                pendingState.swapInitiatedAt,
                pendingState.swapInitiatedBy,
                pendingState.swapReason
            );

            progress.report({ message: "Opening updated project..." });
            const { MetadataManager } = await import("./utils/metadataManager");
            await MetadataManager.safeOpenFolder(
                vscode.Uri.file(newPath),
                projectUri
            );
        });
    } else {
        // User clicked Cancel or closed the modal
        await cancelSwap(projectUri, pendingState);
    }
}

/**
 * Cancel a pending update (swap).
 * Since we no longer change media strategy during update (swap), just clear the pending state.
 */
async function cancelSwap(projectUri: vscode.Uri, _pendingState: any): Promise<void> {
    const { clearSwapPendingState } = await import("./providers/StartupFlow/performProjectSwap");
    await clearSwapPendingState(projectUri.fsPath);
    vscode.window.showInformationMessage("Project update cancelled.");
}

export async function deactivate() {
    // Clean up real-time progress timer
    if (currentStepTimer) {
        clearInterval(currentStepTimer);
        currentStepTimer = null;
    }

    // Close the index manager's database connection and clear the global reference
    try {
        const { clearSQLiteIndexManager } = await import(
            "./activationHelpers/contextAware/contentIndexes/indexes/sqliteIndexManager"
        );
        await clearSQLiteIndexManager();
    } catch (e) {
        console.error("[Deactivate] Error clearing index manager:", e);
    }
}

export function getAutoCompleteStatusBarItem(): StatusBarItem {
    return autoCompleteStatusBarItem;
}

export function getNotebookMetadataManager(): NotebookMetadataManager {
    return notebookMetadataManager;
}

export function getAuthApi(): FrontierAPI | undefined {
    if (!authApi) {
        const extension = vscode.extensions.getExtension("frontier-rnd.frontier-authentication");
        if (extension?.isActive) {
            const exports = extension.exports as any;
            // Defensive: only treat as auth API if it has expected surface area
            if (exports && typeof exports.getAuthStatus === "function") {
                authApi = exports;
            }
        }
    }
    return authApi;
}

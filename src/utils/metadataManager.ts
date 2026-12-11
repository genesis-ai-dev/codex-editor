import { prepareProjectPinPolicy, refreshPinPolicy } from "./projectPinPolicy";
import { EXTENSION_PIN_POLICY } from "../../sharedUtils/extensionPinFeatureFlag";
import { isDeepStrictEqual } from "util";
import { validatePinDecisions, type PinDecisions } from "../../sharedUtils/pinDecisions";
import { clearMetadataPinsInText, replaceMetadataPinsInText } from "../../sharedUtils/metadataPinTextEdit";
import { clearMetadataPins } from "../../sharedUtils/extensionPinPolicy";
import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import { ProjectUserVersionEntry } from "@types";
import { addProjectMetadataEdit } from "./editMapUtils";

/**
 * Simple metadata manager for reading and writing metadata.json.
 * 
 * DESIGN PRINCIPLES:
 * 1. Use direct writes like every other file in the codebase (no locks, backups, temp files)
 * 2. codex-editor is the SINGLE WRITER for metadata.json
 * 3. frontier-authentication delegates writes to codex-editor via commands
 * 4. This prevents the complexity that was causing metadata.json to be deleted
 */

interface ProjectMetadata {
    meta?: {
        requiredExtensions?: {
            codexEditor?: string;
            frontierAuthentication?: string;
        };
        requiredBinary?: { codexBinary?: string };
        pinnedExtensions?: Record<string, PinEntry>;
        [key: string]: unknown;
    };
    edits?: any[];
    users?: ProjectUserVersionEntry[];
    chatSystemMessage?: string;
    aiInstructionsCompleted?: boolean;
    [key: string]: unknown;
}

/**
 * Extract the numeric [major, minor, patch] triple from a version string,
 * stripping any leading "v" and any pre-release suffix (e.g. -pr123, -pr123-shorthash).
 * Returns null if the string doesn't contain a valid x.y.z core.
 */
function extractCoreVersionParts(version: string): [number, number, number] | null {
    const match = version.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/i);
    if (!match) {
        return null;
    }
    return [
        parseInt(match[1], 10),
        parseInt(match[2], 10),
        parseInt(match[3], 10),
    ];
}

/**
 * Compare only the numeric x.y.z core of two version strings.
 * Affixes like -pr123 or -pr123-shorthash are ignored.
 * Returns: 1 if a > b, -1 if a < b, 0 if equal.
 */
function compareVersions(a: string, b: string): number {
    const pa = extractCoreVersionParts(a);
    const pb = extractCoreVersionParts(b);

    if (!pa || !pb) {
        throw new Error(`Invalid version core: a=${a}, b=${b}`);
    }

    for (let i = 0; i < 3; i++) {
        if (pa[i] > pb[i]) { return 1; }
        if (pa[i] < pb[i]) { return -1; }
    }
    return 0;
}

interface MetadataUpdateOptions {
    author?: string;
}

type PinEntry = { timestamp?: number; version?: string; url?: string; };
type PinMap = Record<string, PinEntry>;

export class MetadataManager {
    /**
     * Track pending write operations to ensure they complete before critical operations
     * Key: workspace path, Value: Set of promises for pending writes
     */
    private static pendingWrites = new Map<string, Set<Promise<any>>>();

    /**
     * Write queue to serialize concurrent read-modify-write cycles per workspace.
     * Without this, concurrent calls to safeUpdateMetadata race with each other:
     * writeFile truncates the file before writing, so a concurrent readFile
     * during that window sees an empty file, producing "metadata.json is empty".
     */
    private static writeQueue = new Map<string, Promise<any>>();

    /**
     * Register a pending write operation
     * This can be called by other modules to track their write operations
     */
    static registerPendingWrite(workspacePath: string, writePromise: Promise<any>): void {
        if (!this.pendingWrites.has(workspacePath)) {
            this.pendingWrites.set(workspacePath, new Set());
        }
        const writes = this.pendingWrites.get(workspacePath)!;
        writes.add(writePromise);

        const cleanup = () => {
            writes.delete(writePromise);
            if (writes.size === 0) {
                this.pendingWrites.delete(workspacePath);
            }
        };
        void writePromise.then(cleanup, cleanup);
    }

    /**
     * Wait for all pending write operations to complete for a given workspace
     * Call this before switching folders or closing a project
     */
    static async waitForPendingWrites(workspacePath?: string, timeoutMs: number = 10000): Promise<void> {
        const startTime = Date.now();

        const getRelevantWrites = () => {
            if (workspacePath) {
                const writes = this.pendingWrites.get(workspacePath);
                return writes ? Array.from(writes) : [];
            }
            const allWrites: Promise<any>[] = [];
            for (const writes of this.pendingWrites.values()) {
                allWrites.push(...writes);
            }
            return allWrites;
        };

        let writes = getRelevantWrites();
        while (writes.length > 0) {
            if (Date.now() - startTime > timeoutMs) {
                console.warn(`[MetadataManager] Timeout waiting for ${writes.length} pending write(s)`);
                break;
            }

            try {
                await Promise.race([
                    Promise.allSettled(writes),
                    new Promise(resolve => setTimeout(resolve, 100))
                ]);
            } catch {
                // Continue waiting even if individual writes fail
            }

            writes = getRelevantWrites();
        }
    }

    /**
     * Check if there are any pending writes for a workspace
     */
    static hasPendingWrites(workspacePath?: string): boolean {
        if (workspacePath) {
            const writes = this.pendingWrites.get(workspacePath);
            return writes ? writes.size > 0 : false;
        }
        return this.pendingWrites.size > 0;
    }

    /**
     * Safely update metadata.json with serialized writes.
     * Concurrent calls for the same workspace are queued so that only one
     * read-modify-write cycle runs at a time, preventing race conditions
     * where writeFile truncation causes concurrent reads to see an empty file.
     */
    static async safeUpdateMetadata<T = ProjectMetadata>(
        workspaceUri: vscode.Uri,
        updateFunction: (metadata: T) => T | Promise<T>,
        options: MetadataUpdateOptions = {}
    ): Promise<{ success: boolean; metadata?: T; error?: string; }> {
        return this.withMetadataWrite(workspaceUri,
            () => this.safeUpdateMetadataInternal<T>(workspaceUri, updateFunction, options));
    }

    /** Shared by metadata updates, targeted pin cleanup and merge writes. */
    static withMetadataWrite<T>(workspaceUri: vscode.Uri, operation: () => Promise<T>): Promise<T> {
        const key = workspaceUri.fsPath;
        const previousWrite = this.writeQueue.get(key) ?? Promise.resolve();
        const promise = previousWrite.catch(() => {}).then(operation);
        this.writeQueue.set(key, promise);
        this.registerPendingWrite(key, promise);
        const cleanup = () => {
            if (this.writeQueue.get(key) === promise) { this.writeQueue.delete(key); }
        };
        void promise.then(cleanup, cleanup);
        return promise;
    }

    static async applyPinEdit(folder: vscode.Uri, expected: PinDecisions, pins: PinDecisions): Promise<void> {
        const uri = vscode.Uri.joinPath(folder, "metadata.json");
        const source = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await vscode.workspace.fs.readFile(uri));
        const actual = JSON.parse(source.replace(/^\uFEFF/, "")).meta?.pinnedExtensions ?? {};
        if (!isDeepStrictEqual(actual, expected)) { throw new Error("Project pins changed; retry the pin operation."); }
        const updated = replaceMetadataPinsInText(source, validatePinDecisions(pins));
        await this.saveIfUnchanged(folder, source, updated);
    }

    /** Call inside the project write queue. A legacy binary or Git may have changed the file during an async edit. */
    static async saveIfUnchanged(folder: vscode.Uri, expected: string | undefined, updated: string): Promise<void> {
        const uri = vscode.Uri.joinPath(folder, "metadata.json");
        let current: string | undefined;
        try {
            current = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await vscode.workspace.fs.readFile(uri));
        } catch (error) {
            if ((error as { code?: string }).code !== "FileNotFound") { throw error; }
        }
        if (current !== expected) { throw new Error("metadata.json changed during the update. Retry using the latest file."); }
        this.assertMetadataSaved(folder);
        await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(updated));
    }

    static assertMetadataSaved(workspaceUri: vscode.Uri): void {
        const uri = vscode.Uri.joinPath(workspaceUri, "metadata.json");
        if (vscode.workspace.textDocuments.some(doc => doc.uri.toString() === uri.toString() && doc.isDirty)) {
            throw new Error("Save metadata.json before opening or syncing this project.");
        }
    }

    /**
     * Internal implementation of safeUpdateMetadata
     */
    private static async safeUpdateMetadataInternal<T = ProjectMetadata>(
        workspaceUri: vscode.Uri,
        updateFunction: (metadata: T) => T | Promise<T>,
        options: MetadataUpdateOptions = {}
    ): Promise<{ success: boolean; metadata?: T; error?: string; }> {
        try {
            // Step 1: Read current metadata (using direct disk read since we hold the queue slot)
            const readResult = await this.readMetadataFromDisk<T>(workspaceUri);
            if (!readResult.success) {
                return { success: false, error: readResult.error };
            }

            // Step 2: Apply updates
            const originalMetadata = readResult.metadata!;
            const originalContent = JSON.stringify(originalMetadata);
            if (options.author && originalMetadata && typeof originalMetadata === 'object') {
                const metadataObj = originalMetadata as any;
                if (!metadataObj.edits) {
                    metadataObj.edits = [];
                }
            }
            const updatedMetadata = await updateFunction(originalMetadata);
            const onlyPinsChange = JSON.stringify(updatedMetadata) === originalContent;

            // Enforce the temporary no-pins policy on every metadata write.
            clearMetadataPins(updatedMetadata);

            // Step 3: Validate JSON before writing
            const jsonContent = onlyPinsChange && readResult.source !== undefined
                ? clearMetadataPinsInText(readResult.source)
                : JSON.stringify(updatedMetadata, null, 4);
            try {
                JSON.parse(jsonContent.charCodeAt(0) === 0xFEFF ? jsonContent.slice(1) : jsonContent);
            } catch (parseError) {
                return {
                    success: false,
                    error: `Invalid JSON generated: ${(parseError as Error).message}`
                };
            }

            // Avoid rewriting metadata.json when an update function detects
            // no semantic change. This is important for status snapshots,
            // which are checked on every project open.
            if (originalContent === JSON.stringify(updatedMetadata)) {
                return { success: true, metadata: updatedMetadata };
            }

            // Step 4: Direct write - simple, like every other file
            await this.saveIfUnchanged(workspaceUri, readResult.source, jsonContent);

            return { success: true, metadata: updatedMetadata };

        } catch (error) {
            return {
                success: false,
                error: `Failed to update metadata: ${(error as Error).message}`
            };
        }
    }

    /**
     * Safely read metadata with validation.
     * Waits for any in-flight write to complete first so we don't read
     * a partially-truncated file.
     */
    static async safeReadMetadata<T = ProjectMetadata>(
        workspaceUri: vscode.Uri
    ): Promise<{ success: boolean; metadata?: T; error?: string; }> {
        const pendingWrite = this.writeQueue.get(workspaceUri.fsPath);
        if (pendingWrite) {
            try {
                await pendingWrite;
            } catch {
                // Previous write failed; proceed with the read anyway
            }
        }

        return this.readMetadataFromDisk<T>(workspaceUri);
    }

    /**
     * Low-level read that goes straight to disk (no queue waiting).
     * Used internally by safeUpdateMetadataInternal which already holds the queue slot.
     */
    private static async readMetadataFromDisk<T = ProjectMetadata>(
        workspaceUri: vscode.Uri
    ): Promise<{ success: boolean; metadata?: T; error?: string; source?: string; }> {
        const metadataPath = vscode.Uri.joinPath(workspaceUri, "metadata.json");

        try {
            const content = await vscode.workspace.fs.readFile(metadataPath);
            const text = new TextDecoder().decode(content);

            if (!text.trim()) {
                return {
                    success: false,
                    error: "metadata.json is empty"
                };
            }

            let metadata: T;
            try {
                metadata = JSON.parse(text);
            } catch (parseError) {
                return {
                    success: false,
                    error: `Invalid JSON in metadata.json: ${(parseError as Error).message}`
                };
            }

            return { success: true, metadata, source: new TextDecoder("utf-8", { ignoreBOM: true }).decode(content) };

        } catch (error) {
            if ((error as any).code === 'FileNotFound') {
                const emptyMetadata = {} as T;
                return { success: true, metadata: emptyMetadata };
            }
            return {
                success: false,
                error: `Failed to read metadata.json: ${(error as Error).message}`
            };
        }
    }

    /**
     * Safely open a folder, ensuring pending writes complete first
     */
    static async safeOpenFolder(
        targetUri: vscode.Uri,
        currentWorkspaceUri?: vscode.Uri,
        newWindow: boolean = false
    ): Promise<void> {
        // Wait for pending writes before switching
        if (currentWorkspaceUri) {
            if (this.hasPendingWrites(currentWorkspaceUri.fsPath)) {
                console.log("[MetadataManager] Waiting for pending writes before folder switch...");
                await this.waitForPendingWrites(currentWorkspaceUri.fsPath, 10000);
            }
        } else if (this.hasPendingWrites()) {
            console.log("[MetadataManager] Waiting for all pending writes before folder switch...");
            await this.waitForPendingWrites(undefined, 10000);
        }

        await refreshPinPolicy();
        await this.clearExtensionPins(targetUri);
        await prepareProjectPinPolicy(targetUri);
        await vscode.commands.executeCommand("vscode.openFolder", targetUri,
            newWindow);
    }

    /**
     * Returns the currently effective pin map. Prefers the Conductor (which
     * resolves admin intent → remote pins in workspace storage → on-disk
     * metadata.json), and falls back to `fallbackPins` when the Conductor
     * command is unavailable (older Codex shell) or returns undefined.
     *
     * Ratchet suppression must consult this, not metadata.json on disk alone,
     * because during a pin-sync cycle Frontier writes remote pins to the
     * Conductor's storage and aborts the merge before metadata.json lands on
     * disk. Reading disk pins in that window would miss the active pin and
     * inflate requiredExtensions.
     */
    private static async getEffectivePinnedExtensions(
        fallbackPins?: PinMap
    ): Promise<PinMap> {
        if (EXTENSION_PIN_POLICY.ignoreProjectPins) { return {}; }
        try {
            const pins = await vscode.commands.executeCommand<PinMap | undefined>(
                "codex.conductor.getEffectivePinnedExtensions"
            );
            if (pins) {
                return Object.fromEntries(Object.entries(pins).filter(([, pin]) => !!pin.version));
            }
        } catch {
            // Conductor command not registered (older Codex shell or non-Codex host) — fall back.
        }
        return Object.fromEntries(Object.entries(fallbackPins ?? {}).filter(([, pin]) => !!pin.version));
    }

    /** Clear pins before opening a folder. Missing metadata means a non-project folder. */
    static async clearExtensionPins(workspaceUri: vscode.Uri): Promise<boolean> {
        if (!EXTENSION_PIN_POLICY.ignoreProjectPins) { return false; }
        return this.withMetadataWrite(workspaceUri, async () => {
            const uri = vscode.Uri.joinPath(workspaceUri, "metadata.json");
            this.assertMetadataSaved(workspaceUri);
            let bytes: Uint8Array;
            try {
                bytes = await vscode.workspace.fs.readFile(uri);
            } catch (error) {
                if ((error as { code?: string }).code === "FileNotFound") { return false; }
                throw error;
            }
            const original = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
            const updated = clearMetadataPinsInText(original);
            if (updated === original) { return false; }
            await this.saveIfUnchanged(workspaceUri, original, updated);
            return true;
        });
    }

    /**
     * Update extension versions in metadata.json
     * This is the main entry point for both codex-editor internal use
     * and for frontier-authentication (via command)
     *
     * IMPORTANT: Only updates if the new version is greater than or equal to the existing version.
     * This prevents downgrading versions (e.g., if someone with an older extension opens the project).
     */
    static async updateExtensionVersions(
        workspaceUri: vscode.Uri,
        versions: {
            codexEditor?: string;
            frontierAuthentication?: string;
        }
    ): Promise<{ success: boolean; error?: string; }> {
        const result = await this.safeUpdateMetadata<ProjectMetadata>(
            workspaceUri,
            async (metadata) => {
                if (!metadata.meta) {
                    metadata.meta = {};
                }
                if (!metadata.meta.requiredExtensions) {
                    metadata.meta.requiredExtensions = {};
                }

                const floor = this.getRequiredBinaryVersion(metadata.meta.requiredBinary?.codexBinary);
                if (floor) {
                    // Insert immediately after requiredExtensions, preserving the order of other fields.
                    const entries = Object.entries(metadata.meta).filter(([key]) => key !== "requiredBinary");
                    entries.splice(entries.findIndex(([key]) => key === "requiredExtensions") + 1, 0,
                        ["requiredBinary", { ...metadata.meta.requiredBinary, codexBinary: floor }]);
                    metadata.meta = Object.fromEntries(entries) as NonNullable<ProjectMetadata["meta"]>;
                }

                // Resolve effective pins INSIDE the queued callback — after the
                // per-workspace write queue slot is acquired. Querying before the
                // queue would snapshot Conductor state too early; a Frontier sync
                // could update pins while we're waiting behind another write, and
                // the stale {} snapshot would ratchet anyway.
                const pinnedExtensions = await this.getEffectivePinnedExtensions(
                    metadata.meta.pinnedExtensions
                );

                // Only update codexEditor if new version is greater or missing,
                // AND no codex-editor pin is active (the Conductor owns the floor while active).
                if (versions.codexEditor !== undefined) {
                    if (!pinnedExtensions["project-accelerate.codex-editor-extension"]) {
                        const existingVersion = metadata.meta.requiredExtensions!.codexEditor;
                        if (!existingVersion || compareVersions(versions.codexEditor, existingVersion) >= 0) {
                            metadata.meta.requiredExtensions!.codexEditor = versions.codexEditor;
                        }
                    }
                }

                // Only update frontierAuthentication if new version is greater or missing,
                // AND no frontier-authentication pin is active.
                if (versions.frontierAuthentication !== undefined) {
                    if (!pinnedExtensions["frontier-rnd.frontier-authentication"]) {
                        const existingVersion = metadata.meta.requiredExtensions!.frontierAuthentication;
                        if (!existingVersion || compareVersions(versions.frontierAuthentication, existingVersion) >= 0) {
                            metadata.meta.requiredExtensions!.frontierAuthentication = versions.frontierAuthentication;
                        }
                    }
                }

                return metadata;
            }
        );

        return { success: result.success, error: result.error };
    }

    /**
     * Read current extension versions from metadata.json
     */
    static async getExtensionVersions(
        workspaceUri: vscode.Uri
    ): Promise<{
        success: boolean;
        versions?: { codexEditor?: string; frontierAuthentication?: string; };
        error?: string;
    }> {
        const result = await this.safeReadMetadata<ProjectMetadata>(workspaceUri);

        if (!result.success) {
            return { success: false, error: result.error };
        }

        const versions = result.metadata?.meta?.requiredExtensions || {};
        return {
            success: true,
            versions: {
                codexEditor: versions.codexEditor,
                frontierAuthentication: versions.frontierAuthentication
            }
        };
    }

    /**
     * Get the current extension version from VS Code
     */
    static getCurrentExtensionVersion(extensionId: string): string | null {
        const extension = vscode.extensions.getExtension(extensionId);
        return extension?.packageJSON.version || null;
    }

    /**
     * Ensure all installed extension versions are recorded in metadata.json.
     * This should be called when opening a project to ensure that:
     * 1. frontierAuthentication version is added if the extension wasn't installed at project creation
     * 2. Version numbers are updated if the installed version is newer
     * 
     * Only writes if there are actual updates needed.
     */
    static async ensureExtensionVersionsRecorded(workspaceUri: vscode.Uri): Promise<void> {
        try {
            const codexEditorVersion = this.getCurrentExtensionVersion("project-accelerate.codex-editor-extension");
            const frontierAuthVersion = this.getCurrentExtensionVersion("frontier-rnd.frontier-authentication");

            // Read current metadata (single read for both versions and pins)
            const result = await this.safeReadMetadata<ProjectMetadata>(workspaceUri);
            if (!result.success) {
                return; // No metadata file yet, or can't read it
            }

            const existingVersions = result.metadata?.meta?.requiredExtensions || {};
            const versionsToUpdate: { codexEditor?: string; frontierAuthentication?: string; } = {};

            // Suppress ratchet if a pin exists (the Conductor is in charge). Query the
            // Conductor for the authoritative pin set so we correctly suppress during
            // the pin-sync window where remote pins are live in Conductor storage but
            // metadata.json on disk has not yet merged.
            const pinnedExtensions = await this.getEffectivePinnedExtensions(
                result.metadata?.meta?.pinnedExtensions
            );

            // Check codexEditor - update if missing or if installed version is newer
            if (codexEditorVersion && !pinnedExtensions['project-accelerate.codex-editor-extension']) {
                if (!existingVersions.codexEditor) {
                    versionsToUpdate.codexEditor = codexEditorVersion;
                } else if (compareVersions(codexEditorVersion, existingVersions.codexEditor) > 0) {
                    versionsToUpdate.codexEditor = codexEditorVersion;
                }
            }

            // Check frontierAuthentication - update if missing or if installed version is newer
            if (frontierAuthVersion && !pinnedExtensions['frontier-rnd.frontier-authentication']) {
                if (!existingVersions.frontierAuthentication) {
                    versionsToUpdate.frontierAuthentication = frontierAuthVersion;
                } else if (compareVersions(frontierAuthVersion, existingVersions.frontierAuthentication) > 0) {
                    versionsToUpdate.frontierAuthentication = frontierAuthVersion;
                }
            }

            // Only write if there are updates
            if (Object.keys(versionsToUpdate).length > 0 || this.getRequiredBinaryVersion(result.metadata?.meta?.requiredBinary?.codexBinary) !== result.metadata?.meta?.requiredBinary?.codexBinary) {
                console.log("[MetadataManager] Updating extension versions:", versionsToUpdate);
                await this.updateExtensionVersions(workspaceUri, versionsToUpdate);
            }
        } catch (error) {
            console.warn("[MetadataManager] Failed to ensure extension versions:", error);
            // Non-fatal - don't block project opening
        }
    }

    /**
     * Resolve the running Codex app version, preferring the value stamped into
     * `product.json` during the Codex build. For patch-rebuild builds, that
     * value is the full `RELEASE_VERSION` (e.g. `1.108.12007`), while
     * `vscode.version` may only reflect the upstream MS tag (e.g. `1.108.1`).
     * Falls back to `vscode.version` when `product.json` can't be read (e.g.
     * in the web host or during tests).
     */
    static getRequiredBinaryVersion(...previous: (string | undefined)[]): string | undefined {
        let floor = this.readCodexProductVersion();
        for (const existing of previous) {
            if (existing && (!floor || compareVersions(existing, floor) > 0)) { floor = existing; }
        }
        return floor;
    }

    private static readCodexProductVersion(): string | undefined {
        try {
            const appRoot = vscode.env.appRoot;
            if (appRoot) {
                const productJsonPath = path.join(appRoot, "product.json");
                const raw = fs.readFileSync(productJsonPath, "utf8");
                const product = JSON.parse(raw) as { nameShort?: string; version?: unknown; };
                if (product.nameShort === "Codex" && typeof product.version === "string" && /^\d+\.\d+\.\d+$/.test(product.version)) {
                    return product.version;
                }
            }
        } catch {
            // No verified Codex binary version available.
        }
        return undefined;
    }

    private static getCodexAppVersion(): string | undefined {
        return this.readCodexProductVersion() ?? (vscode.version || undefined);
    }

    /**
     * Record the current user's Codex editor version in the metadata `users` array.
     * Called on project open and after sync so deploy-compatibility checks can see
     * which binary each collaborator is running.
     */
    static async ensureCurrentUserVersionRecorded(workspaceUri: vscode.Uri): Promise<void> {
        try {
            const codexVersion = this.getCodexAppVersion();
            if (!codexVersion) {
                return;
            }

            let userName: string | undefined;
            try {
                const { getAuthApi } = await import("../extension");
                const authApi = getAuthApi();
                const userInfo = await authApi?.getUserInfo();
                userName = userInfo?.username;
            } catch {
                // Auth not available — fall through to config
            }
            if (!userName) {
                userName =
                    vscode.workspace
                        .getConfiguration("codex-project-manager")
                        .get<string>("userName") || undefined;
            }
            if (!userName) {
                return;
            }

            await this.safeUpdateMetadata<ProjectMetadata>(workspaceUri, (metadata) => {
                const users: ProjectUserVersionEntry[] = metadata.users ?? [];
                const existing = users.find((u) => u.userName === userName);

                if (existing) {
                    if (existing.codexVersion === codexVersion) {
                        return metadata; // nothing changed — skip write
                    }
                    existing.codexVersion = codexVersion;
                    existing.updatedAt = Date.now();
                } else {
                    users.push({ userName, codexVersion, updatedAt: Date.now() });
                }

                metadata.users = users;
                return metadata;
            });
        } catch (error) {
            console.warn("[MetadataManager] Failed to record user version:", error);
        }
    }

    /**
     * Get chatSystemMessage from metadata.json
     */
    static async getChatSystemMessage(workspaceFolderUri?: vscode.Uri): Promise<string> {
        const workspaceFolder = workspaceFolderUri || vscode.workspace.workspaceFolders?.[0]?.uri;
        if (!workspaceFolder) {
            return "This is a chat between a helpful Bible translation assistant and a Bible translator...";
        }

        const result = await this.safeReadMetadata<ProjectMetadata>(workspaceFolder);

        if (result.success && result.metadata) {
            const chatSystemMessage = (result.metadata as any).chatSystemMessage as string | undefined;
            if (chatSystemMessage) {
                return chatSystemMessage;
            }
        }

        // Try to generate chatSystemMessage if it doesn't exist
        let sourceLanguage: { refName: string; } | undefined;
        let targetLanguage: { refName: string; } | undefined;

        if (result.success && result.metadata) {
            const metadata = result.metadata as any;
            sourceLanguage = metadata.languages?.find((l: any) => l?.projectStatus === "source");
            targetLanguage = metadata.languages?.find((l: any) => l?.projectStatus === "target");
        }

        if (!sourceLanguage || !targetLanguage) {
            try {
                const projectConfig = vscode.workspace.getConfiguration("codex-project-manager");
                const configSourceLanguage = projectConfig.get("sourceLanguage") as { refName: string; } | undefined;
                const configTargetLanguage = projectConfig.get("targetLanguage") as { refName: string; } | undefined;

                if (configSourceLanguage?.refName) {
                    sourceLanguage = configSourceLanguage;
                }
                if (configTargetLanguage?.refName) {
                    targetLanguage = configTargetLanguage;
                }
            } catch (error) {
                console.debug("[MetadataManager] Error reading languages from workspace config:", error);
            }
        }

        if (sourceLanguage?.refName && targetLanguage?.refName) {
            try {
                const { generateChatSystemMessage } = await import("../copilotSettings/copilotSettings");
                const generatedValue = await generateChatSystemMessage(
                    sourceLanguage,
                    targetLanguage,
                    workspaceFolder
                );

                if (generatedValue) {
                    const saveResult = await this.setChatSystemMessage(generatedValue, workspaceFolder);
                    if (saveResult.success) {
                        return generatedValue;
                    }
                }
            } catch (error) {
                console.debug("[MetadataManager] Error attempting to generate chatSystemMessage:", error);
            }
        }

        return "This is a chat between a helpful Bible translation assistant and a Bible translator...";
    }

    /**
     * Set chatSystemMessage in metadata.json with edit tracking
     */
    static async setChatSystemMessage(
        value: string,
        workspaceFolderUri?: vscode.Uri,
        author?: string
    ): Promise<{ success: boolean; error?: string; }> {
        const workspaceFolder = workspaceFolderUri || vscode.workspace.workspaceFolders?.[0]?.uri;
        if (!workspaceFolder) {
            return { success: false, error: "No workspace folder found" };
        }

        let currentAuthor = author;
        if (!currentAuthor) {
            try {
                const { getAuthApi } = await import("../extension");
                const authApi = await getAuthApi();
                const userInfo = await authApi?.getUserInfo();
                if (userInfo?.username) {
                    currentAuthor = userInfo.username;
                }
            } catch (error) {
                // Silent fallback
            }
            currentAuthor = currentAuthor || "unknown";
        }

        const result = await this.safeUpdateMetadata<ProjectMetadata>(
            workspaceFolder,
            (metadata) => {
                const originalChatSystemMessage = (metadata as any).chatSystemMessage;
                (metadata as any).chatSystemMessage = value;

                if (originalChatSystemMessage !== value) {
                    if (!metadata.edits) {
                        metadata.edits = [];
                    }
                    addProjectMetadataEdit(metadata, ["chatSystemMessage"], value, currentAuthor);
                }

                return metadata;
            },
            { author: currentAuthor }
        );

        return { success: result.success, error: result.error };
    }

    /**
     * Get aiInstructionsCompleted flag from metadata.json. Indicates whether the user
     * has completed the one-time AI translation instructions / system message setup
     * for this project. Defaults to false.
     */
    static async getAIInstructionsCompleted(workspaceFolderUri?: vscode.Uri): Promise<boolean> {
        const workspaceFolder = workspaceFolderUri || vscode.workspace.workspaceFolders?.[0]?.uri;
        if (!workspaceFolder) {
            return false;
        }

        const result = await this.safeReadMetadata<ProjectMetadata>(workspaceFolder);

        if (result.success && result.metadata) {
            return Boolean((result.metadata as any).aiInstructionsCompleted);
        }

        return false;
    }

    /**
     * Set aiInstructionsCompleted flag in metadata.json with edit tracking.
     */
    static async setAIInstructionsCompleted(
        value: boolean,
        workspaceFolderUri?: vscode.Uri,
        author?: string
    ): Promise<{ success: boolean; error?: string; }> {
        const workspaceFolder = workspaceFolderUri || vscode.workspace.workspaceFolders?.[0]?.uri;
        if (!workspaceFolder) {
            return { success: false, error: "No workspace folder found" };
        }

        let currentAuthor = author;
        if (!currentAuthor) {
            try {
                const { getAuthApi } = await import("../extension");
                const authApi = await getAuthApi();
                const userInfo = await authApi?.getUserInfo();
                if (userInfo?.username) {
                    currentAuthor = userInfo.username;
                }
            } catch (error) {
                // Silent fallback
            }
            currentAuthor = currentAuthor || "unknown";
        }

        const result = await this.safeUpdateMetadata<ProjectMetadata>(
            workspaceFolder,
            (metadata) => {
                const original = (metadata as any).aiInstructionsCompleted;
                (metadata as any).aiInstructionsCompleted = value;

                if (original !== value) {
                    if (!metadata.edits) {
                        metadata.edits = [];
                    }
                    addProjectMetadataEdit(
                        metadata,
                        ["aiInstructionsCompleted"],
                        value,
                        currentAuthor
                    );
                }

                return metadata;
            },
            { author: currentAuthor }
        );

        return { success: result.success, error: result.error };
    }

    /**
     * Ensure metadata.json exists and is valid (simplified version).
     * Waits for any in-flight write before checking so we don't
     * incorrectly report an empty file mid-write.
     */
    static async ensureMetadataIntegrity(workspaceUri: vscode.Uri): Promise<{ success: boolean; recovered?: boolean; error?: string; }> {
        const pendingWrite = this.writeQueue.get(workspaceUri.fsPath);
        if (pendingWrite) {
            try {
                await pendingWrite;
            } catch {
                // Previous write failed; proceed with the check anyway
            }
        }

        const metadataPath = vscode.Uri.joinPath(workspaceUri, "metadata.json");

        try {
            const content = await vscode.workspace.fs.readFile(metadataPath);
            const text = new TextDecoder().decode(content);

            if (!text.trim()) {
                return { success: false, error: "metadata.json is empty" };
            }

            JSON.parse(text);
            return { success: true, recovered: false };
        } catch (error) {
            if ((error as any).code === 'FileNotFound') {
                return { success: false, error: "metadata.json not found" };
            }
            return {
                success: false,
                error: `metadata.json is corrupted: ${(error as Error).message}`
            };
        }
    }
}

/**
 * Register commands that frontier-authentication can call to read metadata.json.
 * All writes to metadata.json happen internally via MetadataManager (single-writer principle).
 */
export function registerMetadataCommands(context: vscode.ExtensionContext): void {
    // Command for frontier-authentication to read extension versions
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "codex-editor.getMetadataExtensionVersions",
            async (): Promise<{ success: boolean; versions?: { codexEditor?: string; frontierAuthentication?: string; }; error?: string; }> => {
                const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
                if (!workspaceFolder) {
                    return { success: false, error: "No workspace folder open" };
                }

                return MetadataManager.getExtensionVersions(workspaceFolder.uri);
            }
        )
    );
}

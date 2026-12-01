import { LanguageMetadata, Project } from "codex-types";
import * as vscode from "vscode";
import { ScriptureTSV } from "./TsvTypes";
import { CodexCell } from "src/utils/codexNotebookUtils";
import { SavedBacktranslation } from "../smartEdits/smartBacktranslation";
import { CodexCellTypes } from "./enums";

interface ChatMessage {
    role: "system" | "user" | "assistant" | "context";
    content: string;
}

type CommentThread = vscode.CommentThread;

interface NotebookCommentThread {
    id: string;
    cellId: CellIdGlobalState;
    comments: NotebookComment[];
    collapsibleState: number;
    canReply: boolean;
    threadTitle?: string;
    deletionEvent?: Array<{
        timestamp: number;
        author: {
            name: string;
        };
        deleted: boolean;
    }>;
    resolvedEvent?: Array<{
        timestamp: number;
        author: {
            name: string;
        };
        resolved: boolean;
    }>;
}

interface NotebookComment {
    id: string; // Changed from number to string for unique IDs
    timestamp: number; // Added timestamp in milliseconds since epoch
    body: string;
    mode: number;
    deleted: boolean;
    author: {
        name: string;
    };
}

type GlobalContentType =
    | {
        type: "targetText";
        targetText: string;
    }
    | {
        type: "sourceText";
        sourceText: string;
    }
    | {
        type: "cellId";
        cellId: string;
    }
    | {
        type: "cellAndText";
        cellId: string;
        text: string;
    }
    | {
        type: "translationPair";
        targetText: string;
        sourceText: string;
        cellId: string;
    }
    | {
        type: "commentsFileChanged";
        timestamp: string;
    }
    | {
        type: "audioPlaying";
        webviewType: "source" | "target";
        isPlaying: boolean;
    };

interface GlobalMessage {
    command: string;
    destination: "webview" | "provider" | "all";
    content: GlobalContentType;
}
interface TranslationPair {
    cellId: string;
    cellLabel?: string | null; // Semantic label like "5:12" (chapter:position) for display
    sourceCell: MinimalCellResult;
    targetCell: MinimalCellResult;
    edits?: EditHistory[]; // Make this optional as it might not always be present
}

// Generic EditHistoryItem that infers value type from editMap
interface EditHistoryItem<TEditMap extends readonly string[] = readonly string[]> {
    editMap: TEditMap;
    value: EditMapValueType<TEditMap>;
    timestamp: number;
    type: import("./enums").EditType;
    author?: string;
    validatedBy?: ValidationEntry[];
}

interface CellIdGlobalState {
    cellId: string; // UUID for internal cell reference
    globalReferences: string[]; // Array of Bible references (e.g., ["GEN 1:1", "GEN 1:2"]) - primary mechanism for highlighting
    uri: string;
    timestamp?: string;
    // Display information for UI (calculated at runtime, not persisted)
    fileDisplayName?: string; // e.g., "Genesis", "Hebrew Matthew"
    milestoneValue?: string; // e.g., "Genesis 1", "Matthew 5"
    cellLineNumber?: number; // Line number within the current milestone (1-based)
    cellLabel?: string; // e.g., "Narrator", "Jesus" — from cell metadata
}
interface ScriptureContent extends vscode.NotebookData {
    metadata: {
        data?: {
            chapter: string;
        };
        type?: "chapter-heading";
    };
}
type NotebookCellKind = vscode.NotebookCellKind;
type VerseRefGlobalState = {
    verseRef: string;
    cellId: string;
    uri: string;
};
type CommentPostMessages =
    | { command: "commentsFromWorkspace"; content: string; isLiveUpdate?: boolean; }
    | {
        command: "reload";
        data?: {
            cellId: string;
            globalReferences?: string[];
            uri?: string;
            openCurrentTab?: boolean;
            openNewCommentIfNoComments?: boolean;
        };
    }
    | { command: "updateCommentThread"; commentThread: NotebookCommentThread; }
    | { command: "deleteCommentThread"; commentThreadId: string; }
    | { command: "deleteComment"; args: { commentId: string; commentThreadId: string; }; }
    | { command: "undoCommentDeletion"; args: { commentId: string; commentThreadId: string; }; }
    | { command: "updateSingleThread"; thread: NotebookCommentThread; }
    | { command: "getCurrentCellId"; }
    | { command: "fetchComments"; }
    | { command: "updateUserInfo"; userInfo?: { username: string; email: string; }; }
    | { command: "updateUser"; user: { id: any; name: any; avatar: any; }; }
    | { command: "navigateToMainMenu"; };

interface TimeBlock {
    begin: number;
    end: number;
    text: string;
    id: string;
}

export type MessagesToStartupFlowProvider =
    | { command: "error"; errorMessage: string; }
    | { command: "extension.check"; extensionId: string; }
    | { command: "auth.login"; username: string; password: string; }
    | { command: "auth.signup"; username: string; email: string; password: string; }
    | { command: "auth.logout"; }
    | { command: "auth.status"; }
    | { command: "auth.checkAuthStatus"; }
    | { command: "auth.backToLogin"; }
    | { command: "auth.requestPasswordReset"; }
    // | { command: "auth.requestPasswordReset"; resetEmail: string; }
    | { command: "project.clone"; repoUrl: string; mediaStrategy?: MediaFilesStrategy; }
    | { command: "project.cloneDeprecated"; repoUrl: string; mediaStrategy?: MediaFilesStrategy; }
    | { command: "project.new"; }
    | { command: "workspace.status"; }
    | { command: "workspace.open"; }
    | { command: "workspace.create"; }
    | { command: "workspace.continue"; }
    | { command: "getProjectsListFromGitLab"; }
    | { command: "forceRefreshProjectsList"; }
    | { command: "getProjectsSyncStatus"; }
    | { command: "project.open"; projectPath: string; mediaStrategy?: MediaFilesStrategy; skipUpdateCheck?: boolean; }
    | { command: "project.delete"; projectPath: string; syncStatus?: ProjectSyncStatus; }
    | { command: "project.createForUpload"; projectName: string; projectType?: string; sourceLanguage: LanguageMetadata; targetLanguage: LanguageMetadata; }
    | { command: "project.checkNameExists"; projectName: string; }
    | { command: "project.initialize"; waitForStateUpdate?: boolean; }
    | { command: "project.initializeWithLanguages"; sourceLanguage: LanguageMetadata; targetLanguage: LanguageMetadata; }
    | { command: "project.showManager"; }
    | { command: "project.triggerSync"; message?: string; }
    | { command: "startup.dismiss"; }
    | { command: "skipAuth"; }
    | { command: "network.connectivityRestored"; }
    | { command: "webview.ready"; }
    | { command: "extension.installFrontier"; }
    | { command: "navigateToMainMenu"; }
    | { command: "zipProject"; projectName: string; projectPath: string; includeGit?: boolean; }
    | { command: "project.update"; projectName: string; projectPath: string; gitOriginUrl?: string; }
    | { command: "project.renameFolder"; projectPath: string; newName: string; }
    | { command: "project.setMediaStrategy"; projectPath: string; mediaStrategy: MediaFilesStrategy; }
    | { command: "project.cleanupMediaFiles"; projectPath: string; }
    | { command: "project.fixAndOpen"; projectPath: string; }
    | { command: "project.performSwap"; projectPath: string; }
    | { command: "systemMessage.generate"; }
    | { command: "systemMessage.save"; message: string; }
    | { command: "systemMessage.dismiss"; };

export type GitLabProject = {
    id: number;
    name: string;
    description: string | null;
    visibility: string;
    url: string;
    webUrl: string;
    lastActivity: string;
    namespace: string;
    owner: string;
    isArchived?: boolean;
};

export type ProjectSyncStatus =
    | "downloadedAndSynced"
    | "cloudOnlyNotSynced"
    | "localOnlyNotSynced"
    | "orphaned"
    | "serverUnreachable"
    | "error";

export type MediaFilesStrategy =
    | "auto-download"     // Download and save media files automatically
    | "stream-and-save"   // Stream media files and save in background
    | "stream-only";      // Stream media files without saving (read from network each time)

export type ProjectWithSyncStatus = LocalProject & {
    syncStatus: ProjectSyncStatus;
    mediaStrategy?: MediaFilesStrategy; // Media files download strategy for this project
    projectSwap?: ProjectSwapInfo;
    isArchivedButLocallyCloned?: boolean;
};

export type MessagesFromStartupFlowProvider =
    | { command: "projectsSyncStatus"; status: Record<string, "synced" | "cloud" | "error">; }
    | {
        command: "projectsListFromGitLab";
        projects: Array<ProjectWithSyncStatus>;
        currentUsername?: string;
        error?: string;
    }
    | {
        command: "checkWorkspaceState";
        isWorkspaceOpen: boolean;
    }
    | { command: "error"; message: string; }
    | { command: "extension.checkResponse"; isInstalled: boolean; }
    | { command: "auth.statusResponse"; isAuthenticated: boolean; error?: string; }
    | { command: "passwordReset.success"; }
    | { command: "passwordReset.error"; error: string; }
    | { command: "project.deleteResponse"; success: boolean; projectPath?: string; error?: string; }
    | {
        command: "updateAuthState";
        success: boolean;
        authState: {
            isAuthExtensionInstalled: boolean;
            isAuthenticated: boolean;
            isLoading: boolean;
            error?: string;
            gitlabInfo?: {
                username: string;
                email?: string;
                id?: string;
            };
            workspaceState: {
                isWorkspaceOpen: boolean;
                isProjectInitialized: boolean;
            };
        };
    }
    | {
        command: "workspace.statusResponse";
        isOpen: boolean;
        path?: string;
    }
    | { command: "setupIncompleteCriticalDataMissing"; }
    | { command: "setupComplete"; }
    | { command: "project.nameExistsCheck"; exists: boolean; isCodexProject: boolean; errorMessage?: string; }
    | { command: "project.nameWillBeSanitized"; original: string; sanitized: string; projectId: string; }
    | { command: "project.updatingInProgress"; projectPath: string; updating: boolean; }
    | { command: "project.cloningInProgress"; projectPath: string; gitOriginUrl?: string; cloning: boolean; }
    | { command: "project.openingInProgress"; projectPath: string; opening: boolean; }
    | { command: "project.renamingInProgress"; projectPath: string; renaming: boolean; }
    | { command: "project.zippingInProgress"; projectPath: string; zipType: "full" | "mini"; zipping: boolean; }
    | { command: "project.cleaningInProgress"; projectPath: string; cleaning: boolean; }
    | { command: "project.deletingInProgress"; projectPath: string; deleting: boolean; stage?: "verifying" | "deleting"; }
    | {
        command: "project.swapCloneWarning";
        repoUrl: string;
        isOldProject: boolean;
        newProjectName?: string;
        message: string;
    }
    | { command: "systemMessage.generated"; message: string; }
    | { command: "systemMessage.generateError"; error: string; }
    | { command: "systemMessage.saved"; }
    | { command: "systemMessage.saveError"; error: string; }
    | { command: "provideWorkspaceContext"; workspaceFolderName: string; };

type TranslationNotePostMessages =
    | { command: "update"; data: ScriptureTSV; }
    | { command: "changeRef"; data: VerseRefGlobalState; };

type ScripturePostMessages =
    | { command: "sendScriptureData"; data: ScriptureContent; }
    | { command: "fetchScriptureData"; };

type MiniSearchVerseResult = {
    book: string;
    chapter: string;
    content: string;
    id: string;
    isSourceBible: boolean;
    line: number;
    match: { [key: string]: string[]; };
    queryTerms: string[];
    score: number;
    terms: string[];
    uri: string;
    vref: string;
};

type MinimalCellResult = {
    cellId?: string;
    content?: string;
    rawContent?: string;
    uri?: string;
    line?: number;
    notebookId?: string;
};

type TranslationPair = {
    cellId: string;
    cellLabel?: string | null;
    sourceCell: MinimalCellResult;
    targetCell: MinimalCellResult;
    edits?: EditHistory[]; // Make this optional as it might not always be present
};

export interface SimilarWordingOccurrence {
    cellId: string;
    cellLabel?: string | null;
    sourceSnippet: string;
    targetSnippet: string;
    uri?: string;
    line?: number;
    score: number;
    isValidated?: boolean;
}

export interface SimilarWordingChunk {
    text: string;
    startOffset: number;
    endOffset: number;
    occurrences: SimilarWordingOccurrence[];
}

export interface SimilarWordingInspectionResult {
    cellId: string;
    plainText: string;
    chunks: SimilarWordingChunk[];
}

type SourceCellVersions = {
    cellId: string;
    content: string;
    versions: string[];
    notebookId: string;
};

type SourceCellMapEntry = {
    content: string;
    versions: string[];
    timestamps?: Timestamps;
};

type SourceCellMap = { [k: string]: SourceCellMapEntry };

type EditorCellContent = {
    cellMarkers: string[];
    cellContent: string;
    cellChanged: boolean;
    cellLabel?: string;
    uri?: string;
    cellTimestamps?: Timestamps;
    cellAudioTimestamps?: Timestamps;
    /**
     * Set when the save was triggered by a find/replace operation in the
     * FloatingSearchBar (issue #1103). Instructs the saveHtml handler to
     * skip auto-validating the changed cell under the current user —
     * mirroring the behavior `updateCellContentDirect` already applies for
     * search/replace originating from the ParallelPassagesWebview.
     */
    fromSearchReplace?: boolean;
    /**
     * When `fromSearchReplace` is set, controls whether the current user's
     * prior validation on the cell (if any) is carried forward as a new
     * validation entry on the search-replace edit. Ignored on non-search
     * saves. See `retainValidations` semantics in
     * `codexDocument.updateCellContent`.
     */
    retainValidations?: boolean;
};

interface EditHistoryEntry {
    before: string;
    after: string;
    timestamp: number;
    author?: string;
}

/**
 * Format and provenance metadata stored on audio attachments. Shared by
 * `saveAudioAttachment` (webview → provider) and the attachment payloads the
 * provider echoes back, so the two sides cannot drift apart.
 */
export interface AudioAttachmentMetadata {
    mimeType?: string;
    sizeBytes?: number;
    sampleRate?: number; // Hz
    channels?: number; // 1 = mono, 2 = stereo
    durationSec?: number; // seconds (float)
    bitrateKbps?: number; // approximate kbps
    /** Attachment ID of the audio this version was edited from. */
    derivedFromAudioId?: string;
    editOperation?: "trim" | "timeline";
    clipCount?: number;
}

export type EditorPostMessages =
    | { command: "updateCachedChapter"; content: number; }
    | { command: "updateCachedSubsection"; content: number; }
    | { command: "webviewReady"; }
    | { command: "getContent"; }
    | { command: "getPreferredEditorTab"; }
    | {
        command: "setPreferredEditorTab";
        content: {
            tab:
            | "source"
            | "backtranslation"
            | "footnotes"
            | "timestamps"
            | "audio";
        };
    }
    | { command: "getPasteAsPlainText"; }
    | { command: "setPasteAsPlainText"; content: { enabled: boolean; }; }
    | { command: "setCurrentIdToGlobalState"; content: { currentLineId: string; }; }
    | { command: "webviewFocused"; content: { uri: string; }; }
    | { command: "requestSimilarWordingInspection"; content: { cellId: string; targetContent: string; }; }
    | { command: "updateCellLabel"; content: { cellId: string; cellLabel: string; }; }
    | { command: "updateCellIsLocked"; content: { cellId: string; isLocked: boolean; }; }
    | { command: "resolveHtmlStructure"; content: { cellId: string; }; }
    | { command: "requestResolveHtmlStructureBatch"; content: { cellIds: string[]; }; }
    | { command: "stopResolveHtmlStructureBatch"; }
    | {
        command: "updateNotebookMetadata";
        content: CustomNotebookMetadata;
        skipVideoConfirm?: boolean;
        /**
         * Absolute path of a video file the user picked but hasn't committed yet.
         * The picker stages the selection (it is NOT written on pick); the host
         * imports it into the project as part of this save, so cancelling the
         * modal leaves nothing behind.
         */
        pendingVideoFilePath?: string;
    }
    | { command: "pickVideoFile"; skipVideoConfirm?: boolean; }
    | { command: "deleteVideoFile"; }
    | { command: "freeVideoDiskSpace"; }
    | { command: "requestVideoStreamUrl"; }
    | { command: "requestVideoReferenceStatus"; }
    | { command: "downloadVideoFile"; persist?: boolean; }
    | { command: "getSourceText"; content: { cellId: string; }; }
    | { command: "searchSimilarCellIds"; content: { cellId: string; }; }
    | { command: "updateCellTimestamps"; content: { cellId: string; timestamps: Timestamps; }; }
    | { command: "updateCellAudioTimestamps"; content: { cellId: string; timestamps: Timestamps; }; }
    | { command: "deleteCell"; content: { cellId: string; }; }
    | { command: "executeCommand"; content: { command: string; args: any[]; }; }
    | { command: "togglePrimarySidebar"; }
    | { command: "toggleSecondarySidebar"; }
    | { command: "focusMainMenu"; }
    | { command: "toggleSidebar"; content?: { isOpening: boolean; }; }
    | { command: "getEditorPosition"; }
    | { command: "validateCell"; content: { cellId: string; validate: boolean; }; }
    | { command: "validateAudioCell"; content: { cellId: string; validate: boolean; attachmentId?: string; }; }
    | {
        command: "queueValidation";
        content: { cellId: string; validate: boolean; pending: boolean; };
    }
    | { command: "applyPendingValidations"; }
    | { command: "clearPendingValidations"; }
    | { command: "getCurrentUsername"; }
    | { command: "getValidationCount"; }
    | { command: "getValidationCountAudio"; }
    | { command: "stopAutocompleteChapter"; }
    | { command: "stopSingleCellTranslation"; }
    | { command: "triggerReindexing"; }
    | { command: "jumpToChapter"; chapterNumber: number; }
    | {
        command: "makeChildOfCell";
        content: {
            newCellId: string;
            referenceCellId: string;
            direction: "above" | "below";
            cellType: CodexCellTypes;
            data: CustomNotebookCellData["metadata"]["data"];
        };
    }
    | { command: "saveHtml"; requestId?: string; content: EditorCellContent; }
    | { command: "saveTimeBlocks"; content: TimeBlock[]; }
    | { command: "replaceDuplicateCells"; content: QuillCellContent; }
    | { command: "getContent"; }
    | {
        command: "setCurrentIdToGlobalState";
        content: { currentLineId: string; };
    }
    | { command: "llmCompletion"; content: { currentLineId: string; addContentToValue?: boolean; }; }
    | { command: "requestAutocompleteChapter"; content: QuillCellContent[]; }
    | { command: "updateTextDirection"; direction: "ltr" | "rtl"; }
    | { command: "openSourceText"; content: { chapterNumber: number; }; }
    | { command: "updateCellLabel"; content: { cellId: string; cellLabel: string; }; }
    | { command: "pickVideoFile"; skipVideoConfirm?: boolean; }
    | {
        command: "exportFile";
        content: { subtitleData: string; format: string; includeStyles: boolean; };
    }
    | { command: "generateBacktranslation"; content: { text: string; cellId: string; }; }
    | {
        command: "editBacktranslation";
        content: {
            cellId: string;
            newText: string;
            existingBacktranslation: string;
        };
    }
    | { command: "getBacktranslation"; content: { cellId: string; }; }
    | { command: "getBatchBacktranslations"; content: { cellIds: string[]; }; }
    | {
        command: "setBacktranslation";
        content: {
            cellId: string;
            originalText: string;
            userBacktranslation: string;
        };
    }
    | {
        command: "storeFootnote";
        content: {
            cellId: string;
            footnoteId?: string;
            content?: string;
            position?: number;
            deleteFootnote?: string;
        };
    }
    | { command: "closeCurrentDocument"; content?: { isSource: boolean; uri?: string; }; }
    | { command: "triggerSync"; }
    // removed: requestAudioAttachments
    | { command: "requestAudioForCell"; content: { cellId: string; audioId?: string; }; }
    | { command: "requestCellAudioTimestamps"; content: { cellId: string; }; }
    | { command: "requestSourceCellTimestamps"; content: { cellId: string; }; }
    | { command: "getCommentsForCell"; content: { cellId: string; }; }
    | { command: "getCommentsForCells"; content: { cellIds: string[]; }; }
    | {
        command: "openCommentsForCell";
        content: {
            cellId: string;
            openCurrentTab?: boolean;
            openNewCommentIfNoComments?: boolean;
        };
    }
    | {
        command: "saveAudioAttachment";
        requestId?: string;
        content: {
            cellId: string;
            audioData: string; // base64 encoded audio data
            audioId: string; // unique ID for the audio file
            fileExtension: string; // e.g., "webm", "wav", "mp3"
            metadata?: AudioAttachmentMetadata;
        };
    }
    | {
        command: "deleteAudioAttachment";
        content: {
            cellId: string;
            audioId: string;
        };
    }
    | {
        command: "getAudioHistory";
        content: {
            cellId: string;
        };
    }
    | {
        command: "revalidateMissingForCell";
        content: {
            cellId: string;
        };
    }
    | {
        command: "restoreAudioAttachment";
        content: {
            cellId: string;
            audioId: string;
        };
    }
    | {
        command: "selectAudioAttachment";
        content: {
            cellId: string;
            audioId: string;
        };
    }
    | {
        command: "deselectAudioAttachment";
        content: {
            cellId: string;
        };
    }
    | {
        command: "updateCellAfterTranscription";
        content: {
            cellId: string;
            transcribedText: string;
            /** OmniASR `{iso639_3}_{Script}` code the server reported (or that we sent and the server
             *  used silently). `null` when transcription ran in auto-detect mode and the server did
             *  not echo a language back. Persisted on the audio attachment so the badge survives
             *  re-renders. */
            language: string | null;
        };
    }
    | { command: "getAsrConfig"; }
    | {
        command: "setAsrLanguageMode";
        content: { mode: "auto" | "project"; };
    }
    | {
        command: "setAsrScriptPref";
        /** `"auto"` (best guess), `"latin"` (force Latin where supported), or a 4-letter
         *  ISO 15924 tag (`"Arab"`, `"Cyrl"`, ...). */
        content: { scriptPref: string; };
    }
    | {
        command: "mergeCellWithPrevious";
        content: {
            currentCellId: string;
            previousCellId: string;
            currentContent: string;
            previousContent: string;
        };
    }
    | { command: "toggleCorrectionEditorMode"; }
    | {
        command: "toggleCellVisibility";
        content: {
            cellId: string;
            hidden: boolean;
        };
    }
    | {
        command: "cancelMerge";
        content: {
            cellId: string;
        };
    }
    | {
        command: "confirmCellMerge";
        content: {
            currentCellId: string;
            previousCellId: string;
            currentContent: string;
            previousContent: string;
        };
    }
    | {
        command: "showErrorMessage";
        text: string;
    }
    | {
        command: "expandSearchToAllFiles";
        content: {
            query: string;
            replaceText?: string;
        };
    }
    | {
        command: "selectABTestVariant";
        content: {
            cellId: string;
            selectedIndex: number;
            testId: string;
            selectionTimeMs: number;
            totalVariants?: number;
            selectedContent?: string;
            testName?: string;
            variants?: string[];
        };
    }
    | { command: "openLoginFlow"; }
    | {
        command: "requestCellsForMilestone";
        content: {
            milestoneIndex: number;
            subsectionIndex?: number; // For sub-pagination within milestone
        };
    }
    | {
        command: "requestSubsectionProgress";
        content: {
            milestoneIndex: number;
        };
    }
    | {
        command: "updateMilestoneValue";
        content: {
            milestoneIndex: number;
            newValue: string;
        };
    }
    | {
        command: "updateMilestoneSubdivisions";
        content: {
            milestoneIndex: number;
            /**
             * Full new list of break anchors for this milestone. Each `startCellId`
             * must refer to a current root content cell inside the milestone.
             * Pass an empty array to clear all custom subdivisions (falls back to
             * arithmetic pagination).
             */
            subdivisions: MilestoneSubdivisionPlacement[];
        };
    }
    | {
        command: "updateMilestoneSubdivisionName";
        content: {
            milestoneIndex: number;
            /** Stable key identifying the subdivision (typically its `startCellId`). */
            subdivisionKey: string;
            /** New display name. Pass an empty string to clear the override. */
            newName: string;
        };
    }
    | {
        /**
         * Add a new subdivision break anchored at the Nth root content cell of the
         * given milestone (1-based, so `cellNumber=11` means "split starting at the
         * 11th content cell of this milestone"). The provider resolves the number
         * to a `startCellId`, merges it into the existing placement list, and
         * mirrors the updated list to the paired target document.
         *
         * Writes are rejected from non-source documents at the provider layer;
         * callers should also hide the UI on target.
         */
        command: "addMilestoneSubdivisionAnchor";
        content: {
            milestoneIndex: number;
            /** 1-based position of the split point within the milestone's root cells. */
            cellNumber: number;
        };
    }
    | {
        /**
         * Insert a new milestone cell at the Nth root content cell of an
         * existing milestone, splitting the existing milestone in two. The
         * provider resolves the number to a `startCellId`, redistributes the
         * existing milestone's subdivisions across the split, and mirrors the
         * structural change (insertion + redistributed subdivisions) onto the
         * paired target document by UUID. Source-only — the gating setting
         * `codex-editor-extension.enableMilestonePlacementEditing` must also
         * be on for the UI to render the trigger.
         */
        command: "addMilestoneAtCell";
        content: {
            milestoneIndex: number;
            /** 1-based position within the milestone's root cells (must be >= 2). */
            cellNumber: number;
        };
    }
    | {
        /**
         * Soft-delete a milestone cell. The previous (surviving) milestone's
         * range expands to absorb the removed milestone's content cells; any
         * subdivision breaks inside the removed milestone are lifted onto the
         * surviving milestone (their cell-ID anchors stay valid). The
         * boundary itself is NOT preserved as a subdivision break — use
         * `demoteMilestoneToSubdivision` for that.
         *
         * The first milestone cannot be removed (would leave the document
         * with a virtual milestone). Source-only.
         */
        command: "removeMilestone";
        content: {
            /** 0-based milestone index in the current source document. */
            milestoneIndex: number;
        };
    }
    | {
        /**
         * Convert an existing custom subdivision break into a full milestone.
         * The original milestone splits at the subdivision's anchor cell and
         * the named subdivision becomes the new milestone's label. Equivalent
         * to `addMilestoneAtCell` against an already-promoted anchor, except
         * the source's existing placement at the anchor is removed (since
         * it's now a milestone, not a subdivision break).
         *
         * Source-only. The subdivision must currently exist as a `custom`
         * placement on the milestone's stored `subdivisions` list.
         */
        command: "promoteSubdivisionToMilestone";
        content: {
            milestoneIndex: number;
            /** Stable subdivision key — the `startCellId` of the placement. */
            subdivisionKey: string;
        };
    }
    | {
        /**
         * Convert a milestone into a subdivision break of the previous
         * milestone. Like `removeMilestone`, but the boundary is preserved
         * as a custom subdivision (carrying the demoted milestone's label
         * as its name). Source-only; cannot demote the first milestone.
         */
        command: "demoteMilestoneToSubdivision";
        content: {
            milestoneIndex: number;
        };
    }
    | {
        command: "refreshWebviewAfterMilestoneEdits";
        content?: Record<string, never>;
    }
    | { command: "searchNavigateToCell"; content: string; };

// (revalidateMissingForCell added above in EditorPostMessages union)

/**
 * Represents a validation entry by a user
 */
interface ValidationEntry {
    username: string;
    creationTimestamp: number;
    updatedTimestamp: number;
    isDeleted: boolean;
}

// Utility type to extract value type for a given editMap
type EditMapValueType<T extends readonly string[]> =
    // Check for exact tuple matches
    T extends readonly ["value"] ? string
    : T extends readonly ["metadata", "cellLabel"] ? string
    : T extends readonly ["metadata", "data"] ? CodexData
    : T extends readonly ["metadata", "data", "deleted"] ? boolean
    : T extends readonly ["metadata", "data", "startTime"] ? number
    : T extends readonly ["metadata", "data", "endTime"] ? number
    : T extends readonly ["metadata", "data", "book"] ? string
    : T extends readonly ["metadata", "data", "chapter"] ? string
    : T extends readonly ["metadata", "data", "verse"] ? string
    : T extends readonly ["metadata", "data", "merged"] ? boolean
    : T extends readonly ["metadata", "data", "subdivisions"] ? MilestoneSubdivisionPlacement[]
    : T extends readonly ["metadata", "data", "subdivisionNames"] ? { [subdivisionKey: string]: string; }
    : T extends readonly ["metadata", "data", "subdivisionNamesFromSource"] ? { [subdivisionKey: string]: string; }
    : T extends readonly ["metadata", "milestone"] ? string
    : T extends readonly ["metadata", "selectedAudioId"] ? string
    : T extends readonly ["metadata", "selectionTimestamp"] ? number
    : T extends readonly ["metadata", "isLocked"] ? boolean
    // File-level metadata fields
    : T extends readonly ["metadata", "videoUrl"] ? string
    : T extends readonly ["metadata", "textDirection"] ? "ltr" | "rtl"
    : T extends readonly ["metadata", "lineNumbersEnabled"] ? boolean
    : T extends readonly ["metadata", "fontSize"] ? number
    : T extends readonly ["metadata", "autoDownloadAudioOnOpen"] ? boolean
    : T extends readonly ["metadata", "showInlineBacktranslations"] ? boolean
    : T extends readonly ["metadata", "fileDisplayName"] ? string
    : T extends readonly ["metadata", "audioOnly"] ? boolean
    // Fallback for unmatched paths
    : string | number | boolean | object;

// Conditional type for EditHistory that infers value type based on editMap
type EditHistoryBase = {
    author: string;
    timestamp: number;
    type: import("./enums").EditType;
    validatedBy?: ValidationEntry[];
    /** OpenRouter generation ID for LLM-generated edits */
    generationId?: string;
};

export type EditHistory<TEditMap extends readonly string[] = readonly string[]> = EditHistoryBase & {
    editMap: TEditMap;
    value: EditMapValueType<TEditMap>;
    /** Optional flag to indicate a non-persisting preview edit (e.g., LLM preview) */
    preview?: boolean;
};

// Legacy alias for backward compatibility
export type EditHistoryMutable = EditHistory;

// Utility type for creating type-safe edits
export type EditFor<TEditMap extends readonly string[]> = {
    editMap: TEditMap;
    value: EditMapValueType<TEditMap>;
    author: string;
    timestamp: number;
    type: import("./enums").EditType;
    validatedBy?: ValidationEntry[];
};

// File-level edit type for metadata edits (separate from EditHistory)
export type FileEditHistory<TEditMap extends readonly string[] = readonly string[]> = {
    editMap: TEditMap;
    value: EditMapValueType<TEditMap>;
    timestamp: number;
    type: import("./enums").EditType;
    author: string;
};

// Project-level metadata edit type (for metadata.json)
export type ProjectEditHistory<TEditMap extends readonly string[] = readonly string[]> = {
    editMap: TEditMap;
    value: EditMapValueType<TEditMap>;
    timestamp: number;
    type: import("./enums").EditType;
    author: string;
};



type CodexData = Timestamps & {
    // [key: string]: any; this makes it very hard to type the data
    footnotes?: Footnote[];
    book?: string;
    chapter?: string;
    verse?: string;
    merged?: boolean;
    deleted?: boolean;
    hidden?: boolean;
    /**
     * Set by an update import when this cell's source content changed, so the
     * existing translation may no longer line up and the user has to resolve
     * it anew. Written to both the source and target cell of the pair, and
     * recorded as a `metadata.data.needsResolution` edit so it survives sync.
     * Cleared when the user edits or explicitly resolves the target cell.
     */
    needsResolution?: boolean;
    originalText?: string;
    globalReferences?: string[]; // Array of cell IDs in original format (e.g., "GEN 1:1") used for header generation
    milestoneIndex?: number | null; // 0-based milestone index for O(1) lookup (null if no milestone)
    /**
     * Optional user-defined subdivisions for a milestone cell. Only meaningful when the
     * cell has `type === CodexCellTypes.MILESTONE`. The first subdivision is always the
     * milestone itself (starts at root-content-cell index 0), so typically only explicit
     * subsequent break anchors are persisted. Source documents are authoritative for
     * placements. See `resolveSubdivisions`.
     */
    subdivisions?: MilestoneSubdivisionPlacement[];
    /**
     * Document-local name overrides for a milestone's subdivisions. Keyed by
     * `startCellId` (or "__start__" for the implicit first subdivision). Stored
     * on either source or target milestone cells; the document that owns the
     * map is the one applying the override. Always wins over
     * `subdivisionNamesFromSource`.
     */
    subdivisionNames?: { [subdivisionKey: string]: string; };
    /**
     * Mirrored copy of the source document's `subdivisionNames` map. Only
     * populated on TARGET milestone cells. Used as the fallback display name
     * when the target's own `subdivisionNames` doesn't have an entry — lets a
     * translator see source-side labels by default while still being free to
     * rename their own copy.
     */
    subdivisionNamesFromSource?: { [subdivisionKey: string]: string; };
    audioStartTime?: number;
    audioEndTime?: number;
};

/**
 * A user-defined subdivision anchor within a milestone. `startCellId` is the stable
 * id of the first root content cell of the subdivision. The implicit first
 * subdivision (covering the start of the milestone) does not need an entry here;
 * placements describe the breaks AFTER the start.
 */
export interface MilestoneSubdivisionPlacement {
    /** Stable anchor — cell ID of the first root content cell of this subdivision. */
    startCellId: string;
    /** Optional name (source-authoritative when stored on a source milestone). */
    name?: string;
}

/**
 * Resolved subdivision, ready for rendering/pagination. Produced by
 * `resolveSubdivisions` at the provider layer. Root-index boundaries refer to
 * the ordered list of root content cells (i.e. non-milestone, non-paratext,
 * non-deleted cells without `parentId`) within a milestone.
 */
export interface SubdivisionInfo {
    /** 0-based index of this subdivision within its milestone. */
    index: number;
    /** Inclusive start in root-content-cell space. */
    startRootIndex: number;
    /** Exclusive end in root-content-cell space. */
    endRootIndex: number;
    /** Stable key for name overrides and for rendering stable React keys. */
    key: string;
    /** Root content cell ID at `startRootIndex`, when a cell exists. */
    startCellId?: string;
    /** Display name (source-stored name or target override). Callers format fallbacks. */
    name?: string;
    /** "custom" = user-defined; "auto" = arithmetic chunk or auto-tail subdivision. */
    source: "auto" | "custom";
    /**
     * Cells in this subdivision flagged `data.needsResolution`. Drives the
     * warning marker on the subdivision row in the milestone navigation.
     */
    unresolvedCellCount?: number;
}

type BaseCustomCellMetaData = {
    id: string;
    type: CodexCellTypes;
    edits: EditHistory[];
    parentId?: string; // UUID of parent cell (for child cells like cues, paratext, etc.)
    isLocked?: boolean;
    /**
     * Markdown / OBS round-trip: UTF-16 start (inclusive) and end (exclusive) offsets into the canonical source string.
     */
    sourceSpan?: { start: number; end: number };
};

export type BaseCustomNotebookCellData = Omit<vscode.NotebookCellData, 'metadata'> & {
    metadata: BaseCustomCellMetaData;
};

type CustomCellMetaData = BaseCustomCellMetaData & {
    data?: CodexData;
    attachments?: {
        [key: string]: {
            url: string;
            type: string;
            createdAt: number;
            updatedAt: number;
            isDeleted: boolean;
            isMissing?: boolean;
            validatedBy?: ValidationEntry[];
            createdBy?: string;
        };
    };
    cellLabel?: string;
    selectedAudioId?: string; // Points to attachment key for explicit audio selection
    selectionTimestamp?: number; // Timestamp when selectedAudioId was last set
};

export type CustomNotebookCellData = Omit<vscode.NotebookCellData, 'metadata'> & {
    metadata: CustomCellMetaData;
};

export interface CustomNotebookMetadata {
    id: string;
    textDirection?: "ltr" | "rtl";
    textDirectionSource?: "global" | "local"; // Track whether text direction was set globally or locally
    perf?: any;
    attachments?: {
        [key: string]: {
            url: string;
            type: string;
        };
    };
    originalName: string;
    sourceFsPath: string | undefined;
    codexFsPath: string | undefined;
    navigation: NavigationCell[];
    videoUrl?: string;
    audioOnly?: boolean; // When true, the document contains only audio segments with no source text
    sourceCreatedAt: string;
    codexLastModified?: string;
    corpusMarker: string;
    validationMigrationComplete?: boolean;
    fontSize?: number;
    fontSizeSource?: "global" | "local"; // Track whether font size was set globally or locally
    lineNumbersEnabled?: boolean;
    lineNumbersEnabledSource?: "global" | "local"; // Track whether line numbers visibility was set globally or locally
    /** When true, the editor will download/stream audio as soon as a cell opens */
    autoDownloadAudioOnOpen?: boolean;
    /** When true, clicking the microphone icon in the cell list auto-starts recording */
    autoRecordOnMicClick?: boolean;
    /**
     * Number of seconds to count down before recording begins. 0 disables
     * the visible countdown but a 250ms click-debounce is still enforced.
     */
    recordingCountdownSeconds?: number;
    /** When true, backtranslations will be displayed inline below cells */
    showInlineBacktranslations?: boolean;
    fileDisplayName?: string;
    edits?: FileEditHistory[];
    importerType?: FileImporterType;
    /**
     * The original filename of the imported artifact (if any).
     * Example: "MAT.idml", "mydoc.docx"
     */
    originalFileName?: string;
    /** SHA-256 of the stored original, set by the importer after deduplication. */
    originalFileHash?: string;
    /**
     * Canonical source identifier for the imported artifact.
     * Stored at notebook-level (not per-cell). For most importers this matches originalFileName.
     */
    sourceFile?: string;
    /**
     * Timestamp added to non-biblical imports to ensure unique filenames.
     * Format: "YYYYMMDD_HHmmss" (e.g., "20260127_143025")
     * This allows importing changed source files multiple times without overwriting.
     */
    importTimestamp?: string;
    /**
     * One-time import context derived from the import process.
     * This is the canonical home for attributes that do not vary per-cell.
     */
    importContext?: NotebookImportContext;
    /**
     * USFM round-trip export: original file content and line-to-cell mappings.
     * Stored by the USFM Experimental importer so export can work without the file in attachments.
     */
    structureMetadata?: {
        originalUsfmContent: string;
        lineMappings?: Array<{ lineIndex: number; cellId?: string;[key: string]: unknown; }>;
    };
    /**
     * When true, translated cells are validated against the source HTML structure.
     * Mismatches are flagged in the editor and warned about during round-trip export.
     */
    enforceHtmlStructure?: boolean;
    /**
     * Markdown round-trip: `originalFileData` / attachments store UTF-8 of post-footnote processed text; cell `sourceSpan` indices refer to that string.
     */
    markdownRoundTripSource?: "processed-utf8";
}

type CustomNotebookDocument = vscode.NotebookDocument & {
    metadata: CustomNotebookMetadata;
};

export type NotebookAsJSONData<TCells, TMetadata> = {
    cells: TCells[];
    metadata: TMetadata;
};

type CodexNotebookAsJSONData = NotebookAsJSONData<CustomNotebookCellData, CustomNotebookMetadata>;

type FileImporterType =
    | "smart-segmenter"
    | "plaintext"
    | "audio"
    | "docx"
    | "markdown"
    | "subtitles"
    | "spreadsheet"
    | "spreadsheet-csv"
    | "spreadsheet-tsv"
    | "tms"
    | "pdf"
    | "indesign"
    | "usfm"
    | "usfm-experimental"
    | "paratext"
    | "ebible"
    | "ebibleCorpus"
    | "macula"
    | "biblica"
    | "obs";

/**
 * Minimal notebook metadata shared by importer/webview DTOs and persisted notebook metadata.
 * This avoids duplicating the same "import core" fields across webview and extension types.
 */
export type NotebookImportMetadataCore = Pick<
    CustomNotebookMetadata,
    | "id"
    | "originalFileName"
    | "sourceFile"
    | "importerType"
    | "importContext"
    | "textDirection"
    | "audioOnly"
    | "videoUrl"
    | "fileDisplayName"
> & {
    corpusMarker?: string;
    /**
     * Import-time timestamp (webview DTOs). The provider may map this into sourceCreatedAt.
     */
    createdAt?: string;
    isCodex?: boolean;
};

/**
 * How the user chose to handle a file that was already imported into this
 * project. Presented by the NewSourceUploader review step and acted on by
 * `NewSourceUploaderProvider`.
 *
 * - `new`: ignore the existing pair; create a separate, untranslated pair.
 * - `overwrite`: rebuild the existing pair in place, keeping its translations.
 * - `copy`: leave the existing pair alone; write the rebuilt result, including
 *   its translations, to a new pair.
 */
export type ReimportMode = "new" | "overwrite" | "copy";

/** Effect an update import would have, from a dry-run merge. */
export interface ReimportMergeStats {
    /** TEXT cells in the new parse. */
    totalNewCells: number;
    /** New cells that matched an existing cell (existing id preserved). */
    matchedCells: number;
    /** Matched cells whose existing target had translated content. */
    translationsCarried: number;
    /** Existing TEXT cells with no counterpart in the new parse (soft-deleted). */
    droppedOldCells: number;
    /** Soft-deleted cells that had translated content (hidden work). */
    droppedTranslations: number;
    /** New TEXT cells with no existing counterpart, inserted in document order. */
    insertedCells: number;
    /** Matched cells whose source content changed, flagged for re-resolution. */
    flaggedCells: number;
    /** Flagged cells whose translation was validated; the validation is withdrawn. */
    unvalidatedCells: number;
}

/** One row in the pre-import change report shown to the user. */
export interface ReimportCellChange {
    kind: "inserted" | "updated" | "removed";
    /** The id the cell will carry after the update. */
    cellId: string;
    /** Milestone/chapter label, used to group the report by section. */
    milestone?: string;
    /** Plain-text preview of the cell's source content after the update. */
    preview: string;
    /** Whether this cell will be flagged as needing re-resolution. */
    needsResolution: boolean;
    /** Whether a translation is attached (carried over, or about to be hidden). */
    hasTranslation: boolean;
}

/** An existing notebook pair an incoming file could update. */
export interface ReimportTargetOption {
    notebookBaseName: string;
    /** Project display name, e.g. "GEN-DEU (Biblica)" or "NEW GEN-DEU". */
    displayName: string;
    /** How many target cells already hold a translation. */
    translationCount: number;
    /** What updating this pair would do. */
    stats: ReimportMergeStats;
    /** Per-cell detail behind `stats`. */
    changes: ReimportCellChange[];
}

/**
 * A file in the current import batch that already exists in the project, with
 * everything the review UI needs to explain the choice.
 */
export interface ReimportCandidate {
    /** Index into the batch's `notebookPairs`. */
    pairIdx: number;
    /** The file name the user selected. */
    fileName: string;
    /**
     * "content": the exact same bytes were imported before.
     * "fileName": a file with this name was imported before, but its content
     * has changed since — the usual update case.
     */
    matchedBy: "content" | "fileName";
    /**
     * Every existing pair that came from this original file. When there is
     * more than one (duplicate imports), the user picks by `displayName`.
     * The first is the default (the pair with the most translations).
     */
    options: ReimportTargetOption[];
    /** What updating the currently default option would do. */
    stats: ReimportMergeStats;
    /** Per-cell detail behind `stats`. */
    changes: ReimportCellChange[];
}

/** The user's answer for one candidate. */
export interface ReimportDecision {
    pairIdx: number;
    mode: ReimportMode;
    /** Which option to update. Required unless `mode` is `new`. */
    notebookBaseName?: string;
}

export type NotebookImportContext = {
    importerType?: FileImporterType | string;
    fileName?: string;
    originalFileName?: string;
    originalHash?: string;
    documentId?: string;
    documentVersion?: string;
    importTimestamp?: string;
    fileSize?: number;
    [key: string]: unknown;
};

/**
 * Represents information about a single milestone in a document.
 * Milestones are used as the primary navigation unit for pagination.
 */
export interface MilestoneInfo {
    /** 0-based milestone index */
    index: number;
    /** Position in the full cells array where this milestone cell is located */
    cellIndex: number;
    /** Display value for the milestone (e.g., "1", "2", chapter name) */
    value: string;
    /** Number of content cells in this milestone section (excluding milestone cell itself) */
    cellCount: number;
    /**
     * Content cells in this milestone flagged `data.needsResolution` — cells whose
     * source content changed during an update import, so the existing translation
     * may no longer line up. Drives the warning marker in the milestone navigation.
     * Absent or 0 means nothing needs attention.
     */
    unresolvedCellCount?: number;
    /**
     * Resolved subdivisions for this milestone, in order. When present, overrides the
     * arithmetic `cellsPerPage` pagination. Computed by
     * `codexDocument.buildMilestoneIndex` based on the milestone cell's stored
     * `metadata.data.subdivisions` (plus `metadata.data.subdivisionNames` on target
     * documents). If no custom subdivisions exist, this is an array of one or more
     * auto-subdivisions matching the arithmetic chunking.
     */
    subdivisions?: SubdivisionInfo[];
}

/**
 * Index of all milestones in a document, used for milestone-based pagination.
 */
export interface MilestoneIndex {
    /** Array of milestone information */
    milestones: MilestoneInfo[];
    /** Total content cells in the document (excluding milestone cells) */
    totalCells: number;
    /** Number of cells per page for sub-pagination within milestones */
    cellsPerPage: number;
    /** Progress data for each milestone (1-based milestone number -> progress) */
    milestoneProgress?: Record<number, {
        percentTranslationsCompleted: number;
        percentAudioTranslationsCompleted: number;
        percentFullyValidatedTranslations: number;
        percentAudioValidatedTranslations: number;
        percentTextValidatedTranslations: number;
    }>;
}

interface QuillCellContent {
    cellMarkers: string[];
    cellContent: string;
    cellType: CodexCellTypes;
    editHistory: Array<EditHistory>;
    timestamps?: Timestamps;
    audioTimestamps?: Timestamps;
    cellLabel?: string;
    merged?: boolean;
    deleted?: boolean;
    hidden?: boolean;
    data?: { [key: string]: any; footnotes?: Footnote[]; };
    attachments?: { [attachmentId: string]: { type: string; isDeleted?: boolean; isMissing?: boolean; url?: string; validatedBy?: ValidationEntry[]; }; };
    metadata?: {
        selectedAudioId?: string;
        selectionTimestamp?: number;
        isLocked?: boolean;
        [key: string]: any;
    };
}

interface Timestamps {
    startTime?: number;
    endTime?: number;
    format?: string;
}

/* This is the project overview that populates the project manager webview */
interface ProjectOverview extends Project {
    projectName: string;
    projectId: string;
    abbreviation: string;
    sourceLanguage: LanguageMetadata;
    targetLanguage: LanguageMetadata;
    category?: string; // Keep for backward compatibility
    validationCount?: number;
    validationCountAudio?: number;
    userName: string;
    userEmail: string;
    sourceTexts?: vscode.Uri[] | never[];
    targetTexts?: vscode.Uri[] | never[];
    targetFont: string;
    primarySourceText?: vscode.Uri;
    isAuthenticated: boolean;
    meta: Omit<Project["meta"], "generator"> & {
        generator: Project["meta"]["generator"] & { userEmail?: string; };
        validationCount?: number;
        validationCountAudio?: number;
    };
}

/** A snapshot of a single user's Codex app (host IDE) version, recorded on project open and after sync */
type ProjectUserVersionEntry = {
    userName: string;
    /**
     * Host IDE / app binary version. For Codex builds this is the full
     * `RELEASE_VERSION` read from `product.json` (e.g. `1.108.12007`,
     * which encodes the MS tag plus the patch-rebuild suffix).
     * Falls back to `vscode.version` when `product.json` can't be read.
     */
    codexVersion: string;
    /** Epoch milliseconds when this entry was last written */
    updatedAt: number;
};

export type NativeToolKey = "search" | "sync" | "audio";

export type NativeToolStatusEntry = {
    username: string;
    timestamp: number;
    nonNative: NativeToolKey[];
};

/* This is the project metadata that is saved in the metadata.json file */
type ProjectMetadata = {
    projectName?: string;
    projectId?: string;
    /** Set to true once the user has completed the AI translation instructions / system message setup for this project. Used to gate the SystemMessageStep so it is only shown once. */
    aiInstructionsCompleted?: boolean;
    format: string;
    /** Registry of original imported files (hash, fileName, referencedBy) - stored in metadata.json for sync/merge */
    originalFilesHashes?: {
        version: number;
        files: { [hash: string]: { hash: string; fileName: string; originalNames: string[]; referencedBy: string[]; addedAt: string; }; };
        fileNameToHash: { [fileName: string]: string; };
    };
    edits?: ProjectEditHistory[];
    /** Per-user Codex editor version tracking for deploy compatibility checks */
    users?: ProjectUserVersionEntry[];
    meta: {
        version: string;
        category: string;
        generator: {
            softwareName: string;
            softwareVersion: string;
            userName: string;
            userEmail?: string;
        };
        defaultLocale: string;
        dateCreated: string;
        normalization: string;
        comments?: string[];
        primarySourceText?: vscode.Uri;
        /** Extension version requirements for sync compatibility */
        requiredExtensions?: {
            codexEditor?: string;
            frontierAuthentication?: string;
        };
        requiredBinary?: { codexBinary: string };
        /** Pin specific extension versions for this project */
        pinnedExtensions?: Record<string, {
            timestamp?: number;
            version?: string;
            url?: string;
        }>;
        /** List of users that should be forced to restore/update their project when opening */
        initiateRemoteUpdatingFor?: RemoteUpdatingEntry[];
        abbreviation?: string;
        nativeToolStatus?: NativeToolStatusEntry[];
        nativeToolStatusHistory?: NativeToolStatusEntry[];
        /** Project swap information for swapping to a new Git repository */
        projectSwap?: ProjectSwapInfo;
    };
    idAuthorities: {
        [key: string]: {
            id: string;
            name: {
                [lang: string]: string;
            };
        };
    };
    identification: {
        primary: {
            [authority: string]: {
                [id: string]: {
                    revision: string;
                    timestamp: string;
                };
            };
        };
        name: {
            [lang: string]: string;
        };
        description: {
            [lang: string]: string;
        };
        abbreviation: {
            [lang: string]: string;
        };
    };
    languages: Array<LanguageMetadata>;
    type: {
        flavorType: {
            name: string;
            flavor: {
                name: string;
                usfmVersion?: string;
                translationType?: string;
                audience?: string;
                projectType?: string;
            };
            currentScope: {
                [book: string]: any[];
            };
        };
    };
    confidential: boolean;
    agencies: Array<{
        id: string;
        roles: string[];
        url?: string;
        name: {
            [lang: string]: string;
        };
        abbr?: {
            [lang: string]: string;
        };
    }>;
    targetAreas?: Array<{
        code: string;
        name: {
            [lang: string]: string;
        };
    }>;
    ingredients?: {
        [path: string]: {
            checksum: {
                md5: string;
            };
            mimeType: string;
            size: number;
            scope?: {
                [book: string]: any[];
            };
        };
    };
    copyright?: {
        shortStatements: Array<{
            statement: string;
            mimetype: string;
            lang: string;
        }>;
    };
};

// Update or add these function signatures
declare function searchTargetCellsByQuery(
    translationPairsIndex: MiniSearch,
    query: string,
    k?: number
): MinimalCellResult[];

declare function getTranslationPairsFromSourceCellQuery(
    translationPairsIndex: MiniSearch,
    query: string,
    k?: number
): TranslationPair[];

declare function getSourceCellByCellIdFromAllSourceCells(
    sourceTextIndex: MiniSearch,
    cellId: string
): SourceCellVersions | null;

declare function getTargetCellByCellId(
    translationPairsIndex: MiniSearch,
    cellId: string
): MinimalCellResult | null;

declare function getTranslationPairFromProject(
    translationPairsIndex: MiniSearch,
    cellId: string
): TranslationPair | null;

declare function searchParallelCells(
    translationPairsIndex: MiniSearch,
    sourceTextIndex: MiniSearch,
    query: string,
    k?: number
): TranslationPair[];

export type SupportedFileExtension = "vtt" | "txt" | "usfm" | "sfm" | "SFM" | "USFM";

export type FileType = "subtitles" | "plaintext" | "usfm" | "usx" | "csv" | "tsv" | "codex";

export interface FileTypeMap {
    vtt: "subtitles";
    txt: "plaintext";
    usfm: "usfm";
    usx: "usx";
    sfm: "usfm";
    SFM: "usfm";
    USFM: "usfm";
    codex: "codex";
}

export interface RemoteUpdatingEntry {
    userToUpdate: string;
    addedBy: string;
    createdAt: number;
    updatedAt: number;
    cancelled: boolean;
    cancelledBy: string;
    executed: boolean;
    clearEntry?: boolean;
    /** @deprecated Use cancelled instead */
    deleted?: boolean;
    /** @deprecated Use cancelledBy instead */
    deletedBy?: string;
}

export interface ProjectSwapUserEntry {
    userToSwap: string;
    createdAt: number;
    updatedAt: number;
    executed: boolean;
    /** When this user completed their swap */
    swapCompletedAt?: number;
}

/**
 * Individual swap entry - one per swap initiation
 * All swap information is self-contained in each entry
 */
export interface ProjectSwapEntry {
    /**
     * Unique identifier for this specific swap event.
     * Generated once when a swap is first initiated.
     * Each swap in a chain gets a NEW swapUUID (A→B gets uuid-ab, B→C gets uuid-bc).
     * 
     * This is the primary key used for entry matching during merges.
     * Both OLD and NEW project perspectives of the same swap share the same UUID.
     */
    swapUUID: string;

    /**
     * Immutable timestamp when this swap was initiated.
     * This value never changes after the swap is created.
     */
    swapInitiatedAt: number;

    /**
     * Last modification timestamp for ENTRY-LEVEL changes only.
     * Updated when: swapStatus, cancelledBy, cancelledAt, URLs, names change.
     * NOT updated when: swappedUsers array changes (use swappedUsersModifiedAt).
     */
    swapModifiedAt: number;

    /**
     * Last modification timestamp for swappedUsers array changes.
     * Updated when: users are added/updated in swappedUsers array.
     * Used during merge to determine which swappedUsers data to prioritize.
     */
    swappedUsersModifiedAt?: number;

    /** Only active or cancelled - execution state lives in localProjectSettings.json */
    swapStatus: "active" | "cancelled";

    /** TRUE = this entry is in the OLD (source) project
     *  FALSE = this entry is in the NEW (destination) project
     *  Swap detection ONLY happens when isOldProject === true */
    isOldProject: boolean;

    /** Source repository info (the OLD project) */
    oldProjectUrl: string;
    oldProjectName: string;

    /** Target repository info (the NEW project URL) */
    newProjectUrl: string;
    newProjectName: string;

    /** Who initiated and optional reason */
    swapInitiatedBy: string;
    swapReason?: string;

    /**
     * Users who completed this swap (moved to new project).
     * This array is merged across OLD and NEW projects during sync.
     * Users are matched by BOTH userToSwap AND createdAt (together as unique key).
     */
    swappedUsers?: ProjectSwapUserEntry[];

    /** If cancelled, who cancelled it and when */
    cancelledBy?: string;
    cancelledAt?: number;
}

/**
 * Project Swap - Swap entire team from old Git repository to new one with clean history
 * 
 * This allows instance administrators to move all users to a fresh repository while
 * preserving all working files (.codex, .source, uncommitted changes, etc.)
 * 
 * Structure supports history preservation: cancelling and re-initiating creates new entries
 * in swapEntries array, preserving the history of all swap operations.
 * 
 * All swap information is contained within the entries - no top-level fields needed.
 */
export interface ProjectSwapInfo {
    /** Array of swap entries - supports history preservation */
    swapEntries?: ProjectSwapEntry[];

    // ============ CONVENIENCE FIELDS (computed from active entry) ============
    // These are populated from the active swapEntry for easy access in webviews
    // They are derived values, not stored in metadata.json

    /** Whether this project is the OLD (source) project - derived from active entry */
    isOldProject?: boolean;

    /** URL of the old project (from active swap entry) - for display/filtering */
    oldProjectUrl?: string;

    /** Name of the old project (from active swap entry) - for display */
    oldProjectName?: string;

    /** URL of the new project (from active swap entry) - for display/filtering */
    newProjectUrl?: string;

    /** Name of the new project (from active swap entry) - for display */
    newProjectName?: string;

    /** Current swap status (from active swap entry) - "active" | "cancelled" */
    swapStatus?: "active" | "cancelled";

    /** Whether the current user has already completed this swap - derived, not stored in metadata.json */
    currentUserAlreadySwapped?: boolean;
}

/**
 * Local (non-synced) state tracking for project swap
 * Stored in localProjectSettings.json
 */
export interface LocalProjectSwap {
    /** Whether a swap is pending for this user */
    pendingSwap: boolean;

    /** Links to the swapUUID from the active ProjectSwapEntry - used to track the swap chain locally */
    swapUUID: string;

    /** Path to backup .zip file */
    backupPath?: string;

    /** Whether swap is currently in progress */
    swapInProgress: boolean;

    /** Number of swap attempts */
    swapAttempts: number;

    /** Timestamp of last swap attempt */
    lastAttemptTimestamp?: number;

    /** Error from last failed attempt */
    lastAttemptError?: string;
}

export interface AggregatedMetadata {
    id: string;
    originalName: string;
    sourceFsPath?: string;
    codexFsPath?: string;
    videoUrl?: string;
    lastModified?: string;
    gitStatus?:
    | "uninitialized"
    | "modified"
    | "added"
    | "deleted"
    | "renamed"
    | "conflict"
    | "untracked"
    | "committed";
}

// Add these to your existing types
export interface ValidationResult {
    isValid: boolean;
    errors: ValidationError[];
}

export interface ValidationError {
    code: ValidationErrorCode;
    message: string;
    details?: unknown;
}

export interface SourceFileValidationOptions {
    maxFileSizeBytes?: number;
    supportedExtensions?: FileTypeMap;
    minDiskSpaceBytes?: number;
}

interface ImportedContent {
    id: string;
    content: string;
    startTime?: number;
    endTime?: number;
    edits?: EditHistory[];
}

export interface FootnoteListNote {
    cellId: string;
    verseNumber: string;
    content: string;
}

export interface FootnoteListMilestone {
    label: string;
    notes: FootnoteListNote[];
}

export interface FootnoteListFile {
    fileName: string;
    uri: string;
    textDirection: "ltr" | "rtl";
    milestones: FootnoteListMilestone[];
}

export type FootnotesListMessageFromWebview =
    | { command: "webviewReady"; }
    | { command: "openFootnote"; uri: string; cellId: string; };

export type FootnotesListMessageToWebview =
    | { command: "footnotes"; files: FootnoteListFile[]; }
    | { command: "footnotesError"; message: string; };

// Add or verify these message types
type ProjectManagerMessageFromWebview =
    | { command: "sendProjectsList"; data: Project[]; }
    | { command: "requestProjectOverview"; }
    | { command: "error"; message: string; }
    | { command: "webviewReady"; }
    | { command: "refreshState"; }
    | { command: "initializeProject"; }
    | { command: "renameProject"; }
    | { command: "changeProjectName"; projectName: string; }
    | { command: "changeSourceLanguage"; language: LanguageMetadata; }
    | { command: "changeTargetLanguage"; language: LanguageMetadata; }
    | { command: "editAbbreviation"; }
    | { command: "selectCategory"; }
    | { command: "setValidationCount"; }
    | { command: "setValidationCountAudio"; }
    | { command: "openSourceUpload"; }
    | { command: "openExportView"; }
    | { command: "openFootnotesList"; }
    | { command: "openAISettings"; }
    | { command: "openInterfaceSettings"; }
    | { command: "openLicenseSettings"; }
    | { command: "openExportView"; }
    | { command: "openFootnotesList"; }
    | { command: "closeProject"; }
    | { command: "createNewWorkspaceAndProject"; }
    | { command: "openProject"; data: { path: string; }; }
    | { command: "addWatchFolder"; }
    | { command: "removeWatchFolder"; data: { path: string; }; }
    | { command: "refreshProjects"; }
    | { command: "openProjectSettings"; }
    | { command: "downloadSourceText"; }
    | { command: "selectprimarySourceText"; data: string; }
    | { command: "openBible"; data: { path: string; }; }
    | { command: "checkPublishStatus"; }
    | { command: "publishProject"; }
    | { command: "syncProject"; }
    | { command: "openEditAnalysis"; }
    | { command: "getSyncSettings"; }
    | {
        command: "updateSyncSettings";
        data: { autoSyncEnabled: boolean; syncDelayMinutes: number; };
    }
    | { command: "triggerSync"; }
    | { command: "downloadSyncRuntime"; }
    | { command: "editBookName"; content: { bookAbbr: string; newBookName: string; }; }
    | { command: "setEnforceHtmlStructure"; content: { bookAbbr: string; enforceHtmlStructure: boolean; }; }
    | { command: "editCorpusMarker"; content: { corpusLabel: string; newCorpusName: string; }; }
    | {
        command: "deleteCorpusMarker";
        content: {
            corpusLabel: string;
            displayName: string;
            children: Array<{ uri: string; label: string; type: string; }>;
        };
    }
    | { command: "openCellLabelImporter"; }
    | { command: "openCodexMigrationTool"; }
    | { command: "navigateToMainMenu"; }
    | { command: "openLoginFlow"; }
    | { command: "project.delete"; data: { path: string; }; }
    | { command: "checkForUpdates"; }
    | { command: "downloadUpdate"; }
    | { command: "installUpdate"; }
    | { command: "openExternal"; url: string; }
    | { command: "setGlobalFontSize"; }
    | { command: "setGlobalTextDirection"; }
    | { command: "setGlobalLineNumbers"; }
    | { command: "getAsrSettings"; }
    | { command: "saveAsrSettings"; data: { endpoint: string; }; }
    | { command: "fetchAsrModels"; data: { endpoint: string; }; }
    | { command: "setValidationCountDirect"; data: { count: number; }; }
    | { command: "setValidationCountAudioDirect"; data: { count: number; }; }
    | { command: "publishStatusUpdate"; data: { isPublishingInProgress: boolean; publishingStage: string; }; };

interface ProjectManagerState {
    projectOverview: ProjectOverview | null;
    webviewReady: boolean;
    watchedFolders: string[];
    projects: Array<LocalProject> | null;
    isScanning: boolean;
    canInitializeProject: boolean;
    workspaceIsOpen: boolean;
    repoHasRemote: boolean;
    isInitializing: boolean;
    isSyncInProgress: boolean;
    syncStage: string;
    isImportInProgress: boolean;
    isPublishingInProgress: boolean;
    publishingStage: string;
    updateState: 'ready' | 'downloaded' | 'available for download' | 'downloading' | 'updating' | 'checking for updates' | 'idle' | 'disabled' | null;
    updateVersion: string | null;
    isCheckingForUpdates: boolean;
    appVersion: string | null;
}
type ProjectManagerMessageToWebview =
    | {
        command: "stateUpdate";
        data: ProjectManagerState;
    }
    | {
        command: "publishStatus";
        data: {
            repoHasRemote: boolean;
        };
    }
    | {
        command: "syncSettingsUpdate";
        data: {
            autoSyncEnabled: boolean;
            syncDelayMinutes: number;
            isFrontierExtensionEnabled: boolean;
            isAuthenticated: boolean;
            isGitAvailable: boolean;
        };
    }
    | {
        command: "syncStatusUpdate";
        data: {
            isSyncInProgress: boolean;
            syncStage: string;
            isImportInProgress?: boolean;
        };
    }
    | {
        command: "publishStatusUpdate";
        data: {
            isPublishingInProgress: boolean;
            publishingStage: string;
        };
    }
    | {
        command: "updateStateChanged";
        data: {
            updateState: 'ready' | 'downloaded' | 'available for download' | 'downloading' | 'updating' | 'checking for updates' | 'idle' | 'disabled' | null;
            updateVersion: string | null;
            isCheckingForUpdates: boolean;
        };
    }
    | { command: "asrSettings"; data: { endpoint: string; }; }
    | { command: "asrModels"; data: string[]; }
    | { command: "asrSettingsSaved"; };

// Ensure the Project type is correctly defined
interface LocalProject {
    name: string;
    path: string;
    lastOpened?: Date;
    lastModified: Date;
    version: string;
    hasVersionMismatch?: boolean;
    gitOriginUrl?: string;
    description: string;
    isOutdated?: boolean;
    mediaStrategy?: MediaFilesStrategy;
    pendingUpdate?: {
        required: boolean;
        reason?: string;
        detectedAt?: number;
    };
    hasFolderNameMismatch?: boolean;
    correctFolderName?: string;
    projectSwap?: ProjectSwapInfo;
    /** Cached display name from GitLab API, persisted in localProjectSettings.json so it survives offline/orphaned states */
    displayedProjectName?: string;
}

export interface BiblePreview extends BasePreview {
    type: "bible";
    original: {
        preview: string;
        validationResults: {
            isValid: boolean;
            errors: Array<{ message: string; }>;
        }[];
    };
    transformed: {
        sourceNotebooks: NotebookPreview[];
        validationResults: {
            isValid: boolean;
            errors: Array<{ message: string; }>;
        }[];
    };
}

export interface NotebookPreview {
    name: string;
    cells: any[];
    metadata?: any;
}

export interface BookPreview {
    name: string;
    versesCount: number;
    chaptersCount: number;
    previewContent?: string;
}

export interface PreviewContent {
    type: string;
    original?: {
        preview: string;
        validationResults: ValidationResult[];
    };
    transformed?: {
        sourceNotebooks?: Array<NotebookPreview>;
        codexNotebooks?: Array<NotebookPreview>;
        validationResults?: ValidationResult[];
    };
}

interface RawSourcePreview {
    fileName: string;
    fileSize: number;
    fileType: string;
    type: string;
    original: {
        preview: string;
        validationResults: ValidationResult[];
    };
    transformed: {
        books: Array<BookPreview>;
        sourceNotebooks: Array<NotebookPreview>;
        codexNotebooks: Array<NotebookPreview>;
        validationResults: ValidationResult[];
    };
}

export interface TranslationPreview extends BasePreview {
    type: "translation";
    transformed: {
        sourceNotebook: {
            name: string;
            cells: Array<{
                value: string;
                metadata: { id: string; type: string; };
            }>;
        };
        targetNotebook: {
            name: string;
            cells: Array<{
                value: string;
                metadata: { id: string; type: string; };
            }>;
        };
        matchedCells: number;
        unmatchedContent: number;
        paratextItems: number;
        validationResults: ValidationResult[];
    };
}
export interface TranslationPairsPreview extends BasePreview {
    type: "translation-pairs";
    preview: {
        original: {
            preview: string;
            validationResults: ValidationResult[];
        };
        transformed: {
            sourceNotebook: {
                name: string;
                cells: Array<{
                    value: string;
                    metadata: { id: string; type: string; };
                    kind: 2 | 1;
                    languageId: "html" | "markdown" | "usj";
                }>;
            };
            targetNotebook: {
                name: string;
                cells: Array<{
                    value: string;
                    metadata: { id: string; type: string; };
                    kind: 2 | 1;
                    languageId: "html" | "markdown" | "usj";
                }>;
            };
            matchedCells: number;
            unmatchedContent: number;
            paratextItems: number;
            validationResults: ValidationResult[];
        };
    };
}


// Add Footnote interface
export interface Footnote {
    id: string;
    content: string;
}

export type ParallelViewPostMessages =
    | { command: "openFileAtLocation"; uri: string; word: string; }
    | { command: "requestPinning"; content: { cellId: string; }; }
    | { command: "chatStream"; context: string[]; query: string; editIndex?: number; }
    | { command: "navigateToMainMenu"; }
    | { command: "addedFeedback"; feedback: string; cellId: string; }
    | { command: "search"; query: string; completeOnly: boolean; }
    | { command: "deleteChatSession"; sessionId: string; }
    | { command: "startNewChatSession"; }
    | { command: "getCurrentChatSessionInfo"; }
    | { command: "getAllChatSessions"; }
    | { command: "loadChatSession"; sessionId: string; };

export type WelcomeViewPostMessages =
    | { command: "menuAction"; action: "show" | "hide" | "toggle"; }
    | { command: "openTranslationFile"; }
    | { command: "createNewProject"; }
    | { command: "openExistingProject"; }
    | { command: "viewProjects"; }
    | { command: "openLoginFlow"; }
    | { command: "navigateToMainMenu"; };

export type WelcomeViewReceiveMessages =
    | { command: "menuStateChanged"; isVisible: boolean; actionPerformed: string; }
    | { command: "showLoginLoading"; loading: boolean; }
    | { command: "startupFlowStateChanged"; isOpen: boolean; };


export interface SplashScreenMessage {
    command: "update" | "complete" | "animationComplete";
    timings?: ActivationTiming[];
}

export interface CellLabelData {
    cellId: string;
    startTime: string;
    endTime: string;
    character?: string;
    dialogue?: string;
    newLabel: string;
    currentLabel?: string;
    matched: boolean;
}

export type CellLabelImporterPostMessages =
    | { command: "importFile"; }
    | { command: "save"; labels: CellLabelData[]; selectedIds: string[]; }
    | { command: "cancel"; };

export type CellLabelImporterReceiveMessages = {
    command: "updateLabels";
    labels: CellLabelData[];
    importSource?: string;
};

export type CodexMigrationMatchMode =
    | "globalReferences"
    | "timestamps"
    | "sequential"
    | "lineNumber";

export interface MigrationMatchResult {
    fromCellId: string;
    toCellId: string;
    fromSourceValue?: string;
    toSourceValue?: string;
    reason?: string;
}

export type CodexMigrationToolPostMessages =
    | { command: "requestInitialData"; }
    | {
        command: "runMigration";
        data: {
            fromFilePath: string;
            toFilePath: string;
            matchMode: CodexMigrationMatchMode;
            forceOverride: boolean;
            /** 1-based starting line in the source file (lineNumber mode only). */
            fromStartLine?: number;
            /** 1-based starting line in the target file (lineNumber mode only). */
            toStartLine?: number;
            /** Maximum number of cells to migrate (lineNumber mode only). Omit or 0 for no limit. */
            maxCells?: number;
        };
    }
    | { command: "cancel"; };

export type CodexMigrationToolReceiveMessages =
    | {
        command: "initialData";
        targetFiles: Array<{ path: string; id: string; name: string; }>;
    }
    | {
        command: "migrationResults";
        summary: { matched: number; skipped: number; };
        results: MigrationMatchResult[];
    }
    | { command: "setLoading"; isLoading: boolean; }
    | { command: "showError"; error: string; };

export type MainMenuPostMessages =
    | { command: "focusView"; viewId: string; }
    | { command: "executeCommand"; commandName: string; }
    | { command: "webviewReady"; }
    | { command: "openExternal"; url: string; }
    // Project Manager integration
    | ProjectManagerMessageFromWebview;

// Menu interfaces
export interface MenuSection {
    title: string;
    buttons: MenuButton[];
}

export interface MenuButton {
    id: string;
    label: string;
    icon: string;
    viewId?: string;
    command?: string;
    description?: string;
}

export type MainMenuMessages =
    | { command: "updateMenu"; menuConfig: MenuSection[]; }
    | { command: "setActiveView"; viewId: string; }
    // Project Manager integration
    | ProjectManagerMessageToWebview;

export type MainMenuReceiveMessages =
    | { command: "updateMenu"; menuConfig: MenuSection[]; }
    | { command: "setActiveView"; viewId: string; };

interface MenuSection {
    title: string;
    buttons: MenuButton[];
}

interface MenuButton {
    id: string;
    label: string;
    icon: string;
    viewId?: string;
    command?: string;
    description?: string;
}

// Minimal typings for pdf-parse used in the extension host
declare module 'pdf-parse' {
    const pdfParse: (data: Buffer) => Promise<{ text: string; }>;
    export default pdfParse;
}

// NewSourceUploader message types (moved to plugin types)
export type NewSourceUploaderPostMessages = any; // Placeholder - actual types are in plugin.ts

interface CodexItem {
    uri: vscode.Uri | string;
    label: string;
    type: "corpus" | "codexDocument";
    children?: CodexItem[];
    corpusMarker?: string;
    progress?: {
        percentTranslationsCompleted: number;
        percentAudioTranslationsCompleted: number;
        percentAudioValidatedTranslations: number;
        percentTextValidatedTranslations: number;
        percentFullyValidatedTranslations: number;
        textValidationLevels?: number[];
        audioValidationLevels?: number[];
        requiredTextValidations?: number;
        requiredAudioValidations?: number;
    };
    sortOrder?: string;
    fileDisplayName?: string;
    enforceHtmlStructure?: boolean;
    /** True when this document references a chapter video (remote URL or local file). */
    hasVideo?: boolean;
    /**
     * How the referenced chapter video is currently available:
     *  - "url"        → remote streamed URL
     *  - "saved"      → downloaded real bytes in the project
     *  - "streamable" → LFS pointer only (download/stream on demand)
     *  - "missing"    → local reference resolving to neither bytes nor a pointer
     */
    videoAvailability?: "url" | "saved" | "streamable" | "missing";
    /**
     * True when a streamable (not-downloaded) video currently has a temporary
     * copy in this session's video cache (i.e. it was "loaded" this session).
     * Lets the card distinguish "loaded (temporary)" from "available to download".
     */
    videoCached?: boolean;
    /** Size of a local video in bytes when known (real bytes or LFS pointer size). */
    videoSizeBytes?: number;
    /**
     * Internal: the raw stored video reference, kept on the host so video
     * availability can be recomputed on demand (download/free) without
     * re-reading the notebook. Stripped before sending to the webview.
     */
    videoUrl?: string;
}
type EditorReceiveMessages =
    | {
        type: "saveHtmlSaved";
        content: {
            requestId?: string;
            cellId: string;
            success: boolean;
            error?: string;
        };
    }
    | {
        /**
         * Forwarded from the extension host's `vscode.window.onDidChangeWindowState`.
         * Webview iframes don't reliably receive OS-level focus / visibilitychange
         * events, so the host relays them. The audio recorder uses `focused: true`
         * to refresh microphone availability (a permission can only change while
         * the user is away in OS settings).
         */
        type: "windowFocusChanged";
        focused: boolean;
    }
    | {
        type: "providerSendsInitialContent";
        content: QuillCellContent[];
        isSourceText: boolean;
        sourceCellMap: SourceCellMap;
        username?: string;
        validationCount?: number;
        validationCountAudio?: number;
        isAuthenticated?: boolean;
        userAccessLevel?: number;
    }
    | {
        type: "providerSendsInitialContentPaginated";
        /**
         * Monotonic revision number for the document content as observed by the provider.
         * Used by the webview to ignore out-of-order / stale payloads.
         */
        rev?: number;
        milestoneIndex: MilestoneIndex;
        cells: QuillCellContent[];
        currentMilestoneIndex: number;
        currentSubsectionIndex: number;
        isSourceText: boolean;
        sourceCellMap: SourceCellMap;
        username?: string;
        validationCount?: number;
        validationCountAudio?: number;
        isAuthenticated?: boolean;
        userAccessLevel?: number;
        /**
         * When true, milestone subdivisions always display their numeric cell
         * range even when a user-assigned name exists. Mirrors the workspace
         * setting `codex-editor-extension.useSubdivisionNumberLabels`.
         */
        useSubdivisionNumberLabels?: boolean;
        /**
         * When true, the milestone-placement editing controls render in the
         * MilestoneAccordion's settings mode (add/remove/promote/demote).
         * Mirrors `codex-editor-extension.enableMilestonePlacementEditing`.
         * Off by default — the feature is gated behind a setting because it
         * restructures the document, not just relabels regions.
         */
        enableMilestonePlacementEditing?: boolean;
        /**
         * When true, this payload is a server-initiated push (e.g. after a
         * structural milestone edit on the source or a mirror from another
         * webview) and must be applied even when the webview's tracked
         * position no longer matches `currentMilestoneIndex` /
         * `currentSubsectionIndex`. The webview should also realign its refs
         * to the message's position. Without this flag the webview's stale
         * guard would reject the message and leave the accordion frozen on
         * the pre-edit structure.
         */
        force?: boolean;
    }
    | {
        type: "providerSendsCellPage";
        /**
         * Monotonic revision number for the document content as observed by the provider.
         * Used by the webview to ignore out-of-order / stale payloads.
         */
        rev?: number;
        milestoneIndex: number;
        subsectionIndex: number;
        cells: QuillCellContent[];
        sourceCellMap: SourceCellMap;
    }
    | {
        type: "providerSendsSubsectionProgress";
        milestoneIndex: number;
        subsectionProgress: Record<number, {
            percentTranslationsCompleted: number;
            percentAudioTranslationsCompleted: number;
            percentFullyValidatedTranslations: number;
            percentAudioValidatedTranslations: number;
            percentTextValidatedTranslations: number;
            textValidationLevels?: number[];
            audioValidationLevels?: number[];
            requiredTextValidations?: number;
            requiredAudioValidations?: number;
        }>;
    }
    | {
        type: "preferredEditorTab";
        tab:
        | "source"
        | "backtranslation"
        | "footnotes"
        | "timestamps"
        | "audio";
    }
    | {
        type: "pasteAsPlainTextPreference";
        enabled: boolean;
    }
    | {
        type: "providerAutocompletionState";
        state: {
            isProcessing: boolean;
            totalCells: number;
            completedCells: number;
            currentCellId?: string;
            cellsToProcess: string[];
            progress: number;
        };
    }
    | {
        type: "providerStructureResolveState";
        state: {
            isProcessing: boolean;
            totalCells: number;
            completedCells: number;
            currentCellId?: string;
            cellsToProcess: string[];
            progress: number;
        };
    }
    | {
        type: "providerSingleCellTranslationState";
        state: {
            isProcessing: boolean;
            cellId?: string;
            progress: number;
        };
    }
    | {
        type: "providerSingleCellQueueState";
        state: {
            isProcessing: boolean;
            totalCells: number;
            completedCells: number;
            currentCellId?: string;
            cellsToProcess: string[];
            progress: number;
        };
    }
    | {
        type: "cellTranslationCompleted";
        cellId: string;
        success: boolean;
        cancelled?: boolean;
        error?: string;
    }
    | {
        type: "providerUpdatesCell";
        content: {
            cellId: string;
            progress: number;
            completedCells?: number;
            totalCells?: number;
            text?: string;
        };
    }
    | {
        type: "providerCompletesChapterAutocompletion";
        content?: {
            progress?: number;
            completedCells?: number;
            totalCells?: number;
        };
    }
    | {
        type: "autocompleteChapterStart";
        cellIds: string[];
        totalCells: number;
    }
    | {
        type: "processingCell";
        cellId: string;
        index: number;
        totalCells: number;
    }
    | {
        type: "cellCompleted";
        cellId: string;
        index: number;
        totalCells: number;
    }
    | {
        type: "cellError";
        cellId: string;
        index: number;
        totalCells: number;
    }
    | {
        type: "autocompleteChapterComplete";
        totalCells?: number;
    }
    | { type: "providerUpdatesTextDirection"; textDirection: "ltr" | "rtl"; }
    | { type: "providerSendsLLMCompletionResponse"; content: { completion: string; cellId: string; }; }
    | { type: "providerSendsResolvedHtmlStructure"; content: { cellId: string; resolvedContent: string; }; }
    | { type: "providerSendsABTestVariants"; content: { variants: string[]; cellId: string; testId: string; testName?: string; names?: string[]; abProbability?: number; }; }
    | { type: "jumpToSection"; content: string; }
    | { type: "providerUpdatesNotebookMetadataForWebview"; content: CustomNotebookMetadata; }
    | { type: "updateVideoUrlInWebview"; content: string; }
    | { type: "videoStreamResolving"; }
    | {
          // The user picked a video file in the OS dialog. It is staged (not yet
          // imported into the project); the editor shows it as pending until the
          // metadata modal is saved.
          type: "videoFilePicked";
          fsPath: string;
          fileName: string;
      }
    | { type: "videoStreamUnavailable"; reason: "offline" | "not-authenticated" | "not-found" | "error"; message?: string; }
    | { type: "videoNeedsDownload"; strategy: "auto-download" | "stream-and-save" | "stream-only"; }
    | {
          type: "videoReferenceStatus";
          status: "none" | "url" | "local-usable" | "missing";
          // True only in stream-and-save when a downloaded local copy exists and is
          // LFS-backed, so it can be reverted to a pointer to free space and re-streamed.
          canFreeDiskSpace?: boolean;
          // Size of the referenced video in bytes when known (real local bytes or the
          // size recorded in the LFS pointer). Omitted for remote URLs / unknown.
          videoSizeBytes?: number;
      }
    | {
        type: "milestoneProgressUpdate";
        milestoneProgress: Record<number, {
            percentTranslationsCompleted: number;
            percentAudioTranslationsCompleted: number;
            percentFullyValidatedTranslations: number;
            percentAudioValidatedTranslations: number;
            percentTextValidatedTranslations: number;
        }>;
    }
    | {
        type: "commentsForCell";
        content: {
            cellId: string;
            unresolvedCount: number;
        };
    }
    | {
        type: "commentsForCells";
        content: {
            [cellId: string]: number; // cellId -> unresolvedCount
        };
    }
    | {
        type: "similarWordingInspectionResult";
        content: SimilarWordingInspectionResult;
    }
    | {
        type: "similarWordingInspectionError";
        content: {
            cellId: string;
            error: string;
        };
    }
    | { type: "providerSendsSimilarCellIdsResponse"; content: { cellId: string; score: number; }[]; }
    | { type: "providerSendsSourceText"; content: string; }
    | {
        type: "providerSendsBacktranslation";
        content: SavedBacktranslation | null;
    }
    | {
        type: "providerSendsUpdatedBacktranslation";
        content: SavedBacktranslation | null;
    }
    | {
        type: "providerSendsExistingBacktranslation";
        content: SavedBacktranslation | null;
    }
    | {
        type: "providerSendsBatchBacktranslations";
        content: { [cellId: string]: SavedBacktranslation | null; };
    }
    | {
        type: "singleCellTranslationStarted";
        cellId: string;
    }
    | {
        type: "singleCellTranslationProgress";
        progress: number;
        cellId: string;
    }
    | {
        type: "singleCellTranslationCompleted";
        cellId: string;
    }
    | {
        type: "singleCellTranslationFailed";
        cellId: string;
        error: string;
    }
    | { type: "refreshFontSizes"; }
    | { type: "refreshMetadata"; }
    | {
        type: "refreshCurrentPage";
        /**
         * Optional rev for correlation; refresh is a pull-trigger, so the response payload rev is authoritative.
         */
        rev?: number;
        /** Optional position from provider; webview uses this when present to avoid reverting during navigation. */
        milestoneIndex?: number;
        subsectionIndex?: number;
        /**
         * When true, this refresh follows a server-initiated structural
         * change that shifted the cursor. The webview must request cells at
         * the message's `milestoneIndex` / `subsectionIndex` instead of its
         * own (now-stale) refs.
         */
        force?: boolean;
    }
    | {
        type: "asrConfig";
        content: {
            endpoint: string;
            authToken?: string;
            /** OmniASR `{iso639_3}_{Script}` code to send as `?lang=...`. Omitted when the
             *  user picks Auto-Detect or when we can't safely resolve a code. */
            lang?: string;
            /** "project" (default) → send `lang`. "auto" → omit `lang`, let the server transcribe
             *  without language conditioning. Persisted as workspace setting `asrLanguageMode`. */
            languageMode: "auto" | "project";
            /** Script preference: "auto" (best guess), "latin", or a 4-letter ISO 15924 tag.
             *  Persisted as workspace setting `asrScriptPref`. */
            scriptPref?: string;
            /** Project target-language refName, e.g. "Swahili". Used as the badge fallback when
             *  the server doesn't echo `lang` in the response. */
            projectLanguageName?: string;
        };
    }
    | { type: "startBatchTranscription"; content: { count: number; }; }
    | {
        type: "providerConfirmsBacktranslationSet";
        content: SavedBacktranslation | null;
    }
    | { type: "currentUsername"; content: { username: string; }; }
    | { type: "validationCount"; content: number; }
    | { type: "validationCountAudio"; content: number; }
    | { type: "configurationChanged"; }
    | {
        type: "validationInProgress";
        content: {
            cellId: string;
            inProgress: boolean;
            error?: string;
        };
    }
    | {
        type: "audioValidationInProgress";
        content: {
            cellId: string;
            inProgress: boolean;
            error?: string;
        };
    }
    | {
        type: "pendingValidationCleared";
        content: {
            cellIds: string[];
        };
    }
    | {
        type: "pendingAudioValidationCleared";
        content: {
            cellIds: string[];
        };
    }
    | {
        type: "pendingValidationsUpdate";
        content: {
            count: number;
            hasPending: boolean;
        };
    }
    | { type: "setChapterNumber"; content: number; }
    | {
        type: "providerUpdatesValidationState";
        content: {
            cellId: string;
            validatedBy: ValidationEntry[];
        };
    }
    | {
        type: "providerUpdatesAudioValidationState";
        content: {
            cellId: string;
            validatedBy: ValidationEntry[];
            selectedAudioId?: string;
            attachmentId?: string;
            // Monotonic per-cell version stamp from the document
            // (`cell.metadata.selectionTimestamp`). The webview uses it to
            // discard out-of-order updates so a slow/stale broadcast cannot
            // overwrite a fresher selection.
            selectionTimestamp?: number;
        };
    }
    | {
        type: "footnoteStored";
        content: {
            cellId: string;
            footnoteId?: string;
            content?: string;
            position?: number;
            deleteFootnote?: string;
        };
    }
    | {
        type: "updateFileStatus";
        status: "dirty" | "syncing" | "synced" | "none";
    }
    | {
        type: "highlightCell";
        cellId?: string;
    }
    | {
        type: "scrollToCell";
        cellId: string;
    }
    | {
        type: "updateCellsPerPage";
        cellsPerPage: number;
    }
    | {
        type: "updateSubdivisionLabelPreference";
        /**
         * When true, milestone subdivisions always display their numeric cell
         * range instead of the user-assigned name. Mirrors
         * `codex-editor-extension.useSubdivisionNumberLabels`.
         */
        useSubdivisionNumberLabels: boolean;
    }
    | {
        type: "updateMilestonePlacementEditingPreference";
        /**
         * When true, the MilestoneAccordion's settings mode reveals
         * milestone-placement editing controls (add/remove/promote/demote).
         * Mirrors `codex-editor-extension.enableMilestonePlacementEditing`.
         */
        enableMilestonePlacementEditing: boolean;
    }
    | {
        type: "editorPosition";
        position: "leftmost" | "rightmost" | "center" | "single" | "unknown";
    }
    | {
        type: "setBibleBookMap";
        data: [string, { [key: string]: any; name: string; }][];
    }
    | {
        type: "providerSendsAudioAttachments";
        // Availability now distinguishes between real local files vs LFS pointer placeholders
        attachments: { [cellId: string]: "available" | "available-local" | "available-pointer" | "available-cached" | "missing" | "deletedOnly" | "none"; };
        /**
         * Per-cell `selectedAudioId` snapshot, when known by the sender.
         *
         * Webviews use this to detect remote selection changes that arrive via sync.
         * Locally-driven selection paths (`selectAudioAttachment`/`deselectAudioAttachment`)
         * already fire `audioAttachmentSelected`, which handles cache invalidation; they
         * don't need to populate this field. The post-sync broadcast (`refreshAudioAttachmentsAfterSync`)
         * MUST populate this field so webviews can bust their `cellId`-keyed audio caches
         * when a teammate's selection change arrives.
         *
         * Values:
         *   - `string` — the explicit `selectedAudioId` for that cell
         *   - `null`   — the cell has no explicit selection
         *   - key absent — the sender doesn't know / didn't include; webview treats as "no info" (no-op)
         */
        selections?: { [cellId: string]: string | null; };
    }
    | {
        type: "providerSendsAudioData";
        content: {
            cellId: string;
            audioId: string;
            /**
             * The audioId the client explicitly asked for in its `requestAudioForCell` call.
             * Undefined when the request had no explicit id (main-editor "fetch current") or when
             * the message is a proactive provider push (e.g. after a save). The main editor uses
             * this to distinguish history-viewer downloads from responses meant for the main waveform.
             */
            requestedAudioId?: string;
            audioUrl?: string; // URL to access the audio file
            audioData?: string; // base64 data if needed
            transcription?: {
                content: string;
                timestamp: number;
                language?: string;
            };
            fileModified?: number; // File modification timestamp for cache validation
            createdBy?: string;
        };
    }
    | {
        type: "providerSendsCellAudioTimestamps";
        content: {
            cellId: string;
            audioTimestamps?: Timestamps;
        };
    }
    | {
        type: "providerSendsSourceCellTimestamps";
        content: {
            cellId: string;
            timestamps?: Timestamps;
        };
    }
    | {
        type: "correctionEditorModeChanged";
        enabled: boolean;
    }
    | {
        type: "audioAttachmentSaved";
        content: {
            cellId: string;
            audioId: string;
            requestId?: string;
            success: boolean;
            /**
             * True when the attachment metadata has been persisted to the .codex/.source file
             * (in addition to the audio file itself being written).
             */
            savedToCodexFile?: boolean;
            error?: string;
        };
    }
    | {
        type: "audioAttachmentDeleted";
        content: {
            cellId: string;
            audioId: string;
            success: boolean;
            error?: string;
            updatedAvailability?: string;
        };
    }
    | {
        type: "audioHistoryReceived";
        content: {
            cellId: string;
            audioHistory: Array<{
                attachmentId: string;
                attachment: {
                    url: string;
                    type: string;
                    createdAt: number;
                    updatedAt: number;
                    isDeleted: boolean;
                    isMissing?: boolean;
                    validatedBy?: ValidationEntry[];
                    createdBy?: string;
                    metadata?: AudioAttachmentMetadata;
                };
            }>;
            currentAttachmentId: string | null; // The ID of the currently selected/active attachment
            hasExplicitSelection: boolean; // Whether user made explicit selection vs automatic behavior
            entryAvailability?: Record<string, string>; // Per-entry file availability (available-local, available-pointer, etc.)
        };
    }
    | {
        type: "audioAttachmentRestored";
        content: {
            cellId: string;
            audioId: string;
            success: boolean;
            error?: string;
            updatedAvailability?: string;
        };
    }
    | {
        type: "audioAttachmentSelected";
        content: {
            cellId: string;
            audioId: string | null;
            success: boolean;
            error?: string;
            updatedAvailability?: string;
            // Monotonic per-cell version stamp from the document
            // (`cell.metadata.selectionTimestamp`). See comment on
            // `providerUpdatesAudioValidationState.selectionTimestamp`.
            selectionTimestamp?: number;
        };
    }
    | {
        type: "refreshCommentCounts";
        timestamp: string;
    }
    | {
        type: "audioHistorySelectionChanged";
        content: {
            cellId: string;
            selectedAudioId: string;
            validatedBy: ValidationEntry[];
        };
    }
    | {
        type: "toggleSearch";
    }
    | {
        type: "searchMatchCounts";
        query: string;
        milestoneMatchCounts: { [milestoneIdx: number]: number; };
        totalMatches: number;
        error?: string;
    };

export type AudioToolMode = "auto" | "builtin" | "force-builtin";
export type GitToolMode = "auto" | "builtin" | "force-builtin";
export type SqliteToolMode = "auto" | "builtin" | "force-builtin";

/**
 * Per-tool flag set to true when the CURRENT OS/arch has no prebuilt
 * native asset. Surfaced to the Missing-Tools / Tools-Status webview so
 * the UI can render "Not available on this platform" instead of a
 * download button that can never succeed.
 */
export interface PlatformUnsupportedFlags {
    git: boolean;
    sqlite: boolean;
    ffmpeg: boolean;
}

export type MessagesToMissingToolsWarning =
    | { command: "showWarnings"; git: boolean; nativeGitAvailable?: boolean; sqlite: boolean; nativeSqliteAvailable?: boolean; ffmpeg: boolean; platformUnsupported?: PlatformUnsupportedFlags; nativePlatformSupported?: PlatformUnsupportedFlags; }
    | { command: "updateWarnings"; git: boolean; nativeGitAvailable?: boolean; sqlite: boolean; nativeSqliteAvailable?: boolean; ffmpeg: boolean; platformUnsupported?: PlatformUnsupportedFlags; nativePlatformSupported?: PlatformUnsupportedFlags; }
    | { command: "showToolsStatus"; git: boolean; nativeGitAvailable?: boolean; sqlite: boolean; nativeSqliteAvailable?: boolean; ffmpeg: boolean; audioToolMode: AudioToolMode; gitToolMode: GitToolMode; sqliteToolMode: SqliteToolMode; syncInProgress?: boolean; audioProcessingInProgress?: boolean; platformUnsupported?: PlatformUnsupportedFlags; nativePlatformSupported?: PlatformUnsupportedFlags; }
    | { command: "toolDownloadResult"; tool: "sqlite" | "git" | "ffmpeg"; success: boolean; git: boolean; nativeGitAvailable?: boolean; sqlite: boolean; nativeSqliteAvailable?: boolean; ffmpeg: boolean; audioToolMode: AudioToolMode; gitToolMode: GitToolMode; sqliteToolMode: SqliteToolMode; platformUnsupported?: PlatformUnsupportedFlags; nativePlatformSupported?: PlatformUnsupportedFlags; }
    | { command: "audioModeChanged"; audioToolMode: AudioToolMode; ffmpeg: boolean; }
    | { command: "gitModeChanged"; gitToolMode: GitToolMode; git: boolean; nativeGitAvailable?: boolean; }
    | { command: "sqliteModeChanged"; sqliteToolMode: SqliteToolMode; sqlite: boolean; nativeSqliteAvailable?: boolean; }
    | { command: "operationStatusChanged"; syncInProgress: boolean; audioProcessingInProgress: boolean; }
    | { command: "showDeleteButtons"; }
    | { command: "showForceBuiltinButtons"; }
    | { command: "toolDeleted"; tool: "sqlite" | "git" | "ffmpeg"; };

export type MessagesFromMissingToolsWarning =
    | { command: "retry"; }
    | { command: "continue"; }
    | { command: "openDownloadPage"; }
    | { command: "close"; }
    | { command: "downloadTool"; tool: "sqlite" | "git" | "ffmpeg"; }
    | { command: "toggleAudioMode"; }
    | { command: "toggleGitMode"; }
    | { command: "toggleSqliteMode"; }
    | { command: "deleteTool"; tool: "sqlite" | "git" | "ffmpeg"; }
    | { command: "forceBuiltinTool"; tool: "sqlite" | "git" | "ffmpeg"; }
    | { command: "reloadWindow"; };

/**
 * Project Export view: messages exchanged between the host
 * (`src/projectManager/projectExportView.ts`) and its webview HTML/JS payload
 * during the new in-panel "Exporting" experience.
 */
export type ExportProgressStage =
    | "preparing"
    | "processing"
    | "downloading"
    | "writing"
    | "finalizing";

export type ExportMissingFileReason =
    // Tier 1 — informational
    | "no-audio-recorded"
    | "no-text-recorded"
    // Tier 2 — soft warning
    | "no-audio-selected"
    | "selected-audio-missing-alternatives"
    | "audio-file-missing"
    | "pointer-corrupt"
    | "source-not-found"
    // Tier 3 — hard error
    | "download-failed"
    | "transcode-failed"
    | "write-failed"
    | "error";

export type ExportMissingFileSeverity = "info" | "warn" | "error";

export interface ExportProgressEventPayload {
    stage: ExportProgressStage;
    message?: string;
    file?: string;
    current?: number;
    total?: number;
    increment?: number;
}

export interface ExportMissingFilePayload {
    file: string;
    reason: ExportMissingFileReason;
    detail?: string;
    /** Cell + codex path the entry came from, when known. Enables a deep-link. */
    cellId?: string;
    codexPath?: string;
}

export interface ExportSummaryPayload {
    exportPath: string;
    /** Folder audio landed in (an `audio/` subfolder in multi-format). Used for targeted retry. */
    audioExportPath?: string;
    filesExported?: number;
    audioCopied?: number;
    audioMissing?: number;
    audioFailed?: number;
    missingFiles?: ExportMissingFilePayload[];
    extraMessages?: string[];
}

export type MessagesToProjectExportView =
    | { command: "updateExportPath"; path: string; }
    | { command: "htmlStructureCheckResult"; mismatches: { totalMismatches: number; fileDetails: { file: string; count: number; }[]; }; }
    | { command: "exportStarted"; }
    | { command: "exportProgress"; event: ExportProgressEventPayload; }
    | { command: "exportFileMissing"; file: string; reason: ExportMissingFileReason; detail?: string; cellId?: string; codexPath?: string; }
    | { command: "exportCompleted"; summary: ExportSummaryPayload; }
    | { command: "exportError"; message: string; }
    | { command: "retryCompleted"; summary?: ExportSummaryPayload; error?: string; cancelled?: boolean; };

export type MessagesFromProjectExportView =
    | { command: "previewCharacterAudio"; filesToExport: string[]; options?: CharacterGroupingOptions; }
    | { command: "saveCharacterGrouping"; ignoredCharacterSuffixes: string[]; matchCharacterMarkerCase?: boolean; }
    | { command: "selectExportPath"; }
    | { command: "openProjectSettings"; }
    | { command: "export"; format: string; userSelectedPath: string; filesToExport: string[]; options?: Record<string, unknown>; }
    | { command: "checkHtmlStructure"; filesToExport: string[]; }
    | { command: "openExportFolder"; path: string; }
    | { command: "closeExportView"; }
    | { command: "openCellInEditor"; cellId: string; filePath: string; }
    | { command: "retryExport"; audioOutputPath: string; targets: { cellId: string; codexPath: string; }[]; options?: Record<string, unknown>; }
    | { command: "cancel"; };

/** Options shared by character audio preview and export. */
export interface CharacterGroupingOptions {
    separateByCameraAngles?: boolean;
    /** Match marker letter case exactly; false by default. */
    matchCharacterMarkerCase?: boolean;
    /** Literal trailing markers to ignore; an empty list preserves every marker. */
    ignoredCharacterSuffixes?: string[];
}

type CompileManuscriptFormat = 'md' | 'docx' | 'zip';

interface CompileManuscriptSource {
  stage: import('./types').ChapterStage | 'publisher-ready-file' | 'working-draft-file';
  roundNumber?: number;
  effectiveOn?: string;
  sourceFileName?: string;
  sourceRelativePath?: string;
  sourceSha256?: string;
}

interface CompileManuscriptChapter {
  id: string;
  title: string;
  contributorName?: string;
  contributorEmail?: string;
  institutionalAffiliation?: string;
  abstractText?: string;
  includeBio?: boolean;
  bioText?: string;
  source: CompileManuscriptSource;
}

interface CompileManuscriptProjectContext {
  fileToken: string;
  storageMode: 'local' | 'shared';
  expectedProjectRevision: number;
  expectedProjectHash: string;
}

interface CompileManuscriptRequest {
  profile?: 'chapter' | 'volume';
  reviewOnly?: boolean;
  mode?: 'publisher' | 'stages';
  publisherHandoffConfirmed?: boolean;
  format: CompileManuscriptFormat;
  projectName: string;
  includeAbstracts: boolean;
  includeMetadata: boolean;
  includeContents?: boolean;
  chapterOrder?: string[];
  wordLayout?: 'standard' | 'grouped' | 'chapter';
  biographyHeading?: string;
  template?: { fileName: string; bytes: Uint8Array };
  legacyFolderToken?: string;
  projectContext?: CompileManuscriptProjectContext;
  chapters: CompileManuscriptChapter[];
}

interface WordTemplatePreview {
  profile?: 'chapter' | 'volume';
  paragraphs: number; sections: number; controls: number; styles: number;
  finalSection: boolean; headers: number; footers: number;
}

interface CompileManuscriptResult {
  report?: { chapter:string; counts:Record<string,number>; notes:number; foot:number; issues:string[] }[];
  cancelled: boolean;
  filePath?: string;
  includedChapters: number;
  unavailableSource?: { chapterId: string; source: CompileManuscriptSource };
  unavailableSources?: { chapterId: string; source: CompileManuscriptSource }[];
}

type LocateCompilerSourceResult =
  | { status: 'located'; legacyFolderToken?: string }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

interface RecentProject { token: string; name: string; folder?: string; mode: 'local' | 'shared' }

interface ChapterMaterialFileRequest {
  fileToken: string;
  mode: 'local' | 'shared';
  instanceId: string;
}
interface ProjectRecordContext {
  fileToken: string;
  generationId: string;
}
interface Window {
  editorialTracker?: {
    getAppearance: () => Promise<'warm' | 'classic'>;
    getSpacing: () => Promise<'compact' | 'relaxed'>;
    setSpacing: (value: 'compact' | 'relaxed') => Promise<void>;
    setAppearance: (appearance: 'warm' | 'classic') => Promise<void>;
    saveLocalExport: (filename: string, contents: string) => Promise<{ cancelled: boolean; filePath?: string }>;
    previewWordTemplate: (bytes: Uint8Array) => Promise<WordTemplatePreview>;
    compileManuscript: (request: CompileManuscriptRequest) => Promise<CompileManuscriptResult>;
    locateCompilerSource: (request: Pick<CompileManuscriptSource, 'sourceRelativePath' | 'sourceSha256'>) => Promise<LocateCompilerSourceResult>;
    openFolderForFile: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
    uploadChapterMaterial: (request: ChapterMaterialFileRequest) => Promise<{ reference?: string }>;
    revealChapterMaterial: (request: ChapterMaterialFileRequest & { reference: string }) => Promise<void>;
    pickProjectRecordFile: (request: ProjectRecordContext) => Promise<{ reference?: string }>;
    openProjectRecord: (request: ProjectRecordContext & { recordId: string; reference: string }) => Promise<{ ok: boolean; message?: string }>;
    closeProjectRecordContext: (fileToken: string) => Promise<void>;
    selectDocx: () => Promise<SelectedDocx | null>;
    scanProjectFolder: () => Promise<ProjectFolderScan | null>;
    resumeProjectFolder: () => Promise<ProjectFolderScan | null>;
    chooseIntakeFolder: () => Promise<{ folder: string; files: Array<{ token: string; name: string; size: number }> } | null>;
    readIntakeDocx: (token: string) => Promise<SelectedDocx>;
    verifyIntakeDocx: (token: string, hash: string, name: string, size: number) => Promise<boolean>;
    linkIntakeDocuments: (tokens: string[]) => Promise<boolean>;
    inspectProjectDocx: (relativePath: string) => Promise<SelectedDocx>;
    forgetProjectFolder: () => Promise<void>;
    openStageSource: (request: StageSourceRequest) => Promise<StageSourceResult>;
    listRecentProjects: () => Promise<RecentProject[]>;
    openRecentProject: (token: string, mode: RecentProject['mode']) => Promise<{ cancelled: boolean; contents: string; fileToken: string }>;
    checkCompilerSources: (request: CompileManuscriptRequest) => Promise<CompileManuscriptResult>;
    planLocalProjectSetup: () => Promise<import('./components/StorageModeChooser').LocalProjectSetupPlan>;
    createProjectTemplatesFromPlan: (token: string) => Promise<void>;
    createLocalProjectFromPlan: (planToken: string, contents: string) => Promise<{ fileToken: string; hash: string }>;
    ensureLocalChapterFolders: (fileToken: string, chapters: { id: string; title: string }[]) => Promise<void>;
    chooseProjectFile: () => Promise<{ cancelled: boolean; contents?: string; fileToken?: string }>;
    chooseSharedProjectFile: () => Promise<{ cancelled: boolean; contents?: string; fileToken?: string }>;
    readCurrentProject: (fileToken: string, instanceId?: string) => Promise<string>;
    preservePriorProject: (fileToken: string, expectedHash: string) => Promise<boolean>;
    copySavedProject: (token: string, hash: string, owner?: string) => Promise<boolean>;
    saveProjectFile: (fileToken: string, expectedHash: string, contents: string) => Promise<import('./storage/saveRecovery').SaveResult>;
    saveProjectFileAs: (contents: string) => Promise<{ cancelled: boolean; fileToken?: string; hash?: string }>;
    saveSharedProjectFile: (fileToken: string, instanceId: string, expectedHash: string, expectedProjectRevision: number, contents: string) => Promise<import('./storage/saveRecovery').SaveResult>;
    saveSharedProjectFileAs: (contents: string) => Promise<{ cancelled: boolean; fileToken?: string; hash?: string }>;
    acquireSharedProjectLock: (fileToken: string, editorLabel: string, instanceId: string) => Promise<{ ok: boolean; code?: string; message?: string; lock?: SharedProjectLock }>;
    heartbeatSharedProjectLock: (fileToken: string, instanceId: string) => Promise<{ ok: boolean; message?: string; lock?: SharedProjectLock }>;
    verifySharedProjectLock: (fileToken: string, instanceId: string) => Promise<{ ok: boolean; message?: string; lock?: SharedProjectLock }>;
    releaseSharedProjectLock: (fileToken: string, instanceId: string) => Promise<{ ok: boolean; message?: string }>;
    readSharedProjectLock: (fileToken: string) => Promise<{ ok: boolean; message?: string; lock?: SharedProjectLock }>;
    forceUnlockSharedProjectLock: (fileToken: string, instanceId: string, confirmationText: string, observed: SharedProjectLock) => Promise<{ ok: boolean; message?: string; lock?: SharedProjectLock }>;
    sharedProjectLockHeartbeatMs: number;
  };
}

interface StageSourceRequest {
  sourceRelativePath?: string;
  sourceSha256?: string;
  action: 'open' | 'reveal';
}

interface StageSourceResult {
  ok: boolean;
  message: string;
}

interface ProjectFolderFile { relativePath: string; extension: string; sizeBytes: number; filesystemModifiedAt: string; }
interface ProjectFolderScan { displayLabel: string; chapterFolders: Array<{ name: string; stageFolders: Array<{ name: string; files: ProjectFolderFile[] }> }>; }

interface SelectedDocx {
  fileName: string;
  sizeBytes: number;
  sha256: string;
  filesystemCreatedAt?: string;
  filesystemModifiedAt: string;
  bytes: Uint8Array;
}

interface SharedProjectLock {
  instanceId: string;
  editorLabel: string;
  acquiredAt: string;
  heartbeatAt: string;
}

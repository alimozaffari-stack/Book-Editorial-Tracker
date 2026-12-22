import { askEditor, leaveReview, reviewPending } from './components/useDecision';
import { openUnderSharedLock, releaseOwnedLock } from './storage/sharedProjectLockState';
import { allTasks, type TaskReportCategory } from './domain/remainingTasks';
import React, { useRef, useState, useEffect } from 'react';
import { Chapter, ChapterStageRecord, PublisherCommand, ProjectRecordLink, ProjectState } from './types';
import { Dashboard } from './components/Dashboard';
import { ChapterList } from './components/ChapterList';
import { ChapterSidePeek } from './components/ChapterSidePeek';
import { ChapterDetail, type ChapterDetailSection } from './components/ChapterDetail';
import { ChapterMaterialsView } from './components/ChapterMaterialsView';
import { TasksView } from './components/TasksView';
import { CorrespondenceView, EditorialTools, type EditorialAccess } from './components/EditorialTools';
import { BiosView } from './components/BiosView';
import { AbstractsView } from './components/AbstractsView';
import { ActivityView } from './components/ActivityView';
import { StorageModeChooser } from './components/StorageModeChooser';
import { LayoutDashboard, List, CheckSquare, FileText, ClipboardList, CircleHelp, Users, Menu, Image, Archive, Mail, FileOutput } from 'lucide-react';
import { SidebarToggle, ThemeMenu } from './components/SidebarControls';
import editorialMark from './assets/editorial-review-tracker-mark-128.png';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BackupIntakeView } from './components/BackupIntakeView';
import { saveDetachedCopy } from './storage/saveRecovery';
import { BackendKind, TrackerBackend } from './storage/TrackerBackend';
import { createBackend } from './storage/backendFactory';
import { BackupSizeError, buildProjectBackup, chaptersToCsv, serializeProjectBackup, timestampedBackupFilename } from './utils/backupExport';
import { restoreBackup } from './storage/restoreBackup';
import { ProjectImportPlan, ProjectImportResult } from './domain/projectImportPlan';
import { ActivityViewEvent } from './domain/activityView';
import { ProjectHelpView, QuickHelp } from './components/ProjectHelpView';
import CompileManuscriptModal from './components/CompileManuscriptModal';
import { hashPortableProjectContents, MAX_PORTABLE_PROJECT_BYTES, preparePortableProjectOpen, PortableProjectFile, serializePortableProjectFile } from './storage/projectFileFormat';
import { SharedFolderTrackerBackend } from './storage/SharedFolderTrackerBackend';
import { LocalFileTrackerBackend } from './storage/LocalFileTrackerBackend';
import { saveAppearance, saveSpacing, type Appearance, type Spacing } from './appearance';
import type { ProofReviewAccess } from './components/ProofReview';
import type { ProductionHandoffAccess, ProductionHandoffAction, ProductionHandoffRequest } from './components/ProductionHandoff';
import { productionStatus } from '../electron/volume-production.mjs';

type ActiveTab = 'correspondence' | 'dashboard' | 'project' | 'chapters' | 'materials' | 'tasks' | 'bios' | 'abstracts' | 'activity' | 'backups';
type ProjectSetupFocus = 'import-csv-json' | 'restore-json' | 'scan-folder' | 'incoming' | null;
type ChapterReturnState = { scrollTop: number; trigger: HTMLElement | null; reopenCompiler?: boolean };
type ProofReturnState = { section: 'proofs' | 'publisher-review' | 'readiness'; chapterId: string; tab: ActiveTab; closeLabel?: string; origin: ChapterReturnState | null };

function localSetupError(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : fallback;
}

const trackerNavigation = [
  { tab: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard, group: 'Workspace', jump: 1 },
  { tab: 'tasks', label: 'Tasks & reports', Icon: CheckSquare, jump: 3 },
  { tab: 'correspondence', label: 'Correspondence', Icon: Mail, jump: 0 },
  { action: 'compile' },
  { tab: 'chapters', label: 'Chapters', Icon: List, group: 'Book contents', jump: 2 },
  { tab: 'materials', label: 'Figures & Tables', Icon: Image, jump: 4 },
  { tab: 'bios', label: 'Bios', Icon: Users, jump: 5 },
  { tab: 'abstracts', label: 'Abstracts', Icon: FileText, jump: 6 },
  { tab: 'backups', label: 'Backups & intake', Icon: Archive, group: 'Project', jump: 9 },
  { tab: 'activity', label: 'Activity', Icon: ClipboardList, jump: 8 },
  { tab: 'project', label: 'Project & Help', Icon: CircleHelp, jump: 7 },
] as const;

function AppContent({ appearanceControls }: { appearanceControls: React.ReactNode }) {
  const SHARED_OWNERSHIP_LOST_MESSAGE = 'Shared editing access was lost. Wait for the other editor to finish, then reopen the file to edit.';
  const isPublicBuild = import.meta.env.VITE_APP_VARIANT === 'public';
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [correspondenceChapter, setCorrespondenceChapter] = useState<string | undefined>(undefined);
  const [correspondenceVersion, setCorrespondenceVersion] = useState(0);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [taskCategory, setTaskCategory] = useState<TaskReportCategory>(allTasks);
  const [tasksQuery, setTasksQuery] = useState('');
  const [materialsDirty, setMaterialsDirty] = useState(false);
  const openedFileToken = useRef('');
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  useEffect(() => {
    const jump = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || !event.altKey || !event.shiftKey ||
          event.metaKey || event.ctrlKey || !/^Digit[0-9]$/.test(event.code) ||
          document.querySelector('dialog[open], [aria-modal="true"], :popover-open') ||
          (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]'))) return;
      const target = document.querySelector<HTMLButtonElement>('#tracker-menu [data-jump="'+event.code.slice(-1)+'"]');
      if (!target || target.disabled) return;
      event.preventDefault();
      target.click();
    };
    window.addEventListener('keydown', jump);
    return () => window.removeEventListener('keydown', jump);
  }, []);
  const [mainFocusFromPointer, setMainFocusFromPointer] = useState(false);
  const mainContent = useRef<HTMLElement>(null);
  const chapterReturnState = useRef<ChapterReturnState | null>(null);
  const [handoffRequest, setHandoffRequest] = useState<ProductionHandoffRequest | undefined>(undefined);
  const [proofReturn, setProofReturn] = useState<ProofReturnState | undefined>(undefined);
  const compilerTrigger = useRef<HTMLElement | null>(null);
  const [showCompiler, setShowCompiler] = useState(false);
  useEffect(() => {
    mainContent.current?.scrollTo({ top: 0, left: 0 });
  }, [activeTab]);
  useEffect(() => {
    if (activeTab === 'dashboard') return;
    setHandoffRequest(undefined);
    if (proofReturn) {
      setProofReturn(undefined);
      setShowCompiler(false);
      compilerTrigger.current = null;
    }
  }, [activeTab, proofReturn]);
  const [peek, setPeek] = useState<{ids: string[]; generation: number} | null>(null);
  const peekGuard = useRef<(() => Promise<boolean>) | null>(null);
  const [editingChapter, setEditingChapter] = useState<Chapter | null>(null);
  const publisherChapterToRefresh = useRef<string | undefined>(undefined);
  const [editingChapterSection, setEditingChapterSection] = useState<ChapterDetailSection | undefined>(undefined);
  const [editingCloseLabel, setEditingCloseLabel] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [listenerAttempt, setListenerAttempt] = useState(0);
  const [project, setProject] = useState<ProjectState | null>(null);
  const [projectSetupFocus, setProjectSetupFocus] = useState<ProjectSetupFocus>(null);
  const [jsonBackupExportedAt, setJsonBackupExportedAt] = useState<string | null>(null);
  const backupRevision = useRef<number | null>(null);
  const [activity, setActivity] = useState<ActivityViewEvent[]>([]);

  const [storageKind, setStorageKind] = useState<BackendKind | null>(null);
  const [localEditorLabel, setLocalEditorLabel] = useState('');
  const [backend, setBackend] = useState<TrackerBackend | null>(null);
  const backendRef = useRef(backend);
  useEffect(() => { backendRef.current = backend; }, [backend]);

  const [projectRevision, setProjectRevision] = useState(0);
  const [projectFileHash, setProjectFileHash] = useState('');
  const [projectBytes, setProjectBytes] = useState(0);
  const [deletions, setDeletions] = useState<{ generationId: string; entries: { chapter: Chapter; index: number }[] }[]>([]);
  const deletion = deletions[deletions.length - 1];
  const [undoBusy, setUndoBusy] = useState(false);

  const [setupMessage, setSetupMessage] = useState('');
  const [storageBusy, setStorageBusy] = useState(false);
  const [chapterFolderError, setChapterFolderError] = useState<string | null>(null);
  const [chapterFolderRetryBusy, setChapterFolderRetryBusy] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [sharedProjectLock, setSharedProjectLock] = useState<SharedProjectLock | null>(null);
  const [sharedProjectCanEdit, setSharedProjectCanEdit] = useState(false);
  const [driveSnapshot, setDriveSnapshot] = useState(false);
  const [copyNotice, setCopyNotice] = useState('');
  const [sharedProjectFileToken, setSharedProjectFileToken] = useState('');
  const [sharedForceUnlockText, setSharedForceUnlockText] = useState('');
  const sharedLockHeartbeatMs = window.editorialTracker?.sharedProjectLockHeartbeatMs ?? 60 * 1000;
  const sharedHeartbeatTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const heartbeatGeneration = useRef(0);
  const sharedInstanceId = useRef<string>(
    (typeof globalThis.crypto !== 'undefined' && 'randomUUID' in globalThis.crypto
      ? globalThis.crypto.randomUUID()
      : `shared-${Date.now()}-${Math.random().toString(36).slice(2)}`),
  );

  const isLocalMode = storageKind === 'local-file';
  const isSharedMode = storageKind === 'shared-folder';
  const actorLabel = localEditorLabel.trim();
  const recordSaveFailure = (error: unknown) => {
    if (backend?.hasPendingRecovery()) {
      setRecoveryMessage(error instanceof Error ? error.message : 'Could not confirm the save.');
    }
  };

  const clearSharedHeartbeat = () => {
    heartbeatGeneration.current += 1;
    if (sharedHeartbeatTimer.current !== null) {
      clearInterval(sharedHeartbeatTimer.current);
      sharedHeartbeatTimer.current = null;
    }
  };

  function editorMessage(message: string) {
    if (/instance .*own.*lock|shared ownership changed|heartbeat failed/i.test(message))
      return 'Editing stopped. Another editor may have taken over. Keep your draft and reopen the shared file after they finish.';
    if (/no (shared )?lock exists/i.test(message))
      return 'Editing stopped. Tracker cannot confirm who is editing this file. Keep your draft and reopen the file.';
    return message;
  }

  const markSharedOwnershipLost = (message = SHARED_OWNERSHIP_LOST_MESSAGE) => {
    clearSharedHeartbeat();
    message = editorMessage(message);
    setSharedProjectCanEdit(false);
    setRuntimeError(message);
    if (backendRef.current instanceof SharedFolderTrackerBackend) {
      backendRef.current.setCanEdit(false, message);
    }
  };

  const beginSharedHeartbeat = (fileToken: string) => {
    clearSharedHeartbeat();
    const generation = heartbeatGeneration.current;
    sharedHeartbeatTimer.current = setInterval(() => {
      void (async () => {
        try {
        const result = await window.editorialTracker?.heartbeatSharedProjectLock?.(fileToken, sharedInstanceId.current);
        if (generation !== heartbeatGeneration.current) return;
        if (!result?.ok) {
          markSharedOwnershipLost(result?.message || SHARED_OWNERSHIP_LOST_MESSAGE);
          return;
        }
        if (result.lock) setSharedProjectLock(result.lock);
        } catch {
          if (generation === heartbeatGeneration.current) markSharedOwnershipLost();
        }
      })();
    }, sharedLockHeartbeatMs);
  };

  const releaseSharedProjectLock = async () => {
    if (!isSharedMode || !sharedProjectFileToken ||
        (!sharedProjectCanEdit && sharedProjectLock?.instanceId !== sharedInstanceId.current)) return;
    if (!window.editorialTracker) throw new Error('Shared lock service is unavailable.');
    await releaseOwnedLock(window.editorialTracker, sharedProjectFileToken, sharedInstanceId.current);
  };

  const closeCurrentBackend = async () => {
    if (backend) await backend.close();
    clearSharedHeartbeat();
    try {
      await releaseSharedProjectLock();
    } catch (error) {
      markSharedOwnershipLost(error instanceof Error ? error.message : 'Check the shared lock and retry Close project.');
      throw error;
    }
    setChapterFolderError(null);
    setChapterFolderRetryBusy(false);
    if (backend) {
      openedFileToken.current = '';
      setBackend(null);
    }
    setProject(null);
    setChapters([]);
    setActivity([]);
    setProjectFileHash('');
    setStorageKind(null);
    setJsonBackupExportedAt(null);
    setPeek(null);
    setEditingChapter(null);
    setEditingChapterSection(undefined);
    setEditingCloseLabel(undefined);
    chapterReturnState.current = null;
    setHandoffRequest(undefined);
    setProofReturn(undefined);
    setShowCompiler(false);
    compilerTrigger.current = null;
    setTasksQuery('');
    setNavigationOpen(false);
    setSidebarExpanded(true);
    setDeletions([]);
    setProjectSetupFocus(null);
    setSharedProjectLock(null);
    setSharedProjectCanEdit(false);
    setSharedProjectFileToken('');
    setSetupMessage('');
    setRuntimeError(null);
  };

  useEffect(() => {
    if (!backend) return;

    setIsLoading(true);
    const unsubscribe = backend.subscribe((snapshot) => {
      setProject(snapshot.project);
      setChapters(snapshot.chapters);
      setActivity(snapshot.activity);
      setProjectRevision(snapshot.revision);
      setProjectBytes(snapshot.fileBytes ?? 0);
      const refreshedChapter = publisherChapterToRefresh.current && snapshot.chapters.find(chapter => chapter.id === publisherChapterToRefresh.current);
      if (refreshedChapter) setEditingChapter(chapter => chapter?.id === refreshedChapter.id ? refreshedChapter : chapter);
      if (snapshot.fileHash) setProjectFileHash(snapshot.fileHash);
      if (backupRevision.current !== snapshot.revision) setJsonBackupExportedAt(null);
      if (!backend.hasPendingRecovery()) setRecoveryMessage('');
      setRuntimeError(null);
      setLastRefresh(new Date().toLocaleTimeString());
      setRefreshFailed(false);
      setIsLoading(false);
    }, () => {
      setProject(null);
      setChapters([]);
      setActivity([]);
      setRefreshFailed(true);
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, [backend, listenerAttempt]);



  useEffect(() => {
    if (!(backend instanceof SharedFolderTrackerBackend) || !sharedProjectCanEdit || !sharedProjectFileToken) return;
    beginSharedHeartbeat(sharedProjectFileToken);
    const ownedTimer = sharedHeartbeatTimer.current;
    return () => {
      if (ownedTimer !== null) clearInterval(ownedTimer);
      heartbeatGeneration.current += 1;
      if (sharedHeartbeatTimer.current === ownedTimer) sharedHeartbeatTimer.current = null;
    };
  }, [backend, sharedProjectCanEdit, sharedProjectFileToken]);

  useEffect(() => {
    const preventLosingDraft = (event: BeforeUnloadEvent) => {
      if (materialsDirty || backend?.hasPendingRecovery()) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', preventLosingDraft);
    return () => window.removeEventListener('beforeunload', preventLosingDraft);
  }, [backend, materialsDirty]);

  const leavePeek = async () => {
    if (!peek) return true;
    if (!((await peekGuard.current?.()) ?? true)) return false;
    chapterReturnState.current = null;
    closeChapterDetail();
    return true;
  };

  const openCompilerModal = async (trigger?: HTMLElement | null) => {
    if (chapters.length === 0) return;
    if (peek && !await leavePeek()) return;
    if (activeTab === 'correspondence' && reviewPending()) {
      if (!await leaveReview()) return;
      setCorrespondenceVersion(version => version + 1);
    }
    compilerTrigger.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setShowCompiler(true);
  };

  const closeCompilerModal = () => {
    setShowCompiler(false);
    const trigger = compilerTrigger.current;
    compilerTrigger.current = null;
    if (trigger && trigger.isConnected) {
      requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
    }
  };

  const openChapterFromView = async (
    chapter: Chapter,
    label: string,
    section?: ChapterDetailSection,
    trigger?: HTMLElement | null,
    reopenCompiler = false,
    list = chapters,
  ) => {
    const origin = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    if (peek && !((await peekGuard.current?.()) ?? true)) return;
    setPeek(reopenCompiler ? null : { ids: list.map(c => c.id), generation: (peek?.generation ?? 0) + 1 });
    chapterReturnState.current = {
      scrollTop: mainContent.current?.scrollTop ?? 0,
      trigger: origin,
      reopenCompiler,
    };
    setEditingChapterSection(section);
    setEditingCloseLabel(label);
    setEditingChapter(chapter);
  };

  const openChapterFromDashboard = (chapter: Chapter, trigger?: HTMLElement | null, section?: ChapterDetailSection, list?: Chapter[]) => {
    openChapterFromView(chapter, 'Back to Dashboard', section, trigger, false, list);
  };

  const openChapterFromChapters = (chapter: Chapter, trigger?: HTMLElement | null, section?: ChapterDetailSection, list?: Chapter[]) => {
    openChapterFromView(chapter, 'Back to Chapters', section, trigger, false, list);
  };

  const openChapterFromTasks = (chapter: Chapter, section?: ChapterDetailSection, trigger?: HTMLElement | null, list?: Chapter[]) => {
    openChapterFromView(chapter, 'Back to Tasks & reports', section, trigger, false, list);
  };

  const openChapterFromCompiler = (chapter: Chapter, section?: ChapterDetailSection) => {
    openChapterFromView(chapter, 'Back to Compile Manuscript', section ?? 'readiness', compilerTrigger.current, true);
  };

  const closeChapterDetail = () => {
    setPeek(null);
    const saved = chapterReturnState.current;
    setEditingChapter(null);
    setEditingChapterSection(undefined);
    setEditingCloseLabel(undefined);
    if (saved?.reopenCompiler) {
      chapterReturnState.current = null;
      setShowCompiler(true);
    }
  };

  const openProductionHandoff = async (action: ProductionHandoffAction, section?: ProofReturnState['section']) => {
    if (activeTab === 'materials' && materialsDirty && !await askEditor('Leave without saving materials? Any uploaded files will remain in the materials folder.')) return;
    if (peek && !await leavePeek()) return;
    if (section && editingChapter && !peek) {
      setProofReturn({ section, chapterId: editingChapter.id, tab: activeTab, closeLabel: editingCloseLabel, origin: chapterReturnState.current });
      chapterReturnState.current = null;
      setEditingChapter(null);
    } else if (showCompiler && !proofReturn) {
      closeCompilerModal();
    }
    setHandoffRequest({ action });
    setActiveTab('dashboard');
  };

  const returnChapter = proofReturn && chapters.find(chapter => chapter.id === proofReturn.chapterId);
  const returnToProofs = proofReturn && returnChapter ? {
    chapterId: returnChapter.id,
    section: proofReturn.section,
    navigate: async () => {
      if (proofReturn.tab !== activeTab && reviewPending() && !await leaveReview()) return;
      chapterReturnState.current = proofReturn.origin;
      setEditingChapter(returnChapter);
      setEditingChapterSection(proofReturn.section);
      setEditingCloseLabel(proofReturn.closeLabel);
      setActiveTab(proofReturn.tab);
      setProofReturn(undefined);
      setHandoffRequest(undefined);
    },
  } : undefined;

  // Restore the originating control only after React has removed the modal.
  useEffect(() => {
    if (editingChapter || !chapterReturnState.current) return;
    const saved = chapterReturnState.current;
    chapterReturnState.current = null;
    if (mainContent.current) mainContent.current.scrollTop = saved.scrollTop;
    if (saved.trigger?.isConnected) saved.trigger.focus({ preventScroll: true });
    else mainContent.current?.focus({ preventScroll: true });
  }, [editingChapter]);

  const canEdit = !recoveryMessage && (isSharedMode ? sharedProjectCanEdit && !!actorLabel : !!actorLabel);
  const canDelete = canEdit;

  const handleRecordPublisherEvent = async (command: PublisherCommand, expectedRevision: number) => {
    if (!backend || !canEdit) throw new Error('This project is read-only.');
    if ('chapterId' in command) publisherChapterToRefresh.current = command.chapterId;
    try {
      await backend.recordPublisherEvent(command, expectedRevision, actorLabel);
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    } finally {
      publisherChapterToRefresh.current = undefined;
    }
  };

  const publisherReview = { events: project?.publisherEvents ?? [], revision: projectRevision, onRecord: canEdit ? handleRecordPublisherEvent : undefined };

  const handleSaveChapter = async (updatedChapter: Chapter, updateChapterDialog = true) => {
    if (!backend) throw new Error('Tracker backend is not ready.');
    try {
      const expectedRevision = updatedChapter.dataRevision ?? 0;
      const result = await backend.saveChapter(updatedChapter, expectedRevision, actorLabel);
      if (result.kind === 'conflict') throw { kind: 'conflict', current: result.current };
      if (result.kind === 'unchanged') return { chapter: result.current, unchanged: true };
      if (result.kind !== 'ok') throw { kind: 'conflict', current: result.current };

      if (updateChapterDialog) setEditingChapter(result.new);
      return { chapter: result.new, unchanged: false };
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const productionHandoff: ProductionHandoffAccess = {
    production: project?.production,
    handoff: project ? productionStatus(project, chapters) : undefined,
    onOpenHandoff: openProductionHandoff,
  };
  const proofReview: ProofReviewAccess = {
    ...productionHandoff,
    revision: projectRevision,
    onRecordChapterProof: canEdit && backend ? async (chapterId, command, revision) => {
      try {
        const result = await (command.kind === 'receipt' ? backend.recordTypesetProof(chapterId, command.input, revision, actorLabel)
          : command.kind === 'review' ? backend.recordProofReview(chapterId, command.cycleId, command.input, revision, actorLabel)
          : command.kind === 'corrections' ? backend.recordProofCorrections(chapterId, command.cycleId, command.input, revision, actorLabel)
          : backend.approveFinalProof(chapterId, command.cycleId, command.input, revision, actorLabel));
        if (result.kind === 'conflict') {
          throw new Error('This chapter changed while you were reviewing it. Reopen Chapter Detail and review the latest proof records.');
        }
        if (result.kind === 'ok') setEditingChapter(current => current?.id === chapterId ? result.new : current);
      } catch (error) {
        recordSaveFailure(error);
        throw error;
      }
    } : undefined,
    onRecordProduction: canEdit && backend ? async (kind, chapterIds, revision, details) => {
      try { await backend.recordProductionDecision(kind, chapterIds, revision, actorLabel, details); }
      catch (error) {
        recordSaveFailure(error);
        throw error;
      }
    } : undefined,
  };

  const handleBatchUpdateChapterFields = async (chapterIds: string[], field: keyof Chapter, value: string) => {
    if (!backend) throw new Error('Tracker backend is not ready.');
    try {
      await backend.batchUpdateChapterFields(chapterIds, field, value, actorLabel);
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const handleApplyProjectImport = async (plan: ProjectImportPlan): Promise<ProjectImportResult> => {
    if (!backend) throw new Error('Tracker backend is not ready.');
    try {
      return await backend.applyProjectImport(plan, actorLabel);
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const handleCreateChaptersFromInventory = async (candidateChapters: Chapter[]): Promise<{ created: string[]; skipped: string[] }> => {
    if (!backend) throw new Error('Tracker backend is not ready.');
    try {
      return await backend.createChaptersFromInventory(candidateChapters, actorLabel);
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const handleAppendStageRecord = async (chapterId: string, record: ChapterStageRecord, expectedRevision: number) => {
    if (!backend) throw new Error('Tracker backend is not ready.');
    try {
      const result = await backend.appendStageRecord(chapterId, record, expectedRevision, actorLabel);
      if (result.kind === 'unchanged') return result.current;
      if (result.kind !== 'ok') throw result;
      setEditingChapter(result.new);
      return result.new;
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const handleVoidStageRecord = async (chapterId: string, recordId: string, reason: string, expectedRevision: number) => {
    if (!backend) throw new Error('Tracker backend is not ready.');
    try {
      const result = await backend.voidStageRecord(chapterId, recordId, reason, expectedRevision, actorLabel);
      if (result.kind === 'duplicate' || result.kind === 'unchanged') return result.current;
      if (result.kind !== 'ok') throw result;
      setEditingChapter(result.new);
      return result.new;
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const ensureSavedChapterFolders = async (localBackend: LocalFileTrackerBackend, fileToken: string, chapterIds?: string[]) => {
    try {
      await localBackend.ensureChapterFolders(chapterIds);
      if (openedFileToken.current === fileToken && !chapterIds) setChapterFolderError(null);
    } catch (error) {
      if (openedFileToken.current === fileToken) {
        setChapterFolderError(localSetupError(error, 'Chapter folders could not be created.'));
      }
    }
  };

  const retryChapterFolders = async () => {
    if (!(backend instanceof LocalFileTrackerBackend)) return;
    const fileToken = openedFileToken.current;
    setChapterFolderRetryBusy(true);
    await ensureSavedChapterFolders(backend, fileToken);
    if (openedFileToken.current === fileToken) setChapterFolderRetryBusy(false);
  };

  const handleCreateChapters = async (chaptersToCreate: Chapter[], source: string): Promise<{ created: string[]; skipped: string[] }> => {
    if (!backend) throw new Error('Tracker backend is not ready.');
    const fileToken = openedFileToken.current;
    try {
      const result = await backend.createChapters(chaptersToCreate, actorLabel, source);
      if (backend instanceof LocalFileTrackerBackend && result.created.length && openedFileToken.current === fileToken) {
        await ensureSavedChapterFolders(backend, fileToken, result.created);
      }
      return result;
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const handleDeleteChapters = async (chaptersToDelete: Chapter[]) => {
    if (!backend) throw new Error('Tracker backend is not ready.');
    try {
      if (!project) throw new Error('Open a project first.');
      if (peek && !await leavePeek()) return;
      const removed = new Set(chaptersToDelete.map(chapter => chapter.id));
      const entries = chapters.map((chapter, index) => ({ chapter, index })).filter(entry => removed.has(entry.chapter.id));
      const result = await backend.deleteChapters(chaptersToDelete, actorLabel);
      if (result.kind !== 'ok') throw new Error('Nothing was deleted. A selected chapter changed; refresh and review it again.');
      const undoGroup = { generationId: project.generationId, entries };
      setDeletions(current => [...current.filter(group => group.generationId === project.generationId), undoGroup]);
      setSetupMessage('');
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const materialFiles = {
    onUpload: window.editorialTracker?.uploadChapterMaterial && openedFileToken.current && canEdit ? async () => {
      const result = await window.editorialTracker!.uploadChapterMaterial({
        fileToken: openedFileToken.current, mode: isSharedMode ? 'shared' : 'local', instanceId: sharedInstanceId.current,
      });
      return result.reference;
    } : undefined,
    onReveal: window.editorialTracker?.revealChapterMaterial && openedFileToken.current ? async (reference: string) => {
      await window.editorialTracker!.revealChapterMaterial({
        fileToken: openedFileToken.current, mode: isSharedMode ? 'shared' : 'local', instanceId: sharedInstanceId.current, reference,
      });
    } : undefined,
  };

  const saveLocalExport = async (filename: string, contents: string, mimeType: string): Promise<{ cancelled: boolean; filePath?: string }> => {
    if (window.editorialTracker?.saveLocalExport) {
      return window.editorialTracker.saveLocalExport(filename, contents);
    }
    const blob = new Blob([contents], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return { cancelled: false };
  };

  const exportLocalData = async (format: 'csv' | 'json') => {
    const exportedAt = new Date().toISOString();
    const filename = timestampedBackupFilename(format, new Date(exportedAt));
    let contents: string;
    let mimeType: string;

    if (format === 'json') {
      const backup = buildProjectBackup({
        chapters,
        users: [],
        auditEvents: activity,
        exportedBy: actorLabel,
        exportedAt,
        ...(project ? { project } : {}),
      } as any);
      contents = serializeProjectBackup(backup);
      // Check the exact restore representation before offering a recovery file.
      try {
        serializePortableProjectFile(restoreBackup(contents), { compactIfNeeded: true });
      } catch (error) {
        if (error instanceof Error && error.message.includes('larger than 25 MiB')) {
          throw new BackupSizeError('Restoring this backup would exceed 25 MiB. No JSON backup was saved.');
        }
        throw error;
      }
      mimeType = 'application/json;charset=utf-8';
    } else {
      contents = chaptersToCsv(chapters as any);
      mimeType = 'text/csv;charset=utf-8';
    }

    const result = await saveLocalExport(filename, contents, mimeType);
    if (result.cancelled) return 'Export cancelled.';
    if (format === 'json') { backupRevision.current = projectRevision; setJsonBackupExportedAt(exportedAt); }
    return result.filePath ? `Saved to ${result.filePath}` : 'Local export saved.';
  };

  const handleStartNewProject = async (nextProjectName: string) => {
    if (!project || !backend) throw new Error('Tracker backend is not ready.');
    if (reviewPending()) throw new Error('Save or cancel your pending entry before starting a new project.');
    if (!jsonBackupExportedAt || backupRevision.current !== projectRevision) throw new Error('Export a current JSON backup before starting a new project.');
    try {
      const input = { name: nextProjectName, expectedRevision: projectRevision };
      const result = await backend.startNewProject(input, actorLabel);
      setProject(result);
      setJsonBackupExportedAt(null);
      setProjectSetupFocus(null);
      return result;
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const handleSaveAsAfterLocalStaleSave = async () => {
    if (!backend) return;
    setStorageBusy(true);
    setRuntimeError(null);
    try {
      const copy = await saveDetachedCopy(backend, async contents => {
        if (!window.editorialTracker?.saveProjectFileAs) throw new Error('Save As is unavailable.');
        return window.editorialTracker.saveProjectFileAs(contents);
      });
      if (!copy) return setRuntimeError('Copy cancelled. The pending edit is still available.');
      await openLocalProject(actorLabel, copy.contents, copy.fileToken, copy.hash);
      setSetupMessage('Conflict copy saved and opened as a local project.');
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'The conflict copy could not be saved.');
    } finally {
      setStorageBusy(false);
    }
  };

  const handleCreateProject = async (nextProjectName: string) => {
    if (!backend) throw new Error('Tracker backend is not ready.');
    try {
      return await backend.createInitialProject(nextProjectName, actorLabel);
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const handleSaveProjectRecordLinks = async (links: readonly ProjectRecordLink[], expectedRevision: number) => {
    if (!backend || !canEdit) throw new Error('This project is read-only.');
    try {
      await backend.saveProjectRecordLinks(links, expectedRevision, actorLabel);
    } catch (error) {
      recordSaveFailure(error);
      throw error;
    }
  };

  const getProjectRecordContext = (): ProjectRecordContext => {
    if (!project || !openedFileToken.current) throw new Error('Open the project that owns this record first.');
    return { fileToken: openedFileToken.current, generationId: project.generationId };
  };

  const pickProjectRecordFile = async () => {
    try {
      return (await window.editorialTracker?.pickProjectRecordFile(getProjectRecordContext()))?.reference;
    } catch (error) {
      throw new Error(localSetupError(error, 'The project file could not be selected.'));
    }
  };

  const openProjectRecord = async (link: ProjectRecordLink) => {
    const result = await window.editorialTracker?.openProjectRecord({ ...getProjectRecordContext(), recordId: link.id, reference: link.reference });
    if (!result?.ok) throw new Error(result?.message ?? 'The linked record could not be opened.');
  };

  const closeProject = async () => {
    const token = openedFileToken.current;
    await closeCurrentBackend();
    if (token) await window.editorialTracker?.closeProjectRecordContext?.(token);
  };

  const handleProjectChoice = async (choice: 'import-csv-json' | 'restore-json-backup' | 'scan-existing-folder') => {
    if (peek && !await leavePeek()) return;
    if (reviewPending() && !await leaveReview()) return;
    setProjectSetupFocus(choice === 'restore-json-backup' ? 'restore-json' : choice === 'scan-existing-folder' ? 'scan-folder' : 'import-csv-json');
    setActiveTab('backups');
  };

  const handleForceUnlockSharedProject = async () => {
    if (!sharedProjectFileToken || !sharedProjectLock || sharedProjectCanEdit) return;
    setStorageBusy(true);
    setRuntimeError(null);
    try {
      const result = await window.editorialTracker?.forceUnlockSharedProjectLock?.(
        sharedProjectFileToken,
        sharedInstanceId.current,
        sharedForceUnlockText,
        sharedProjectLock,
      );
      if (!result?.ok) throw new Error(result?.message || 'Shared project lock could not be released.');
      if (!window.editorialTracker?.acquireSharedProjectLock) {
        throw new Error('Shared lock service is unavailable.');
      }
      const lockResult = await window.editorialTracker.acquireSharedProjectLock(
        sharedProjectFileToken,
        actorLabel,
        sharedInstanceId.current,
      );
      if (!lockResult.ok) {
        const fallback = await window.editorialTracker.readSharedProjectLock?.(sharedProjectFileToken);
        setSharedProjectCanEdit(false);
        setSharedProjectLock(fallback?.ok ? fallback.lock ?? null : lockResult.lock ?? null);
        throw new Error(lockResult.message || 'Another editor acquired the shared project lock.');
      }
      await openSharedWriter(actorLabel, sharedProjectFileToken, lockResult.lock ?? null);

      setSharedForceUnlockText('');
      setSetupMessage('Shared project unlocked and opened for editing.');
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'Shared project lock could not be released.');
    } finally {
      setStorageBusy(false);
    }
  };







  const openPortableBackend = async (
    mode: 'local-file' | 'shared-folder',
    editorLabel: string,
    contents: string,
    fileToken: string,
    initialHash?: string,
    sharedOpenState?: {
      canEdit: boolean;
      sharedLock: SharedProjectLock | null;
      message?: string;
    },
  ) => {
    await closeCurrentBackend();
    setStorageKind(mode);
    setDriveSnapshot(false);
    setCopyNotice('');

    const canEditShared = sharedOpenState?.canEdit ?? false;
    if (mode === 'shared-folder') {
      if (!canEditShared && sharedOpenState?.message) setRuntimeError(sharedOpenState.message);
      setSharedProjectFileToken(fileToken);
      setSharedProjectLock(sharedOpenState?.sharedLock ?? null);
      setSharedProjectCanEdit(canEditShared);
    }

    const recoveryApi = {
      verifyIntakeDocx: (token: string, hash: string, name: string, size: number) =>
        window.editorialTracker!.verifyIntakeDocx(token, hash, name, size),
      readCurrentProject: async (token: string, instanceId?: string) => {
        if (!window.editorialTracker?.readCurrentProject) throw new Error('Save verification is unavailable.');
        return window.editorialTracker.readCurrentProject(token, instanceId);
      },
      confirmRetry: (message: string) => askEditor(message + ' Retry this exact edit? Go back to keep it for a separate copy.', 'Retry save'),
    };
    const preservePriorProject = async (token: string, expectedHash: string) => {
      if (!await askEditor('Older versions of Tracker cannot open this project or will drop saved email drafts after this edit. Update all co-editors before continuing. Save a separate recovery copy now? It will contain only the records from before this edit.', 'Save recovery copy')) return false;
      return await window.editorialTracker?.preservePriorProject(token, expectedHash) ?? false;
    };
    const configuredBackend = createBackend(mode, {
      localFile: mode === 'local-file' ? {
        fileToken,
        contents,
        initialHash,
        editorLabel,
        fileApi: {
          ...recoveryApi,
          preservePriorProject,
          verifyScannedFile: async (relativePath, expectedSha256) => {
            const file = await window.editorialTracker?.inspectProjectDocx(relativePath);
            return !!file && file.sha256.toLowerCase() === expectedSha256.toLowerCase();
          },
          saveProjectFile: (token, expectedHash, nextContents) => {
            if (!window.editorialTracker?.saveProjectFile) throw new Error('Local file saving API is unavailable.');
            return window.editorialTracker.saveProjectFile(token, expectedHash, nextContents);
          },
          ensureLocalChapterFolders: (token, chapters) => {
            if (!window.editorialTracker?.ensureLocalChapterFolders) throw new Error('Chapter folder creation is unavailable.');
            return window.editorialTracker.ensureLocalChapterFolders(token, chapters);
          },
        },
      } : undefined,
      sharedFile: mode === 'shared-folder' ? {
        fileToken,
        contents,
        initialHash,
        editorLabel,
        instanceId: sharedInstanceId.current,
        canEdit: canEditShared,
        onOwnershipLost: (message) => markSharedOwnershipLost(message),
        fileApi: {
          ...recoveryApi,
          preservePriorProject,
          verifyScannedFile: async (relativePath, expectedSha256) => {
            const file = await window.editorialTracker?.inspectProjectDocx(relativePath);
            return !!file && file.sha256.toLowerCase() === expectedSha256.toLowerCase();
          },
          verifySharedOwnership: (token, instanceId) => {
            if (!window.editorialTracker?.verifySharedProjectLock) throw new Error('Shared lock verification is unavailable.');
            return window.editorialTracker.verifySharedProjectLock(token, instanceId)
              .then(result => result.message ? {...result, message:editorMessage(result.message)} : result);
          },
          saveSharedProjectFile: (token, instanceId, expectedHash, expectedProjectRevision, nextContents) => {
            if (!window.editorialTracker?.saveSharedProjectFile) throw new Error('Shared file saving API is unavailable.');
            return window.editorialTracker.saveSharedProjectFile(token, instanceId, expectedHash, expectedProjectRevision, nextContents)
              .then(result => result.message ? {...result, message:editorMessage(result.message)} : result);
          },
          saveSharedProjectFileAs: (nextContents) => {
            if (!window.editorialTracker?.saveSharedProjectFileAs) throw new Error('Shared file Save As API is unavailable.');
            return window.editorialTracker.saveSharedProjectFileAs(nextContents);
          },
        },
      } : undefined,
    });

    openedFileToken.current = fileToken;
    setLocalEditorLabel(editorLabel);
    setBackend(configuredBackend);


    return configuredBackend;
  };

  const openSharedWriter = (editorLabel: string, token: string, lock: SharedProjectLock | null) =>
    openUnderSharedLock(window.editorialTracker!, token, sharedInstanceId.current, (contents, hash) =>
      openPortableBackend('shared-folder', editorLabel, contents, token, hash, { canEdit: true, sharedLock: lock }));

  const openLocalProject = (editorLabel: string, contents: string, fileToken: string, initialHash: string) =>
    openPortableBackend('local-file', editorLabel, contents, fileToken, initialHash);

  const handleChooseLocalProjectFolder = async () => {
    setStorageBusy(true);
    setRuntimeError(null);
    setSetupMessage('');
    try {
      if (!window.editorialTracker?.planLocalProjectSetup) throw new Error('The project folder picker is available in the desktop app.');
      return await window.editorialTracker.planLocalProjectSetup();
    } catch (error) {
      const message = localSetupError(error, 'The project folder could not be reviewed.');
      setRuntimeError(message);
      throw new Error(message);
    } finally {
      setStorageBusy(false);
    }
  };

  const handleCreateProjectTemplates = async (token: string) => {
    setRuntimeError(null);
    setSetupMessage('');
    try {
      if (!window.editorialTracker?.createProjectTemplatesFromPlan) throw new Error('Templates setup is available in the desktop app.');
      await window.editorialTracker.createProjectTemplatesFromPlan(token);
      setSetupMessage('01 Editorial/Templates created.');
    } catch (error) {
      throw new Error(localSetupError(error, 'The Templates folder could not be created.'));
    }
  };

  const handleCreateLocalProject = async (editorLabel: string, projectName: string, planToken: string, forImport = false) => {
    setStorageBusy(true);
    setRuntimeError(null);
    setSetupMessage('');
    try {
      const timestamp = new Date().toISOString();
      const name = projectName.trim();
      const file: PortableProjectFile = {
        format: 'book-editorial-tracker-project',
        version: 1,
        projectRevision: 1,
        savedAt: timestamp,
        savedBy: editorLabel,
        managedFolderLayout: true,
        project: { name, generationId: globalThis.crypto.randomUUID(), startedAt: timestamp, startedBy: editorLabel, updatedAt: timestamp },
        chapters: [],
        activity: [{
          id: `local-activity-${globalThis.crypto.randomUUID()}`,
          actorEmail: editorLabel,
          action: 'project-started',
          summary: `Project started: ${name}`,
          clientAt: timestamp,
        }],
      };
      const contents = serializePortableProjectFile(file);
      if (!window.editorialTracker?.createLocalProjectFromPlan) throw new Error('Project folder setup is available in the desktop app.');
      const { fileToken, hash } = await window.editorialTracker.createLocalProjectFromPlan(planToken, contents);
      await openLocalProject(editorLabel, contents, fileToken, hash);
      if (forImport) handleProjectChoice('scan-existing-folder');
      else setActiveTab('dashboard');
      setSetupMessage('Local project file created.');
    } catch (error) {
      const message = localSetupError(error, 'Local project file could not be created.');
      setRuntimeError(message);
      throw new Error(message);
    } finally {
      setStorageBusy(false);
    }
  };

  const handleRestoreBackup = async (editorLabel: string, file: PortableProjectFile) => {
    setStorageBusy(true);
    setRuntimeError(null);
    setSetupMessage('');
    try {
      if (!window.editorialTracker?.saveProjectFileAs) throw new Error('Restore is available in the desktop app.');
      const contents = serializePortableProjectFile(file, { compactIfNeeded: true });
      const result = await window.editorialTracker.saveProjectFileAs(contents);
      if (result.cancelled) {
        setSetupMessage('Restore cancelled. No copy was saved.');
        return;
      }
      if (!result.fileToken || !result.hash) throw new Error('The recovered copy could not be confirmed. Check the selected folder.');
      try {
        await openLocalProject(editorLabel, contents, result.fileToken, result.hash);
        setActiveTab('dashboard');
      } catch {
        throw new Error('The recovered copy was saved. Use Open local project to reopen it.');
      }
    } finally {
      setStorageBusy(false);
    }
  };

  const handleOpenLocalProject = async (editorLabel: string, recentToken?: string, forImport = false) => {
    setStorageBusy(true);
    setRuntimeError(null);
    setSetupMessage('');
    try {
      const result = recentToken
        ? await window.editorialTracker?.openRecentProject(recentToken, 'local')
        : await window.editorialTracker?.chooseProjectFile?.();
      if (!result || result.cancelled) {
        setSetupMessage('Open local project cancelled.');
        return;
      }
      if (!result.contents || !result.fileToken) throw new Error('The selected project file could not be opened.');
      const opened = await preparePortableProjectOpen(result.contents);
      await openLocalProject(editorLabel, result.contents, result.fileToken, opened.originalHash);
      if (forImport) handleProjectChoice('scan-existing-folder');
      else setActiveTab('dashboard');
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'Local project file could not be opened.');
    } finally {
      setStorageBusy(false);
    }
  };

  const handleOpenSharedProject = async (editorLabel: string, recentToken?: string, forImport = false) => {
    setStorageBusy(true);
    setRuntimeError(null);
    setSetupMessage('');
    setSharedForceUnlockText('');
    setSharedProjectLock(null);
    try {
      const result = recentToken
        ? await window.editorialTracker?.openRecentProject(recentToken, 'shared')
        : await window.editorialTracker?.chooseSharedProjectFile?.();
      if (!result || result.cancelled) {
        setSetupMessage('Open shared project cancelled.');
        return;
      }
      if (!result.contents || !result.fileToken) throw new Error('The selected project file could not be opened.');
      const opened = await preparePortableProjectOpen(result.contents);
      const lockResult = await window.editorialTracker.acquireSharedProjectLock?.(
        result.fileToken,
        editorLabel,
        sharedInstanceId.current,
      );
      if (!lockResult) throw new Error('Shared lock service is unavailable.');
      if (lockResult.code === 'drive-read-only') {
        await openPortableBackend('shared-folder', editorLabel, result.contents, result.fileToken, opened.originalHash,
          { canEdit: false, sharedLock: null });
        setDriveSnapshot(true);
        setActiveTab('dashboard');
        return;
      }
      if (!lockResult.ok) {
        const fallback = await window.editorialTracker.readSharedProjectLock?.(result.fileToken);
        const sharedLock = fallback?.ok ? fallback.lock : null;
        if (sharedLock) {
          setSetupMessage('Shared project opened in read-only mode.');
        } else {
          setSetupMessage(lockResult.message);
        }
        await openPortableBackend('shared-folder', editorLabel, result.contents, result.fileToken, opened.originalHash, {
          canEdit: false,
          sharedLock,
          message: lockResult.message || 'Shared project acquired in read-only mode.',
        });
        setActiveTab('dashboard');
        return;
      }
      await openSharedWriter(editorLabel, result.fileToken, lockResult.lock ?? null);
      if (forImport) handleProjectChoice('scan-existing-folder');
      else setActiveTab('dashboard');
      setSetupMessage('Shared project opened for editing.');
      return;
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'Shared project file could not be opened.');
    } finally {
      setStorageBusy(false);
    }
  };



  if (!backend) {
    return (
      <StorageModeChooser
        previousEditor={localEditorLabel}
        themeControl={<>{appearanceControls}<QuickHelp topic="opening" /></>}
        busy={storageBusy}
        message={setupMessage}
        error={runtimeError}
        onChooseLocalProjectFolder={handleChooseLocalProjectFolder}
        onCreateLocalProject={handleCreateLocalProject}
        onCreateProjectTemplates={handleCreateProjectTemplates}
        onOpenLocalProject={handleOpenLocalProject}
        onRestoreBackup={handleRestoreBackup}
        onOpenSharedProject={handleOpenSharedProject}
      />
    );
  }
  const editorial: EditorialAccess | undefined = project ? {
    project, revision:projectRevision, editable:canEdit, ownershipLost:isSharedMode && !sharedProjectCanEdit, save:handleSaveProjectRecordLinks,
    pick:window.editorialTracker?.pickProjectRecordFile ? pickProjectRecordFile : undefined, exportFile:saveLocalExport,
    saveCheck: async (chapter, revision) => {
      if (!canEdit || revision !== projectRevision) throw Error('Reopen the brief to check the latest saved chapter.');
      await handleSaveChapter(chapter,false);
    },
  } : undefined;
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-gray-50 pt-8 font-sans md:flex-row">
      <aside id="project-sidebar" data-expanded={sidebarExpanded} className="project-sidebar flex max-h-[65%] min-h-0 w-full shrink-0 flex-col border-r border-gray-200 bg-white md:max-h-none md:w-64">
        <div className="flex shrink-0 items-center gap-3 border-b border-gray-100 p-3 md:pr-12">
          <img src={editorialMark} alt="" className="h-8 w-8 shrink-0 rounded-lg md:h-10 md:w-10 md:scale-125" />
          <p className="text-sm font-bold leading-tight text-gray-900 md:text-lg">Book Editorial <span className="md:block">Tracker</span></p>
          <button type="button" aria-expanded={navigationOpen} aria-controls="tracker-menu" onClick={() => setNavigationOpen(open => !open)} className="ml-auto flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 px-2.5 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 md:hidden">
            <Menu aria-hidden="true" className="h-4 w-4" /> Menu
          </button>
        </div>
        <div id="tracker-menu" className={`min-h-0 overflow-y-auto overscroll-contain md:flex md:flex-1 md:flex-col ${navigationOpen ? 'block' : 'hidden'}`}>
          <nav aria-label="Project navigation" className="grid grid-cols-2 gap-1 p-2 md:block md:flex-1 md:space-y-1 md:p-4">
            {trackerNavigation.map(item => {
              if ('action' in item) {
                return <button key={item.action} type="button" className="flex w-full items-center gap-2 whitespace-nowrap text-left font-medium md:gap-2.5" disabled={!chapters.length}
                  onClick={event => openCompilerModal(event.currentTarget)}>
                  <FileOutput aria-hidden="true" className="h-5 w-5 shrink-0" />Compile Manuscript
                </button>;
              }
              const { tab, label, Icon } = item;
              return <div key={tab} className="contents">
              {'group' in item && <p className="nav-group">{item.group}</p>}
              <button
                type="button"
                onClick={async (event) => {
                  if (tab !== activeTab && reviewPending() && !await leaveReview()) return;
                  if (tab !== activeTab && materialsDirty && !await askEditor('Leave without saving materials? Any uploaded files will remain in the materials folder.')) return;
                  if (peek && !await leavePeek()) return;
                  if (tab === 'correspondence' && tab !== activeTab) setCorrespondenceChapter(undefined);
                  if (tab === 'tasks') setTaskCategory(allTasks);
                  setMainFocusFromPointer(event.detail > 0);
                  setActiveTab(tab);
                  setNavigationOpen(false);
                  const origin = document.activeElement;
                  requestAnimationFrame(() => {
                    if (document.activeElement === origin || document.activeElement === document.body)
                      mainContent.current?.focus({ preventScroll: true });
                  });
                }}
                aria-current={activeTab === tab ? 'page' : undefined}
                disabled={tab === 'correspondence' && !editorial}
                data-jump={item.jump} aria-keyshortcuts={'Alt+Shift+'+(item.jump)} title={label+' · Alt+Shift+'+(item.jump)}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium md:gap-3 md:px-4 md:py-3 ${activeTab === tab
                  ? 'bg-accent-soft text-accent'
                  : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'}`}
              >
                <Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
                {label}
              </button>
              </div>;
            })}
          </nav>
          <div className="sidebar-utilities border-t">
            {appearanceControls}
            <QuickHelp />
            <button
              type="button"
              onClick={async () => { if (reviewPending() && !await leaveReview()) return; if (materialsDirty && !await askEditor('Close without saving materials? Any uploaded files will remain in the materials folder.')) return; if (peek && !await leavePeek()) return; void closeProject().catch(error => setRuntimeError(error instanceof Error ? error.message : 'The project could not be closed.')); }}
              className="sidebar-item"
            >
              Close project
            </button>
          </div>
        </div>
      </aside>
      <SidebarToggle expanded={sidebarExpanded} onToggle={() => setSidebarExpanded(open => !open)} />
      <main
        ref={mainContent}
        tabIndex={-1}
        onBlur={() => setMainFocusFromPointer(false)}
        onKeyDown={() => { if (mainFocusFromPointer) setMainFocusFromPointer(false); }}
        className={`relative min-h-0 min-w-0 flex-1 overflow-auto ${mainFocusFromPointer ? 'focus:outline-none' : 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus'}`}
      >
        {(refreshFailed || (isSharedMode && !driveSnapshot)) && <div className="px-4 pt-3 text-xs text-gray-600 sm:px-6" role="status">
          {refreshFailed ? <span>Data could not refresh. <button className="font-medium text-accent underline" onClick={() => { setIsLoading(true); setListenerAttempt(value => value + 1); }}>Try again</button></span>
            : lastRefresh ? `Last refreshed ${lastRefresh}` : 'Loading live data…'}
        </div>}
        {deletion && deletion.generationId === project?.generationId && <div className="mx-6 mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm">
          <span role="status">{deletion.entries.length} {deletion.entries.length === 1 ? 'chapter deleted' : 'chapters deleted'}.</span>
          <button type="button" disabled={!canEdit || undoBusy} className="rounded px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:text-gray-600"
            onClick={async () => {
              setUndoBusy(true);
              try {
                await backend.restoreDeletedChapters(deletion.entries, deletion.generationId, actorLabel);
                setDeletions(current => current.filter(group => group !== deletion));
                setRuntimeError(null);
                setSetupMessage('Deleted chapters restored.');
              } catch (error) {
                recordSaveFailure(error);
                setRuntimeError(error instanceof Error ? error.message : 'Undo could not restore these chapters.');
              } finally { setUndoBusy(false); }
            }}>{undoBusy ? 'Restoring…' : 'Undo deletion'}</button>
          <span className="text-xs text-gray-600">{deletions.length > 1 ? `${deletions.length} deletions can be undone, latest first.` : 'Undo is available while this project is open.'}</span>
        </div>}
        {isSharedMode && driveSnapshot && (
          <section className="mx-6 mt-3 rounded border p-3 text-sm">
            <p><strong>Google Drive snapshot · read-only</strong> Two computers can both appear to own the same book. Wait for sync and reopen to see the latest saved records.</p>
            <p>A local copy includes saved records, history and links. Linked files stay where they are. Edits to the copy do not sync back to this book.</p>
            <button className="mt-2 rounded border px-3 py-2" disabled={storageBusy || !projectFileHash}
              onClick={async () => {
                if (!sharedProjectFileToken || !window.editorialTracker) return;
                setStorageBusy(true);
                setCopyNotice('');
                try {
                  const saved = await window.editorialTracker.copySavedProject(sharedProjectFileToken, projectFileHash);
                  setCopyNotice(saved ? 'Local copy verified. Close this project and choose Open local project to edit the copy.' : 'Copy cancelled.');
                } catch (error) {
                  setCopyNotice('Copy not verified. ' + (error instanceof Error ? error.message : 'Reopen and try again.'));
                } finally { setStorageBusy(false); }
              }}>Save a local working copy</button>
            <p role="status">{copyNotice}</p>
          </section>
        )}
        {canEdit && projectBytes >= MAX_PORTABLE_PROJECT_BYTES * 0.8 && (
          <p role="status" className="mx-6 mt-3 rounded border border-amber-400 p-3">
            This project uses {(projectBytes / 1024 / 1024).toFixed(1)} of 25 MiB. Save a JSON backup in Backups &amp; intake now.
            New edits cannot be saved once they exceed the limit. All activity is retained.
          </p>
        )}
        {recoveryMessage && (
          <div className="px-6 pt-3">
            <p className="text-sm text-red-700">{recoveryMessage} Save a separate local copy to keep this edit without replacing the original.</p>
            <button onClick={() => void handleSaveAsAfterLocalStaleSave()} disabled={storageBusy} className="mt-2 rounded border px-3 py-2">Save As conflict copy</button>
          </div>
        )}
        {isSharedMode && !sharedProjectCanEdit && sharedProjectLock?.instanceId === sharedInstanceId.current && (
          <p role="alert" className="px-6 pt-3">Shared editing stopped. Preserve any drafts, then close and reopen this project to check ownership.</p>
        )}
        {isSharedMode && !sharedProjectCanEdit && sharedProjectLock && sharedProjectLock.instanceId !== sharedInstanceId.current && (
          <div className="px-6 pt-3">
            <p className="text-sm text-amber-800">Currently editing this file: {sharedProjectLock.editorLabel} (since {new Date(sharedProjectLock.acquiredAt).toLocaleString()})</p>
            <p className="mt-2 text-xs text-amber-900">Last heartbeat {new Date(sharedProjectLock.heartbeatAt).toLocaleString()}. Stay read-only unless all editors have confirmed closure, sync has finished and at least five minutes have passed. A sleeping device may still hold this book.</p>
            <label className="mt-2 block text-xs text-amber-900">
              Type FORCE UNLOCK
              <input
                className="mt-1 block w-full rounded border border-amber-300 p-2 text-xs"
                value={sharedForceUnlockText}
                onChange={event => setSharedForceUnlockText(event.target.value)}
              />
            </label>
            <button
              onClick={() => void handleForceUnlockSharedProject()}
              disabled={storageBusy}
              className="mt-2 rounded-lg border border-amber-700 bg-white px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-50"
            >
              Force unlock shared project
            </button>
          </div>
        )}
        <div role="alert" className={runtimeError ? 'px-6 pt-2 text-xs text-red-700' : 'sr-only'}>{runtimeError}</div>
        {chapterFolderError && (
          <div role="alert" className="mx-6 my-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p>Chapter records are saved. {chapterFolderError}</p>
            <button type="button" disabled={chapterFolderRetryBusy} onClick={() => void retryChapterFolders()} className="mt-2 font-medium underline disabled:opacity-50">Retry chapter folders</button>
          </div>
        )}
        <div role="status" className={setupMessage ? 'px-6 pt-2 text-xs text-emerald-700' : 'sr-only'}>{setupMessage}</div>
        {isLoading ? (
          <div className="flex items-center justify-center h-full text-gray-500">Loading data...</div>
        ) : (
          <>
            {activeTab === 'project' && <ProjectHelpView
              project={project}
              chapterCount={chapters.length}
              stageRecordCount={chapters.reduce((total, chapter) => total + (chapter.submissions?.length ?? 0), 0)}
              jsonBackupExportedAt={jsonBackupExportedAt ?? ''}
              storageMode={storageKind ?? 'local-file'}
              sharedFolderMessage={sharedProjectLock ? `Shared file open for editing by ${sharedProjectLock.editorLabel} since ${new Date(sharedProjectLock.acquiredAt).toLocaleString()}.` : ''}
              projectRevision={projectRevision}
              canEditRecords={canEdit}
              onSaveRequirements={async (requirements, revision) => {
                if (!backend || !canEdit) throw new Error('This project is read-only.');
                try { await backend.savePublisherRequirements(requirements, revision, actorLabel); }
                catch (error) {
                  recordSaveFailure(error);
                  throw error;
                }
              }}
              onSaveRecordLinks={handleSaveProjectRecordLinks}
              onPickRecordFile={window.editorialTracker?.pickProjectRecordFile ? pickProjectRecordFile : undefined}
              onOpenRecord={window.editorialTracker?.openProjectRecord ? openProjectRecord : undefined}
              onCreateProject={handleCreateProject}
              onStartNewProject={handleStartNewProject}
              onChoose={handleProjectChoice}
            />}
            {activeTab === 'correspondence' && editorial && <CorrespondenceView
              key={correspondenceVersion} {...editorial} chapters={chapters} initialChapterId={correspondenceChapter}
              saveDraft={async (chapterId, draft, revision) => {
                if (!backend || !canEdit) throw Error('This project is read-only.');
                try { await backend.saveEmailDraft(chapterId, draft, revision, actorLabel); }
                catch (error) { recordSaveFailure(error); throw error; }
              }} />}
            {activeTab === 'dashboard' && <Dashboard chapters={chapters} project={project} publisherReview={publisherReview} proofReview={proofReview}
              bookTools={editorial && <EditorialTools {...editorial} chapters={chapters} />}
              handoffRequest={handoffRequest} returnToProofs={returnToProofs} onOpenChapter={openChapterFromDashboard}
              onIncoming={canEdit && window.editorialTracker?.chooseIntakeFolder ? async () => {
                if (!await leaveReview()) return;
                if (peek && !await leavePeek()) return;
                setProjectSetupFocus('incoming');
                setActiveTab('backups');
              } : undefined}
              onReport={async category => { if (!await leaveReview() || !await leavePeek()) return; setTaskCategory(category); setActiveTab('tasks'); }} />}
            {activeTab === 'chapters' && <ChapterList
              activeChapterId={peek ? editingChapter?.id : undefined}
              chapters={chapters}
              publisherEvents={project?.publisherEvents}
              productionHandoff={productionHandoff}
              onOpenCompiler={openCompilerModal}
              projectName={project?.name ?? 'Compiled manuscript'}
              projectContext={openedFileToken.current && projectFileHash ? {
                fileToken: openedFileToken.current,
                storageMode: isSharedMode ? 'shared' : 'local',
                expectedProjectRevision: projectRevision,
                expectedProjectHash: projectFileHash,
              } : undefined}
              onEdit={openChapterFromChapters}
              onBatchUpdate={handleBatchUpdateChapterFields}
              onCreate={handleCreateChapters}
              onDelete={handleDeleteChapters}
              onImportChapters={() => handleProjectChoice('import-csv-json')}
              canEdit={canEdit}
              canDelete={canDelete}
            />}
            {activeTab === 'materials' && <ChapterMaterialsView chapters={chapters} onExport={saveLocalExport} editable={canEdit} onDirtyChange={setMaterialsDirty}
              onPeek={(c,t,list) => openChapterFromView(c, 'Back to Figures & Tables', 'materials', t, false, list)}
              beforeManage={leavePeek}
              onSave={chapter => handleSaveChapter(chapter, false)}
              {...materialFiles}
            />}
            {activeTab === 'tasks' && (
              <TasksView
                chapters={chapters}
                productionHandoff={productionHandoff}
                category={taskCategory}
                onCategoryChange={setTaskCategory}
                query={tasksQuery}
                onQueryChange={setTasksQuery}
                onOpenChapter={openChapterFromTasks}
                onOpenCompiler={openCompilerModal}
              />
            )}
            {activeTab === 'bios' && <BiosView chapters={chapters} editable={canEdit} onEditEntry={(c,t,list) => openChapterFromView(c, 'Back to Bios', 'abstract', t, false, list)} onViewChapters={async () => { if (await leavePeek()) setActiveTab('chapters'); }} />}
            {activeTab === 'abstracts' && <AbstractsView chapters={chapters} editable={canEdit} onEditEntry={(c,t,list) => openChapterFromView(c, 'Back to Abstracts', 'abstract', t, false, list)} onViewChapters={async () => { if (await leavePeek()) setActiveTab('chapters'); }} />}
            {activeTab === 'activity' && <ActivityView
              project={project}
              events={activity}
              onRetry={() => { setIsLoading(true); setListenerAttempt(value => value + 1); }}
              syncError={refreshFailed ? 'Activity could not refresh. Existing results remain visible.' : ''}
            />}
            {activeTab === 'backups' && <BackupIntakeView
              revision={projectRevision}
              chapters={chapters}
              project={project}
              onSaveHistory={chapter => handleSaveChapter(chapter, false)}
              onCreate={handleCreateChapters}
              onExport={exportLocalData}
              onCopySavedProject={async () => {
                if (!window.editorialTracker || !openedFileToken.current || !projectFileHash) throw new Error('Open a saved desktop project before copying.');
                if (isSharedMode && !sharedProjectCanEdit) throw new Error('Reopen with shared editing access before copying.');
                return window.editorialTracker.copySavedProject(openedFileToken.current, projectFileHash, isSharedMode ? sharedInstanceId.current : undefined);
              }}
              onApplyProject={handleApplyProjectImport}
              onViewChapters={() => setActiveTab('chapters')}
              userEmail={actorLabel}
              canEdit={canEdit}
              projectSetupFocus={projectSetupFocus}
              onProjectSetupFocusHandled={() => setProjectSetupFocus(null)}
            />}
          </>
        )}
      </main>

      {showCompiler && (
        <CompileManuscriptModal
          libraryBook={project?.generationId}
          chapters={chapters}
          publisherEvents={project?.publisherEvents}
          productionHandoff={productionHandoff}
          projectName={project?.name ?? 'Compiled manuscript'}
          projectContext={openedFileToken.current && projectFileHash ? {
            fileToken: openedFileToken.current,
            storageMode: isSharedMode ? 'shared' : 'local',
            expectedProjectRevision: projectRevision,
            expectedProjectHash: projectFileHash,
          } : undefined}
          onClose={closeCompilerModal}
          onOpenChapter={openChapterFromCompiler}
          paused={Boolean(editingChapter || proofReturn)}
        />
      )}

      {editingChapter && peek && (
        <ChapterSidePeek key={peek.generation + ':' + editingChapter.id}
          chapter={editingChapter} ids={peek.ids} guard={peekGuard}
          section={editingChapterSection ?? 'editorial-work'} project={project}
          onCorrespondence={async () => {
            if (!await leaveReview()) return;
            if (materialsDirty && !await askEditor('Leave without saving materials? Any uploaded files will remain in the materials folder.')) return;
            if (!await leavePeek()) return;
            setCorrespondenceChapter(editingChapter.id);
            setActiveTab('correspondence');
            setNavigationOpen(false);
            requestAnimationFrame(() => mainContent.current?.focus({preventScroll:true}));
          }} actor={actorLabel} canEdit={canEdit}
          currentHandoff={productionHandoff.handoff?.current}
          onClose={closeChapterDetail}
          onStep={(id, section) => {
            const next = chapters.find(c => c.id === id);
            if (next) { setEditingChapter(next); setEditingChapterSection(section); }
          }}
          onExpand={section => { setEditingChapterSection(section); setPeek(null); }}
          onSave={handleSaveChapter} onAppend={handleAppendStageRecord} onVoid={handleVoidStageRecord}
        />
      )}
      {editingChapter && !peek && (
        <ChapterDetail
          {...materialFiles}
          requirements={project?.publisherRequirements}
          publisherReview={publisherReview}
          proofReview={{ ...proofReview, onOpenHandoff: action => openProductionHandoff(action, 'proofs') }}
          onOpenFirstSubmission={() => openProductionHandoff('submission', 'publisher-review')}
          onOpenPublisherFeedback={() => openProductionHandoff('publisher-review', 'readiness')}
          chapter={editingChapter}
          initialSection={editingChapterSection}
          closeLabel={editingCloseLabel}
          onClose={closeChapterDetail}
          onRecoverDraft={recoveryMessage ? handleSaveAsAfterLocalStaleSave : undefined}
          recoveryBusy={storageBusy}
          recoveryStatus={runtimeError}
          onSave={handleSaveChapter}
          onAppendStageRecord={handleAppendStageRecord}
          onVoidStageRecord={handleVoidStageRecord}
          userEmail={actorLabel}
          canEdit={canEdit}
        />
      )}
    </div>
  );
}

export default function App({ initialAppearance = 'warm', initialSpacing = 'relaxed' }: { initialAppearance?: Appearance; initialSpacing?: Spacing }) {
  const [spacing, setSpacing] = useState(initialSpacing);
  const [spacingBusy, setSpacingBusy] = useState(false);
  const [spacingError, setSpacingError] = useState(false);
  async function changeSpacing(next: Spacing) {
    if (spacingBusy) return;
    setSpacingBusy(true);
    setSpacingError(false);
    try {
      await saveSpacing(next);
      document.documentElement.dataset.spacing = next;
      setSpacing(next);
    } catch { setSpacingError(true); }
    finally { setSpacingBusy(false); }
  }
  const appVersion = import.meta.env.VITE_APP_VERSION;
  const [appearance, setAppearance] = useState(initialAppearance);
  const [appearanceSaving, setAppearanceSaving] = useState(false);
  const [appearanceError, setAppearanceError] = useState(false);

  async function changeAppearance(next: Appearance) {
    if (appearanceSaving || next === appearance) return;
    setAppearanceSaving(true);
    setAppearanceError(false);
    try {
      await saveAppearance(next);
      document.documentElement.dataset.appearance = next;
      setAppearance(next);
    } catch {
      setAppearanceError(true);
    } finally {
      setAppearanceSaving(false);
    }
  }

  const appearanceControls = <ThemeMenu appearance={appearance} appearanceSaving={appearanceSaving}
    appearanceError={appearanceError} changeAppearance={changeAppearance} spacing={spacing}
    spacingBusy={spacingBusy} spacingError={spacingError} changeSpacing={changeSpacing} />;
  return (
    <ErrorBoundary>
      <div className="grid h-dvh grid-rows-[minmax(0,1fr)_auto] overflow-hidden">
        <div className="min-h-0 overflow-y-auto">
          <div className="app-titlebar" aria-hidden="true" />
          <AppContent appearanceControls={appearanceControls} />
        </div>
        <footer className="application-footer relative z-50 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-slate-200 bg-chrome px-4 py-2 text-sm text-slate-700" aria-label="Application information">
          Version {appVersion} · Built by Ali Mozaffari, 2026
        </footer>
      </div>
    </ErrorBoundary>
  );
}

import { Chapter, ChapterStageRecord, ProjectState, WriteResult, ReviewedResetInput } from '../types';
import { ActivityViewEvent } from '../domain/activityView';
import { ProjectImportPlan, ProjectImportResult } from '../domain/projectImportPlan';

export type BackendKind = 'local-file' | 'shared-folder';
export type Unsubscribe = () => void;

export interface TrackerSnapshot {
  project: ProjectState | null;
  chapters: Chapter[];
  activity: ActivityViewEvent[];
  revision: number;
  fileHash?: string;
}

export interface TrackerBackend {
  readonly kind: BackendKind;
  readonly supportsConcurrentEditing: boolean;
  subscribe(listener: (snapshot: TrackerSnapshot) => void, onError: (message: string) => void): Unsubscribe;
  saveChapter(chapter: Chapter, expectedRevision: number, actor: string): Promise<WriteResult>;
  batchUpdateChapterFields(chapterIds: string[], field: keyof Chapter, value: string, actor: string): Promise<void>;
  applyProjectImport(plan: ProjectImportPlan, actor: string): Promise<ProjectImportResult>;
  createInitialProject(name: string, actor: string): Promise<ProjectState>;
  createChaptersFromInventory(chapters: Chapter[], actor: string): Promise<{ created: string[]; skipped: string[] }>;
  appendStageRecord(chapterId: string, record: ChapterStageRecord, expectedRevision: number, actor: string): Promise<WriteResult>;
  voidStageRecord(chapterId: string, recordId: string, reason: string, expectedRevision: number, actor: string): Promise<WriteResult>;
  createChapters(chapters: Chapter[], actor: string, source: string): Promise<{ created: string[]; skipped: string[] }>;
  restoreDeletedChapters(entries: { chapter: Chapter; index: number }[], generationId: string, actor: string): Promise<void>;
  deleteChapters(chapters: Chapter[], actor: string): Promise<WriteResult>;
  startNewProject(input: ReviewedResetInput, actor: string): Promise<ProjectState>;
  recoveryContents(): string;
  hasPendingRecovery(): boolean;
  close(recoverySaved?: boolean): Promise<void>;
}

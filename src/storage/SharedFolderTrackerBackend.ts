import { saveCandidate, type RecoveryApi, type SaveResult } from './saveRecovery';
import { assertChapterProofAvailable, preserveProductionConflict, productionDecision } from '../../electron/volume-production.mjs';
import { ActivityViewEvent } from '../domain/activityView';
import { applyStageHistoryProjections, chapterStageRank, clearLegacyStageProjection, deriveCurrentStage, projectFeedbackAfterVoid, projectLegacyStageFields } from '../domain/chapterStageHistory';
import { sameEditableChapterField } from '../domain/chapterMaterials';
import { isSafeChapterMetadata, isSafeFeedbackEmailLink, isSafeStageRecord } from '../domain/chapterValidation';
import { applyPublisherAcceptanceChanges } from '../domain/publisherAcceptance';
import { currentFeedbackRecord, mergeFeedbackHistoryRecord, syncFeedbackFromForm } from '../utils/submissionUtils';
import { chapterForImport } from '../domain/chapterImportPlan';
import { applyPublisherCommand, publisherReviewState } from '../domain/publisherWorkflow';
import { addProofCorrection, addProofReview, addTypesetProof, approveFinalProof, ProofCorrectionInput, ProofReviewInput, TypesetProofInput } from '../domain/proofProduction';
import type { ProductionDecisionDetails, ProductionDecisionKind, PublisherCommand } from '../types';
import { ProjectImportPlan, ProjectImportResult, validateInventoryChaptersForCreation } from '../domain/projectImportPlan';
import { verifyIntake } from '../domain/assistedIntake';
import { archiveDispatches, updateEmailDraft, normalizeProjectState, validateProjectState } from '../domain/projectState';
import { Chapter, ChapterStageRecord, EmailDraftInput, ProjectRecordLink, ProjectState, ReviewedResetInput, WriteResult } from '../types';
import { TrackerBackend, TrackerSnapshot, Unsubscribe } from './TrackerBackend';
import {
  PortableProjectFile,
  hashPortableProjectContents,
  requiresNewerReader,
  parsePortableProjectFile,
  serializePortableProjectFile,
  validatePortableProjectFile,
} from './projectFileFormat';

export interface SharedProjectFileApi extends RecoveryApi {
  preservePriorProject?(token: string, expectedHash: string): Promise<boolean>;
  verifyScannedFile?(relativePath: string, expectedSha256: string): Promise<boolean>;
  verifyIntakeDocx?(token: string, hash: string, name: string, size: number): Promise<boolean>;
  verifySharedOwnership(fileToken: string, instanceId: string): Promise<{ ok: boolean; message?: string; lock?: SharedProjectLock | null }>;
  saveSharedProjectFile(fileToken: string, instanceId: string, expectedHash: string, expectedProjectRevision: number, contents: string): Promise<SaveResult>;
  saveSharedProjectFileAs(contents: string): Promise<{ cancelled: boolean; fileToken?: string; hash?: string }>;
}

export interface SharedProjectLock {
  editorLabel: string;
  acquiredAt: string;
  heartbeatAt: string;
}

export interface SharedFolderTrackerBackendOptions {
  fileToken: string;
  contents: string;
  initialHash?: string;
  editorLabel: string;
  instanceId: string;
  fileApi: SharedProjectFileApi;
  canEdit: boolean;
  onOwnershipLost?: (message: string) => void;
}

const RESTART_CONFLICT_MESSAGE = 'Nothing was deleted. A chapter changed after review; reload and start again.';
const STALE_SAVE_MESSAGE = 'Nothing was saved. The shared project file changed on disk or in revision.';
const READ_ONLY_MESSAGE = 'This shared project is read-only while another editor is active.';
const OWNERSHIP_LOST_MESSAGE = 'Shared editing access was lost. No further shared saves are permitted until this file is reopened and a lock is acquired.';

function nowIso(): string {
  return new Date().toISOString();
}

function nextId(prefix: string): string {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

function changedFields(incoming: Chapter, current: Chapter): string[] {
  return [...new Set([...Object.keys(current), ...Object.keys(incoming)])].filter(key =>
    !['id', 'dataRevision', 'updatedAt', 'updatedBy', 'submissions', 'proofCycles'].includes(key)
    && (key === 'requirementChecks' ? JSON.stringify(incoming.requirementChecks ?? {}) !== JSON.stringify(current.requirementChecks ?? {}) : key === 'materials' || key === 'contributorDeclarations' || key === 'historyResolutions'
      ? key === 'historyResolutions' ? JSON.stringify(incoming.historyResolutions ?? []) !== JSON.stringify(current?.historyResolutions ?? []) : !sameEditableChapterField(key, incoming, current)
      : (incoming as unknown as Record<string, unknown>)[key] !== (current as unknown as Record<string, unknown>)[key]),
  );
}

export class SharedFolderTrackerBackend implements TrackerBackend {
  readonly kind = 'shared-folder' as const;
  readonly supportsConcurrentEditing = false;
  private file: PortableProjectFile;
  private currentHash?: string;
  private fileBytes: number;
  private pendingRecoveryContents?: string;
  private mutationQueue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<(snapshot: TrackerSnapshot) => void>();
  private readonly fileToken: string;
  private readonly editorLabel: string;
  private readonly instanceId: string;
  private readonly fileApi: SharedProjectFileApi;
  private readonly onOwnershipLost?: (message: string) => void;
  private canEdit: boolean;
  private expectedRevision: number;
  private readOnlyMessage = READ_ONLY_MESSAGE;

  constructor(options: SharedFolderTrackerBackendOptions) {
    if (!options.editorLabel.trim() || options.editorLabel.trim().length > 80 || /[\x00-\x1f\x7f]/.test(options.editorLabel.trim())) {
      throw new Error('Enter a shared editor name of 1 to 80 characters.');
    }
    if (!options.instanceId.trim()) throw new Error('A shared editor instance id is required.');
    this.fileToken = options.fileToken;
    this.editorLabel = options.editorLabel.trim();
    this.instanceId = options.instanceId.trim();
    this.fileApi = options.fileApi;
    this.canEdit = options.canEdit;
    this.onOwnershipLost = options.onOwnershipLost;
    this.currentHash = options.initialHash;
    this.file = parsePortableProjectFile(options.contents);
    this.fileBytes = new TextEncoder().encode(options.contents).byteLength;
    this.expectedRevision = this.file.projectRevision;
  }

  setCanEdit(value: boolean, message = READ_ONLY_MESSAGE): void {
    this.canEdit = value;
    this.readOnlyMessage = value ? READ_ONLY_MESSAGE : message;
  }

  subscribe(listener: (snapshot: TrackerSnapshot) => void, _onError: (message: string) => void): Unsubscribe {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  async saveChapter(chapter: Chapter, expectedRevision: number, actor: string): Promise<WriteResult> {
    return this.withMutation(async nextFile => {
      if (!isSafeChapterMetadata(chapter) || (chapter.submissions ?? []).some(record => !isSafeStageRecord(record))) throw new Error('Chapter metadata or stage history is invalid.');
      const currentIndex = nextFile.chapters.findIndex(current => current.id === chapter.id);
      const current = currentIndex >= 0 ? nextFile.chapters[currentIndex] : undefined;
      const currentRevision = current?.dataRevision ?? 0;
      if (currentRevision !== expectedRevision) return { kind: 'conflict', current: current ?? {} as Chapter };
      const acceptedChapter = applyPublisherAcceptanceChanges(chapter, current);
      const fields = current ? changedFields(acceptedChapter, current) : Object.keys(acceptedChapter).filter(key => !['dataRevision', 'updatedAt', 'updatedBy'].includes(key));
      const submissions = syncFeedbackFromForm(acceptedChapter, current, actor);
      if (current && submissions !== (current.submissions ?? chapter.submissions) && submissions.length) fields.push('submissions');
      if (current && fields.length === 0) return { kind: 'unchanged', current };
      const timestamp = nowIso();
      const saved: Chapter = {
        ...acceptedChapter,
        submissions,
        proofCycles: current?.proofCycles,
        dataRevision: currentRevision + 1,
        updatedAt: timestamp,
        updatedBy: actor,
      };
      if (currentIndex >= 0) nextFile.chapters[currentIndex] = saved;
      else nextFile.chapters.push(saved);
      await this.recordMutation(nextFile, actor, current ? 'chapter-updated' : 'chapter-created', current ? `Updated ${chapter.id}` : `Created ${chapter.id}`, { chapterId: chapter.id, changedFields: fields, revisionBefore: currentRevision, revisionAfter: saved.dataRevision });
      return { kind: 'ok', new: saved };
    }, true);
  }

  async batchUpdateChapterFields(chapterIds: string[], field: keyof Chapter, value: string, actor: string): Promise<void> {
    if (field === 'publisherManuscriptAcceptance') throw new Error('Publisher manuscript acceptance must be recorded on each chapter.');
    return this.withMutation(async nextFile => {
      if (!chapterIds.length) return;
      const timestamp = nowIso();
      const ids = new Set(chapterIds);
      let changed = 0;
      let acceptanceCleared = false;
      nextFile.chapters = nextFile.chapters.map(chapter => {
        if (!ids.has(chapter.id)) return chapter;
        if ((field === 'feedbackSent' || field === 'dateFeedbackSent' || field === 'feedbackLink')
          && chapter[field] !== value && currentFeedbackRecord(chapter.submissions)) {
          throw new Error('Update recorded feedback in Feedback & revisions or Stage history.');
        }
        changed += 1;
        const updated = applyPublisherAcceptanceChanges({ ...chapter, [field]: value, dataRevision: (chapter.dataRevision ?? 0) + 1, updatedAt: timestamp, updatedBy: actor }, chapter);
        if (chapter.publisherManuscriptAcceptance !== updated.publisherManuscriptAcceptance) acceptanceCleared = true;
        return updated;
      });
      if (changed !== chapterIds.length) throw new Error('A selected chapter no longer exists.');
      const fields = acceptanceCleared ? [String(field), 'publisherManuscriptAcceptance'] : [String(field)];
      await this.recordMutation(nextFile, actor, 'batch-status-updated', `Updated ${chapterIds.length} chapter${chapterIds.length === 1 ? '' : 's'}`, { chapterIds, changedFields: fields, counts: { chapters: chapterIds.length } });
    });
  }

  async applyProjectImport(plan: ProjectImportPlan, actor: string): Promise<ProjectImportResult> {
    return this.withMutation(async nextFile => {
      const selected = plan.entries.filter(entry => entry.selected);
      if (!selected.length) throw new Error('Select at least one inspected stage record to add.');
      await verifyIntake(plan, nextFile.chapters, nextFile.projectRevision, actor, this.fileApi.verifyIntakeDocx);
      const baseline = new Map(nextFile.chapters.map(c=>[c.id,c.dataRevision ?? 0]));
      const changedChapters: Chapter[] = [];
      for (const entry of selected) {
        if (!entry.chapterId || !entry.record || !entry.inspected) throw new Error('Every selected file must be inspected and matched before it can be added.');
        if (entry.record.stage === 'feedback-sent' || entry.record.stage === 'publisher-submission' || entry.record.stage === 'typeset-submission') throw new Error('A scanned file cannot establish a dispatch. Record the event separately with its evidence.');
        if (!entry.reviewed) throw new Error('Review and select each inspected record before saving.');
        const index = nextFile.chapters.findIndex(chapter => chapter.id === entry.chapterId);
        if (index < 0) throw new Error(`Nothing was changed. ${entry.chapterId} no longer exists.`);
        const current = nextFile.chapters[index];
        if ((entry.intakeToken ? baseline.get(current.id) : current.dataRevision ?? 0) !== plan.expectedRevisions[entry.chapterId]) throw new Error(`Nothing was changed. ${entry.chapterId} changed after the preview.`);
        if (!entry.record.sourceSha256 || !/^[a-f0-9]{64}$/i.test(entry.record.sourceSha256)) throw new Error('A scanned file needs a valid fingerprint before it can be added.');
        if (!entry.intakeToken && (entry.record.sourceRelativePath !== entry.file.relativePath || !this.fileApi.verifyScannedFile || !await this.fileApi.verifyScannedFile(entry.file.relativePath, entry.record.sourceSha256))) throw new Error('The scanned file changed or could not be verified. Nothing was saved. Inspect it again.');
        if ((current.submissions ?? []).some(record => record.state === 'active' && record.sourceSha256?.toLowerCase() === entry.record!.sourceSha256!.toLowerCase())) throw new Error('This file is already recorded for the chapter.');
        if (!isSafeStageRecord(entry.record)) throw new Error('A selected stage record still needs a valid stage, round, or word count.');
        const updated = {
          ...applyStageHistoryProjections(current, [...(current.submissions ?? []), entry.record]),
          dataRevision: (current.dataRevision ?? 0) + 1,
          updatedAt: nowIso(),
          updatedBy: actor,
        };
        nextFile.chapters[index] = updated;
        const prior = changedChapters.findIndex(c => c.id === updated.id);
        if (prior < 0) changedChapters.push(updated);
        else changedChapters[prior] = updated;
      }
      await this.recordMutation(nextFile, actor, 'project-history-imported', `Added ${selected.length} stage record${selected.length === 1 ? '' : 's'} to ${changedChapters.length} chapter${changedChapters.length === 1 ? '' : 's'}`, { chapterIds: changedChapters.map(chapter => chapter.id), changedFields: ['submissions'] });
      return {
        chaptersChanged: changedChapters.length,
        stageRecordsAdded: selected.length,
        alreadyRecorded: plan.entries.filter(entry => entry.disposition === 'Already recorded').length,
        excluded: plan.entries.filter(entry => !entry.selected && entry.disposition !== 'Already recorded' && entry.disposition !== 'Unsupported').length,
        unsupported: plan.entries.filter(entry => entry.disposition === 'Unsupported').length,
        failed: 0,
        changedChapters,
      };
    });
  }

  async savePublisherRequirements(requirements: NonNullable<ProjectState['publisherRequirements']>, expectedRevision: number, actor: string): Promise<void> {
    return this.withMutation(async nextFile => {
      if (nextFile.projectRevision !== expectedRevision) throw new Error('Project changed. Reopen the requirements editor.');
      nextFile.project = validateProjectState({ ...nextFile.project, publisherRequirements: requirements });
      await this.recordMutation(nextFile, actor, 'publisher-requirements-updated', 'Updated publisher requirements');
    });
  }

  async recordProductionDecision(kind: ProductionDecisionKind, chapterIds: string[], expectedRevision: number,
    actor: string, details?: ProductionDecisionDetails): Promise<void> {
    return this.withMutation(async nextFile => {
      if (expectedRevision !== nextFile.projectRevision) throw new Error('The project changed. Review the production roster before saving.');
      const production = productionDecision(nextFile.project, nextFile.chapters, kind, chapterIds, actor, nowIso(), details);
      nextFile.project = { ...nextFile.project, production };
      const summaries = {
        clear: 'Recorded publisher clearance for production',
        reconcile: 'Reconciled publisher clearance for production',
        approve: 'Recorded final volume proof approval',
      };
      await this.recordMutation(nextFile, actor, 'production-' + kind, summaries[kind], {chapterIds: production.chapterIds});
    });
  }

  async recordPublisherEvent(command: PublisherCommand, expectedRevision: number, actor: string): Promise<void> {
    return this.withMutation(async nextFile => {
      if (nextFile.projectRevision !== expectedRevision) throw new Error('The project changed. Review the current publisher records before saving.');
      const update = applyPublisherCommand(nextFile.project.publisherEvents ?? [], nextFile.chapters, command, actor, nowIso());
      nextFile.project = { ...nextFile.project, publisherEvents: update.events };
      nextFile.chapters = update.chapters;
      const labels = { 'first-submission': 'first publisher submission', feedback: 'publisher feedback',
        correction: 'chapter correction', 'sign-off': 'fresh chapter sign-off', resubmission: 'publisher resubmission' };
      await this.recordMutation(nextFile, actor, 'publisher-' + command.kind, 'Recorded ' + labels[command.kind],
        'chapterId' in command ? {chapterId: command.chapterId} : 'chapterIds' in command ? {chapterIds: command.chapterIds} : {});
    });
  }

  async recordTypesetProof(chapterId: string, input: TypesetProofInput, expectedRevision: number, actor: string): Promise<WriteResult> {
    return this.updateProof(chapterId, expectedRevision, actor, (chapter, superseded) => addTypesetProof(chapter, input, superseded), 'typeset-proof-received');
  }
  async recordProofReview(chapterId: string, cycleId: string, input: ProofReviewInput, expectedRevision: number, actor: string): Promise<WriteResult> { return this.updateProof(chapterId, expectedRevision, actor, chapter => addProofReview(chapter, cycleId, input), 'proof-review-recorded'); }
  async recordProofCorrections(chapterId: string, cycleId: string, input: ProofCorrectionInput, expectedRevision: number, actor: string): Promise<WriteResult> { return this.updateProof(chapterId, expectedRevision, actor, chapter => addProofCorrection(chapter, cycleId, input), 'proof-corrections-returned'); }
  async approveFinalProof(chapterId: string, cycleId: string, input: import('../types').ChapterProofApproval, expectedRevision: number, actor: string): Promise<WriteResult> { return this.updateProof(chapterId, expectedRevision, actor, chapter => approveFinalProof(chapter, cycleId, input), 'final-proof-approved'); }

  private async updateProof(chapterId: string, expectedRevision: number, actor: string,
    update: (chapter: Chapter, superseded: boolean) => Chapter, action: string): Promise<WriteResult> {
    return this.withMutation(async nextFile => {
      const superseded = assertChapterProofAvailable(nextFile.project, nextFile.chapters, chapterId, action);
      const index = nextFile.chapters.findIndex(chapter => chapter.id === chapterId);
      if (index < 0) throw new Error('The chapter no longer exists.');
      const current = nextFile.chapters[index];
      if ((current.dataRevision ?? 0) !== expectedRevision) return { kind: 'conflict', current };
      const updated = { ...update(current, superseded), dataRevision: (current.dataRevision ?? 0) + 1, updatedAt: nowIso(), updatedBy: actor };
      nextFile.chapters[index] = updated;
      await this.recordMutation(nextFile, actor, action, `Recorded ${action.replaceAll('-', ' ')} for ${chapterId}`, { chapterId, changedFields: ['proofCycles'] });
      return {kind: 'ok', new: updated};
    });
  }

  async saveEmailDraft(chapterId: string, draft: EmailDraftInput | null, expectedRevision: number, actor: string): Promise<void> {
    return this.withMutation(async nextFile => {
      if (nextFile.projectRevision !== expectedRevision) throw Error('The project changed. Reopen Correspondence before saving.');
      nextFile.project = updateEmailDraft(nextFile.project, chapterId, draft, actor, nowIso(), nextId('draft'));
      await this.recordMutation(nextFile, actor, draft ? 'email-draft-saved' : 'email-draft-deleted',
        (draft ? 'Saved' : 'Deleted') + ' email draft for ' + chapterId + ' · Not sent', { chapterId });
    });
  }

  async saveProjectRecordLinks(links: readonly ProjectRecordLink[], expectedRevision: number, actor: string): Promise<void> {
    return this.withMutation(async nextFile => {
      if (nextFile.projectRevision !== expectedRevision) throw new Error('The project changed while you were editing. Cancel and review the current records.');
      nextFile.project = validateProjectState({ ...nextFile.project, recordLinks: links });
      await this.recordMutation(nextFile, actor, 'project-record-links-updated', 'Updated project record links');
    });
  }

  async createInitialProject(name: string, actor: string): Promise<ProjectState> {
    const timestamp = nowIso();
    const project = validateProjectState(normalizeProjectState(name, nextId('generation'), actor, timestamp));
    return this.withMutation(async nextFile => {
      if (nextFile.projectRevision > 0) throw new Error('A project is already named.');
      nextFile.project = project;
      await this.recordMutation(nextFile, actor, 'project-started', `Project started: ${project.name}`);
      return project;
    });
  }

  async createChaptersFromInventory(chapters: Chapter[], actor: string): Promise<{ created: string[]; skipped: string[] }> {
    return this.withMutation(async nextFile => {
      const validationError = validateInventoryChaptersForCreation(chapters, nextFile.chapters);
      if (validationError) throw new Error(validationError);
      const created: string[] = [];
      const timestamp = nowIso();
      for (const chapter of chapters) {
        const nextChapter = { ...chapterForImport(chapter), submissions: [], dataRevision: 1, updatedAt: timestamp, updatedBy: actor };
        nextFile.chapters.push(nextChapter);
        created.push(chapter.id);
      }
      await this.recordMutation(nextFile, actor, 'chapter-imported', `Created ${created.length} chapter${created.length === 1 ? '' : 's'} from scan inventory`, { chapterIds: created, counts: { created: created.length, skipped: 0 } });
      return { created, skipped: [] };
    });
  }

  async appendStageRecord(chapterId: string, record: ChapterStageRecord, expectedRevision: number, actor: string): Promise<WriteResult> {
    return this.withMutation(async nextFile => {
      if (!isSafeStageRecord(record)) throw new Error('Stage record metadata is invalid.');
      const index = nextFile.chapters.findIndex(chapter => chapter.id === chapterId);
      const current = index >= 0 ? nextFile.chapters[index] : undefined;
      if (!current || (current.dataRevision ?? 0) !== expectedRevision) return { kind: 'conflict', current: current ?? {} as Chapter };
      const records = current.submissions ?? [];
      if (record.sourceSha256 && records.some(existing => existing.state === 'active' && existing.sourceSha256 === record.sourceSha256)) return { kind: 'duplicate', current };
      const conflictingRecords = records.filter(existing => existing.state === 'active' && chapterStageRank(existing) === chapterStageRank(record));
      const feedbackOnly = record.stage === 'feedback-sent' && record.state === 'active'
        && !record.sourceFileName && !record.sourceRelativePath && !record.sourceSha256;
      const updatingFeedback = feedbackOnly && conflictingRecords.length === 1
        && conflictingRecords[0].stage === 'feedback-sent' && conflictingRecords[0].roundNumber === record.roundNumber;
      if (conflictingRecords.length && !updatingFeedback) return { kind: 'stage-conflict', current, conflictingRecords };
      const nextRecords = feedbackOnly ? mergeFeedbackHistoryRecord(records, record) : [...records, record];
      const projection = applyStageHistoryProjections(current, nextRecords);
      const latest = feedbackOnly ? currentFeedbackRecord(nextRecords) : undefined;
      if (latest?.roundNumber === record.roundNumber && latest) {
        projection.feedbackSent = 'Yes';
        projection.dateFeedbackSent = latest.effectiveOn;
        const legacyReference = isSafeFeedbackEmailLink(current.feedbackLink) ? '' : current.feedbackLink;
        projection.feedbackLink = latest.feedbackEmailLink ?? legacyReference ?? '';
      }
      if (nextRecords === records && projection.feedbackSent === current.feedbackSent
        && projection.dateFeedbackSent === current.dateFeedbackSent && projection.feedbackLink === current.feedbackLink) return { kind: 'unchanged', current };
      const timestamp = nowIso();
      const updated = { ...projection, dataRevision: (current.dataRevision ?? 0) + 1, updatedAt: timestamp, updatedBy: actor };
      nextFile.chapters[index] = updated;
      await this.recordMutation(nextFile, actor, conflictingRecords.length ? 'chapter-updated' : 'stage-record-added',
        conflictingRecords.length ? `Updated feedback for ${chapterId}` : `Added ${record.stage} to ${chapterId}`,
        { chapterId, changedFields: ['submissions'], revisionBefore: current.dataRevision ?? 0, revisionAfter: updated.dataRevision });
      return { kind: 'ok', new: updated };
    });
  }

  async voidStageRecord(chapterId: string, recordId: string, reason: string, expectedRevision: number, actor: string): Promise<WriteResult> {
    return this.withMutation(async nextFile => {
      const trimmedReason = reason.trim();
      if (!trimmedReason) throw new Error('A reason is required.');
      const index = nextFile.chapters.findIndex(chapter => chapter.id === chapterId);
      const current = index >= 0 ? nextFile.chapters[index] : undefined;
      if (!current || (current.dataRevision ?? 0) !== expectedRevision) return { kind: 'conflict', current: current ?? {} as Chapter };
      const records = current.submissions ?? [];
      const target = records.find(record => record.id === recordId && record.state === 'active');
      if (!target) return { kind: 'conflict', current };
      const timestamp = nowIso();
      const updatedRecords = records.map(record => record.id === recordId ? { ...record, state: 'voided' as const, voidedAt: timestamp, voidedBy: actor, voidReason: trimmedReason } : record);
      const replacement = [...updatedRecords].filter(record => record.state === 'active' && record.stage === target.stage).sort((left, right) => right.effectiveOn.localeCompare(left.effectiveOn))[0];
      let rebuilt = clearLegacyStageProjection(current, target.stage);
      if (replacement) {
        rebuilt = { ...rebuilt, ...projectLegacyStageFields(replacement) };
      }
      const newCurrentStage = deriveCurrentStage(updatedRecords);
      if (newCurrentStage) rebuilt = { ...rebuilt, ...projectLegacyStageFields(newCurrentStage) };
      if (target.stage === 'feedback-sent') rebuilt = projectFeedbackAfterVoid(rebuilt, updatedRecords);
      const updated = {
        ...rebuilt,
        submissions: updatedRecords,
        dataRevision: (current.dataRevision ?? 0) + 1,
        updatedAt: timestamp,
        updatedBy: actor,
      };
      nextFile.chapters[index] = updated;
      await this.recordMutation(nextFile, actor, 'stage-record-voided', `Marked a ${target.stage} record as entered by mistake for ${chapterId}`, { chapterId, changedFields: ['submissions'], revisionBefore: current.dataRevision ?? 0, revisionAfter: updated.dataRevision });
      return { kind: 'ok', new: updated };
    });
  }

  async createChapters(chapters: Chapter[], actor: string, source: string): Promise<{ created: string[]; skipped: string[] }> {
    return this.withMutation(async nextFile => {
      const created: string[] = [];
      const skipped: string[] = [];
      const existing = new Set(nextFile.chapters.map(chapter => chapter.id));
      const timestamp = nowIso();
      for (const chapter of chapters) {
        if (!isSafeChapterMetadata(chapter) || (chapter.submissions ?? []).some(record => !isSafeStageRecord(record))) throw new Error('Chapter metadata or stage history is invalid.');
        if (existing.has(chapter.id)) {
          skipped.push(chapter.id);
        } else {
          const imported = chapterForImport(chapter);
          nextFile.chapters.push({ ...imported, submissions: imported.submissions ?? [], dataRevision: 1, updatedAt: timestamp, updatedBy: actor });
          existing.add(chapter.id);
          created.push(chapter.id);
        }
      }
      if (created.length) await this.recordMutation(nextFile, actor, 'chapter-imported', `Imported ${created.length} chapter${created.length === 1 ? '' : 's'} from ${source}`, { chapterIds: created, counts: { created: created.length, skipped: skipped.length } });
      return { created, skipped };
    });
  }

  async restoreDeletedChapters(entries: { chapter: Chapter; index: number }[], generationId: string, actor: string): Promise<void> {
    await this.withMutation(async nextFile => {
      if (nextFile.project.generationId !== generationId) throw new Error('This deletion belongs to another project.');
      const ids = new Set(nextFile.chapters.map(chapter => chapter.id.toLowerCase()));
      for (const { chapter } of entries) {
        if (ids.has(chapter.id.toLowerCase())) throw new Error(`A chapter already uses ${chapter.id}. Review that record in Chapters before restoring this group. All current records have been kept.`);
        ids.add(chapter.id.toLowerCase());
      }
      for (const { chapter, index } of entries) nextFile.chapters.splice(index, 0, { ...chapter, dataRevision: (chapter.dataRevision ?? 0) + 1 });
      await this.recordMutation(nextFile, actor, 'chapter-restored', `Restored ${entries.length} deleted chapter(s)`, { chapterIds: entries.map(entry => entry.chapter.id) });
    });
  }

  async deleteChapters(chapters: Chapter[], actor: string): Promise<WriteResult> {
    return this.withMutation(async nextFile => {
      if (!chapters.length) throw new Error('Select at least one chapter to delete.');
      for (const reviewed of chapters) {
        const current = nextFile.chapters.find(chapter => chapter.id === reviewed.id);
        if (!current || (current.dataRevision ?? 0) !== (reviewed.dataRevision ?? 0)) return { kind: 'conflict', current: current ?? {} as Chapter };
      }
      nextFile.chapters = nextFile.chapters.filter(chapter => !chapters.some(reviewed => reviewed.id === chapter.id));
      const chapterIds = chapters.map(chapter => chapter.id);
      nextFile.project = archiveDispatches(nextFile.project, chapterIds);
      await this.recordMutation(nextFile, actor, 'chapter-deleted', `Deleted ${chapters.length} chapter${chapters.length === 1 ? '' : 's'}`, { chapterIds, counts: { chapters: chapters.length } });
      return { kind: 'ok', new: chapters[0] };
    });
  }

  async startNewProject(input: ReviewedResetInput, actor: string): Promise<ProjectState> {
    return this.withMutation(async nextFile => {
      if (nextFile.projectRevision !== input.expectedRevision) throw new Error(RESTART_CONFLICT_MESSAGE);
      const timestamp = nowIso();
      const project = validateProjectState(normalizeProjectState(input.name, nextId('generation'), actor, timestamp));
      nextFile.chapters = [];
      nextFile.project = project;
      await this.recordMutation(nextFile, actor, 'project-started', `Started project: ${project.name}`);
      return project;
    });
  }

  recoveryContents(): string {
    return this.pendingRecoveryContents ?? serializePortableProjectFile(this.file);
  }

  hasPendingRecovery(): boolean { return this.pendingRecoveryContents !== undefined; }

  async close(recoverySaved = false): Promise<void> {
    await this.mutationQueue;
    if (recoverySaved) this.pendingRecoveryContents = undefined;
    if (this.hasPendingRecovery()) throw new Error('Save a conflict copy before closing this project.');
    this.listeners.clear();
  }

  private assertWritable() {
    if (!this.canEdit) throw new Error(this.readOnlyMessage);
  }

  private withMutation<T>(mutate: (nextFile: PortableProjectFile) => Promise<T> | T, chapterDraft = false): Promise<T> {
    const operation = this.mutationQueue.then(() => this.performMutation(mutate, chapterDraft));
    this.mutationQueue = operation.catch(() => undefined);
    return operation;
  }

  private async performMutation<T>(mutate: (nextFile: PortableProjectFile) => Promise<T> | T, chapterDraft: boolean): Promise<T> {
    this.assertWritable();
    if (this.hasPendingRecovery()) throw new Error('Save a conflict copy before making further changes.');
    if (!chapterDraft) await this.verifyOwnershipBeforeMutation();
    if (this.file.projectRevision !== this.expectedRevision) {
      throw new Error(STALE_SAVE_MESSAGE);
    }
    const priorFile = this.file;
    const priorHash = this.currentHash;
    const nextFile = structuredClone(this.file);
    try {
      const result = await mutate(nextFile);
      if (this.isNoopResult(result)) {
        return result;
      }
      if (nextFile.projectRevision === priorFile.projectRevision) return result;
      const contents = serializePortableProjectFile(nextFile);
      // A chapter edit is prepared only on the detached clone. Retain that
      // validated draft even if ownership disappeared before the first write.
      if (chapterDraft) {
        try {
          await this.verifyOwnershipBeforeMutation();
          this.assertWritable();
        } catch (error) {
          this.pendingRecoveryContents = contents;
          throw error;
        }
      }
      const expectedHash = priorHash ?? await hashPortableProjectContents(await this.currentContents());
      if (requiresNewerReader(nextFile) && !requiresNewerReader(priorFile)
          && !await this.fileApi.preservePriorProject?.(this.fileToken, expectedHash)) {
        throw new Error('Save cancelled. A separate v0.6.2 recovery copy is required before this change.');
      }
      this.pendingRecoveryContents = contents;
      this.assertWritable();
      const saveResult = await saveCandidate(this.fileApi, this.fileToken, contents,
        () => {
          this.assertWritable();
          return this.fileApi.saveSharedProjectFile(this.fileToken, this.instanceId, expectedHash,
            priorFile.projectRevision, contents);
        }, this.instanceId);
      if (!saveResult.ok || !saveResult.hash) {
        if (saveResult.code === 'editorial-policy' || saveResult.code === 'invalid') this.pendingRecoveryContents = undefined;
        if (saveResult.code === 'lock-lost' || saveResult.code === 'lock-corrupt') this.markOwnershipLost(saveResult.message);
        throw new Error(saveResult.message || 'The project file could not be saved.');
      }
      this.file = structuredClone(nextFile);
      this.pendingRecoveryContents = undefined;
      this.currentHash = saveResult.hash;
      this.fileBytes = new TextEncoder().encode(contents).byteLength;
      this.expectedRevision = this.file.projectRevision;
      this.emit();
      return result;
    } catch (error) {
      this.file = priorFile;
      this.currentHash = priorHash;
      this.expectedRevision = priorFile.projectRevision;
      throw error;
    }
  }

  private isNoopResult(value: unknown): value is { kind: Exclude<WriteResult['kind'], 'ok'>; current?: Chapter } {
    return Boolean(
      value
      && typeof value === 'object'
      && 'kind' in value
      && typeof (value as { kind: string }).kind === 'string'
      && (value as { kind: string }).kind !== 'ok',
    );
  }

  private async verifyOwnershipBeforeMutation(): Promise<void> {
    let result;
    try {
      result = await this.fileApi.verifySharedOwnership(this.fileToken, this.instanceId);
    } catch (error) {
      this.markOwnershipLost(OWNERSHIP_LOST_MESSAGE);
      throw error;
    }
    if (!result.ok) {
      const message = result.message || OWNERSHIP_LOST_MESSAGE;
      this.markOwnershipLost(message);
      throw new Error(message);
    }
  }

  private markOwnershipLost(message: string | undefined): void {
    const safeMessage = message || OWNERSHIP_LOST_MESSAGE;
    this.setCanEdit(false, safeMessage);
    this.onOwnershipLost?.(safeMessage);
  }

  private snapshot(): TrackerSnapshot {
    const { project, chapters, activity } = structuredClone(this.file);
    return {
      project, chapters, activity,
      revision: this.file.projectRevision,
      fileHash: this.currentHash,
      fileBytes: this.fileBytes,
    };
  }

  private async recordMutation(nextFile: PortableProjectFile, actor: string, action: string, summary: string, details: Partial<ActivityViewEvent> & { changedFields?: string[]; counts?: Record<string, number>; revisionBefore?: number; revisionAfter?: number } = {}): Promise<void> {
    const timestamp = nowIso();
    if (nextFile.project.publisherEvents?.length && action !== 'publisher-sign-off') {
      const review = publisherReviewState(nextFile.project.publisherEvents);
      for (const id of review.reopened) {
        const chapter = nextFile.chapters.find(c => c.id === id);
        if (chapter?.publisherManuscriptAcceptance === 'accepted' && (!review.signed.includes(id)
          || this.file.chapters.find(c => c.id === id)?.publisherManuscriptAcceptance !== 'accepted')) {
          throw new Error('Use fresh sign-off in Publisher review for this reopened chapter.');
        }
      }
    }
    nextFile.projectRevision += 1;
    nextFile.savedAt = timestamp;
    nextFile.savedBy = this.editorLabel;
    const previousChapters = action === 'production-clear' || action === 'production-reconcile' ? undefined : this.file.chapters;
    const production = preserveProductionConflict(nextFile.project, nextFile.chapters, previousChapters);
    nextFile.project = { ...nextFile.project, updatedAt: timestamp, ...(production ? {production} : {}) };
    nextFile.activity.unshift({
      id: nextId('shared-activity'),
      actorEmail: actor || this.editorLabel,
      action,
      summary,
      clientAt: timestamp,
      chapterId: details.chapterId,
      chapterIds: details.chapterIds,
    });
    validatePortableProjectFile(nextFile);
  }

  private emit(): void {
    const snapshot = this.snapshot();
    this.listeners.forEach(listener => listener(snapshot));
  }

  private async currentContents(): Promise<string> {
    return serializePortableProjectFile(this.file);
  }
}

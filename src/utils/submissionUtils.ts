/**
 * Utility functions for handling submission records.
 * These helpers are used by the manual submission intake UI to construct a
 * {@link ChapterStageRecord} that conforms to the data contract defined in
 * `src/types.ts`.
 */

import { Chapter, ChapterStage, ChapterStageRecord, WordCountSource } from '../types';
import { isCalendarDate, isSafeFeedbackEmailLink, isSafeStageRecord } from '../domain/chapterValidation';

export function feedbackDateForHistory(value: string | undefined): string {
  if (typeof value !== 'string') return '';
  const date = value.trim();
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
  const iso = parts ? `${parts[3]}-${parts[2].padStart(2, '0')}-${parts[1].padStart(2, '0')}` : date;
  return isCalendarDate(iso) ? iso : '';
}

export function currentFeedbackRecord(records: ChapterStageRecord[] = []): ChapterStageRecord | undefined {
  return records.filter(record => record.stage === 'feedback-sent' && record.state === 'active')
    .sort((a, b) => (b.roundNumber ?? 0) - (a.roundNumber ?? 0) || b.effectiveOn.localeCompare(a.effectiveOn))[0];
}

export function mergeFeedbackHistoryRecord(records: ChapterStageRecord[], incoming: ChapterStageRecord): ChapterStageRecord[] {
  const matches = records.filter(record => record.stage === 'feedback-sent' && record.state === 'active' && record.roundNumber === incoming.roundNumber);
  if (matches.length > 1) throw new Error('More than one record exists for this feedback round. Review Stage history first.');
  const existing = matches[0];
  if (!existing) return [...records, incoming];
  if (existing.effectiveOn === incoming.effectiveOn && existing.feedbackEmailLink === incoming.feedbackEmailLink) return records;
  const updated = { ...existing, effectiveOn: incoming.effectiveOn };
  if (incoming.feedbackEmailLink) updated.feedbackEmailLink = incoming.feedbackEmailLink;
  else delete updated.feedbackEmailLink;
  return records.map(record => record === existing ? updated : record);
}

export function syncFeedbackFromForm(chapter: Chapter, current: Chapter | undefined, actor: string): ChapterStageRecord[] {
  const records = current?.submissions ?? chapter.submissions ?? [];
  const fields = ['feedbackSent', 'dateFeedbackSent', 'feedbackLink'] as const;
  if (!fields.some(field => (chapter[field] ?? '') !== (current?.[field] ?? ''))) return records;
  const latest = currentFeedbackRecord(records);
  const date = feedbackDateForHistory(chapter.dateFeedbackSent ?? '');
  if (chapter.feedbackSent?.trim().toLowerCase() !== 'yes' || !date) {
    if (latest) throw new Error('Use Stage history to void a feedback record, or enter its valid sent date.');
    return records;
  }
  const link = chapter.feedbackLink?.trim() ?? '';
  return mergeFeedbackHistoryRecord(records, createFeedbackRecord(date, latest?.roundNumber ?? 0, actor,
    isSafeFeedbackEmailLink(link) ? link : ''));
}

export function createFeedbackRecord(effectiveOn: string, roundNumber: number, recordedBy: string, emailLink = ''): ChapterStageRecord {
  const link = emailLink.trim();
  const record: ChapterStageRecord = {
    id: `feedback-sent:${roundNumber}:${globalThis.crypto.randomUUID()}`,
    stage: 'feedback-sent',
    roundNumber,
    effectiveOn,
    recordedBy,
    recordedAt: new Date().toISOString(),
    state: 'active',
    ...(link ? { feedbackEmailLink: link } : {}),
  };
  if (!isSafeStageRecord(record)) throw new Error('Enter a valid date, feedback round and optional HTTPS email link.');
  return record;
}

/**
 * Parameters required to create a {@link ChapterStageRecord}. All fields are
 * explicitly listed to avoid accidental omission of required metadata.
 */
export interface CreateSubmissionParams {
  /** Stage of the submission (e.g., 'initial', 'revision', etc.). */
  stage: ChapterStage;
  /** Optional revision number for revision‑stage submissions. */
  revisionNumber?: number;
  /** Original file name of the submitted document. */
  sourceFileName: string;
  /** Relative path to the source file within the project (optional). */
  sourceRelativePath?: string;
  /** Size of the source file in bytes. */
  sourceSizeBytes: number;
  /** SHA‑256 hash of the source file (opaque identifier). */
  sourceSha256: string;
  /** Filesystem creation timestamp (ISO string, optional). */
  filesystemCreatedAt?: string;
  /** Filesystem modification timestamp (ISO string). */
  filesystemModifiedAt: string;
  /** Document creation timestamp from DOCX metadata (optional). */
  documentCreatedAt?: string;
  /** Document modification timestamp from DOCX metadata (optional). */
  documentModifiedAt?: string;
  /** Document title from DOCX metadata (optional). */
  documentTitle?: string;
  /** Document creator from DOCX metadata (optional). */
  documentCreator?: string;
  /** Word count calculated from the document content. */
  calculatedWordCount: number;
  /** Final word count value (may be manually corrected). */
  wordCount: number;
  /** Source of the word count value. */
  wordCountSource: WordCountSource;
  /** Editorial submission date confirmed by the user (YYYY‑MM‑DD). */
  submittedOn: string;
  /** Email of the user who recorded the submission. */
  recordedBy: string;
}

/**
 * Create a {@link ChapterStageRecord} from the supplied parameters.
 * The `id` field follows the convention `${stage}:${revisionNumber ?? 0}:${sourceSha256}`.
 */
export function createSubmissionRecord(params: CreateSubmissionParams): ChapterStageRecord {
  const {
    stage,
    revisionNumber,
    sourceFileName,
    sourceRelativePath,
    sourceSizeBytes,
    sourceSha256,
    filesystemCreatedAt,
    filesystemModifiedAt,
    documentCreatedAt,
    documentModifiedAt,
    documentTitle,
    documentCreator,
    calculatedWordCount,
    wordCount,
    wordCountSource,
    submittedOn,
    recordedBy,
  } = params;

  const id = `${stage}:${revisionNumber ?? 0}:${sourceSha256}`;

  const record: ChapterStageRecord = {
    id,
    stage,
    ...(revisionNumber === undefined ? {} : { roundNumber: revisionNumber }),
    sourceFileName,
    ...(sourceRelativePath === undefined ? {} : { sourceRelativePath }),
    sourceSizeBytes,
    sourceSha256,
    ...(filesystemCreatedAt === undefined ? {} : { filesystemCreatedAt }),
    filesystemModifiedAt,
    ...(documentCreatedAt === undefined ? {} : { documentCreatedAt }),
    ...(documentModifiedAt === undefined ? {} : { documentModifiedAt }),
    calculatedWordCount,
    wordCount,
    wordCountSource,
    effectiveOn: submittedOn,
    recordedAt: new Date().toISOString(),
    recordedBy,
    state: 'active',
  };
  return record;
}

import { Chapter, ChapterStageRecord } from '../types';
import { isSafeProjectReference } from './projectReference';

import { chapterMaterialsError } from './chapterMaterials';
import { validateProofCycles } from './proofProduction';

const stages = new Set(['abstract', 'initial-manuscript', 'feedback-sent', 'revision', 'final-manuscript', 'publisher-submission', 'typeset-submission']);

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function isSafeChapterId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length < 100 && !/[\\/]/.test(value);
}

export function isSafeChapterMetadata(chapter: Pick<Chapter, 'id' | 'title' | 'folderUrl' | 'feedbackLink' | 'materials' | 'contributorDeclarations' | 'historyResolutions' | 'editorialActionNote' | 'editorialNextAction' | 'imageListRequirement' | 'indexingTermsRequirement' | 'editorialWorkStatus' | 'editorialWorkScope' | 'manuscriptReadiness' | 'publisherManuscriptAcceptance' | 'manuscriptReadyFile' | 'manuscriptReadyFileSha256'>): boolean {
  return isSafeChapterId(chapter.id) && typeof chapter.title === 'string' && chapter.title.trim().length > 0 && chapter.title.length < 500
    && isSafeProjectReference(chapter.folderUrl ?? '') && isSafeProjectReference(chapter.feedbackLink ?? '')
    && !chapterMaterialsError(chapter) && isSafeHistoryResolutions(chapter.historyResolutions)
    && (chapter.editorialWorkStatus === undefined || ['settled', 'open', 'not-started'].includes(chapter.editorialWorkStatus))
    && (chapter.editorialWorkScope === undefined || ['contributor', 'introduction'].includes(chapter.editorialWorkScope))
    && (chapter.editorialNextAction === undefined || ['abstract', 'initial-manuscript', 'send-feedback', 'revision', 'editor-update', 'content-review'].includes(chapter.editorialNextAction))
    && (chapter.editorialActionNote === undefined || (typeof chapter.editorialActionNote === 'string'
      && chapter.editorialActionNote.length <= 2000 && !!chapter.editorialActionNote.trim()
      && ((chapter.editorialWorkScope === 'introduction' && chapter.editorialWorkStatus !== 'settled')
        || (!!chapter.editorialNextAction && (chapter.editorialWorkStatus === 'open' || chapter.editorialWorkStatus === 'not-started')))))
    && [chapter.imageListRequirement, chapter.indexingTermsRequirement].every(value => value === undefined || value === 'required' || value === 'not-applicable')
    && (chapter.manuscriptReadiness === undefined || ['ready', 'not-ready'].includes(chapter.manuscriptReadiness))
    && (chapter.publisherManuscriptAcceptance === undefined || chapter.publisherManuscriptAcceptance === 'accepted')
    && isSafePublisherFile(chapter);
}

export function isSafeProofProduction(chapter: Pick<Chapter, 'proofCycles'>): boolean { return validateProofCycles(chapter.proofCycles); }

export function isSafePublisherFile(chapter: Pick<Chapter, 'manuscriptReadyFile' | 'manuscriptReadyFileSha256'>): boolean {
  const file = chapter.manuscriptReadyFile;
  const hash = chapter.manuscriptReadyFileSha256;
  return file !== undefined && file !== ''
    ? isSafeHistorySource(file) && /\.docx$/i.test(file.trim()) && typeof hash === 'string' && /^[a-f0-9]{64}$/i.test(hash.trim())
    : hash === undefined || hash === '';
}

export function isSafeStageRecord(record: ChapterStageRecord): boolean {
  const fileName = record.sourceFileName;
  const validFilename = fileName === undefined || (fileName.length > 0 && fileName.length <= 255 && !/[\\/:]/.test(fileName));
  const validRound = record.stage === 'revision'
    ? Number.isInteger(record.roundNumber) && (record.roundNumber ?? 0) >= 1
    : record.stage === 'feedback-sent'
      ? Number.isInteger(record.roundNumber) && (record.roundNumber ?? -1) >= 0
      : record.roundNumber === undefined;
  return typeof record.id === 'string' && record.id.length > 0 && record.id.length <= 300
    && stages.has(record.stage) && validRound && validFilename
    && (record.feedbackEmailLink === undefined || (record.stage === 'feedback-sent' && isSafeFeedbackEmailLink(record.feedbackEmailLink)))
    && isSafeProjectReference(record.sourceRelativePath ?? '')
    && isCalendarDate(record.effectiveOn)
    && typeof record.recordedBy === 'string' && record.recordedBy.trim().length > 0
    && (record.state === 'active' || record.state === 'voided');
}

export function isSafeFeedbackEmailLink(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/[^\s]+$/i.test(value) && isSafeHistorySource(value);
}

export function isSafeHistorySource(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048 || /[\u0000-\u001f\u007f]/.test(value) || !isSafeProjectReference(value)) return false;
  if (/^https:/i.test(value.trim())) { try { const url = new URL(value.trim()); return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password; } catch { return false; } }
  return true;
}

export function isSafeHistoryResolutions(value: unknown): boolean {
  if (value === undefined) return true;
  const fields = new Set(['initialChapterSubmission','feedbackSent','revision01Submitted','manuscriptSubmission','publisherSubmission','typesetSubmission']);
  return Array.isArray(value) && value.length <= 100 && value.every(item => item && typeof item === 'object' && !Array.isArray(item)
    && Object.keys(item).every(key => ['field','previous','value','source','confirmedBy','confirmedAt'].includes(key))
    && fields.has(item.field) && item.previous === 'No' && item.value === 'Yes'
    && isSafeHistorySource(item.source)
    && typeof item.confirmedBy === 'string' && item.confirmedBy.trim().length > 0 && item.confirmedBy.length <= 120
    && typeof item.confirmedAt === 'string' && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(item.confirmedAt) && !Number.isNaN(Date.parse(item.confirmedAt)));
}

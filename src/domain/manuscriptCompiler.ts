import type { Chapter, ChapterStage, ChapterStageRecord } from '../types';
import { chapterStageRank } from './chapterStageHistory';
import { canAcceptPublisherManuscript, isPublisherEligible } from './publisherAcceptance';

export { isPublisherEligible } from './publisherAcceptance';

export const compilerStageOptions: Array<{ value: ChapterStage; label: string }> = [
  { value: 'abstract', label: 'Abstract' },
  { value: 'initial-manuscript', label: 'Initial manuscript' },
  { value: 'feedback-sent', label: 'Feedback sent' },
  { value: 'revision', label: 'Revision' },
  { value: 'final-manuscript', label: 'Final manuscript' },
  { value: 'publisher-submission', label: 'Publisher submission' },
  { value: 'typeset-submission', label: 'Typeset submission' },
];

export const defaultCompilerStages: ChapterStage[] = [
  'initial-manuscript',
  'revision',
  'final-manuscript',
  'publisher-submission',
  'typeset-submission',
];

const chapterCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function compareChaptersBySequence(left: Chapter, right: Chapter): number {
  return chapterCollator.compare(left.id, right.id)
    || chapterCollator.compare(left.title, right.title);
}

function compareStageRecords(left: ChapterStageRecord, right: ChapterStageRecord): number {
  return chapterStageRank(right) - chapterStageRank(left)
    || right.effectiveOn.localeCompare(left.effectiveOn)
    || right.recordedAt.localeCompare(left.recordedAt)
    || right.id.localeCompare(left.id);
}

export function latestCompilerSource(
  chapter: Chapter,
  selectedStages: ReadonlySet<ChapterStage>,
): ChapterStageRecord | undefined {
  return compilerSources(chapter).find(record => selectedStages.has(record.stage));
}

export function compilerSources(chapter: Chapter): ChapterStageRecord[] {
  return (chapter.submissions ?? [])
    .filter(record => record.state === 'active'
      && Boolean(record.sourceRelativePath || record.sourceSha256))
    .sort(compareStageRecords);
}

export type CompilerMode = 'stages' | 'publisher';

export type WorkingDraftChoice = string | null | { kind: 'approved' } | { kind: 'file'; fileName: string; sha256: string };
export type WorkingDraftChoices = ReadonlyMap<string, WorkingDraftChoice>;
type WorkingDraftSource = CompileManuscriptSource & { stage: ChapterStage | 'working-draft-file' };

export function workingDraftSource(chapter: Chapter, choice?: WorkingDraftChoice): WorkingDraftSource | undefined {
  if (choice === null) return;
  if (typeof choice === 'object' && choice.kind === 'file') {
    return { stage: 'working-draft-file', sourceFileName: choice.fileName, sourceSha256: choice.sha256 };
  }
  const approved = publisherDocument(chapter);
  const linkedSource = approved && { ...approved, stage: 'working-draft-file' as const };
  if (typeof choice === 'object') return linkedSource;
  const sources = compilerSources(chapter);
  if (choice !== undefined) return sources.find(record => record.id === choice);
  return sources.find(record => defaultCompilerStages.includes(record.stage)) ?? sources[0] ?? linkedSource;
}

export function publisherRoster(chapters: Chapter[]): Chapter[] {
  return chapters.filter(isPublisherEligible).sort(compareChaptersBySequence);
}

export function publisherEligibilityConflicts(chapters: Chapter[]): Chapter[] {
  return chapters
    .filter(chapter =>
      (chapter.manuscriptReadiness === 'ready' && !canAcceptPublisherManuscript(chapter))
      || (chapter.manuscriptReadiness === 'not-ready' && chapter.editorialWorkStatus === 'settled'))
    .sort(compareChaptersBySequence);
}

export function publisherDocument(chapter: Chapter): CompileManuscriptSource | undefined {
  const file = chapter.manuscriptReadyFile?.trim();
  const sha256 = chapter.manuscriptReadyFileSha256?.trim();
  if (!file || !sha256 || !/^[a-f0-9]{64}$/i.test(sha256)) return;
  return {
    stage: 'publisher-ready-file',
    sourceFileName: file.split('/').pop(),
    sourceRelativePath: /^https:\/\//i.test(file) ? undefined : file,
    sourceSha256: sha256.toLowerCase(),
  };
}

export function buildPublisherSourceCheckRequest(
  chapters: Chapter[],
  projectName: string,
  projectContext?: CompileManuscriptProjectContext,
): CompileManuscriptRequest {
  const roster = publisherRoster(chapters);
  return {
    mode: 'publisher',
    format: 'docx',
    projectName,
    includeAbstracts: false,
    includeMetadata: false,
    ...(projectContext ? { projectContext } : {}),
    chapters: roster.flatMap(chapter => {
      const source = publisherDocument(chapter);
      if (!source) return [];
      return [{
        id: chapter.id,
        title: chapter.title,
        source,
      }];
    }),
  };
}

export function buildCompileManuscriptRequest(
  chapters: Chapter[],
  projectName: string,
  format: CompileManuscriptFormat,
  selectedStages: ReadonlySet<ChapterStage>,
  includeAbstracts: boolean,
  includeMetadata: boolean,
  mode: CompilerMode = 'stages',
  projectContext?: CompileManuscriptProjectContext,
  workingDraftChoices?: WorkingDraftChoices,
): CompileManuscriptRequest {
  const targetChapters = mode === 'publisher' ? publisherRoster(chapters) : chapters;
  const totalAbstractLength = targetChapters.reduce((acc, c) => acc + (c.abstractText?.length || 0), 0);
  if (targetChapters.length > 100) throw new Error('Maximum compiler limit is 100 chapters.');
  if (totalAbstractLength > 500000) throw new Error('Aggregate abstract length exceeds 500,000 characters limit.');

  const sorted = targetChapters.slice().sort(compareChaptersBySequence);
  if (mode === 'publisher') {
    if (sorted.length === 0) {
      throw new Error('Publisher compilation requires at least one chapter explicitly accepted for the publisher manuscript.');
    }
    const missingIds = sorted.filter(chapter => !publisherDocument(chapter)).map(chapter => chapter.id);
    if (missingIds.length > 0) {
      throw new Error(`Publisher compilation requires approved files for all accepted chapters. Missing files for ${missingIds.join(', ')}.`);
    }
  }

  return {
    mode,
    format,
    projectName,
    includeAbstracts,
    includeMetadata,
    ...(projectContext ? { projectContext } : {}),
    chapters: sorted.flatMap(chapter => {
      const choice = workingDraftChoices?.get(chapter.id);
      const source = mode === 'publisher' ? publisherDocument(chapter)
        : workingDraftChoices ? workingDraftSource(chapter, choice) : latestCompilerSource(chapter, selectedStages);
      if (!source && mode === 'stages' && choice !== null && choice !== undefined) {
        throw new Error(`The selected working draft source for ${chapter.id} is no longer recorded. Choose another source or exclude the chapter.`);
      }
      if (!source) return [];
      return [{
        id: chapter.id,
        title: chapter.title,
        contributorName: includeMetadata ? chapter.contributorName : undefined,
        contributorEmail: includeMetadata ? chapter.contributorEmail : undefined,
        institutionalAffiliation: includeMetadata ? chapter.institutionalAffiliation : undefined,
        abstractText: includeAbstracts ? chapter.abstractText : undefined,
        source: {
          stage: source.stage,
          roundNumber: source.roundNumber,
          effectiveOn: source.effectiveOn,
          sourceFileName: source.sourceFileName,
          sourceRelativePath: source.sourceRelativePath,
          sourceSha256: source.sourceSha256,
        },
      }];
    }),
  };
}

// Sanitize filenames to prevent issues on Windows filesystems
export function sanitizeFilename(name: string): string {
  if (!name) return 'unnamed';
  // Remove invalid Windows characters: < > : " | ? * \
  return name.replace(/[<>:"|?*\\/]/g, '').trim() || 'unnamed';
}

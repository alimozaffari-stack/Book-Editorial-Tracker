import { Chapter, ChapterDiscrepancy, ChapterStageRecord } from '../types';
import { activeStageConflicts, chapterStageRank, formatStageEffectiveDate, stageLabel } from './chapterStageHistory';

export function hasBioOnRecord(chapter: Chapter): boolean {
  return Boolean(chapter.bioText?.trim()) || chapter.biographicalStatement?.trim().toLowerCase() === 'yes';
}

export interface DerivedCurrentStage { key: string; label: string; record?: ChapterStageRecord; }
export interface ChapterProgress { currentStage: DerivedCurrentStage; currentWordCount?: number; discrepancies: ChapterDiscrepancy[]; }
export interface AbstractPresence {
  present: boolean;
  evidence: Array<'active-abstract-stage' | 'abstract-text' | 'legacy-yes'>;
  legacyStatus: string;
}

const manuscriptStages = new Set(['initial-manuscript', 'revision', 'final-manuscript', 'publisher-submission', 'typeset-submission']);
const wordCountStages = new Set([...manuscriptStages, 'feedback-sent']);
const yes = (value: string | undefined) => value?.trim().toLowerCase() === 'yes';

export function deriveAbstractPresence(chapter: Chapter): AbstractPresence {
  const evidence: AbstractPresence['evidence'] = [];
  const rawLegacyStatus = chapter.initialAbstractSubmitted?.trim() || 'Not recorded';
  if ((chapter.submissions ?? []).some(record => record.state === 'active' && record.stage === 'abstract')) evidence.push('active-abstract-stage');
  if (chapter.abstractText?.trim()) evidence.push('abstract-text');
  if (yes(chapter.initialAbstractSubmitted)) evidence.push('legacy-yes');
  return {
    present: evidence.length > 0,
    evidence,
    legacyStatus: yes(rawLegacyStatus) ? 'Yes' : rawLegacyStatus.toLowerCase() === 'no' ? 'No' : rawLegacyStatus,
  };
}

export function abstractStatusReconciliationIds(chapters: Chapter[]): string[] {
  return chapters
    .filter(chapter => {
      const presence = deriveAbstractPresence(chapter);
      return !yes(chapter.initialAbstractSubmitted)
        && (presence.evidence.includes('active-abstract-stage') || presence.evidence.includes('abstract-text'));
    })
    .map(chapter => chapter.id);
}

export function deriveCurrentStage(chapter: Chapter): DerivedCurrentStage {
  const active = (chapter.submissions ?? []).filter(record => record.state === 'active').sort((a, b) => chapterStageRank(b) - chapterStageRank(a) || b.effectiveOn.localeCompare(a.effectiveOn));
  const record = active[0];
  if (record) {
    return { key: record.stage, label: stageLabel(record), record };
  }
  if (yes(chapter.typesetSubmission)) return { key: 'typeset-submission', label: 'Typeset submission' };
  if (yes(chapter.publisherSubmission)) return { key: 'publisher-submission', label: 'Publisher submission' };
  if (yes(chapter.revision01Submitted)) return { key: 'revision', label: 'Revision 01' };
  if (yes(chapter.feedbackSent)) return { key: 'feedback-sent', label: 'Feedback sent' };
  if (yes(chapter.initialChapterSubmission)) return { key: 'initial-manuscript', label: 'Initial manuscript' };
  if (yes(chapter.initialAbstractSubmitted)) return { key: 'abstract', label: 'Abstract' };
  return { key: 'no-confirmed-history', label: 'No confirmed history' };
}

export function findChapterDiscrepancies(chapter: Chapter): ChapterDiscrepancy[] {
  const result: ChapterDiscrepancy[] = [];
  const abstractPresence = deriveAbstractPresence(chapter);
  if (abstractPresence.present && !yes(chapter.initialAbstractSubmitted)) {
    const source = abstractPresence.evidence.includes('abstract-text') ? 'Abstract text is present.' : 'An active abstract stage is present.';
    result.push({ code: 'legacy-abstract-status', severity: 'cleanup', field: 'initialAbstractSubmitted', message: `${source} The imported legacy status is ${abstractPresence.legacyStatus}.` });
  }
  if (yes(chapter.initialChapterSubmission) && !abstractPresence.present) result.push({ code: 'missing-abstract-evidence', severity: 'cleanup', field: 'initialAbstractSubmitted', message: 'Initial manuscript is marked complete, but no abstract evidence is recorded.' });
  const current = deriveCurrentStage(chapter);
  if (current.record) {
    const imported = [
      { value: chapter.typesetSubmission, stage: 'typeset-submission' as const, label: 'Typeset submission' },
      { value: chapter.publisherSubmission, stage: 'publisher-submission' as const, label: 'Publisher submission' },
      { value: chapter.revision01Submitted, stage: 'revision' as const, label: 'Revision 01' },
      { value: chapter.feedbackSent, stage: 'feedback-sent' as const, label: 'Feedback sent' },
      { value: chapter.initialChapterSubmission, stage: 'initial-manuscript' as const, label: 'Initial manuscript' },
    ].find(item => yes(item.value) && chapterStageRank({ stage: item.stage }) > chapterStageRank(current.record!));
    if (imported) result.push({ code: 'legacy-stage-ahead', severity: 'cleanup', field: 'submissions',
      message: `Imported milestone: ${imported.label}. Active stage history: ${current.label}. Review both records; the imported milestone may be later.` });
  }
  for (const conflict of activeStageConflicts(chapter.submissions)) {
    const details = conflict.records.map(record => {
      const wordCount = record.wordCount ?? record.calculatedWordCount;
      const words = wordCount === undefined ? 'word count unavailable' : `${wordCount.toLocaleString('en-AU')} words`;
      return `${formatStageEffectiveDate(record.effectiveOn)}, ${words}`;
    }).join('; ');
    const count = conflict.records.length === 2 ? 'Two' : String(conflict.records.length);
    result.push({
      code: 'duplicate-active-rank', severity: 'blocking', field: 'submissions',
      recordIds: conflict.records.map(record => record.id),
      message: `Duplicate active stage: ${conflict.stageLabel}. ${count} records are active (${details}). Choose the canonical record.`,
    });
  }
  return result;
}

export function derivedStageOrderRank(stage: DerivedCurrentStage): number {
  if (stage.record) return chapterStageRank(stage.record);
  switch (stage.key) {
    case 'no-confirmed-history': return 0;
    case 'abstract': return chapterStageRank({ stage: 'abstract' });
    case 'initial-manuscript': return chapterStageRank({ stage: 'initial-manuscript' });
    case 'feedback-sent': return chapterStageRank({ stage: 'feedback-sent', roundNumber: 0 });
    case 'revision': return chapterStageRank({ stage: 'revision', roundNumber: 1 });
    case 'final-manuscript': return chapterStageRank({ stage: 'final-manuscript' });
    case 'publisher-submission': return chapterStageRank({ stage: 'publisher-submission' });
    case 'typeset-submission': return chapterStageRank({ stage: 'typeset-submission' });
    default: return 999;
  }
}

export function orderedStageCounts(stages: DerivedCurrentStage[]): Map<string, number> {
  const tally = new Map<string, { count: number; rank: number }>();
  for (const stage of stages) {
    const rank = derivedStageOrderRank(stage);
    const existing = tally.get(stage.label);
    if (existing) {
      existing.count += 1;
      existing.rank = Math.min(existing.rank, rank);
    } else {
      tally.set(stage.label, { count: 1, rank });
    }
  }
  const sorted = [...tally.entries()].sort(
    ([leftLabel, left], [rightLabel, right]) =>
      left.rank - right.rank || leftLabel.localeCompare(rightLabel),
  );
  return new Map(sorted.map(([label, { count }]) => [label, count]));
}

export function deriveChapterProgress(chapter: Chapter): ChapterProgress {
  const currentStage = deriveCurrentStage(chapter);
  const records = (chapter.submissions ?? []).filter(record =>
    record.state === 'active'
    && wordCountStages.has(record.stage)
    && (record.wordCount ?? record.calculatedWordCount) !== undefined,
  ).sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
  const latest = records.at(-1);
  const recordedWordCount = String(chapter.submittedWordCount ?? '').trim();
  const legacyWordCount = recordedWordCount ? Number(recordedWordCount) : NaN;
  const currentWordCount = latest?.wordCount ?? latest?.calculatedWordCount ?? (Number.isFinite(legacyWordCount) ? legacyWordCount : undefined);
  return { currentStage, currentWordCount, discrepancies: findChapterDiscrepancies(chapter) };
}

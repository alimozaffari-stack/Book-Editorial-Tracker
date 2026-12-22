import { reportDocument } from './reportDocument';
import { publisherDocument, publisherEligibilityConflicts } from './manuscriptCompiler';
import type { Chapter, ChapterStage } from '../types';
import { deriveChapterProgress } from './chapterProgress';
import { publisherAcceptanceLabel, publisherAcceptanceLabels } from './publisherAcceptance';

export const taskCategories = ['Abstracts', 'Chapter Submissions', 'Feedback to Send', 'Revisions', 'Image Lists', 'Indexing Terms'] as const;
export const allTasks = 'Open actions and production requests';
export const defaultEditorialReason = 'Recorded as the current editorial action.';
export const additionalTaskCategories = ['Editor Updates', 'Chapter Content Review', 'Unclassified Editorial Actions', 'Introduction', 'Production Requirements to Check', 'Work Status to Check'] as const;
export const evidenceMetrics = [
  { label: 'Abstracts', recorded: 'Abstracts on record', missing: 'Abstracts without a record', field: 'initialAbstractSubmitted', stage: 'abstract' },
  { label: 'Chapter submissions', recorded: 'Chapter submissions received', missing: 'Chapter submissions without a receipt', field: 'initialChapterSubmission', stage: 'initial-manuscript' },
  { label: 'Editorial feedback', recorded: 'Feedback sent', missing: 'Feedback without a dispatch record', field: 'feedbackSent', stage: 'feedback-sent' },
  { label: 'Revisions', recorded: 'Revisions received', missing: 'Revisions without a receipt', field: 'revision01Submitted', stage: 'revision' },
  { label: 'Image lists', recorded: 'Image lists received', missing: 'Image lists without a receipt', field: 'imageListSubmitted' },
  { label: 'Indexing terms', recorded: 'Indexing terms received', missing: 'Indexing terms without a receipt', field: 'indexingTermsSubmitted' },
] as const satisfies ReadonlyArray<{ label: string; recorded: string; missing: string; field: keyof Chapter; stage?: ChapterStage }>;

export const openContributors = 'Open contributor chapters';
export const unclassifiedContributors = 'Open contributors without a classified action';
export const reportCategories = [
  allTasks, openContributors, unclassifiedContributors, ...taskCategories, ...additionalTaskCategories,
  ...publisherAcceptanceLabels, ...evidenceMetrics.flatMap(metric => [metric.recorded, metric.missing]),
] as const;
export type TaskReportCategory = (typeof reportCategories)[number];

const actionLabels: Record<(typeof taskCategories)[number], string> = {
  'Abstracts': 'Request abstract', 'Chapter Submissions': 'Request chapter submission',
  'Feedback to Send': 'Send feedback', 'Revisions': 'Revision / editorial work',
  'Image Lists': 'Request image list', 'Indexing Terms': 'Request indexing terms',
};
export function reportLabel(category: TaskReportCategory): string {
  return Object.hasOwn(actionLabels, category) ? actionLabels[category as keyof typeof actionLabels] : category;
}

type Category = TaskReportCategory;
type Task = { category: Category; action: string; reason: string };
export type TaskReportRow = { chapter: Chapter; tasks: Task[] };

const actions = {
  abstract: ['Abstracts', 'Request abstract'],
  'initial-manuscript': ['Chapter Submissions', 'Request chapter submission'],
  'send-feedback': ['Feedback to Send', 'Send feedback'],
  revision: ['Revisions', 'Revision / editorial work'],
  'editor-update': ['Editor Updates', 'Editor update'],
  'content-review': ['Chapter Content Review', 'Review chapter content'],
} as const;

function productionTask(category: 'Image Lists' | 'Indexing Terms', label: string, receipt: string, requirement: Chapter['imageListRequirement']): Task[] {
  if (receipt === 'Yes' || receipt === 'N/A' || requirement === 'not-applicable') return [];
  if (requirement === 'required' && receipt === 'No') {
    return [{ category, action: 'Request ' + label, reason: 'Marked required and recorded as outstanding.' }];
  }
  return [{ category: 'Production Requirements to Check', action: 'Check ' + label,
    reason: requirement === 'required' ? 'This is required. Receipt is unconfirmed.' : 'Applicability has not been reviewed.' }];
}

export function chapterTasks(chapter: Chapter): Task[] {
  const tasks: Task[] = [];
  const action = chapter.editorialNextAction && actions[chapter.editorialNextAction];
  if (chapter.editorialWorkScope === 'introduction') {
    if (chapter.editorialWorkStatus !== 'settled') {
      tasks.push({ category: 'Introduction', action: action?.[1] ?? 'Introduction',
        reason: chapter.editorialActionNote || (chapter.editorialWorkStatus === 'not-started' ? 'Introduction has not started.' : 'Review introduction work separately.') });
    }
  } else if (chapter.editorialWorkStatus !== 'settled') {
    const open = chapter.editorialWorkStatus === 'open' || chapter.editorialWorkStatus === 'not-started';
    if (open && action) {
      tasks.push({ category: action[0], action: action[1], reason: chapter.editorialActionNote || defaultEditorialReason });
    } else if (open) {
      tasks.push({ category: 'Unclassified Editorial Actions', action: 'Classify next editorial action',
        reason: 'Editorial work is outstanding. The next action has not been recorded.' });
    } else {
      tasks.push({ category: 'Work Status to Check', action: 'Check editorial work status',
        reason: 'Editorial work status has not been recorded.' });
    }
  }
  return [...tasks, ...productionTask('Image Lists', 'image list', chapter.imageListSubmitted, chapter.imageListRequirement),
    ...productionTask('Indexing Terms', 'indexing terms', chapter.indexingTermsSubmitted, chapter.indexingTermsRequirement)];
}

type EvidenceMetric = (typeof evidenceMetrics)[number];

function chapterEvidence(chapter: Chapter, metric: EvidenceMetric) {
  const status = chapter[metric.field]?.trim().toLowerCase();
  const history = 'stage' in metric ? (chapter.submissions ?? []).filter(record => record.stage === metric.stage) : [];
  if (history.some(record => record.state === 'active')) {
    return { recorded: true, reason: 'An active stage record confirms this milestone.' };
  }
  if (metric.field === 'initialAbstractSubmitted') {
    if (chapter.abstractText?.trim()) return { recorded: true, reason: 'Abstract text is saved in the chapter.' };
    if (chapter.updatedAbstractSubmitted?.trim().toLowerCase() === 'yes') {
      return { recorded: true, reason: 'The updated abstract is marked as submitted.' };
    }
  }
  if (status === 'yes') {
    return { recorded: true, reason: history.length
      ? 'Marked Yes in the chapter record. Voided stage entries are excluded.'
      : 'Marked Yes in the chapter record.' };
  }
  if (history.length) return { recorded: false, reason: 'Only voided stage entries exist and there is no positive receipt or dispatch record.' };
  const requirement = metric.field === 'imageListSubmitted' ? chapter.imageListRequirement
    : metric.field === 'indexingTermsSubmitted' ? chapter.indexingTermsRequirement : undefined;
  if (status === 'n/a' || requirement === 'not-applicable') {
    return { recorded: false, reason: 'Marked not applicable. No receipt is recorded.' };
  }
  if (status === 'no') return { recorded: false, reason: 'Marked No in the chapter record.' };
  return { recorded: false, reason: 'No positive evidence is recorded for this category.' };
}

export const savedViews = ['All open', 'Waiting on contributors', 'With editors', 'Publisher blockers', 'Settled'] as const;

export function taskOwner(category: Category) {
  if (['Abstracts', 'Chapter Submissions', 'Revisions', 'Image Lists', 'Indexing Terms'].includes(category)) return 'Waiting on contributors';
  return 'With editors';
}

export function savedQueues(chapters: Chapter[], query = '') {
  const search = query.trim().toLocaleLowerCase();
  const visible = chapters.filter(c => !search || [c.id, c.title, c.contributorName].some(v => v?.toLocaleLowerCase().includes(search)));
  const open = filterTaskReport(visible, allTasks);
  const owned = (owner: ReturnType<typeof taskOwner>) => open.map(row => ({
    chapter: row.chapter, tasks: row.tasks.filter(task => taskOwner(task.category) === owner),
  })).filter(row => row.tasks.length);
  const conflicts = new Set(publisherEligibilityConflicts(visible));
  const blockers: TaskReportRow[] = [];
  const settled: TaskReportRow[] = [];
  for (const chapter of visible) {
    const category = publisherAcceptanceLabel(chapter);
    const action = conflicts.has(chapter) ? 'Check conflicting readiness records'
      : category !== 'Accepted for publisher manuscript' ? category
      : !publisherDocument(chapter) ? 'Link approved manuscript' : undefined;
    if (action) blockers.push({chapter, tasks: [{category, action, reason: defaultEditorialReason}]});
    if (chapter.editorialWorkScope === 'contributor' && chapter.editorialWorkStatus === 'settled')
      settled.push({chapter, tasks: [{category: 'Work Status to Check', action: 'Settled', reason: defaultEditorialReason}]});
  }
  return {
    'All open': open, 'Waiting on contributors': owned('Waiting on contributors'),
    'With editors': owned('With editors'), 'Publisher blockers': blockers, Settled: settled,
  };
}

export function filterTaskReport(chapters: Chapter[], category: Category, query = ''): TaskReportRow[] {
  const search = query.trim().toLocaleLowerCase();
  const metric = evidenceMetrics.find(item => item.recorded === category || item.missing === category);
  const acceptanceCategory = publisherAcceptanceLabels.find(label => label === category);
  return chapters.flatMap(chapter => {
    if (search && ![chapter.id, chapter.title, chapter.contributorName].some(v => (v ?? '').toLocaleLowerCase().includes(search))) return [];
    if (acceptanceCategory) {
      if (publisherAcceptanceLabel(chapter) !== acceptanceCategory) return [];
      const reason = acceptanceCategory === 'Accepted for publisher manuscript'
        ? 'The editor recorded acceptance for this chapter.'
        : acceptanceCategory === 'Under revision'
          ? 'Revision is the open editorial action.'
          : 'Acceptance needs to be recorded in Publisher readiness.';
      return [{ chapter, tasks: [{ category, action: acceptanceCategory, reason }] }];
    }
    if (metric) {
      const evidence = chapterEvidence(chapter, metric);
      if (evidence.recorded !== (category === metric.recorded)) return [];
      return [{ chapter, tasks: [{ category, action: category, reason: evidence.reason }] }];
    }
    const tasks = chapterTasks(chapter).filter(task => {
      if (category === openContributors || category === unclassifiedContributors) {
        if (chapter.editorialWorkScope !== 'contributor' ||
            (chapter.editorialWorkStatus !== 'open' && chapter.editorialWorkStatus !== 'not-started')) return false;
        if (category === unclassifiedContributors) return task.category === 'Unclassified Editorial Actions';
        return !['Production Requirements to Check', 'Image Lists', 'Indexing Terms'].includes(task.category);
      }
      return category === allTasks
        ? task.category !== 'Production Requirements to Check' && task.category !== 'Work Status to Check' && task.category !== 'Introduction'
        : task.category === category;
    });
    return tasks.length ? [{ chapter, tasks }] : [];
  });
}

function csvCell(value: string): string {
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function taskReportFields(rows: TaskReportRow[], category: Category) {
  return [
    ['Report category', 'Chapter ID', 'Chapter title', 'Contributor', 'Current stage', 'Finding', 'Reason'],
    ...rows.map(({chapter, tasks}) => [reportLabel(category), chapter.id, chapter.title, chapter.contributorName, deriveChapterProgress(chapter).currentStage.label,
      tasks.map(task => task.action).join('; '), tasks.map(task => task.reason).join('; ')]),
  ];
}

export function taskReportDocument(rows: TaskReportRow[], category: Category, format: 'md' | 'doc') {
  return reportDocument(reportLabel(category), taskReportFields(rows, category), format);
}

export function taskReportCsv(rows: TaskReportRow[], category: Category): string {
  return '\uFEFF' + taskReportFields(rows, category).map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

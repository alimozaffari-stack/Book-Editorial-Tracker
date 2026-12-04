import type { Chapter } from '../types';
import { deriveChapterProgress } from './chapterProgress';

export const taskCategories = ['Abstracts', 'Chapter Submissions', 'Feedback to Send', 'Revisions', 'Image Lists', 'Indexing Terms'] as const;
export const allTasks = 'All remaining tasks';
export const reportCategories = [allTasks, ...taskCategories, 'Editor Updates', 'Introduction', 'Needs review'] as const;
type Category = (typeof reportCategories)[number];
type Task = { category: Category; action: string; reason: string };
export type TaskReportRow = { chapter: Chapter; tasks: Task[] };

const actions = {
  abstract: ['Abstracts', 'Request abstract'],
  'initial-manuscript': ['Chapter Submissions', 'Request chapter submission'],
  'send-feedback': ['Feedback to Send', 'Send feedback'],
  revision: ['Revisions', 'Revision / editorial work'],
  'editor-update': ['Editor Updates', 'Editor update'],
} as const;

function productionTask(category: 'Image Lists' | 'Indexing Terms', label: string, receipt: string, requirement: Chapter['imageListRequirement']): Task[] {
  if (receipt === 'Yes' || receipt === 'N/A' || requirement === 'not-applicable') return [];
  if (requirement === 'required' && receipt === 'No') {
    return [{ category, action: 'Request ' + label, reason: 'Marked required and recorded as outstanding.' }];
  }
  return [{ category: 'Needs review', action: 'Check ' + label,
    reason: requirement === 'required' ? 'This is required. Receipt is unconfirmed.' : 'Applicability has not been reviewed.' }];
}

export function chapterTasks(chapter: Chapter): Task[] {
  const tasks: Task[] = [];
  const action = chapter.editorialNextAction && actions[chapter.editorialNextAction];
  if (chapter.editorialWorkScope === 'introduction') {
    if (chapter.editorialWorkStatus !== 'settled') {
      tasks.push({ category: 'Introduction', action: action?.[1] ?? 'Introduction',
        reason: chapter.editorialWorkStatus === 'not-started' ? 'Introduction has not started.' : 'Review introduction work separately.' });
    }
  } else if (chapter.editorialWorkStatus !== 'settled') {
    const open = chapter.editorialWorkStatus === 'open' || chapter.editorialWorkStatus === 'not-started';
    if (open && action) {
      tasks.push({ category: action[0], action: action[1], reason: 'Recorded as the current editorial action.' });
    } else {
      tasks.push({ category: 'Needs review', action: 'Review editorial action',
        reason: open ? 'Editorial work is open. Select the current action in the chapter.' : 'Editorial work status is unclassified.' });
    }
  }
  return [...tasks, ...productionTask('Image Lists', 'image list', chapter.imageListSubmitted, chapter.imageListRequirement),
    ...productionTask('Indexing Terms', 'indexing terms', chapter.indexingTermsSubmitted, chapter.indexingTermsRequirement)];
}

export function filterTaskReport(chapters: Chapter[], category: Category, query = ''): TaskReportRow[] {
  const search = query.trim().toLocaleLowerCase();
  return chapters.flatMap(chapter => {
    if (search && ![chapter.id, chapter.title, chapter.contributorName].some(v => (v ?? '').toLocaleLowerCase().includes(search))) return [];
    const tasks = chapterTasks(chapter).filter(task => category === allTasks
      ? task.category !== 'Needs review' && task.category !== 'Introduction' : task.category === category);
    return tasks.length ? [{ chapter, tasks }] : [];
  });
}

function csvCell(value: string): string {
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function taskReportCsv(rows: TaskReportRow[], category: Category): string {
  return '\uFEFF' + [
    ['Report category', 'Chapter ID', 'Chapter title', 'Contributor', 'Current stage', 'Remaining tasks', 'Reason'],
    ...rows.map(({chapter, tasks}) => [category, chapter.id, chapter.title, chapter.contributorName, deriveChapterProgress(chapter).currentStage.label,
      tasks.map(task => task.action).join('; '), tasks.map(task => task.reason).join('; ')]),
  ].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

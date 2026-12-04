import type { Chapter } from '../types';
import { deriveChapterProgress } from './chapterProgress';

export const taskCategories = ['Abstracts', 'Chapter Submissions', 'Feedback to Send', 'Revisions', 'Image Lists', 'Indexing Terms'] as const;
export const allTasks = 'All remaining tasks';
export const additionalTaskCategories = ['Editor Updates', 'Chapter Content Review', 'Unclassified Editorial Actions', 'Introduction', 'Production Requirements to Check', 'Work Status to Check'] as const;
export const reportCategories = [allTasks, ...taskCategories, ...additionalTaskCategories] as const;
export type TaskReportCategory = (typeof reportCategories)[number];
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
      tasks.push({ category: action[0], action: action[1], reason: chapter.editorialActionNote || 'Recorded as the current editorial action.' });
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

export function filterTaskReport(chapters: Chapter[], category: Category, query = ''): TaskReportRow[] {
  const search = query.trim().toLocaleLowerCase();
  return chapters.flatMap(chapter => {
    if (search && ![chapter.id, chapter.title, chapter.contributorName].some(v => (v ?? '').toLocaleLowerCase().includes(search))) return [];
    const tasks = chapterTasks(chapter).filter(task => category === allTasks
      ? task.category !== 'Production Requirements to Check' && task.category !== 'Work Status to Check' && task.category !== 'Introduction' : task.category === category);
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

import React, { useState } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { Chapter } from '../types';
import { projectOverview } from '../domain/projectOverview';
import { ProjectOverview } from './ProjectOverview';
import { ProductionHandoff, type ProductionHandoffAccess } from './ProductionHandoff';
import { EditorialWorkReview } from './EditorialWorkReview';
import { deriveChapterProgress } from '../domain/chapterProgress';
import { publisherAcceptanceLabels } from '../domain/publisherAcceptance';
import {
  additionalTaskCategories,
  allTasks,
  defaultEditorialReason,
  evidenceMetrics,
  filterTaskReport,
  openContributors,
  unclassifiedContributors,
  reportLabel,
  taskCategories,
  savedQueues, savedViews, taskReportDocument, taskReportCsv,
  type TaskReportCategory,
} from '../domain/remainingTasks';
import type { ChapterDetailSection } from './ChapterDetail';

export const reportGroups: { label: string; categories: readonly TaskReportCategory[] }[] = [
  { label: 'Work overview', categories: [allTasks, openContributors, unclassifiedContributors, 'Unclassified Editorial Actions', 'Introduction', 'Work Status to Check'] },
  { label: 'Editorial actions', categories: ['Abstracts', 'Chapter Submissions', 'Feedback to Send', 'Revisions', 'Editor Updates', 'Chapter Content Review'] },
  { label: 'Production checks', categories: ['Image Lists', 'Indexing Terms', 'Production Requirements to Check'] },
  { label: 'Publisher readiness', categories: publisherAcceptanceLabels },
  { label: 'Records present', categories: evidenceMetrics.map(metric => metric.recorded) },
  { label: 'Records missing', categories: evidenceMetrics.map(metric => metric.missing) },
];

export interface TasksViewProps {
  chapters: Chapter[];
  productionHandoff?: ProductionHandoffAccess;
  initialCategory?: TaskReportCategory;
  category?: TaskReportCategory;
  onCategoryChange?: (category: TaskReportCategory) => void;
  query?: string;
  onQueryChange?: (query: string) => void;
  onOpenChapter?: (chapter: Chapter, section?: ChapterDetailSection, trigger?: HTMLElement | null, list?: Chapter[]) => void;
  onOpenCompiler?: (trigger?: HTMLElement | null) => void;
}

export function taskDestinationSection(category: TaskReportCategory): ChapterDetailSection | undefined {
  if (publisherAcceptanceLabels.some(label => label === category)) return 'readiness';
  if (
    category === 'Feedback to Send' ||
    category === 'Feedback sent' ||
    category === 'Feedback without a dispatch record' ||
    category === 'Revisions' ||
    category === 'Revisions received' ||
    category === 'Revisions without a receipt'
  ) {
    return 'feedback';
  }
  if (
    category === 'Editor Updates' ||
    category === 'Chapter Content Review' ||
    category === 'Unclassified Editorial Actions' ||
    category === 'Work Status to Check' ||
    category === 'Introduction' ||
    category === 'Open contributor chapters' ||
    category === 'Open contributors without a classified action'
  ) {
    return 'editorial-work';
  }
  if (
    category === 'Abstracts' ||
    category === 'Abstracts on record' ||
    category === 'Abstracts without a record'
  ) {
    return 'abstract';
  }
  if (
    category === 'Image Lists' ||
    category === 'Indexing Terms' ||
    category === 'Production Requirements to Check' ||
    category === 'Image lists received' ||
    category === 'Image lists without a receipt' ||
    category === 'Indexing terms received' ||
    category === 'Indexing terms without a receipt'
  ) {
    return 'production';
  }
  return undefined;
}

function taskButtonLabel(task: { category: TaskReportCategory; action: string }): string {
  return task.category === 'Feedback to Send' ? 'Record sent feedback' : task.action;
}

export function TasksView({
  chapters,
  productionHandoff,
  initialCategory = allTasks,
  category: controlledCategory,
  onCategoryChange,
  query: controlledQuery,
  onQueryChange,
  onOpenChapter,
  onOpenCompiler,
}: TasksViewProps) {
  const [internalCategory, setInternalCategory] = useState<TaskReportCategory>(initialCategory);
  const [internalQuery, setInternalQuery] = useState('');
  const [view, setView] = useState<typeof savedViews[number]>('All open');
  const [format, setFormat] = useState<'csv' | 'md' | 'doc'>('csv');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const category = controlledCategory ?? internalCategory;
  const group = reportGroups.find(g => g.categories.includes(category))!;
  const query = controlledQuery ?? internalQuery;
  // A native save dialog can finish after the user has changed reports.
  const reportRevision = React.useRef(0);
  React.useLayoutEffect(() => {
    reportRevision.current++;
    setMessage('');
  }, [category, query, chapters, format]);

  const setCategory = (next: TaskReportCategory) => {
    if (onCategoryChange) onCategoryChange(next);
    else setInternalCategory(next);
  };

  const setQuery = (next: string) => {
    if (onQueryChange) onQueryChange(next);
    else setInternalQuery(next);
  };

  const overview = projectOverview(chapters);
  const allOpenCount = filterTaskReport(chapters, allTasks).length;
  const queues = savedQueues(chapters, query);
  const nextActions = queues[view];
  const introductionRows = filterTaskReport(chapters, 'Introduction');
  const results = filterTaskReport(chapters, category, query);
  const firstFinding = results[0]?.tasks[0];
  const sharedFinding = category !== allTasks && firstFinding && results.every(({tasks}) =>
    tasks.length === 1 && tasks[0].category === firstFinding.category && tasks[0].action === firstFinding.action)
    ? firstFinding : undefined;
  const sharedReason = sharedFinding && results.every(({tasks}) => tasks[0].reason === sharedFinding.reason);
  const showRowFindings = !sharedFinding || !sharedReason;

  const allCheckCategories = [...taskCategories, ...additionalTaskCategories];
  const categoryCounts = allCheckCategories.map(label => ({
    label,
    count: filterTaskReport(chapters, label, query).length,
  }));
  const zeroCountCategories = categoryCounts.filter(item => item.count === 0);

  function selectCategory(label: TaskReportCategory) {
    setCategory(label);
    setMessage('');
    const heading = document.getElementById('task-report-heading');
    heading?.focus();
    heading?.scrollIntoView({ block: 'start' });
  }

  function openChapter(chapter: Chapter, section: ChapterDetailSection | undefined, event: React.MouseEvent<HTMLButtonElement>, rows = results) {
    onOpenChapter?.(chapter, section, event.currentTarget, rows.map(row => row.chapter));
  }

  const exportReport = async () => {
    const revision = reportRevision.current;
    if (!window.editorialTracker) {
      setMessage('Report downloads are available in the desktop app.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      const name = reportLabel(category).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const result = await window.editorialTracker.saveLocalExport(
        `chapter-report-${name}-${new Date().toISOString().slice(0, 10)}.${format}`,
        format === 'csv' ? taskReportCsv(results, category) : taskReportDocument(results, category, format),
      );
      if (revision === reportRevision.current) setMessage(result.cancelled ? 'Report save cancelled.' : result.filePath ? `Report saved to ${result.filePath}` : 'Report saved.');
    } catch {
      if (revision === reportRevision.current) setMessage('The report could not be saved. Choose a destination and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-4 sm:p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Tasks &amp; reports</h1>
        <p className="text-sm text-slate-600 tabular-nums">
          {allOpenCount} open contributor {allOpenCount === 1 ? 'action' : 'actions'}
          {' · '}
          {introductionRows.length} introduction
          {' · '}
          {overview.settled.length} settled
        </p>
        <button type="button" className="rounded text-sm font-medium text-accent underline underline-offset-4" onClick={() => {
          const selector = document.getElementById('task-report-group');
          selector?.focus({ preventScroll: true });
          const target = window.matchMedia('(max-width: 639px)').matches
            ? selector?.closest('label') : document.getElementById('task-report');
          target?.scrollIntoView({ block: 'start' });
        }}>
          Find a report
        </button>
      </header>

      {/* 1. NEXT ACTIONS FIRST */}
      <section aria-labelledby="next-actions-heading" className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="next-actions-heading" className="text-lg font-semibold text-slate-900">Next actions</h2>
            <div className="flex max-w-full flex-wrap items-center gap-2">
              <input type="search" aria-label="Search next actions and reports" placeholder="Filter actions & reports"
                className="w-64 max-w-full rounded-lg border bg-white px-3 py-2 text-sm" value={query} onChange={e => setQuery(e.target.value)} />
              {query && <button type="button" className="rounded-md px-2 py-1 text-sm font-medium text-accent hover:bg-accent-soft"
                onClick={() => setQuery('')}>Clear</button>}
            </div>
          </div>
          {overview.unclassified.length > 0 && (
            <p className="mt-2 text-sm font-medium text-amber-800">
              {overview.unclassified.length} open contributor {overview.unclassified.length === 1 ? 'chapter has' : 'chapters have'} no classified next action.
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2 px-5 pt-4" role="group" aria-label="Saved views">
          {savedViews.map(label => <button key={label} type="button" aria-pressed={view === label}
            onClick={() => setView(label)}
            className="rounded-full border border-accent-border px-3 py-1.5 text-sm text-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white">
            {label} <span className="tabular-nums">{queues[label].length}</span>
          </button>)}
        </div>
        {nextActions.length > 0 ? (
          <ul className="divide-y divide-slate-200">
            {nextActions.map(({ chapter, tasks }) => {
              const stage = deriveChapterProgress(chapter).currentStage.label;
              const primaryTask = tasks[0];
              const isPrimaryFeedback = primaryTask?.category === 'Feedback to Send';
              return (
                <li key={chapter.id} className="px-5 py-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div>
                        {onOpenChapter ? (
                          <button
                            type="button"
                            onClick={event => openChapter(chapter, undefined, event, nextActions)}
                            className="rounded text-left text-base font-semibold text-indigo-700 underline decoration-indigo-300 underline-offset-4 hover:text-indigo-900 hover:decoration-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                          >
                            <span className="tabular-nums">{chapter.id}</span> · {chapter.title}
                          </button>
                        ) : (
                          <h3 className="text-base font-semibold text-slate-900">
                            <span className="tabular-nums">{chapter.id}</span> · {chapter.title}
                          </h3>
                        )}
                      </div>
                      <p className="text-sm text-slate-600">
                        {chapter.contributorName || 'Contributor not recorded'} · Stage: {stage}
                      </p>
                      {tasks.filter(task => task.reason !== defaultEditorialReason || task.category === 'Feedback to Send').map(task => (
                        <p key={task.action} className="max-w-[70ch] text-sm text-slate-700 text-pretty">
                          {(task.category === 'Feedback to Send' || tasks.length > 1) && (
                            <strong className="font-medium text-slate-900">{task.action}{task.reason !== defaultEditorialReason ? ' · ' : ''}</strong>
                          )}
                          {task.reason !== defaultEditorialReason && task.reason}
                        </p>
                      ))}
                    </div>

                    <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
                      {tasks.map((task, index) => {
                        const targetSection = taskDestinationSection(task.category);
                        const highlight = index === 0 && isPrimaryFeedback;
                        return onOpenChapter ? (
                          <button
                            key={task.action}
                            type="button"
                            aria-label={`${chapter.id}: ${taskButtonLabel(task)}`}
                            onClick={event => openChapter(chapter, targetSection, event, nextActions)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                              highlight
                                ? 'bg-indigo-700 text-white hover:bg-indigo-800'
                                : 'border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                            }`}
                          >
                            {taskButtonLabel(task)}
                            <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                          </button>
                        ) : (
                          <span key={task.action} className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-800">
                            {task.action}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-slate-600">{view === 'All open' ? 'No open contributor actions.' : 'No chapters match this view.'}</p>
        )}

        <div className="px-5 pb-4 empty:hidden">
          <EditorialWorkReview chapters={chapters} onReview={onOpenChapter && ((chapter, trigger, list) => onOpenChapter(chapter, 'editorial-work', trigger, list))} />
        </div>

        {/* INTRODUCTION TRACKED SEPARATELY */}
        {introductionRows.length > 0 && (
          <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-4 rounded-b-xl">
            <h3 className="text-sm font-semibold text-slate-900">Introduction (tracked separately)</h3>
            <ul className="mt-2 divide-y divide-slate-200">
              {introductionRows.map(({ chapter, tasks }) => {
                const introTask = tasks[0];
                const introSection = introTask ? taskDestinationSection(introTask.category) : 'editorial-work';
                return (
                  <li key={chapter.id} className="flex flex-col gap-3 py-2 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-0.5">
                      {onOpenChapter ? (
                        <button
                          type="button"
                          onClick={event => openChapter(chapter, undefined, event, introductionRows)}
                          className="rounded text-left text-sm font-semibold text-indigo-700 underline decoration-indigo-300 underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                        >
                          <span className="tabular-nums">{chapter.id}</span> · {chapter.title}
                        </button>
                      ) : (
                        <p className="text-sm font-semibold text-slate-900">
                          <span className="tabular-nums">{chapter.id}</span> · {chapter.title}
                        </p>
                      )}
                      <p className="text-sm text-slate-600">
                        {chapter.contributorName || 'Editors'} · {introTask?.reason ?? 'Tracked separately from contributor chapters.'}
                      </p>
                    </div>
                    {onOpenChapter && (
                      <button
                        type="button"
                        aria-label={`${chapter.id}: Open introduction`}
                        onClick={event => openChapter(chapter, introSection, event, introductionRows)}
                        className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:self-center"
                      >
                        Open introduction
                        <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      {/* 2. REPORTS AND CHECKS */}
      <section aria-labelledby="reports-checks-heading" className="space-y-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="border-b border-slate-200 pb-4">
          <h2 id="reports-checks-heading" tabIndex={-1} className="scroll-mt-4 text-lg font-semibold text-slate-900">Reports and checks</h2>
          <p className="mt-1 text-sm text-slate-600">
            Review publisher acceptance, approved file references and recorded milestones.
          </p>
        </div>

        {/* Readiness, file references, and compiler verification kept distinct (flat dl, no nested cards) */}
        <dl className="grid grid-cols-1 gap-4 border-b border-slate-200 pb-5 sm:grid-cols-3 sm:divide-x sm:divide-slate-200">
          <div className="sm:pr-4">
            <dt className="text-sm font-medium text-slate-600">Publisher readiness</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900 tabular-nums">
              {overview.eligible.length} accepted for publisher manuscript
            </dd>
            <dd className="mt-0.5 text-xs text-slate-600">
              Under revision · {overview.underRevision.length} · Acceptance needed · {overview.needsAcceptance.length}
            </dd>
          </div>
          <div className="sm:px-4">
            <dt className="text-sm font-medium text-slate-600">Recorded file references</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900 tabular-nums">
              {overview.eligible.length === 0
                ? <span className="text-sm font-normal">File checks begin once at least one chapter is accepted.</span>
                : <>{overview.references.length} recorded · {overview.missingReferences.length} missing</>}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-600">
              Saved file paths, not checked on disk
            </dd>
          </div>
          <div className="sm:pl-4">
            <dt className="text-sm font-medium text-slate-600">Compiler-verified files</dt>
            <dd className="mt-1 text-base font-semibold text-slate-900">
              {onOpenCompiler && chapters.length > 0 ? (
                <button
                  type="button"
                  onClick={event => onOpenCompiler(event.currentTarget)}
                  className="inline-flex items-center gap-1 rounded text-left text-indigo-700 underline decoration-indigo-300 underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  Check in Compile Manuscript
                  <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                </button>
              ) : (
                'Check in Compile Manuscript'
              )}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-600">
              Checks approved Word files before exporting
            </dd>
          </div>
        </dl>

        {productionHandoff?.handoff && <ProductionHandoff {...productionHandoff} />}

        {/* Filterable report and export */}
        <div id="task-report" aria-labelledby="task-report-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h3 id="task-report-heading" tabIndex={-1} className="text-base font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                Filtered report and export
              </h3>
              <p className="mt-0.5 text-sm text-slate-600">
                Choose any action or record-check report and filter by chapter, title, or contributor. CSV, Markdown and Word exports match the rows shown.
              </p>
              {category === allTasks && <p className="mt-1 text-sm text-slate-600">Includes open editorial actions and confirmed requests for image lists or indexing terms. Review the introduction, file links and unconfirmed requirements separately.</p>}
            </div>
            <label className="text-sm font-medium">Format
              <select className="ml-2 rounded border bg-white p-2" value={format} disabled={saving}
                onChange={e => setFormat(e.target.value as typeof format)}>
                <option value="csv">CSV</option><option value="md">Markdown</option><option value="doc">Word</option>
              </select>
            </label>
            <button
              type="button"
              onClick={exportReport}
              disabled={saving}
              className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
            >
              {saving ? 'Saving...' : format === 'csv' ? 'Save report as CSV' : format === 'md' ? 'Save report as Markdown' : 'Save report as Word'}
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <label className="text-sm font-medium text-slate-700">Report group
              <select id="task-report-group" value={group.label} onChange={event => {
                const next = reportGroups.find(g => g.label === event.target.value);
                if (next) { setCategory(next.categories[0]); setMessage(''); }
              }} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900">
                {reportGroups.map(g => <option key={g.label}>{g.label}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Report
              <select
                id="task-report-category" value={category}
                onChange={event => { setCategory(event.target.value as TaskReportCategory); setMessage(''); }}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-focus"
              >
                {group.categories.map(label => <option value={label} key={label}>{reportLabel(label)}</option>)}
              </select>
            </label>
            <label className="min-w-52 flex-1 text-sm font-medium text-slate-700">
              Find a chapter or contributor
              <input
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Chapter ID, title or contributor"
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-focus"
              />
            </label>
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                Clear search
              </button>
            )}
          </div>

          <p className="text-sm text-slate-600 tabular-nums" aria-live="polite">
            {results.length} {results.length === 1 ? 'chapter' : 'chapters'} match{results.length === 1 ? 'es' : ''}.
          </p>
          {message && <p role="status" className="text-sm text-slate-700">{message}</p>}

          {results.length ? (
            <div className="overflow-x-auto">
              {sharedFinding && <p id="shared-report-finding" className="mb-3 text-sm text-slate-700">
                <strong className="font-semibold text-slate-900">{sharedFinding.action}</strong>
                {sharedReason && sharedFinding.reason !== defaultEditorialReason && <> · {sharedFinding.reason}</>}
              </p>}
              <table aria-describedby={sharedFinding ? 'shared-report-finding' : undefined} className={`w-full ${showRowFindings ? 'min-w-[36rem]' : ''} text-left text-sm`}>
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th scope="col" className="py-2 pr-4 font-medium">Chapter</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Contributor</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Current stage</th>
                    {showRowFindings && <th scope="col" className="py-2 font-medium">{sharedFinding ? 'Chapter note' : 'Finding'}</th>}
                  </tr>
                </thead>
                <tbody>
                  {results.map(({ chapter, tasks }) => (
                    <tr key={chapter.id} className="border-b border-slate-100 align-top">
                      <td className="py-3 pr-4">
                        {onOpenChapter ? (
                          <button
                            type="button"
                            onClick={event => openChapter(chapter, sharedFinding ? taskDestinationSection(sharedFinding.category) : undefined, event)}
                            className="rounded text-left text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                          >
                            <span className="font-semibold tabular-nums">{chapter.id}</span>
                            <br />
                            <span className="font-medium text-accent underline decoration-accent-border underline-offset-4">{chapter.title}</span>
                          </button>
                        ) : (
                          <>
                            <span className="font-semibold tabular-nums">{chapter.id}</span>
                            <br />
                            {chapter.title}
                          </>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-slate-700">{chapter.contributorName || 'Not recorded'}</td>
                      <td className="py-3 pr-4 text-slate-700">{deriveChapterProgress(chapter).currentStage.label}</td>
                      {showRowFindings && <td className="py-3 space-y-2">
                        {tasks.map(task => {
                          const targetSection = taskDestinationSection(task.category);
                          return (
                            <div key={task.action}>
                              {!sharedFinding && (onOpenChapter ? (
                                <button
                                  type="button"
                                  onClick={event => openChapter(chapter, targetSection, event)}
                                  className="rounded font-medium text-indigo-700 underline decoration-indigo-300 underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                                >
                                  {taskButtonLabel(task)}
                                </button>
                              ) : (
                                <span className="font-medium text-slate-900">{task.action}</span>
                              ))}
                              {task.reason !== defaultEditorialReason && <p className="mt-0.5 max-w-[60ch] text-sm text-slate-600 text-pretty">{task.reason}</p>}
                            </div>
                          );
                        })}
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
              No chapters match this report. Try another category or clear your search.
            </p>
          )}
        </div>

        {/* Collapsible Record & Evidence Checks (flattened, no nested cards) */}
        <details className="border-t border-slate-200 pt-4 group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded py-1 text-sm font-semibold text-slate-900 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            <span>Chapter evidence — record checks</span>
            <span className="inline-flex items-center gap-1.5 text-xs font-normal text-slate-600">
              Missing receipts are record checks, not open editorial tasks
              <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" />
            </span>
          </summary>
          <p className="mt-2 text-sm text-slate-600">
            Choose a count to load that record check in the report above. For example, “Revisions without a receipt” checks saved receipt fields and does not mean a chapter needs a revision.
            {' '}These checks include missing receipts for items marked Not applicable. The project status brief excludes those image lists and indexing terms.
          </p>
          <div className="mt-3 divide-y divide-slate-200 border-t border-slate-200">
            {evidenceMetrics.map(metric => (
              <div key={metric.label} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 py-2.5">
                <span className="text-sm font-medium text-slate-900">{metric.label}</span>
                <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
                  {[metric.recorded, metric.missing].map(label => {
                    const count = filterTaskReport(chapters, label, query).length;
                    const positive = label === metric.recorded;
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-label={label + ': ' + count}
                        aria-controls="task-report"
                        aria-pressed={category === label}
                        onClick={() => selectCategory(label)}
                        className={`rounded px-1.5 py-0.5 text-left text-sm underline decoration-indigo-300 underline-offset-4 focus-visible:outline-2 focus-visible:outline-focus ${
                          category === label ? 'bg-indigo-50 text-indigo-900' : 'text-indigo-700 hover:bg-slate-50'
                        }`}
                      >
                        <strong className="font-semibold tabular-nums">{count}</strong>{' '}
                        {positive ? (metric.recorded === 'Feedback sent' ? 'sent' : 'on record') : 'without a record'}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </details>

        {/* Collapsible Production Requirements & Zero-Count Categories */}
        <details className="border-t border-slate-200 pt-4 group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded py-1 text-sm font-semibold text-slate-900 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            <span>Production checks, readiness breakdown, and all report categories</span>
            <span className="inline-flex items-center gap-1.5 text-xs font-normal text-slate-600 tabular-nums">
              {overview.productionChecks.length} unconfirmed requirements · {zeroCountCategories.length} empty categories
              <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" />
            </span>
          </summary>
          <div className="mt-3">
            <ProjectOverview overview={overview} onReport={label => { setQuery(''); selectCategory(label); }} onOpenCompiler={chapters.length > 0 ? onOpenCompiler : undefined} />
          </div>
          <p className="mt-2 text-sm text-slate-600">
            Unconfirmed image-list or indexing-term requirements are audit checks, not editorial tasks. Zero-count categories remain available here.
          </p>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            {categoryCounts.map(({ label, count }) => (
              <button
                type="button"
                key={label}
                aria-controls="task-report"
                aria-pressed={category === label}
                className={`rounded px-1.5 py-1 text-left text-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-focus ${
                  category === label
                    ? 'bg-indigo-50 font-semibold text-indigo-900'
                    : count > 0
                      ? 'font-medium text-indigo-700 hover:bg-slate-50'
                      : 'text-slate-600 hover:bg-slate-50'
                }`}
                onClick={() => selectCategory(label)}
              >
                {reportLabel(label)} ({count})
              </button>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}

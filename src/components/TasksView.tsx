import { projectOverview } from '../domain/projectOverview';
import { ProjectOverview } from './ProjectOverview';
import type { TaskReportCategory } from '../domain/remainingTasks';
import React, { useState } from 'react';
import { Chapter } from '../types';
import { CheckCircle2, Circle, AlertCircle } from 'lucide-react';
import { deriveChapterProgress } from '../domain/chapterProgress';

import { additionalTaskCategories, allTasks, chapterTasks, evidenceMetrics, filterTaskReport, reportCategories, reportLabel, taskCategories, taskReportCsv } from '../domain/remainingTasks';

export function TasksView({ chapters, initialCategory = allTasks }: { chapters: Chapter[]; initialCategory?: TaskReportCategory }) {
  const [category, setCategory] = useState<TaskReportCategory>(initialCategory);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const results = filterTaskReport(chapters, category, query);
  function selectCategory(label: typeof category) {
    setCategory(label);
    setMessage('');
    const heading = document.getElementById('task-report-heading');
    heading?.focus();
    heading?.scrollIntoView({ block: 'start' });
  }
  const exportReport = async () => {
    if (!window.editorialTracker) { setMessage('Report downloads are available in the desktop app.'); return; }
    setSaving(true); setMessage('');
    try {
      const name = reportLabel(category).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const result = await window.editorialTracker.saveLocalExport(`chapter-report-${name}-${new Date().toISOString().slice(0, 10)}.csv`, taskReportCsv(results, category));
      setMessage(result.cancelled ? 'Report save cancelled.' : result.filePath ? `Report saved to ${result.filePath}` : 'Report saved.');
    } catch { setMessage('The report could not be saved. Choose a destination and try again.'); }
    finally { setSaving(false); }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 mb-6">Remaining Tasks</h1>
        
        <section aria-labelledby="chapter-evidence-heading" className="mb-6 rounded-xl border border-gray-200 bg-white p-4 sm:p-6">
          <h2 id="chapter-evidence-heading" className="text-lg font-semibold text-gray-900">Chapter evidence</h2>
          <p className="mt-1 text-sm text-gray-600">Choose a count to see which chapters have a record and which do not. Each chapter counts once per category.</p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {evidenceMetrics.map(metric => (
              <div key={metric.label} className="rounded-lg border border-gray-200 px-4 py-3">
                <h3 className="font-semibold text-gray-900">{metric.label}</h3>
                <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  {[metric.recorded, metric.missing].map(label => {
                    const count = filterTaskReport(chapters, label, query).length;
                    const positive = label === metric.recorded;
                    return (
                      <button key={label} type="button" aria-label={label + ': ' + count} aria-controls="task-report"
                        aria-pressed={category === label} onClick={() => selectCategory(label)}
                        className={`rounded px-1 py-1 text-left text-sm underline decoration-indigo-300 underline-offset-4 focus-visible:outline-2 focus-visible:outline-indigo-600 ${category === label ? 'bg-indigo-50 text-indigo-900' : 'text-indigo-700 hover:bg-gray-50'}`}>
                        <strong className={positive ? 'text-lg tabular-nums' : 'tabular-nums'}>{count}</strong>{' '}
                        {positive ? (metric.recorded === 'Feedback sent' ? 'sent' : 'on record') : 'without a record'}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        <ProjectOverview overview={projectOverview(chapters)} onReport={label => { setQuery(''); selectCategory(label); }} />
        <section aria-labelledby="outstanding-heading" className="mb-6 rounded-xl border border-gray-200 bg-white p-4 sm:p-6">
          <h2 id="outstanding-heading" className="text-lg font-semibold text-gray-900">Outstanding work and checks</h2>
          <p className="mt-1 text-sm text-gray-600">Open work follows recorded editorial actions and required production items. Unconfirmed requirements have their own report.</p>
          {projectOverview(chapters).unclassified.length > 0 && <p className="mt-2 text-sm font-medium text-amber-800">Some open chapters have no classified next action. A zero in an action category does not include those chapters.</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            {[...taskCategories, ...additionalTaskCategories].map(label => (
              <button type="button" key={label} aria-controls="task-report" aria-pressed={category === label}
                className="rounded py-1 text-left text-sm font-medium text-indigo-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-indigo-600"
                onClick={() => selectCategory(label)}>
                {reportLabel(label)} ({filterTaskReport(chapters, label, query).length})
              </button>
            ))}
          </div>
        </section>

        <section id="task-report" className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-8" aria-labelledby="task-report-heading">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><h2 id="task-report-heading" tabIndex={-1} className="text-lg font-semibold text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">Work in progress report</h2><p className="mt-1 text-sm text-gray-600">Choose a report and search by chapter, title or contributor. Saving uses the same selection.</p></div>
            <button type="button" onClick={exportReport} disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50">{saving ? 'Saving...' : 'Save report as CSV'}</button>
          </div>
          <div className="mt-4 flex flex-wrap gap-4">
            <label className="text-sm font-medium text-gray-700">Category<select value={category} onChange={event => { setCategory(event.target.value as typeof category); setMessage(''); }} className="mt-1 block w-full rounded border border-gray-300 bg-white p-2 text-sm">{reportCategories.map(label => <option value={label} key={label}>{reportLabel(label)}</option>)}</select></label>
            <label className="text-sm font-medium text-gray-700 flex-1 min-w-48">Find a chapter or contributor<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Chapter ID, title or contributor" className="mt-1 block w-full rounded border border-gray-300 p-2 text-sm" /></label>
          </div>
          <p className="mt-4 text-sm text-gray-600" aria-live="polite">{results.length} {results.length === 1 ? 'chapter' : 'chapters'} match{results.length === 1 ? 'es' : ''}. The CSV contains these results.</p>
          {message && <p role="status" className="mt-2 text-sm text-gray-700">{message}</p>}
          {results.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[36rem] text-left text-sm"><thead><tr className="border-b text-gray-600"><th scope="col" className="py-2 pr-4">Chapter</th><th scope="col" className="py-2 pr-4">Contributor</th><th scope="col" className="py-2 pr-4">Current stage</th><th scope="col" className="py-2">Finding</th></tr></thead><tbody>{results.map(({chapter, tasks}) => <tr key={chapter.id} className="border-b border-gray-100 align-top"><td className="py-3 pr-4"><span className="font-medium">{chapter.id}</span><br />{chapter.title}</td><td className="py-3 pr-4">{chapter.contributorName || 'Not recorded'}</td><td className="py-3 pr-4">{deriveChapterProgress(chapter).currentStage.label}</td><td className="py-3">{tasks.map(task => <div key={task.action}>{task.action}<p className="text-sm text-gray-600">{task.reason}</p></div>)}</td></tr>)}</tbody></table></div> : <p className="mt-3 rounded bg-gray-50 p-4 text-sm text-gray-600">No chapters match this report. Try another category or clear your search.</p>}
        </section>

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-6 border-b border-gray-100">
            <h2 className="text-lg font-semibold text-gray-900">Per Chapter Tasks</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {chapters.map(chapter => {
              const remaining = chapterTasks(chapter);
              const isComplete = remaining.length === 0;
              
              return (
                <div key={chapter.id} className="p-6 hover:bg-gray-50 transition-colors">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-gray-900">{chapter.id}: {chapter.title}</h3>
                      <p className="text-sm text-gray-500 mt-1">{chapter.contributorName}</p>
                    </div>
                    {isComplete ? (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                        <CheckCircle2 className="w-4 h-4 mr-1" />
                        No recorded actions
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                        <AlertCircle className="w-4 h-4 mr-1" />
                        {remaining.length} {remaining.length === 1 ? 'item' : 'items'}
                      </span>
                    )}
                  </div>
                  
                  {!isComplete && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {remaining.map(task => (
                        <span key={task.action} className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-white border border-gray-200 text-gray-600 shadow-sm">
                          <Circle className="w-3 h-3 mr-1.5 text-gray-400" />
                          {task.action}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

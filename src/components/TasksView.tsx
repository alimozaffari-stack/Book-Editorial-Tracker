import React, { useState } from 'react';
import { Chapter } from '../types';
import { CheckCircle2, Circle, AlertCircle } from 'lucide-react';
import { deriveChapterProgress } from '../domain/chapterProgress';

export function getRemainingTasks(chapter: Chapter) {
  const tasks = [];
  const stage = deriveChapterProgress(chapter).currentStage.key;
  if (stage === 'no-confirmed-history') tasks.push('Abstract');
  if (['no-confirmed-history', 'abstract'].includes(stage)) tasks.push('Initial manuscript');
  if (['no-confirmed-history', 'abstract', 'initial-manuscript'].includes(stage)) tasks.push('Send feedback');
  if (['no-confirmed-history', 'abstract', 'initial-manuscript', 'feedback-sent'].includes(stage)) tasks.push('Revision');
  if (chapter.imageListSubmitted !== 'Yes') tasks.push('Images');
  if (chapter.indexingTermsSubmitted !== 'Yes') tasks.push('Indexing Terms');
  return tasks;
}

export const taskCategories = [
  { label: 'Abstracts', task: 'Abstract' },
  { label: 'Chapter Submissions', task: 'Initial manuscript' },
  { label: 'Feedback to Send', task: 'Send feedback' },
  { label: 'Revisions', task: 'Revision' },
  { label: 'Images', task: 'Images' },
  { label: 'Indexing Terms', task: 'Indexing Terms' },
] as const;

export function filterTaskReport(chapters: Chapter[], category: string, query: string): Chapter[] {
  const search = query.trim().toLocaleLowerCase();
  const task = taskCategories.find(item => item.label === category)?.task;
  return chapters.filter(chapter => {
    const remaining = getRemainingTasks(chapter);
    return (task ? remaining.includes(task) : remaining.length > 0)
      && (!search || [chapter.id, chapter.title, chapter.contributorName].some(value => (value ?? '').toLocaleLowerCase().includes(search)));
  });
}

function csvCell(value: string): string {
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function taskReportCsv(chapters: Chapter[], category: string): string {
  return '\uFEFF' + [
    ['Report category', 'Chapter ID', 'Chapter title', 'Contributor', 'Current stage', 'Remaining tasks'],
    ...chapters.map(chapter => [category, chapter.id, chapter.title, chapter.contributorName, deriveChapterProgress(chapter).currentStage.label, getRemainingTasks(chapter).join('; ')]),
  ].map(row => row.map(value => csvCell(value ?? '')).join(',')).join('\r\n') + '\r\n';
}

export function TasksView({ chapters }: { chapters: Chapter[] }) {
  const [category, setCategory] = useState('All remaining tasks');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const results = filterTaskReport(chapters, category, query);
  const tasksSummary = taskCategories.map(task => ({ ...task, missing: filterTaskReport(chapters, task.label, '').length }));
  const exportReport = async () => {
    if (!window.editorialTracker) { setMessage('Report downloads are available in the desktop app.'); return; }
    setSaving(true); setMessage('');
    try {
      const name = category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const result = await window.editorialTracker.saveLocalExport(`remaining-tasks-${name}-${new Date().toISOString().slice(0, 10)}.csv`, taskReportCsv(results, category));
      setMessage(result.cancelled ? 'Report save cancelled.' : result.filePath ? `Report saved to ${result.filePath}` : 'Report saved.');
    } catch { setMessage('The report could not be saved. Choose a destination and try again.'); }
    finally { setSaving(false); }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 mb-6">Remaining Tasks</h1>
        
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Overall Volume Tasks</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {tasksSummary.map(task => (
              <button type="button" key={task.label} aria-controls="task-report" aria-pressed={category === task.label} onClick={() => { setCategory(task.label); setMessage(''); const heading = document.getElementById('task-report-heading'); heading?.focus(); heading?.scrollIntoView({ block: 'start' }); }} className={`flex items-center justify-between p-4 text-left rounded-lg border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${category === task.label ? 'border-indigo-600 bg-indigo-50' : 'border-gray-100 bg-gray-50 hover:border-indigo-300'}`}>
                <span className="font-medium text-gray-700">{task.label}</span>
                <div className="flex items-center space-x-2">
                  <span className="text-2xl font-bold text-indigo-600">{task.missing}</span>
                  <span className="text-sm text-gray-500">remaining</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <section id="task-report" className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-8" aria-labelledby="task-report-heading">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><h2 id="task-report-heading" tabIndex={-1} className="text-lg font-semibold text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">Work in progress report</h2><p className="mt-1 text-sm text-gray-600">Select a category above or choose one below. Later recorded stages count earlier stages as complete. Unrecorded items may need checking.</p></div>
            <button type="button" onClick={exportReport} disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50">{saving ? 'Saving...' : 'Save report as CSV'}</button>
          </div>
          <div className="mt-4 flex flex-wrap gap-4">
            <label className="text-sm font-medium text-gray-700">Category<select value={category} onChange={event => { setCategory(event.target.value); setMessage(''); }} className="mt-1 block w-full rounded border border-gray-300 bg-white p-2 text-sm"><option>All remaining tasks</option>{taskCategories.map(item => <option key={item.label}>{item.label}</option>)}</select></label>
            <label className="text-sm font-medium text-gray-700 flex-1 min-w-48">Find a chapter or contributor<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Chapter ID, title or contributor" className="mt-1 block w-full rounded border border-gray-300 p-2 text-sm" /></label>
          </div>
          <p className="mt-4 text-sm text-gray-600" aria-live="polite">{results.length} {results.length === 1 ? 'chapter' : 'chapters'} match{results.length === 1 ? 'es' : ''}. The CSV contains these results.</p>
          {message && <p role="status" className="mt-2 text-sm text-gray-700">{message}</p>}
          {results.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[36rem] text-left text-sm"><thead><tr className="border-b text-gray-600"><th scope="col" className="py-2 pr-4">Chapter</th><th scope="col" className="py-2 pr-4">Contributor</th><th scope="col" className="py-2 pr-4">Current stage</th><th scope="col" className="py-2">Remaining tasks</th></tr></thead><tbody>{results.map(chapter => <tr key={chapter.id} className="border-b border-gray-100 align-top"><td className="py-3 pr-4"><span className="font-medium">{chapter.id}</span><br />{chapter.title}</td><td className="py-3 pr-4">{chapter.contributorName || 'Not recorded'}</td><td className="py-3 pr-4">{deriveChapterProgress(chapter).currentStage.label}</td><td className="py-3">{getRemainingTasks(chapter).join(', ')}</td></tr>)}</tbody></table></div> : <p className="mt-3 rounded bg-gray-50 p-4 text-sm text-gray-600">No chapters match this report. Try another category or clear your search.</p>}
        </section>

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-6 border-b border-gray-100">
            <h2 className="text-lg font-semibold text-gray-900">Per Chapter Tasks</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {chapters.map(chapter => {
              const remaining = getRemainingTasks(chapter);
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
                        Complete
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                        <AlertCircle className="w-4 h-4 mr-1" />
                        {remaining.length} tasks
                      </span>
                    )}
                  </div>
                  
                  {!isComplete && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {remaining.map(task => (
                        <span key={task} className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-white border border-gray-200 text-gray-600 shadow-sm">
                          <Circle className="w-3 h-3 mr-1.5 text-gray-400" />
                          {task}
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

import { useMemo, useState } from 'react';
import { activityEventsToCsv, ActivityViewEvent, filterActivityEvents } from '../domain/activityView';
import { ProjectState } from '../types';

type ActivityViewProps = {
  project: ProjectState | null;
  events: ActivityViewEvent[];
  syncError?: string;
  onRetry?: () => void;
};

const ACTIVITY_PAGE_SIZE = 100;

export function ActivityView({ project, events, syncError, onRetry }: ActivityViewProps) {
  const [person, setPerson] = useState('');
  const [chapter, setChapter] = useState('');
  const [action, setAction] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedPath, setSavedPath] = useState('');
  const [message, setMessage] = useState('');
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [requestedPage, setRequestedPage] = useState(0);

  const cutoff = showAllActivity ? undefined : project?.startedAt;
  const filtered = useMemo(() => filterActivityEvents(events, { person, chapter, action }, cutoff), [events, person, chapter, action, cutoff]);
  const lastPage = Math.max(0, Math.ceil(filtered.length / ACTIVITY_PAGE_SIZE) - 1);
  const page = Math.min(requestedPage, lastPage);
  const start = page * ACTIVITY_PAGE_SIZE;
  const visible = filtered.slice(start, start + ACTIVITY_PAGE_SIZE);
  const emptyMessage = events.length === 0
    ? 'No activity has been recorded yet.'
    : person || chapter || action ? 'No activity matches these filters.'
    : 'No activity has been recorded for the current project period. Select Show all retained activity to see older entries.';
  const activeError = syncError ?? '';

  const exportActivity = async () => {
    if (!window.editorialTracker) { setMessage('Activity export is available in the desktop app.'); return; }
    setBusy(true); setMessage('');
    try {
      const result = await window.editorialTracker.saveLocalExport(`book-editorial-tracker-activity-${new Date().toISOString().slice(0, 10)}.csv`, activityEventsToCsv(filtered));
      if (result.cancelled) { setMessage('Export cancelled.'); return; }
      setSavedPath(result.filePath ?? '');
      setMessage(result.filePath ? `Saved to ${result.filePath}` : 'Activity export saved.');
    } catch { setMessage('Nothing was saved. Choose a destination and try again.'); }
    finally { setBusy(false); }
  };

  return <div className="mx-auto max-w-5xl p-4 sm:p-6">
    <div className="flex flex-wrap justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold">Activity</h1>
        <p className="text-sm text-gray-500">Tracker changes, newest first.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button disabled={busy} className="text-sm text-indigo-700 disabled:opacity-50" onClick={exportActivity}>{busy ? 'Saving...' : 'Export activity CSV'}</button>
        <button onClick={() => { setShowAllActivity(value => !value); setRequestedPage(0); }} className="text-sm text-indigo-700">
          {showAllActivity ? 'Hide old activity' : 'Show all retained activity'}
        </button>
        {savedPath && <button className="text-sm text-indigo-700" onClick={() => window.editorialTracker?.openFolderForFile(savedPath)}>Open folder</button>}
      </div>
    </div>
    <div className="mt-4 flex flex-wrap items-end gap-3">
      <label className="text-xs font-medium text-slate-700">Person<input placeholder="Editor name" value={person} onChange={event => { setPerson(event.target.value); setRequestedPage(0); }} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-focus" /></label>
      <label className="text-xs font-medium text-slate-700">Chapter<input placeholder="CH04" value={chapter} onChange={event => { setChapter(event.target.value); setRequestedPage(0); }} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-focus" /></label>
      <label className="text-xs font-medium text-slate-700">Action<input placeholder="stage record" value={action} onChange={event => { setAction(event.target.value); setRequestedPage(0); }} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-focus" /></label>
      {(person || chapter || action) && (
        <button type="button" onClick={() => { setPerson(''); setChapter(''); setAction(''); setRequestedPage(0); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
          Clear filters
        </button>
      )}
    </div>
    {(error || activeError) && <p className="mt-3 text-sm text-red-700" role="alert">{error || activeError}{!error && activeError && onRetry && <button onClick={onRetry} className="ml-2 font-medium underline">Try again</button>}</p>}
    <p className={message ? 'mt-3 text-sm wrap-anywhere text-gray-700' : 'sr-only'} role="status">{message}</p>
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <p role="status" className="text-sm text-slate-600">
        {filtered.length ? `Showing ${(start + 1).toLocaleString()}–${(start + visible.length).toLocaleString()} of ${filtered.length.toLocaleString()} activity records` : emptyMessage}
      </p>
      {lastPage > 0 && <div role="group" aria-label="Activity pages" className="flex flex-wrap gap-2">
        <button type="button" aria-disabled={page === 0} onClick={() => setRequestedPage(Math.max(0, page - 1))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-indigo-700 aria-disabled:opacity-50">Previous page</button>
        <button type="button" aria-disabled={page === lastPage} onClick={() => setRequestedPage(Math.min(lastPage, page + 1))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-indigo-700 aria-disabled:opacity-50">Next page</button>
      </div>}
    </div>
    {visible.length > 0 && <ul className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
      {visible.map(event => {
        const chapters = [event.chapterId, ...(event.chapterIds ?? [])].filter(Boolean);
        return <li key={event.id} className="min-w-0 p-4">
          <p className="max-w-[62ch] break-words [overflow-wrap:anywhere] font-medium text-slate-900 text-pretty">{event.summary}</p>
          {chapters.length > 0 && <p className="mt-1 max-w-[75ch] break-words [overflow-wrap:anywhere] text-xs text-slate-600 text-pretty">Affected chapters: {chapters.join(', ')}</p>}
          <p className="mt-1 break-words text-xs text-slate-600">{event.actorEmail} · {event.clientAt ? new Date(event.clientAt).toLocaleString() : 'Time pending'}</p>
        </li>;
      })}
    </ul>}
  </div>;
}

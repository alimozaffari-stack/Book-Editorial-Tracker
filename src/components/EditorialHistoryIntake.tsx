import { ChangeEvent, useState } from 'react';
import { Chapter, ProjectState } from '../types';
import { confirmHistoryResolution, exportHistory, historyTemplate, HistoryRow, planHistory } from '../domain/editorialHistoryCsv';

export function EditorialHistoryIntake({ project, chapters, actor, onSave }: { project: ProjectState; chapters: Chapter[]; actor: string; onSave: (chapter: Chapter) => Promise<unknown> }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [confirmed, setConfirmed] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [reviewedProject, setReviewedProject] = useState('');
  const [message, setMessage] = useState('');
  const save = async (filename: string, text: string) => {
    if (!window.editorialTracker) { setMessage('Downloads require the desktop application.'); return; }
    const result = await window.editorialTracker.saveLocalExport(filename, text);
    if (!result.cancelled) setMessage(`Saved to ${result.filePath}`);
  };
  const select = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setMessage('Choose a file under 5 MiB.'); return; }
    setRows(planHistory(await file.text(), project, chapters)); setReviewedProject(project.generationId); setConfirmed([]); setMessage('');
  };
  const apply = async () => {
    if (!rows) return;
    const selected = rows.filter(row => row.outcome === 'update' || (row.outcome === 'review' && confirmed.includes(row.line)));
    setBusy(true); let saved = 0;
    try {
      if (project.generationId !== reviewedProject) throw new Error('Project changed after review.');
      for (const row of selected) {
        const live = chapters.filter(c => c.id === row.chapter?.id);
        if (live.length !== 1 || live[0].contributorName !== row.chapter?.contributorName || (live[0].dataRevision ?? 0) !== (row.chapter?.dataRevision ?? 0)) throw new Error('Chapter changed after review.');
      }
      const grouped = new Map<string, Chapter>();
      for (const row of selected.filter(r => r.chapter && r.changes)) {
        const current = grouped.get(row.chapter!.id) ?? row.chapter!;
        const resolution = row.outcome === 'review' ? confirmHistoryResolution(row, actor, new Date().toISOString()) : undefined;
        grouped.set(current.id, { ...current, ...row.changes, ...(resolution ? { historyResolutions: [...(current.historyResolutions ?? []), resolution] } : {}) });
      }
      for (const chapter of grouped.values()) { await onSave(chapter); saved++; }
      setRows(null); setMessage(`Saved ${saved} reviewed chapter updates. Re-import to verify unchanged rows.`);
    } catch { setRows(null); setMessage(`Stopped after ${saved} chapter updates. A chapter changed or saving failed; reload and review again.`); }
    finally { setBusy(false); }
  };
  const eligible = rows?.filter(row => row.outcome === 'update' || (row.outcome === 'review' && confirmed.includes(row.line))).length ?? 0;
  return <section className="mt-4 rounded-xl border bg-white p-5"><h2 className="font-medium">Editorial history CSV (version 1)</h2>
    <p className="mt-1 text-sm text-gray-600">This separate format updates existing chapters only. Blank means unknown. Each proposed No to Yes change requires individual confirmation and a source; all other conflicting values remain blocked. Stage records require a project backup.</p>
    <p className="mt-2 text-sm text-gray-600">Use format_version 1 and project_id {project.generationId}. Stages: initial-manuscript, feedback-sent, revision-01, final-manuscript, publisher-submission, typeset-submission. Status is Yes, No, or blank; dates use YYYY-MM-DD. For each No to Yes resolution, evidence must be an HTTPS or project-relative source reference.</p>
    <div className="mt-3 flex flex-wrap gap-3"><button onClick={() => save('editorial-history-v1-template.csv', historyTemplate)} className="rounded-lg border px-4 py-2 text-sm">Download history template</button><button onClick={() => save('editorial-history-v1.csv', exportHistory(project, chapters))} className="rounded-lg border px-4 py-2 text-sm">Export supported history</button><label className="rounded-lg border px-4 py-2 text-sm cursor-pointer">Choose history CSV<input type="file" accept=".csv,text/csv" className="hidden" onChange={select} /></label></div>
    {rows && <div className="mt-4"><p className="text-sm">Review each field and source. Tick only a No to Yes change you have verified. A tick does not assert that the earlier value was false; it records your decision and its source. Other conflicts and invalid rows are blocked.</p><div className="max-h-72 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Row</th><th>Chapter / stage</th><th>Outcome</th><th>Field changes</th></tr></thead><tbody>{rows.map(row => <tr key={row.line} className="border-t align-top"><td>{row.line}</td><td>{row.id} / {row.stage}</td><td>{row.outcome}</td><td>{row.details.join(' ')}{row.outcome === 'review' && <label className="block mt-2 font-medium"><input type="checkbox" disabled={busy} checked={confirmed.includes(row.line)} onChange={event => setConfirmed(current => event.target.checked ? [...current, row.line] : current.filter(line => line !== row.line))} /> I confirm {row.resolution?.field}: No to Yes, using source {row.resolution?.source}</label>}</td></tr>)}</tbody></table></div><div className="mt-3 flex gap-3"><button disabled={busy || !eligible} onClick={apply} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50">Apply {eligible} eligible rows</button><button disabled={busy} onClick={() => setRows(null)}>Cancel</button></div></div>}
    {message && <p role="status" className="mt-3 text-sm">{message}</p>}
  </section>;
}

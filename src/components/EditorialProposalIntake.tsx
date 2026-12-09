import {useState} from 'react';
import type {Chapter,ProjectState} from '../types';
import {planProposal,type ProposalRow} from '../domain/editorialProposal';

const labels = {manuscriptReadiness:'File preparation (legacy readiness field)', editorialNextAction:'Next editorial action',editorialActionNote:'Introduction work note'};
export function EditorialProposalIntake({project,chapters,onSave}:{project:ProjectState;chapters:Chapter[];onSave:(chapter:Chapter)=>Promise<unknown>}) {
  const [preview,setPreview] = useState<{project:string;rows:ProposalRow[]}|null>(null);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  async function load(file:File) {
    setPreview(null); setMessage(''); setBusy(true);
    try {
      if (file.size>1024*1024) throw new Error('Choose a proposal under 1 MiB.');
      const rows = planProposal(JSON.parse(await file.text()), project.generationId, chapters);
      setPreview({project:project.generationId,rows});
    } catch(error) {setMessage(error instanceof Error ? error.message : 'Cannot read proposal.');}
    finally {setBusy(false);}
  }
  async function apply(row:ProposalRow) {
    if (!preview || row.outcome!=='update') return;
    setBusy(true);
    try {
      const matches = chapters.filter(ch=>ch.id===row.chapter.id);
      const current = matches[0];
      if (matches.length!==1 || current.contributorName!==row.chapter.contributorName || preview.project!==project.generationId ||
          current[row.field]!==row.chapter[row.field] || (current.dataRevision??0)!==(row.chapter.dataRevision??0)) {
        throw new Error('The reviewed chapter changed. Reload the proposal.');
      }
      const note = row.field==='editorialNextAction' ? {editorialActionNote:row.evidence} : {};
      await onSave({...current,[row.field]:row.value,...note});
      setPreview({...preview,rows:preview.rows.map(r=>r===row ? {...r,outcome:'unchanged'} : r)});
      setMessage('Saved '+row.chapter.id+'.');
    } catch(error) {setPreview(null);setMessage(error instanceof Error ? error.message : 'Save conflict. Reload the proposal.');}
    finally {setBusy(false);}
  }
  return <section className="mt-4 rounded-xl border bg-white p-5"><h2 className="font-medium">Review editorial upgrade proposal</h2>
    <p className="my-2 text-sm">Check the source for each proposed change. Each confirmation saves one chapter. You can change the decision later in Chapters.</p>
    <label>Choose editorial proposal <input disabled={busy} type="file" accept=".json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void load(file);}} /></label>
    {preview?.project===project.generationId && <ul>{preview.rows.map(row=><li className="my-2 border-t pt-2 text-sm" key={row.chapter.id+row.field}>
      <strong>{row.chapter.id} · {labels[row.field]}</strong> <span>{row.chapter[row.field]??'Unrecorded'} → {row.value} ({row.outcome})</span>
      <p>{row.evidence}</p>{row.outcome==='update' && <button disabled={busy} className="text-indigo-700 underline" onClick={()=>apply(row)}>Apply {row.chapter.id}</button>}
    </li>)}</ul>}{message && <p role="status">{message}</p>}</section>;
}

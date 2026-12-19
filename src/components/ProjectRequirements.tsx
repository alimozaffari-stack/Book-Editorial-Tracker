import { useState } from 'react';
import type { PublisherRequirement } from '../types';
import { validateRequirements } from '../domain/publisherRequirements';

export function ProjectRequirements({ requirements, revision, editable, save, onDirtyChange }: {
  requirements: PublisherRequirement[]; revision: number; editable: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  save: (requirements: PublisherRequirement[], revision: number) => Promise<void>;
}) {
  const [draft,setDraft] = useState<{ text:string; revision:number } | undefined>(undefined);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function submit() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const rows = draft.text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(label=>({
        id: requirements.find(r=>r.label.toLowerCase()===label.toLowerCase())?.id ?? crypto.randomUUID(), label
      }));
      await save(validateRequirements(rows), draft.revision);
      onDirtyChange?.(false);
      setDraft(undefined);
      setError('');
    } catch (e) {setError(e instanceof Error ? e.message : 'Could not save requirements.');}
    finally {setBusy(false);}
  }
  return <section className="mt-6 rounded-xl border bg-white p-5" aria-label="Publisher requirements">
    <h2 className="text-lg font-semibold">Publisher requirements</h2>
    {draft ? <div className="mt-3 space-y-2">
      <label className="block">Requirements, one per line<textarea value={draft.text} disabled={busy} onChange={e=>{
        onDirtyChange?.(e.target.value !== requirements.map(r=>r.label).join('\n'));
        setDraft({...draft,text:e.target.value});
      }} rows={5} className="mt-1 block w-full rounded border p-2" placeholder={'Updated abstract\nContributor bio\nFigure permissions'} /></label>
      <p className="text-sm text-gray-600">New or renamed requirements need assessment in each chapter.</p>
      <button disabled={busy} onClick={submit} className="rounded bg-indigo-700 px-3 py-2 text-white">Save requirements</button>
      <button disabled={busy} className="ml-3" onClick={()=>{onDirtyChange?.(false);setDraft(undefined);setError('');}}>Cancel</button>
    </div> : <><p className="my-2 text-pretty text-sm">{requirements.map(r=>r.label).join(' · ') || 'No requirements configured for this project.'}</p>
    {editable && <button className="rounded border px-3 py-2" onClick={()=>setDraft({text:requirements.map(r=>r.label).join('\n'),revision})}>Edit publisher requirements</button>}</>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

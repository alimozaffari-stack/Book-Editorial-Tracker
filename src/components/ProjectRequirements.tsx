import { askEditor, useDraftProtection } from './useDecision';
import { useState } from 'react';
import type { PublisherRequirement } from '../types';
import { validateRequirements } from '../domain/publisherRequirements';

export function ProjectRequirements({ requirements, revision, editable, save }: {
  requirements: PublisherRequirement[]; revision: number; editable: boolean;
  save: (requirements: PublisherRequirement[], revision: number) => Promise<void>;
}) {
  const [draft,setDraft] = useState<{ text:string; original:string; revision:number } | undefined>(undefined);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const dirty = !!draft && draft.text !== draft.original;
  useDraftProtection(dirty || busy);
  async function cancel() {
    if (busy || (dirty && !await askEditor('Discard the unsaved publisher requirements? Saved requirements will stay in the book.'))) return;
    setDraft(undefined);
    setError('');
  }
  async function submit() {
    if (!draft || busy || !editable) return;
    setBusy(true);
    try {
      const rows = draft.text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(label=>({
        id: requirements.find(r=>r.label.toLowerCase()===label.toLowerCase())?.id ?? crypto.randomUUID(), label
      }));
      await save(validateRequirements(rows), draft.revision);
      setDraft(undefined);
      setError('');
    } catch (e) {setError(e instanceof Error ? e.message : 'Could not save requirements.');}
    finally {setBusy(false);}
  }
  return <section className="mt-6 rounded-xl border bg-white p-5" aria-label="Publisher requirements">
    <h2 className="text-lg font-semibold">Publisher requirements</h2>
    {draft ? <div data-requirements data-review-dirty={dirty || busy} data-recording={busy} className="mt-3 space-y-2">
      {!editable && <p role="alert" className="recovery-notice border p-3">Editing stopped. Copy your requirements before leaving. Reopen the project when you have editing access.</p>}
      {dirty && <p role="status">Unsaved publisher requirements</p>}
      <label className="block">Requirements, one per line<textarea value={draft.text} readOnly={!editable} disabled={busy} onChange={e=>{
        setDraft({...draft,text:e.target.value});
      }} rows={5} className="mt-1 block w-full rounded border p-2" placeholder={'Updated abstract\nContributor bio\nFigure permissions'} /></label>
      <p className="text-sm text-gray-600">Use “Figure permissions” or “Image permissions” for the image list link, and “Index” for indexing terms. Use only one image rule. A general “Permissions” rule stays separate. New or renamed requirements need assessment in each chapter.</p>
      <button disabled={busy || !editable} onClick={submit} className="rounded bg-indigo-700 px-3 py-2 text-white">Save requirements</button>
      <button disabled={busy} className="ml-3" onClick={cancel}>Cancel</button>
    </div> : <><p className="my-2 text-pretty text-sm">{requirements.map(r=>r.label).join(' · ') || 'No requirements configured for this project.'}</p>
    {editable && <button className="rounded border px-3 py-2" onClick={()=>{
      const text = requirements.map(r=>r.label).join('\n');
      setDraft({text,original:text,revision});
    }}>Edit publisher requirements</button>}</>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

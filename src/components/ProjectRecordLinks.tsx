import { askEditor, useDraftProtection } from './useDecision';
import { useState, type FormEvent } from 'react';
import { MAX_PROJECT_RECORD_LINKS, validateProjectRecordLinks } from '../../electron/project-record-links.mjs';
import type { ProjectRecordLink } from '../types';

const kindNames: Record<ProjectRecordLink['kind'], string> = {
  proposal: 'Proposal',
  contract: 'Contract',
  amendment: 'Amendment',
  correspondence: 'Correspondence · Dispatch unverified',
  sent: 'Confirmed sent message',
};

interface Props {
  links: readonly ProjectRecordLink[];
  revision: number;
  editable: boolean;
  onSave: (links: readonly ProjectRecordLink[], expectedRevision: number) => Promise<void>;
  onPick?: () => Promise<string | undefined>;
  onOpen?: (link: ProjectRecordLink) => Promise<void>;
}

export function ProjectRecordLinks({ links, revision, editable, onSave, onPick, onOpen }: Props) {
  const [draft, setDraft] = useState<ProjectRecordLink | undefined>(undefined);
  const [draftRevision, setDraftRevision] = useState(revision);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const [original,setOriginal] = useState<ProjectRecordLink | undefined>(undefined);
  const dirty = !!draft && (draft.label !== (original?.label ?? '') ||
    draft.reference !== (original?.reference ?? '') || draft.kind !== (original?.kind ?? 'proposal'));
  useDraftProtection(dirty || busy);

  function startEdit(link?: ProjectRecordLink) {
    setError('');
    setStatus('');
    setOriginal(link);
    setDraftRevision(revision);
    setDraft(link ?? { id: crypto.randomUUID(), kind: 'proposal', label: '', reference: '' });
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setStatus('');
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The record action could not be completed.'); }
    finally { setBusy(false); }
  }

  function saveRecord(event: FormEvent) {
    event.preventDefault();
    if (!editable || !draft || busy) return;
    void run(async () => {
      const next = { ...draft, label: draft.label.trim(), reference: draft.reference.trim() };
      const records = links.some(link => link.id === draft.id)
        ? links.map(link => link.id === draft.id ? next : link)
        : [...links, next];
      await onSave(validateProjectRecordLinks(records), draftRevision);
      setDraft(undefined);
      setStatus('Record saved.');
    });
  }

  return <section aria-labelledby="project-records-heading" className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="project-records-heading" className="text-lg font-semibold text-gray-900">Project record links</h2>
      {editable && !draft && links.length < MAX_PROJECT_RECORD_LINKS && <button type="button" onClick={() => startEdit()} disabled={busy} className="rounded-lg border px-3 py-2 text-sm font-medium">Add record</button>}
    </div>
    <p className="mt-2 max-w-[60ch] text-pretty text-sm text-gray-600">Attach a document from your computer or paste a web link. Documents chosen outside the project are copied into its Contract and proposal folder when selected. People with access to that folder can read the copy.</p>
    {links.length ? <ul className="mt-3 divide-y divide-gray-200">
      {links.map(link => <li key={link.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium text-gray-900">{link.label}</p>
          {link.dispatch && <p className="text-sm">{link.dispatch.archived ? 'Archived · Deleted chapter ' : 'Chapter '}{link.dispatch.chapterId} · {link.dispatch.sentOn}</p>}
          <p className="text-xs text-gray-600">{kindNames[link.kind]} · {/^https:\/\//i.test(link.reference) ? 'HTTPS link' : 'Project file'}</p>
        </div>
        <div className="flex gap-2 text-sm">
          {onOpen && <button type="button" aria-label={`Open ${link.label}`} disabled={busy} className="rounded-lg border px-3 py-2" onClick={() => void run(() => onOpen(link))}>Open</button>}
          {editable && !draft && !link.dispatch && <button type="button" aria-label={`Edit ${link.label}`} disabled={busy} className="rounded-lg border px-3 py-2" onClick={() => startEdit(link)}>Edit</button>}
          {editable && !draft && link.dispatch && <button type="button" disabled={busy} className="rounded-lg border px-3 py-2" onClick={async()=>{
            if (await askEditor('Remove this confirmed dispatch reference? The linked file will remain.', 'Remove reference'))
              void run(async()=>{ await onSave(links.filter(item=>item.id!==link.id),revision); setStatus('Dispatch reference removed.'); });
          }}>Remove reference</button>}
        </div>
      </li>)}
    </ul> : <p className="mt-3 text-sm text-gray-600">No records linked.</p>}
    {draft && <form data-review-dirty={dirty || busy} data-recording={busy} data-record-link onSubmit={saveRecord} className="mt-4 space-y-3 rounded-lg border border-gray-200 p-4 text-sm">
      {!editable && <p role="alert">Editing stopped. Copy the label and link before leaving.</p>}
      {dirty && <p role="status">Unsaved record link</p>}
      <fieldset disabled={busy || !editable} className="space-y-3">
        <label className="block font-medium">Record type
          <select value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value as ProjectRecordLink['kind'] })} className="mt-1 block w-full rounded border border-gray-300 p-2">
            {Object.entries(kindNames).filter(([kind])=>kind!=='sent').map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
          </select>
        </label>
        <label className="block font-medium">Record name
          <input required value={draft.label} onChange={event => setDraft({ ...draft, label: event.target.value })} maxLength={160} className="mt-1 block w-full rounded border border-gray-300 p-2" />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-60 flex-1 font-medium">Document or HTTPS link
            <input required value={draft.reference} onChange={event => setDraft({ ...draft, reference: event.target.value })} maxLength={2048} className="mt-1 block w-full rounded border border-gray-300 p-2" />
          </label>
          {onPick && <button type="button" className="rounded-lg border px-3 py-2" onClick={() => void run(async () => {
            const reference = await onPick();
            if (reference) setDraft({ ...draft, reference, label: draft.label || reference.split('/').pop() || '' });
          })}>Attach file from computer…</button>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white">Save record</button>
          {links.some(link => link.id === draft.id) && <button type="button" className="rounded-lg border px-3 py-2 text-red-800" onClick={async () => {
            if (!await askEditor(`Remove the link to “${draft.label}”?`, "Remove link")) return;
            void run(async () => {
              await onSave(links.filter(link => link.id !== draft.id), draftRevision);
              setDraft(undefined);
              setStatus('Record link removed.');
            });
          }}>Remove link</button>}
        </div>
      </fieldset>
      <button type="button" disabled={busy} className="rounded-lg border px-3 py-2" onClick={async () => {
        if (dirty && !await askEditor('Discard the unsaved record link? Attached files will stay in the project folder.')) return;
        setDraft(undefined);
        setError('');
      }}>{editable ? 'Cancel' : 'Close draft'}</button>
    </form>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {status && <p role="status" className="mt-3 text-sm text-emerald-700">{status}</p>}
  </section>;
}

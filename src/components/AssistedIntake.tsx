import { useLayoutEffect, useRef, useState } from 'react';
import type { Chapter } from '../types';
import { intakeConflict, planIntake } from '../domain/assistedIntake';
import { markProjectFileInspected, ProjectImportPlan, ProjectImportResult, setProjectEntrySelected, updateProjectInspectedRecord } from '../domain/projectImportPlan';
import { inspectDocx } from '../utils/docxInspection';
import { askEditor, useDraftProtection } from './useDecision';
import { IsoDate } from './EditorialDate';

type Props = {
  chapters: Chapter[]; revision: number; actor: string; canEdit: boolean; busy: boolean;
  apply: (plan: ProjectImportPlan) => Promise<ProjectImportResult>;
  onViewChapters: () => void;
};
const primary = 'rounded-lg bg-accent px-4 py-2 font-semibold text-white disabled:opacity-50';
const secondary = 'rounded-lg border border-gray-300 px-4 py-2 font-medium disabled:opacity-50';

export function AssistedIntake({chapters,revision,actor,canEdit,busy,apply,onViewChapters}:Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef(false);
  const [plan,setPlan] = useState<ProjectImportPlan | undefined>(undefined);
  const [phase,setPhase] = useState<'idle'|'choosing'|'inspecting'|'saving'>('idle');
  const [message,setMessage] = useState('');
  const [dirty,setDirty] = useState(false);
  const [notice,setNotice] = useState('');
  const [receipt, setReceipt] = useState('');
  const receiptRef = useRef<HTMLParagraphElement>(null);
  const [folder, setFolder] = useState('');
  const [folderConfirmed, setFolderConfirmed] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const selected = plan?.entries.filter(e=>e.selected).length ?? 0;
  const stale = plan && plan.intakeRevision !== revision;
  const available=useRef(true);
  available.current=canEdit && !stale;
  const disabled = busy || phase !== 'idle' || !canEdit || stale;
  const pending = plan?.entries.filter(e=>e.disposition==='Ready' && !e.inspected) ?? [];
  useDraftProtection(dirty || phase==='saving');
  useLayoutEffect(() => {
    if (receipt) receiptRef.current?.focus();
  }, [receipt]);

  async function choose() {
    if (disabled || !window.editorialTracker) return;
    setPhase('choosing');
    setNotice('');
    setReceipt('');
    setRemaining(0);
    try {
      const picked = await window.editorialTracker.chooseIntakeFolder();
      if (!picked || !dialog.current) return;
      const { folder, files } = picked;
      if (!files.length) { setNotice('No Word documents found directly in ' + folder + '. Choose the folder that contains your manuscripts.'); return; }
      setFolder(folder);
      setFolderConfirmed(false);
      setPlan(planIntake(files,chapters,revision));
      setMessage('Review the matches before inspecting Word content. Nothing has been saved.');
      dialog.current.showModal();
    } catch { setNotice('Choose a local folder without links, with at most 50 Word documents.'); }
    finally { setPhase('idle'); }
  }

  async function close(viewChapters = false) {
    if (phase!=='idle' || (dirty && !await askEditor('Discard the intake selections and date changes? Your manuscripts will stay in place.'))) return;
    dialog.current?.close();
    setPlan(undefined);
    setDirty(false);
    if (viewChapters) onViewChapters();
  }

  async function inspect() {
    if (disabled || !folderConfirmed || !plan || !window.editorialTracker) return;
    cancel.current=false;
    setPhase('inspecting');
    let next=plan;
    let failed=0;
    try {
      for (const entry of pending) {
        if (cancel.current || !available.current || !dialog.current?.open) break;
        const name=entry.file.relativePath;
        setMessage('Inspecting '+name);
        try {
          const file=await window.editorialTracker.readIntakeDocx(entry.intakeToken!);
          const result=await inspectDocx(file.bytes);
          next=markProjectFileInspected(next,name,file,result,chapters,actor);
        } catch {
          failed++;
          next={...next,entries:next.entries.map(e=>e===entry ? {...e, disposition:'Needs review', message:'Could not verify this file. Check the original and choose the folder again.'}:e)};
        }
        setPlan(next);
      }
      setMessage(cancel.current ? 'Inspection stopped. Finish inspection before saving.' :
        (failed ? failed+' could not be inspected. ' : '')+'Confirm each chapter, stage and date. Dates start from Word or file metadata.');
    } finally { setPhase('idle'); }
  }

  async function save() {
    if (!plan || disabled || !folderConfirmed || !selected || pending.length) return;
    setPhase('saving');
    setMessage('Checking sources and saving the selected records…');
    try {
      const result=await apply(plan);
      let linked=false;
      try {
        linked=!!await window.editorialTracker?.linkIntakeDocuments(plan.entries.filter(e=>e.selected).map(e=>e.intakeToken!));
      } catch { /* The book is already saved. Do not suggest retrying the import. */ }
      setReceipt('Saved '+result.stageRecordsAdded+' stage record'+(result.stageRecordsAdded===1?'':'s')+' across '+result.chaptersChanged+' chapter'+(result.chaptersChanged===1?'':'s')+'. '+
        (linked ? 'Review them in Stage history.' : 'The book is saved, but local links are unavailable. Keep the originals and use their filenames in Stage history to find them manually.'));
      setRemaining(plan.entries.length - selected);
      dialog.current?.close();
      setDirty(false);
      setPlan(undefined);
    } catch {
      setMessage('Save stopped. Check editing access, the current book and source files. Review Stage history before retrying with a fresh folder scan.');
    } finally { setPhase('idle'); }
  }

  return <section className="my-5 rounded-xl border border-gray-200 bg-white p-5 text-sm">
    <h2 className="text-lg font-semibold">Assisted chapter intake</h2>
    <p className="my-2 max-w-[76ch]">Match Word files to existing chapters by ID, full title and stage. Use names like <strong>CH01 Harbour economies initial.docx</strong> or <strong>CH01 Harbour economies revision 1.docx</strong>.</p>
    <p className="mb-3">Choose one folder with up to 50 Word files. The Windows picker may hide the files inside it. Open the correct folder and click <strong>Select Folder</strong> to list the manuscripts here.</p>
    <button id="incoming-picker" className={primary} disabled={disabled || !chapters.length} onClick={choose}>Choose incoming manuscripts</button>
    <div role="status" className="mt-2">
      {notice && <p>{notice}</p>}
      {receipt && <p ref={receiptRef} tabIndex={-1} className="mb-2 rounded-lg border border-green-700 bg-green-50 p-3 font-semibold text-green-950">{receipt}</p>}
      {remaining > 0 && <p>{remaining} files stayed out of the batch. Resolve any holds and check Stage history before attaching a confirmed new file manually.</p>}
      {!canEdit ? <p>Editing access is required.</p> : !chapters.length && <p>Add chapters or import the chapter list first.</p>}
    </div>
    {remaining > 0 && <button type="button" className={secondary} onClick={onViewChapters}>Open Chapters for manual intake</button>}
    <dialog ref={dialog} aria-labelledby="incoming-title" className="m-auto max-h-[90vh] w-[min(94vw,60rem)] rounded-xl bg-white text-sm shadow-xl backdrop:bg-black/40"
      onCancel={e=>{e.preventDefault();void close();}}>
      {plan && <div className="flex max-h-[88vh] flex-col">
        <header className="border-b p-4">
          <h2 id="incoming-title" className="text-lg font-semibold">Review incoming manuscripts</h2>
          <p className="mt-1 break-all"><strong>Selected folder</strong> · {folder}</p>
          {pending.length > 0 && <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" checked={folderConfirmed} disabled={disabled} onChange={e=>setFolderConfirmed(e.target.checked)} />
            Use this folder for the current book
          </label>}
          <p className="mt-2" role="status">{!canEdit ? 'Editing stopped. Your review is still visible.' : stale ? 'The book changed. Close and choose the folder again.' : message}</p>
        </header>
        <div className="min-h-0 overflow-y-auto px-5">
          {plan.entries.map(e=>{
            const name=e.file.relativePath;
            const conflict=e.record && intakeConflict(e,plan,chapters);
            const ready=e.disposition==='Ready';
            return <article key={e.intakeToken} className="border-b py-4">
              <h3 id={'incoming-file-'+e.intakeToken} className="font-semibold break-all">{name}</h3>
              {e.proposal && <p id={'incoming-stage-'+e.intakeToken} className="my-1">{e.chapterId} · {chapters.find(c=>c.id===e.chapterId)?.title} · {e.proposal.stage==='revision' ? 'Revision '+e.proposal.roundNumber : 'Initial manuscript'}</p>}
              {(!ready || !e.record || conflict) && <p className="text-gray-700">{ready && !conflict ? '' : 'On hold · '}{conflict || e.message}</p>}
              {(!ready || conflict) && <p className="mt-1">Resolve the issue above first. Use <strong>Attach Word document</strong> only for a confirmed new record after checking Stage history.</p>}
              {e.record && ready && <div className="mt-2 flex flex-wrap items-center gap-4">
                <IsoDate label="Received on" value={e.record.effectiveOn ?? ''} disabled={disabled || !!pending.length} onChange={effectiveOn=>{
                  setDirty(true);
                  setPlan(updateProjectInspectedRecord(plan,name,{effectiveOn}));
                }}/>
                <span>{e.record.wordCount} words</span>
                <label className="flex items-center gap-2 py-2"><input type="checkbox" disabled={disabled || !!conflict || !!pending.length}
                  aria-describedby={`incoming-file-${e.intakeToken} incoming-stage-${e.intakeToken}`}
                  checked={e.selected} onChange={ev=>{setDirty(true);setPlan(setProjectEntrySelected(plan,name,ev.target.checked));}}/>
                  Include this file in {e.chapterId} · {chapters.find(c=>c.id===e.chapterId)?.title}</label>
              </div>}
            </article>;
          })}
        </div>
        <footer className="shrink-0 space-y-2 border-t bg-surface-subtle p-4">
          <p role="status" className="font-semibold">
            {phase==='saving' ? 'Saving the selected records…' : pending.length
              ? 'Nothing saved. Confirm the folder and inspect the matches first.'
              : selected ? `${selected} selected · Unsaved. Click Save selected records to add them to the book.`
              : 'Nothing saved. Tick Include this file for each manuscript you want to save.'}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-3">
          {phase==='inspecting' ? <button className={secondary} onClick={()=>{cancel.current=true;}}>Stop inspection</button>
            : <button className={secondary} disabled={phase!=='idle'} onClick={()=>void close()}>Close intake</button>}
          {!pending.length && plan.entries.every(e=>e.disposition!=='Ready' || intakeConflict(e,plan,chapters)) &&
            <button className={secondary} disabled={phase!=='idle'} onClick={()=>void close(true)}>Open Chapters for manual intake</button>}
          {pending.length ? <button className={primary} onClick={inspect} disabled={disabled || !folderConfirmed}>Inspect matched files ({pending.length})</button>
            : <button className={primary} onClick={save} disabled={disabled || !folderConfirmed || !selected}>
              {phase==='saving' ? 'Saving records…' : `Save selected records (${selected})`}
            </button>}
          </div>
        </footer>
      </div>}
    </dialog>
  </section>;
}

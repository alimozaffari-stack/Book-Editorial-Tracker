import { useEffect, useMemo, useRef, useState } from 'react';
import { QuickHelp } from './ProjectHelpView';
import { ChapterDate, displayDate } from './EditorialDate';
import { feedbackDateForHistory } from '../utils/submissionUtils';
import { askEditor as ask, leaveReview, useDraftProtection } from './useDecision';
import type { Chapter, EmailDraftInput, ProjectRecordLink, ProjectState } from '../types';
import { correspondenceFor, fillTemplate, loadTemplate, saveTemplate, projectBrief, recordSent, renderBrief, templates } from '../domain/editorialTools';
import { isPublisherEligible } from '../domain/publisherAcceptance';
import { canExcludeImages, editDecision, linkedRules, type DecisionLinks } from '../domain/publisherRequirements';
import { changeCheck, checkLabels, type BriefCheck } from '../domain/editorialTools';
import { MAX_PROJECT_RECORD_LINKS } from '../../electron/project-record-links.mjs';

export interface EditorialAccess {
  project: ProjectState;
  revision: number;
  editable: boolean;
  ownershipLost?:boolean;
  saveCheck?: (chapter: Chapter, revision: number) => Promise<void>;
  save: (links: readonly ProjectRecordLink[], revision: number) => Promise<void>;
  pick?: () => Promise<string | undefined>;
  exportFile: (name: string, text: string, mime: string) => Promise<{cancelled: boolean}>;
}
type Props = EditorialAccess & { chapters: Chapter[] };
const button = 'rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-accent disabled:opacity-50';
const primary = 'rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const field = 'mt-1 block w-full min-w-0 rounded-md border border-gray-300 bg-white p-2 font-normal';
const dateToday = () => {
  const now = new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
};

export function EditorialTools(props: Props) {
  const [open,setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={trigger} type="button" className="brief-trigger" onClick={e=>{
      e.currentTarget.focus({preventScroll:true});
      setOpen(true);
    }}>Project status brief</button>
    {open && <ReviewDialog {...props} close={()=>{
      setOpen(false);
      trigger.current?.focus({preventScroll:true});
    }} />}
  </>;
}

function ReviewDialog({project,revision,editable,ownershipLost,saveCheck,exportFile,chapters,close}: Props & {close: ()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const lastOpen = useRef(-1);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [copyMessage,setCopyMessage] = useState('');
  function nextOpen() {
    const options = Array.from(dialog.current?.querySelectorAll<HTMLSelectElement>('select[data-requirement]:enabled') ?? [])
      .filter(item=>!item.value || item.value==='required');
    const next = options.find(item=>Number(item.dataset.requirement)>lastOpen.current) ?? options[0];
    if (!next && changeCount) saveButton.current?.focus();
    if (!next) return setMessage(changeCount ? 'No open requirements remain in this chapter. Save or cancel before continuing.' : 'No open requirements left to edit.');
    lastOpen.current = Number(next.dataset.requirement);
    next.focus({preventScroll:true});
    next.scrollIntoView({block:'center'});
  }
  const rules = linkedRules(project.publisherRequirements ?? []);
  const {image,index:indexRule} = rules;
  const brief = useMemo(()=>projectBrief(project,chapters,revision),[project,chapters,revision]);
  type Changes = Record<number, BriefCheck['status']>;
  type Snapshot = {chapter:Chapter; links:DecisionLinks; changes:Changes};
  type Pending = Snapshot & {chapterId:string; revision:number; source:BriefCheck[]; past:Snapshot[]; future:Snapshot[]};
  const [pending,setPending] = useState<Pending | undefined>(undefined);
  const snapshot = ({chapter,links,changes}:Snapshot):Snapshot => ({chapter,links,changes});
  const changeCount = Object.keys(pending?.changes ?? {}).length;
  const blocked = changeCount > 0 && !!pending && (!editable || pending.revision !== revision);
  const recovery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!blocked || busy) return;
    recovery.current?.focus({preventScroll:true});
    recovery.current?.scrollIntoView({block:'center'});
  }, [blocked,busy]);
  const unsaved = changeCount > 0;
  const discard = () => !unsaved || ask('Discard the unsaved requirement changes for '+pending?.chapterId+'? Saved records will stay in the book.', 'Discard changes');
  const dismiss = async () => {
    if (busy || !await discard()) return;
    dialog.current?.close();
    close();
  };

  useEffect(()=>{
    const el = dialog.current!;
    el.showModal();
    const header = el.querySelector('header')!;
    const measure = () => el.style.setProperty('--brief-header',header.offsetHeight+'px');
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return ()=>{observer.disconnect();el.close();};
  },[]);
  useEffect(()=>{
    if (!unsaved && !busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[unsaved,busy]);

  async function run(action: ()=>Promise<string>) {
    setBusy(true);
    setMessage('');
    try { setMessage(await action()); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Action failed. Your draft is still here.'); }
    finally { setBusy(false); }
  }
  const exportBrief = (format: 'md'|'doc') => run(async()=>{
    const result = await exportFile('editorial-brief-r'+revision+'-'+dateToday()+'.'+format,
      renderBrief(brief,format),format==='md'?'text/markdown':'application/msword');
    return result.cancelled ? 'Save cancelled.' : 'Brief exported for revision '+revision+'.';
  });
  return <dialog ref={dialog} aria-labelledby="editorial-title" onCancel={e=>{if (e.target===e.currentTarget) {e.preventDefault(); void dismiss();}}}
    className="editorial-dialog m-auto max-h-[90vh] w-[min(94vw,60rem)] rounded-xl bg-white text-gray-900 shadow-xl backdrop:bg-black/40">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b bg-white px-5 py-3">
      <h2 id="editorial-title" className="mr-auto text-xl font-semibold">Project status brief</h2>
      <QuickHelp topic={blocked ? 'editing stopped' : 'requirements'} />
      <button type="button" className={button} disabled={busy} data-return onClick={dismiss}>Back to Dashboard</button>
    </header>
    <fieldset disabled={busy} className="min-w-0 space-y-4 p-5 text-sm [overflow-wrap:anywhere]">
        <p>Includes all saved chapters. Check internal notes and names before sharing.</p>
        <div className="flex flex-wrap items-center gap-3">
          {chapters.length > 0 && <button type="button" className="mr-auto font-semibold text-accent underline" onClick={()=>{
            const heading=dialog.current?.querySelector<HTMLElement>('#brief-requirements');
            heading?.focus({preventScroll:true});
            heading?.scrollIntoView({block:'start'});
          }}>Go to publisher requirements</button>}
          <button disabled={changeCount > 0} className={primary} onClick={()=>exportBrief('doc')}>Save Word-compatible .doc</button>
          <button disabled={changeCount > 0} className={button} onClick={()=>exportBrief('md')}>Save Markdown</button>
        </div>
        {!changeCount && <p className="sticky top-[var(--brief-header)] z-[2] bg-white" role="status">{message}</p>}
        {pending && blocked && <div ref={recovery} tabIndex={-1} role="alert" className="recovery-notice scroll-mt-24 rounded-lg border p-4">
          <h3 className="font-semibold">Unsaved requirements · {pending.chapterId}</h3>
          <p>{ownershipLost ? 'Editing stopped. You no longer have editing access to the shared file. Reopen it after the other editor finishes.' : editable ? 'The saved book changed. Reopen the brief to review the latest version.' : 'Editing stopped. The project is read-only. Check the file before reopening.'} Copy these choices before closing. The table below shows saved records.</p>
          <ul className="my-2 list-disc pl-5">{Object.entries(pending.changes).map(([row,value]) =>
            <li key={row}>{pending.source[Number(row)].label} · {checkLabels[value]}</li>)}</ul>
          <button className={primary+' mr-3'} onClick={async()=>{
            try {
              await navigator.clipboard.writeText([pending.chapterId,...Object.entries(pending.changes).map(([row,value]) =>
                pending.source[Number(row)].label+' · '+checkLabels[value])].join('\n'));
              setCopyMessage('Choices copied. Paste them into a separate note before closing.');
            } catch { setCopyMessage('Select the choices above and press Ctrl+C to copy them.'); }
          }}>Copy unsaved choices</button>
          <span role="status">{copyMessage}</span>
          <button className={button} onClick={async()=>{if (await discard()) {setPending(undefined); setMessage('');}}}>Discard unsaved choices</button>
        </div>}
        {brief.map(({heading,rows,checks},i)=><section className="border-t pt-3" key={i}>
          {checks && editable && saveCheck && !changeCount && <button type="button" className={button+' float-right ml-2'} onClick={nextOpen}>Next open requirement</button>}
          <h3 id={checks ? 'brief-requirements' : undefined} tabIndex={checks ? -1 : undefined} className="text-base font-semibold" style={checks ? {scrollMarginTop:'calc(var(--brief-header, 4rem) + 2.5rem)'} : undefined}>{heading}</h3>
          {checks ? <>
            <p className="my-2">
              {image && 'Choose “No images” to mark both the image list and image permissions as not applicable. Individual records stay unchanged. '}
              {indexRule && 'If Index is not applicable, indexing terms follow unless you change them manually. '}
              Save all changes for one chapter together.
            </p>
            {pending && editable && pending.revision === revision && saveCheck && <div className="sticky top-[var(--brief-header)] z-[1] flex flex-wrap items-center gap-2 border-y bg-white py-2">
              {changeCount > 0 && message && <p className="basis-full" role={message.startsWith('No open requirements') ? 'status' : 'alert'}>{message}</p>}
              <span role="status" className="mr-auto font-medium">{pending.chapterId} · {changeCount} unsaved {changeCount === 1 ? 'change' : 'changes'}</span>
              {changeCount > 0 && <button type="button" className={button} onClick={nextOpen}>Next open requirement in {pending.chapterId}</button>}
              <button className={button} disabled={!pending.past.length} onClick={() => {
                setMessage('');
                setPending({...pending, ...pending.past[pending.past.length-1], past:pending.past.slice(0,-1), future:[snapshot(pending),...pending.future]});
              }}>Undo</button>
              <button className={button} disabled={!pending.future.length} onClick={() => {
                setMessage('');
                setPending({...pending, ...pending.future[0], past:[...pending.past,snapshot(pending)], future:pending.future.slice(1)});
              }}>Redo</button>
              <button className={button} onClick={async()=>{ if (await discard()) { setPending(undefined); setMessage(''); } }}>{changeCount === 1 ? 'Cancel change' : 'Cancel changes'}</button>
              <button ref={saveButton} className={changeCount ? primary : button+' opacity-50'} disabled={!changeCount} onClick={()=>run(async()=>{
                const edits = Object.entries(pending.changes).map(([row,value])=>({check:checks[Number(row)],value}));
                const first = edits[0].check;
                const next = edits.reduce((current,{check,value})=>{
                  if (check.chapter.id !== pending.chapterId) throw Error('The chapter changed. Reopen the brief.');
                  return changeCheck({...check, chapter:current},value);
                },first.chapter);
                await saveCheck(next,pending.revision);
                setPending(undefined);
                return pending.chapterId+' · '+(changeCount === 1 ? first.label : changeCount+' requirements')+' saved.';
              })}>{changeCount > 1 ? 'Save chapter statuses' : 'Save status'}</button>
              {changeCount > 0 && chapters.length > 1 && <p className="basis-full text-sm text-gray-600">Save or cancel before editing another chapter.</p>}
            </div>}
            <div className="overflow-x-auto"><table className="w-full text-left">
              <thead><tr><th>Chapter</th><th>Requirement</th><th>Status</th></tr></thead>
              <tbody>{checks.map((check,j)=>{
                const {chapter:c,target,status,label} = check;
                const receipt = 'field' in target && (target.field==='imageListRequirement' ? c.imageListSubmitted : c.indexingTermsSubmitted);
                const active = !blocked && pending?.chapterId === c.id && Object.hasOwn(pending.changes,j);
                const selected = active ? pending.changes[j] : status;
                const prior = pending?.chapterId === c.id && pending.revision === revision ? pending : undefined;
                const current = prior?.chapter ?? c;
                const imageChoice = 'field' in target && target.field==='imageListRequirement' && image && canExcludeImages(current,image,prior?.links ?? {});
                const automatic = imageChoice && typeof prior?.links.permissions === 'object';
                return <tr key={j} className="border-t" data-status={selected}>
                  <th scope="row" className="py-2 pr-3">{c.id} · {c.title}</th>
                  <td className="pr-3">{label}</td>
                  <td className="py-2">{!editable || !saveCheck || receipt==='Yes' || receipt==='N/A'
                    ? checkLabels[status]
                    : <select data-requirement={j} onFocus={()=>{lastOpen.current=j;}} className="rounded border bg-white p-2" aria-label={c.id+' '+label}
                      disabled={blocked || (changeCount > 0 && pending?.chapterId !== c.id)} value={automatic ? 'no-images' : selected}
                      onChange={e=>{
                        const value = e.target.value as BriefCheck['status'] | 'no-images';
                        setMessage('');
                        const before = prior ? snapshot(prior) : {chapter:c,links:{},changes:{}};
                        const edit = editDecision(current,rules,before.links,target,value);
                        const changes:Changes = {};
                        checks.forEach((row,n)=>{
                          if (row.chapter !== c) return;
                          const key = row.target;
                          const get = (ch:Chapter) => 'rule' in key ? ch.requirementChecks?.[key.rule] : ch[key.field];
                          if (get(edit.chapter) !== get(c)) changes[n] = get(edit.chapter) ?? '';
                        });
                        setPending({...edit, chapterId:c.id, revision, source:checks, changes, past:[...(prior?.past ?? []).slice(-49),before], future:[]});
                      }}>
                      <option value="">To decide</option>
                      <option value="required">Outstanding</option>
                      {'rule' in target && <option value="complete">Complete</option>}
                      {imageChoice && <option value="no-images">No images</option>}
                      <option value="not-applicable">Not applicable</option>
                    </select>}
                    {active && <span className="ml-2 text-sm font-medium">Unsaved</span>}
                  </td>
                </tr>;
              })}</tbody>
            </table></div>
          </> : <ul className={i===0 ? 'brief-overview' : 'mt-2 list-disc space-y-1 pl-5'}>{rows.map((row,j)=><li key={j}>{row}</li>)}</ul>}
        </section>)}
    </fieldset>
  </dialog>;
}

type CorrespondenceProps = Props & {
  initialChapterId?: string;
  saveDraft: (chapterId: string, draft: EmailDraftInput | null, revision: number) => Promise<void>;
};

function templateFor(label?: string) {
  const kind = Math.max(0, templates.findIndex(t => t.label === label));
  return {kind, text:templates[kind].text, acceptance:templates[kind].acceptance};
}

export function CorrespondenceView({project,revision,editable,save,saveDraft,pick,exportFile,chapters,initialChapterId}: CorrespondenceProps) {
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [dirty,setDirty] = useState(false);
  const [index,setIndex] = useState(() => Math.max(0, chapters.findIndex(c => c.id === initialChapterId)));
  const [evidence,setEvidence] = useState('');
  const [subject,setSubject] = useState('');
  const [reference,setReference] = useState('');
  const [sent,setSent] = useState('');
  const [confirmed,setConfirmed] = useState(false);
  const [startRevision,setStartRevision] = useState(revision);
  const stale = startRevision !== revision;
  const links = project.recordLinks ?? [];
  const [initialChapters] = useState(chapters);
  const chapter = initialChapters[index];
  const savedFor = (id?: string) => project.correspondenceDrafts?.find(draft => draft.chapterId === id);
  const saved = savedFor(chapter?.id);
  const [selection,setSelection] = useState(() => templateFor(saved?.templateLabel));
  const {kind,text:template,acceptance} = selection;
  const [due,setDue] = useState('');
  const [edit,setEdit] = useState<EmailDraftInput | undefined>(() => saved);
  const [draftDirty,setDraftDirty] = useState(false);
  const unsaved = dirty || draftDirty || !!(reference || subject || sent || due || evidence || confirmed);
  useDraftProtection(unsaved || busy);

  async function run(action: ()=>Promise<string>) {
    setBusy(true);
    setMessage('');
    try { setMessage(await action()); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Action failed. Your draft is still here.'); }
    finally { setBusy(false); }
  }
  function resetLog() {
    setSubject(''); setReference(''); setSent(''); setConfirmed(false);
  }
  async function chooseChapter(next: number) {
    if (!await leaveReview()) return;
    const existing = savedFor(initialChapters[next].id);
    resetLog();
    setDue(''); setEvidence(''); setMessage('');
    setEdit(existing); setDraftDirty(false);
    if (dirty || existing) setSelection(templateFor(existing?.templateLabel));
    setDirty(false);
    setIndex(next);
  }
  async function replaceTemplate() {
    return !(dirty || draftDirty) || await ask('Replace your edited template and draft?', 'Replace template');
  }
  async function chooseTemplate(next: number) {
    if (next < 0 || !await replaceTemplate()) return;
    setEdit(undefined); setDraftDirty(false);
    setDirty(false); setMessage(''); setConfirmed(false);
    setSelection(templateFor(templates[next].label));
  }
  if (!chapter) return <div className="p-6"><h2 className="text-xl font-semibold">Correspondence</h2>
    <p>Add a chapter before preparing correspondence.</p></div>;

  const templateLabel = templates[kind]?.label ?? (acceptance ? 'Imported final acceptance' : 'Custom template');
  let generated = '', problem = '';
  const needsAcceptance = edit ? ['Final acceptance','Imported final acceptance'].includes(edit.templateLabel) : acceptance;
  try {
    if (needsAcceptance && !isPublisherEligible(chapter))
      throw Error('Record publisher acceptance before using this template.');
    if (!edit) {
      if (due && !feedbackDateForHistory(due)) throw Error('Enter a valid due date or clear the date.');
      generated = fillTemplate(template,chapter,displayDate(due),evidence);
    }
  } catch (error) { problem = (error as Error).message; }
  const parts = /^([^\r\n]+)\r?\n\r?\n([\s\S]+)$/.exec(generated);
  const draft = edit ?? {templateLabel, subject:parts?.[1] ?? templateLabel + ' · ' + chapter.id, body:parts?.[2] ?? generated};
  const invalidDraft = !!problem || !draft.subject.trim() || !draft.body.trim() ||
    draft.body.length > 32000 || draft.subject.length > 500;
  function changeDraft(change: Partial<EmailDraftInput>) {
    setEdit({...draft,...change});
    setDraftDirty(true);
    setMessage('');
  }
  async function persist(value: EmailDraftInput | null) {
    await saveDraft(chapter.id,value,startRevision);
    setStartRevision(startRevision + 1);
    setEdit(value ?? undefined);
    setDraftDirty(false);
    setDue(''); setEvidence('');
    return value ? 'Email draft saved. Nothing sent or recorded.' : 'Draft deleted. Sent correspondence is unchanged.';
  }

  return <div className="editorial-dialog mx-auto max-w-5xl space-y-5 p-6"
    data-correspondence data-review-dirty={unsaved || busy} data-recording={busy}>
    <header className="flex items-center justify-between gap-4">
      <h1 className="text-2xl font-bold text-gray-900">Correspondence</h1>
      <QuickHelp topic="correspondence" />
    </header>
    <div className="rounded-xl border bg-white">
    <fieldset disabled={busy} className="min-w-0 space-y-4 p-5 text-sm [overflow-wrap:anywhere]">
        <p>Draft only. Review the facts and send through your own email app. Copying never records dispatch.</p>
        {stale && <p role="alert">The book changed. Preserve your draft and reopen Correspondence before recording.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Chapter<select className={field} value={index} disabled={stale} onChange={e=>chooseChapter(Number(e.target.value))}>
            {initialChapters.map((c,i)=><option key={c.id} value={i}>{c.id} · {c.title}</option>)}
          </select></label>
          <label>Template<select className={field} value={kind} onChange={e=>chooseTemplate(Number(e.target.value))}>
            {kind===-1 && <option value={-1}>{acceptance?'Imported final acceptance':'Custom template'}</option>}
            {templates.map((t,i)=><option key={t.label} value={i} disabled={t.acceptance && !isPublisherEligible(chapter)}>{t.label}</option>)}
          </select></label>
          <ChapterDate label="Due date" name="due" value={due} onChange={(_,value)=>setDue(value)} />
          <label>Outstanding items<input className={field} value={evidence} onChange={e=>setEvidence(e.target.value)} /></label>
        </div>
        <details className="rounded-lg border p-3" open={dirty || kind === -1}>
          <summary className="cursor-pointer font-semibold text-accent">Customize template</summary>
          <label className="mt-3 block font-semibold">Editable template
            <textarea className={field} rows={4} maxLength={16000} value={template} onChange={e=>{setDirty(true);setSelection({...selection,text:e.target.value});setMessage('');}} />
          </label>
          <p>Use {'{chapter}, {contributor}, {due}, {evidence}'}. Only fields in the template appear in the draft. Saved drafts reopen when you change chapters. Remove any personal wording before reuse.</p>
          <div className="flex flex-wrap items-center gap-3">
            <button className={button} disabled={!template.trim()} onClick={()=>run(async()=>{
              const result = await exportFile('correspondence-template.md',saveTemplate(template,acceptance),'text/markdown');
              if (!result.cancelled) setDirty(false);
              return result.cancelled ? 'Save cancelled.' : 'Template saved with placeholders.';
            })}>Save template</button>
            <label>Load template <input className="max-w-full" type="file" accept=".md,.txt" onChange={async e=>{
              const file = e.target.files?.[0];
              e.target.value='';
              if (!file || !await replaceTemplate()) return;
              void run(async()=>{
                if (file.size>65000 || !/\.(md|txt)$/i.test(file.name)) throw Error('Choose a small Markdown or text template.');
                const loaded = loadTemplate(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
                setEdit(undefined); setDraftDirty(false);
                setSelection({kind:-1,...loaded}); setDirty(false); setConfirmed(false);
                return 'Template loaded. Review the draft before copying.';
              });
            }} /></label>
          </div>

        </details>
        {saved && <p className="tabular-nums"><strong>Draft · Not sent</strong> · {saved.templateLabel} · Updated {new Date(saved.updatedAt).toLocaleString('en-AU')} by {saved.updatedBy}{!edit && ' · Previewing new template'}</p>}
        <label className="block font-semibold">Draft subject
          <input name="draftSubject" className={field} maxLength={500} value={draft.subject}
            disabled={!!problem && !edit} onChange={e=>changeDraft({subject:e.target.value.replace(/[\x00-\x1f\x7f]+/g, ' ')})} />
        </label>
        <label className="block font-semibold">Draft for {chapter.contributorName} · {chapter.contributorEmail || 'No email recorded'}
          <textarea id="correspondence-preview" className={field} rows={7} maxLength={32000} value={draft.body}
            disabled={!!problem && !edit} onChange={e=>changeDraft({body:e.target.value})} />
        </label>
        {edit && <p>Template changes apply when you rebuild the draft. <button className={button} onClick={async()=>{
          if (draftDirty && !await ask('Replace the edited draft with the template?', 'Rebuild draft')) return;
          setEdit(undefined); setDraftDirty(false); setMessage('');
        }}>Rebuild draft</button></p>}
        <div className="flex flex-wrap items-center gap-3">
          <button className={button} disabled={invalidDraft} onClick={()=>run(async()=>{
            try { await navigator.clipboard.writeText(draft.subject+'\n\n'+draft.body); }
            catch { return 'Select the draft text and press Ctrl+C to copy.'; }
            return 'Draft copied. Nothing sent or recorded.';
          })}>Copy draft</button>
          {editable && <button className={primary} disabled={invalidDraft || stale} onClick={()=>run(()=>persist(draft))}>Save email draft</button>}
          {draftDirty && <button className={button} onClick={() => {
            setEdit(saved);
            setDraftDirty(false);
            setMessage('');
          }}>Revert edits</button>}
          {editable && saved && <button className={button} disabled={stale} onClick={async()=>{
            if (await ask('Delete the saved draft and discard any draft edits for '+chapter.id+'? Sent correspondence will stay in the book.', 'Delete draft'))
              await run(()=>persist(null));
          }}>Delete draft</button>}
        </div>
        {(draft.body.length > 32000 || draft.subject.length > 500) && <p role="alert">Limit the subject to 500 characters and the body to 32,000.</p>}
        {problem && <p role="alert">{problem}</p>}
        <p role="status" className="empty:hidden">{message}</p>
        <section className="space-y-3 border-t pt-4">
          <h3 className="text-base font-semibold">Sent correspondence · {chapter.id}</h3>
          <p>{links.length} of {MAX_PROJECT_RECORD_LINKS} project links used.</p>
          <p>Earlier links remain unverified in Project &amp; Help. Choosing a file outside the project copies it into the book folder immediately.</p>
          {correspondenceFor(links,chapter.id).map(link=><p key={link.id}><strong>[{chapter.id}] {displayDate(link.dispatch?.sentOn)} · {link.label}</strong><br/>{link.reference}</p>)}
          {!editable && <p>This book is read-only.</p>}
          {(editable || !!(reference || subject || sent || confirmed)) && <fieldset disabled={!editable || stale || links.length>=MAX_PROJECT_RECORD_LINKS} className="min-w-0 space-y-3">
            <label className="block">Subject as sent<input className={field} value={subject} onChange={e=>{setSubject(e.target.value);setConfirmed(false);}} /></label>
            <ChapterDate label="Sent date" name="sent" max={dateToday()} value={sent} onChange={(_,value)=>{setSent(value);setConfirmed(false);}} />
            <label className="block">HTTPS link or project-relative message file<input name="messageReference" className={field} value={reference} onChange={e=>{setReference(e.target.value);setConfirmed(false);}} /></label>
            {pick && <button className={button} onClick={()=>run(async()=>{
              const path = await pick();
              if (path) {setReference(path); setConfirmed(false);}
              return path ? 'File selected.' : 'Selection cancelled.';
            })}>Choose file</button>}
            <label className="block"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} /> I sent this message for {chapter.id} and checked the reference.</label>
            <button className={primary} disabled={!confirmed || !subject.trim() || !feedbackDateForHistory(sent) || feedbackDateForHistory(sent)>dateToday() || !reference.trim()} onClick={()=>run(async()=>{
              const next = recordSent(links,chapter.id,feedbackDateForHistory(sent),subject,reference,confirmed,dateToday());
              await save(next,startRevision);
              setStartRevision(startRevision+1);
              resetLog();
              return 'Reference recorded. Chapter milestones are unchanged.';
            })}>Record sent message</button>
          </fieldset>}
        </section>

    </fieldset>
    </div>
  </div>;
}

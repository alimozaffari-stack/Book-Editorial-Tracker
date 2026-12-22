import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Chapter, ChapterStageRecord, ProjectState } from '../types';
import { deriveAbstractPresence, deriveChapterProgress, hasBioOnRecord } from '../domain/chapterProgress';
import { compilerSources } from '../domain/manuscriptCompiler';
import { nextActionOwner } from '../domain/publisherRequirements';
import { publisherAcceptanceLabel } from '../domain/publisherAcceptance';
import { publisherReviewState } from '../domain/publisherWorkflow';
import { currentProductionProof, currentProofApproval, proofStatus } from '../domain/proofProduction';
import { correspondenceFor } from '../domain/editorialTools';
import type { ChapterDetailSection } from './ChapterDetail';
import { StageHistory } from './StageHistory';
import StageSourceActions from './StageSourceActions';
import { pickStageDocument, StageIntakeDialog, type StageDocument } from './StageIntakeDialog';
import { askEditor, useDraftProtection } from './useDecision';

const sections = {
  'Editorial work': 'editorial-work',
  'Stage & rounds': 'history',
  'Materials & Bio': 'materials',
} as const;
type Tab = keyof typeof sections;
export function peekTab(section: ChapterDetailSection): Tab {
  if (['history', 'feedback', 'proofs', 'publisher-review'].includes(section)) return 'Stage & rounds';
  return section === 'editorial-work' ? 'Editorial work' : 'Materials & Bio';
}

export function peekNeighbours(ids: string[], id: string) {
  const index = ids.indexOf(id);
  return { previous: ids[index - 1], next: ids[index + 1], position: index + 1 };
}

export async function canLeavePeek(busy: boolean, dirty: boolean, ask = askEditor) {
  return !busy && (!dirty || await ask('Discard unsaved changes to this chapter?'));
}

interface Props {
  chapter: Chapter;
  ids: string[];
  section: ChapterDetailSection;
  project?: ProjectState;
  onCorrespondence?: () => void;
  canEdit: boolean;
  actor: string;
  currentHandoff?: boolean;
  guard: {current: (() => Promise<boolean>) | null};
  onClose: () => void;
  onExpand: (section: ChapterDetailSection) => void;
  onStep: (id: string, section: ChapterDetailSection) => void;
  onSave: (chapter: Chapter) => Promise<{chapter: Chapter}>;
  onAppend: (id: string, record: ChapterStageRecord, revision: number) => Promise<Chapter>;
  onVoid: (id: string, recordId: string, reason: string, revision: number) => Promise<Chapter>;
}

export function ChapterSidePeek({chapter, ids, section, project, onCorrespondence, canEdit, actor, currentHandoff, guard,
  onClose, onExpand, onStep, onSave, onAppend, onVoid}: Props) {
  const [active, setActive] = useState(section);
  const [draft, setDraft] = useState<{base: Chapter; text: string} | null>(null);
  const [reasonDirty, setReasonDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [attachment, setAttachment] = useState<StageDocument | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const attach = useRef<HTMLButtonElement>(null);
  const tab = peekTab(active);
  const {previous, next, position} = peekNeighbours(ids, chapter.id);
  const dirty = !!draft || reasonDirty;
  useDraftProtection(dirty || busy);
  useLayoutEffect(() => { heading.current?.focus({preventScroll: true}); }, []);
  useLayoutEffect(() => {
    guard.current = () => canLeavePeek(busy || !!attachment, dirty);
    return () => { guard.current = null; };
  }, [guard, busy, attachment, dirty]);
  async function navigate(action: () => void) {
    if (await guard.current?.()) action();
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented || document.querySelector('dialog[open], [aria-modal="true"]')) return;
      if (event.key !== 'Escape') {
        if (event.shiftKey) return;
        if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
          event.preventDefault();
          if (!event.repeat && !attachment && !reasonDirty && draft) void save();
        } else if (event.altKey && !event.ctrlKey && !event.metaKey &&
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          event.preventDefault();
          const target = event.key === 'ArrowLeft' ? previous : next;
          if (target && !event.repeat) void navigate(() => onStep(target, active));
        }
        return;
      }
      event.preventDefault();
      void navigate(onClose);
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });

  const progress = deriveChapterProgress(chapter);
  const source = compilerSources(chapter)[0];
  const items = chapter.materials ?? [];
  const tables = items.filter(item => item.kind === 'table').length;
  const outstanding = items.filter(item => !['granted','not-required'].includes(item.permissionStatus)).length;
  const review = publisherReviewState(project?.publisherEvents);
  const proof = currentProductionProof(chapter, project?.production);
  const proofs = currentHandoff ? proofStatus(proof, Boolean(proof && currentProofApproval(chapter)), !!chapter.proofCycles?.length)
    : chapter.proofCycles?.length ? 'Proof history available' : 'No proofs recorded';
  const canNote = chapter.editorialWorkScope === 'introduction' ? chapter.editorialWorkStatus !== 'settled'
    : !!chapter.editorialNextAction && ['open','not-started'].includes(chapter.editorialWorkStatus ?? '');
  const inventory = <dl className="space-y-2 border-y py-4 tabular-nums">
    <div><dt>Bio</dt><dd>{hasBioOnRecord(chapter) ? 'On record' : 'No text'}</dd></div>
    <div><dt>Abstract</dt><dd>{deriveAbstractPresence(chapter).present ? 'On record' : 'No record'}</dd></div>
    <div><dt>Materials &amp; permissions</dt><dd>{items.length - tables} figures/photos · {tables} tables · {outstanding} outstanding</dd></div>
    <div><dt>Proofs</dt><dd>{proofs}</dd></div>
  </dl>;

  async function save() {
    if (!draft || busy || !canEdit) return;
    setBusy(true);
    try {
      const update = {...draft.base};
      if (draft.text.trim()) update.editorialActionNote = draft.text;
      else delete update.editorialActionNote;
      await onSave(update);
      setDraft(null);
      setMessage('Changes saved.');
    } catch (error) {
      setMessage((error as {kind?: string})?.kind === 'conflict'
        ? 'This chapter changed elsewhere. Copy your note and reopen the chapter to review the latest version.'
        : 'Could not save. Your note is still here.');
    } finally { setBusy(false); }
  }
  async function record(write: () => Promise<Chapter>) {
    setBusy(true);
    try { await write(); return {ok: true}; }
    catch (error) {
      return {ok: false, message: (error as {kind?: string})?.kind === 'duplicate'
        ? 'This stage record already exists.' : 'Nothing was saved. Reopen the chapter and check the latest records.'};
    } finally { setBusy(false); }
  }

  return <>
    <aside className="chapter-peek" aria-labelledby="peek-title">
      <header className="space-y-3 border-b p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button disabled={!previous || busy} onClick={() => navigate(() => onStep(previous, active))}>← Prev</button>
          <span className="tabular-nums">{position} of {ids.length}</span>
          <button disabled={!next || busy} onClick={() => navigate(() => onStep(next, active))}>Next →</button>
          <button className="ml-auto" disabled={busy} onClick={() => navigate(() => onExpand(active))}>Expand</button>
          <button data-peek-close disabled={busy} onClick={() => navigate(onClose)}>Close</button>
        </div>
        <div>
          <p className="font-medium text-accent tabular-nums">{chapter.id} · {progress.currentStage.label}</p>
          <h2 ref={heading} id="peek-title" tabIndex={-1} className="text-lg font-semibold">{chapter.title}</h2>
          <p className="text-ink-secondary tabular-nums">{chapter.contributorName || 'Contributor not recorded'} · {progress.currentWordCount != null ? `${progress.currentWordCount.toLocaleString()} words` : 'Word count not recorded'}</p>
          <p className="mt-2">{nextActionOwner(chapter)}</p>
        </div>
        {source && <StageSourceActions record={source} />}
        <div role="group" aria-label="Chapter sections" className="flex flex-wrap gap-1">
          {(Object.keys(sections) as Tab[]).map(label => <button key={label} aria-pressed={tab === label}
            onClick={() => { if (label !== tab) setActive(sections[label]); }}>{label}</button>)}
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
        {reasonDirty && tab !== 'Stage & rounds' && <p>Finish or cancel the correction in Stage &amp; rounds before editing the note.</p>}
        {message && <p role="status">{message}</p>}
        {tab === 'Editorial work' && <>
          <label className="block font-medium">Editorial action note
            <textarea className="mt-2 block w-full rounded border bg-surface p-2 font-normal" rows={4} maxLength={2000}
              disabled={!canEdit || !canNote || busy || reasonDirty} value={draft?.text ?? chapter.editorialActionNote ?? ''}
              onChange={e => {
                const base = draft?.base ?? chapter;
                const text = e.target.value;
                setDraft(text === (base.editorialActionNote ?? '') ? null : {base, text});
                setMessage('');
              }} />
          </label>
          {!canNote && <p>Expand to record an open editorial action before adding a note.</p>}
          {canEdit && <div className="flex items-center gap-2">
            <button disabled={!draft || busy} className={draft
              ? "rounded-md bg-accent px-3 py-2 font-semibold text-white"
              : "rounded-md border px-3 py-2 text-ink-secondary"} onClick={save}>Save Changes</button>
            {draft && <button disabled={busy} className="rounded-md border px-3 py-2 text-accent hover:bg-accent-soft"
              onClick={() => { setDraft(null); setMessage(''); }}>Discard</button>}
          </div>}
          {inventory}
          <div className="flex items-center justify-between gap-2">
            <button type="button" className="text-accent underline" onClick={onCorrespondence} disabled={!onCorrespondence}>Correspondence</button>
            <span className="tabular-nums">{correspondenceFor(project?.recordLinks ?? [], chapter.id).length} sent
              {project?.correspondenceDrafts?.some(draft => draft.chapterId === chapter.id) && ' · Saved draft (not sent)'}</span>
          </div>
        </>}
        <div hidden={tab !== 'Stage & rounds'} className="space-y-3">
          {canEdit && <button ref={attach} disabled={busy || dirty} className="rounded bg-accent px-3 py-2 text-white"
            onClick={async () => {
              setBusy(true);
              setMessage('');
              try { setAttachment(await pickStageDocument()); }
              catch (error) { setMessage(error instanceof Error ? error.message : 'Could not inspect the document.'); }
              finally { setBusy(false); }
            }}>Attach Word document</button>}
          {draft && <p>Save your editorial note before changing stage history.</p>}
          <StageHistory records={chapter.submissions} canEdit={canEdit && !busy && !draft} onReasonChange={setReasonDirty}
            conflictRecordIds={progress.discrepancies.flatMap(d => d.code === 'duplicate-active-rank' ? d.recordIds ?? [] : [])}
            onVoid={(id, reason) => record(() => onVoid(chapter.id, id, reason, chapter.dataRevision ?? 0))} />
          <p>Proofs · {proofs}</p>
          <p>Publisher review · {review.reopened.includes(chapter.id)
            ? review.signed.includes(chapter.id) ? 'Sign-off recorded' : 'Corrections reopened'
            : review.sent.some(row => row.chapterId === chapter.id) ? 'Submitted' : 'No current submission'}</p>
        </div>
        {tab === 'Materials & Bio' && <>
          {inventory}
          <p>Publisher · {publisherAcceptanceLabel(chapter)}</p>
          <h3 className="font-semibold">Bio</h3><p className="whitespace-pre-wrap">{chapter.bioText || 'No text recorded'}</p>
          <h3 className="font-semibold">Abstract</h3><p className="whitespace-pre-wrap">{chapter.abstractText || 'No text recorded'}</p>
        </>}
      </div>
    </aside>
    {attachment && <StageIntakeDialog chapterId={chapter.id} chapterTitle={chapter.title} recordedBy={actor}
      canEdit={canEdit} initialDocument={attachment} onClose={() => { setAttachment(null); requestAnimationFrame(() => attach.current?.focus()); }}
      onAdd={submission => record(() => onAppend(chapter.id, submission, chapter.dataRevision ?? 0))} />}
  </>;
}

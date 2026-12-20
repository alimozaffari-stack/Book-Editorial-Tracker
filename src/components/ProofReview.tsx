import { askEditor, resumeEntry, useDraftProtection } from './useDecision';
import { IsoDate, today, invalidEntry } from './EditorialDate';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatStageEffectiveDate } from '../domain/chapterStageHistory';
import type { ProofCorrectionInput, ProofReviewInput, TypesetProofInput } from '../domain/proofProduction';
import type { Chapter, ChapterProofApproval, ChapterProofCycle, ProductionDecisionDetails, ProductionDecisionKind, ProofReviewerRole, ProofReviewStatus } from '../types';
import { latestReview, currentProductionProof, proofStatus } from '../domain/proofProduction';
import { currentProofApproval, proofApprovalBlocker } from '../../electron/proof-approval.mjs';
import type { ChapterDetailSection } from './ChapterDetail';
import { handoffActionLabel, ProductionHandoff, type ProductionHandoffAccess, type ReturnToChapterProofs } from './ProductionHandoff';

const actionButton = 'rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const textButton = 'rounded text-left font-medium text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
const field = 'mt-1 block w-full max-w-lg rounded-md border border-gray-300 bg-white px-3 py-2';
const reviewerRoleLabel = { editor: 'Editor', author: 'Contributor' };
const reviewStatusLabel = { approved: 'Approved', 'corrections-requested': 'Corrections requested', 'not-applicable': 'Not applicable' };

export interface ProofReviewAccess extends ProductionHandoffAccess {
  revision: number;
  onRecordChapterProof?: (chapterId: string, command: ChapterProofCommand, revision: number) => Promise<void>;
  onRecordProduction?: (kind: ProductionDecisionKind, chapterIds: string[], revision: number,
    details?: ProductionDecisionDetails) => Promise<void>;
}

type ChapterProofCommand =
  | { kind: 'receipt'; input: TypesetProofInput }
  | { kind: 'review'; cycleId: string; input: ProofReviewInput }
  | { kind: 'corrections'; cycleId: string; input: ProofCorrectionInput }
  | { kind: 'approve'; cycleId: string; input: ChapterProofApproval };

interface ProofEntryValues {
  effectiveOn: string;
  note: string;
  reference: string;
}

function ProofEntry({ minimum, onCancel, label, revision, onSave, disabledReason, referenceLabel, onComplete, withNote = false, children }: {
  minimum?: string;
  onCancel?: () => void;
  label: string;
  revision: number;
  onSave: (values: ProofEntryValues, revision: number) => Promise<void>;
  disabledReason?: string;
  referenceLabel?: string;
  onComplete: () => void;
  withNote?: boolean;
  children?: ReactNode;
}) {
  const [baseline, setBaseline] = useState<number | undefined>(undefined);
  const [effectiveOn, setEffectiveOn] = useState('');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty,setDirty] = useState(false);
  useDraftProtection(dirty || saving);
  const [error, setError] = useState('');
  const dateInput = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const closeEntry = () => {
    setDirty(false);
    setBaseline(undefined);
    setEffectiveOn('');
    setNote('');
    setReference('');
    setError('');
  };

  const save = async () => {
    if (baseline === undefined || saving || disabledReason) return;
    if (invalidEntry(effectiveOn, minimum)) {
      setError('Check the proof date against the preceding events and today, or leave it blank.');
      dateInput.current?.focus();
      return;
    }
    if (baseline !== revision) {
      setError('The project changed while this entry was open. Cancel and reopen the entry to review the current record.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSave({ effectiveOn, note: note.trim(), reference: reference.trim() }, baseline);
      closeEntry();
      onComplete();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The proof entry could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  if (baseline === undefined) return <button ref={trigger} type="button" className={onCancel ? actionButton : "rounded-lg border border-accent bg-white px-4 py-2 text-sm font-semibold text-accent hover:bg-accent-soft disabled:opacity-50"}
    disabled={Boolean(disabledReason)} onClick={event => {
      if (resumeEntry(event.currentTarget)) return;
      setBaseline(revision);
      requestAnimationFrame(() => dateInput.current?.focus());
    }}>{label}</button>;

  return <fieldset data-review-dirty={dirty || saving} data-recording={saving} onChangeCapture={()=>setDirty(true)} disabled={saving} className="space-y-3 rounded-lg border border-gray-300 p-4">
    <legend className="px-1 text-sm font-semibold">{label}</legend>
    {dirty && <p role="status">Unsaved entry · Record or cancel before leaving.</p>}
    <IsoDate label="Date (optional)" inputRef={dateInput} min={minimum} max={today()} value={effectiveOn} onChange={setEffectiveOn} />
    {children}
    {referenceLabel && <label className="block text-sm font-medium">{referenceLabel} (optional)
      <input type="text" maxLength={2048} value={reference} onChange={event => setReference(event.target.value)} className={field} />
    </label>}
    {withNote && <label className="block text-sm font-medium">Note (optional)
      <input type="text" maxLength={2048} value={note} onChange={event => setNote(event.target.value)} className={field} />
    </label>}
    {error && <p role="alert" className="break-words text-sm text-red-800">{error}</p>}
    <div className="flex flex-wrap gap-3">
      <button type="button" className={actionButton} disabled={Boolean(disabledReason)} onClick={() => void save()}>{saving ? 'Recording…' : label}</button>
      <button type="button" className={textButton} onClick={async () => {
        if (dirty && !await askEditor('Discard this proof entry?')) return;
        onCancel?.();
        closeEntry();
        requestAnimationFrame(() => trigger.current?.focus());
      }}>Cancel entry</button>
    </div>
  </fieldset>;
}

function ProofHistory({ cycles }: { cycles: readonly ChapterProofCycle[] }) {
  return <section className="space-y-3" aria-label="Proof round history">
    <h4 className="font-semibold">Proof round history</h4>
    {[...cycles].reverse().map((cycle, index) => <details key={cycle.id} open={index === 0} className="rounded-md border border-gray-200 p-3 text-sm">
      <summary className="cursor-pointer font-medium text-accent">Proof round {cycle.round} · {cycle.proofReceivedOn ? formatStageEffectiveDate(cycle.proofReceivedOn) : 'Receipt date unknown'}</summary>
      <div className="mt-2 space-y-2 [overflow-wrap:anywhere]">
        <p>{cycle.proofReference || 'Proof reference unrecorded'}</p>
        {cycle.proofSha256 && <p className="text-gray-600">SHA-256 · {cycle.proofSha256}</p>}
        {cycle.reviews.map(review => <div key={review.id}>
          <p className="font-medium">{reviewerRoleLabel[review.role]} · {review.reviewer} · {reviewStatusLabel[review.status]} · {review.reviewedOn ? formatStageEffectiveDate(review.reviewedOn) : 'Date unknown'}</p>
          {review.note && <p>{review.note}</p>}
          {review.reference && <p>{review.reference}</p>}
        </div>)}
        {cycle.corrections.map(correction => <div key={correction.id}>
          <p className="font-medium">Corrections returned · {correction.returnedOn ? formatStageEffectiveDate(correction.returnedOn) : 'Date unknown'}</p>
          {correction.note && <p>{correction.note}</p>}
          {correction.reference && <p>{correction.reference}</p>}
        </div>)}
        {cycle.finalApproval && <div>
          <p className="font-medium">Final proof approval recorded · {cycle.finalApproval.approvedBy} · {cycle.finalApproval.approvedOn ? formatStageEffectiveDate(cycle.finalApproval.approvedOn) : 'Date unknown'}</p>
          {cycle.finalApproval.reference && <p>{cycle.finalApproval.reference}</p>}
        </div>}
      </div>
    </details>)}
  </section>;
}

function ReviewEntry({ role, cycle, chapter, onSave, disabledReason, onComplete }: {
  role: ProofReviewerRole;
  cycle: ChapterProofCycle;
  chapter: Chapter;
  onSave: NonNullable<ProofReviewAccess['onRecordChapterProof']>;
  disabledReason?: string;
  onComplete: () => void;
}) {
  const [reviewer, setReviewer] = useState('');
  const [status, setStatus] = useState<ProofReviewStatus>('approved');
  return <ProofEntry minimum={cycle.proofReceivedOn} onCancel={()=>{setReviewer(''); setStatus('approved');}} label={`Record ${role === 'editor' ? 'editor' : 'contributor'} review`} revision={chapter.dataRevision ?? 0}
    disabledReason={disabledReason} referenceLabel="Review reference" onComplete={onComplete} withNote
    onSave={async (values, revision) => {
      if (!reviewer.trim()) throw new Error('Enter the reviewer’s name.');
      await onSave(chapter.id, { kind: 'review', cycleId: cycle.id, input: { role, reviewer, status,
        reviewedOn: values.effectiveOn || undefined, note: values.note || undefined, reference: values.reference || undefined } }, revision);
    }}>
    <label className="block text-sm font-medium">Reviewer name
      <input type="text" maxLength={120} value={reviewer} onChange={event => setReviewer(event.target.value)} className={field} />
    </label>
    <label className="block text-sm font-medium">Review outcome
      <select value={status} onChange={event => setStatus(event.target.value as ProofReviewStatus)} className={field}>
        <option value="approved">Approved</option>
        <option value="corrections-requested">Corrections requested</option>
        {role === 'author' && <option value="not-applicable">Not applicable</option>}
      </select>
    </label>
  </ProofEntry>;
}

export function ChapterProofReview({ chapter, production, handoff, onOpenHandoff, onRecordChapterProof: recordProof, blocked, actorLabel }: ProofReviewAccess & {
  chapter: Chapter;
  blocked: boolean;
  actorLabel: string;
}) {
  const cycles = chapter.proofCycles ?? [];
  const current = currentProductionProof(chapter, production);
  const included = Boolean(handoff?.current && production?.chapterIds.includes(chapter.id));
  const heading = useRef<HTMLParagraphElement>(null);
  const onComplete = () => requestAnimationFrame(() => heading.current?.focus());
  const wasEditable = useRef(!!recordProof);
  const onRecordChapterProof = recordProof ?? (wasEditable.current ? async () => { throw Error('Editing stopped. Copy your entry before leaving.'); } : undefined);
  const disabledReason = !recordProof && wasEditable.current ? 'Editing stopped. Copy your entry before leaving.' : blocked ? 'Save your chapter changes before recording a proof entry.' : undefined;
  const revision = chapter.dataRevision ?? 0;
  const editor = current && latestReview(current, 'editor');
  const author = current && latestReview(current, 'author');
  const needsCorrections = current?.reviews.some(review => review.status === 'corrections-requested');
  const currentApproval = current && currentProofApproval(chapter);
  const ready = current && !proofApprovalBlocker(current);
  const latest = cycles.flatMap(c=>[c.proofReceivedOn, ...c.reviews.map(r=>r.reviewedOn),
    ...c.corrections.map(r=>r.returnedOn),c.finalApproval?.approvedOn]).filter(Boolean).sort().at(-1);
  const currentStatus = proofStatus(current, Boolean(currentApproval), cycles.length > 0);

  return <div className="space-y-4">
    <p ref={heading} tabIndex={-1} role="status" className="font-semibold text-accent">{included
      ? `${current ? `Proof round ${current.round} · ` : ''}${currentStatus}`
      : handoff?.current ? 'Chapter is outside the saved production roster' : handoff?.message ?? 'Awaiting production clearance'}</p>
    {included && <details className="text-sm"><summary className="text-accent">Production clearance and roster</summary>
      <ProductionHandoff handoff={handoff} production={production} />
    </details>}
    {!included && <ProductionHandoff handoff={handoff} production={production} showStatus={Boolean(handoff?.current)}
      onOpenHandoff={included ? undefined : onOpenHandoff} disabled={blocked} />}
    {included && current?.finalApproval && !currentApproval && <p className="text-sm text-gray-700">{needsCorrections && !current.corrections.length
      ? 'Record the return of outstanding corrections before entering the revised proof.' : 'Record a revised proof receipt to start a fresh review.'}</p>}
    {disabledReason && (onRecordChapterProof || onOpenHandoff) && <p className="text-sm text-gray-700">{disabledReason}</p>}
    {onRecordChapterProof && included && !handoff?.approved && <div className="flex flex-col items-start gap-3 [&>fieldset]:w-full">
      <p className="text-sm">{current && !current.finalApproval && !current.corrections.length && (!editor || !author)
        ? 'Pending review · '+[!editor && 'Editor',!author && 'Contributor'].filter(Boolean).join(' and ')
        : 'Save each proof entry separately. Final proof approval is a separate decision.'}</p>
      {(!current || current.corrections.length > 0 || !needsCorrections) && <ProofEntry minimum={latest} key={`receipt-${current?.id ?? 'first'}`}
        label={cycles.length ? 'Record revised proof receipt' : 'Record typeset proof receipt'} revision={revision} disabledReason={disabledReason}
        referenceLabel="Proof version or file reference" onComplete={onComplete} onSave={(values, baseline) => onRecordChapterProof(chapter.id, { kind: 'receipt', input: {
          proofReceivedOn: values.effectiveOn || undefined, proofReference: values.reference || undefined,
        } }, baseline)} />}
      {current && !current.corrections.length && !current.finalApproval && <>
        {!editor && <ReviewEntry key={`${current.id}-editor`} role="editor" cycle={current} chapter={chapter} onSave={onRecordChapterProof}
          disabledReason={disabledReason} onComplete={onComplete} />}
        {!author && <ReviewEntry key={`${current.id}-author`} role="author" cycle={current} chapter={chapter} onSave={onRecordChapterProof}
          disabledReason={disabledReason} onComplete={onComplete} />}
        {ready && <ProofEntry minimum={latest} label="Record final proof approval" revision={revision} disabledReason={disabledReason}
          referenceLabel="Approval reference" onComplete={onComplete} onSave={(values, baseline) => onRecordChapterProof(chapter.id, { kind: 'approve', cycleId: current.id, input: {
            approvedBy: actorLabel, approvedOn: values.effectiveOn || undefined, reference: values.reference || undefined,
          } }, baseline)} />}
      </>}
      {current && !current.corrections.length && !currentApproval && needsCorrections && (Boolean(current.finalApproval) || (editor && author)) &&
        <ProofEntry minimum={latest} label="Record corrections returned" revision={revision} disabledReason={disabledReason} withNote
          referenceLabel="Corrections reference" onComplete={onComplete} onSave={(values, baseline) => onRecordChapterProof(chapter.id, { kind: 'corrections', cycleId: current.id, input: {
            returnedOn: values.effectiveOn || undefined, note: values.note || undefined, reference: values.reference || undefined,
          } }, baseline)} />}
    </div>}
    {cycles.length > 0 && <ProofHistory cycles={cycles} />}
  </div>;
}

export function VolumeProduction({ production, handoff, revision, onRecordProduction, onOpenHandoff, chapters, onOpenChapter, openEntry, returnToProofs }: ProofReviewAccess & {
  chapters: readonly Chapter[];
  onOpenChapter: (chapter: Chapter, trigger: HTMLElement, section: ChapterDetailSection) => void;
  openEntry?: object;
  returnToProofs?: ReturnToChapterProofs;
}) {
  const roster = production?.chapterIds ?? [];
  const clearanceHistory = production?.history ?? [];
  const byId = new Map(chapters.map(chapter => [chapter.id, chapter]));
  const approved = roster.filter(id => {
    const chapter = byId.get(id);
    return chapter && currentProductionProof(chapter, production) && currentProofApproval(chapter);
  }).length;
  const [selection, setSelection] = useState<{ revision: number; ids: string[]; effectiveOn: string; note: string } | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [dirty,setDirty] = useState(false);
  useDraftProtection(dirty || saving);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  const rosterInput = useRef<HTMLInputElement>(null);
  const handledRequest = useRef<object | undefined>(undefined);
  const eligibleIds = handoff?.eligibleChapterIds ?? [];
  const clearKind = handoff?.action === 'reconcile' ? 'reconcile' : 'clear';
  const canOpenEntry = Boolean(onRecordProduction && eligibleIds.length && (handoff?.action === 'clear' || handoff?.action === 'reconcile'));
  const currentSelection = selection?.revision === revision && selection.ids.every(id => eligibleIds.includes(id));
  const clearLabel = handoffActionLabel[clearKind];

  useEffect(() => {
    if (dirty || saving || !openEntry || handledRequest.current === openEntry) return;
    handledRequest.current = openEntry;
    if (canOpenEntry) {
      setError('');
      setSelection({ revision, ids: [], effectiveOn: '', note: '' });
    }
    requestAnimationFrame(() => (rosterInput.current ?? heading.current)?.focus());
  }, [openEntry, canOpenEntry, revision]);

  async function record(kind: ProductionDecisionKind, ids: string[], baseline: number) {
    if (!onRecordProduction || saving) return;
    if (kind !== 'approve' && selection && invalidEntry(selection.effectiveOn)) {
      setError('Enter a valid clearance date no later than today or leave it blank.');
      return;
    }
    if (baseline !== revision) {
      setError('The project changed while this entry was open. Cancel and reopen the entry to review the current roster.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onRecordProduction(kind, ids, baseline, kind !== 'approve' && selection ? {
        effectiveOn: selection.effectiveOn || undefined,
        note: selection.note.trim() || undefined,
      } : undefined);
      setDirty(false);
      setSelection(undefined);
      requestAnimationFrame(() => heading.current?.focus());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The production entry could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return <section aria-labelledby="volume-production" className="space-y-4 rounded-lg border border-gray-200 bg-white p-4 sm:p-6">
    <h2 ref={heading} id="volume-production" tabIndex={-1} className="scroll-mt-4 text-xl font-semibold focus-visible:outline-2 focus-visible:outline-focus">Volume production</h2>
    {returnToProofs && <button type="button" className={textButton} onClick={returnToProofs.navigate}>Back to {returnToProofs.chapterId} {returnToProofs.section === 'publisher-review' ? 'publisher review' : 'proofs'}</button>}
    <p role="status" className="font-semibold text-accent">{handoff?.message ?? 'Awaiting production clearance'}</p>
    {production && <div className="space-y-1 text-sm [overflow-wrap:anywhere]">
      <p>Production clearance recorded by {production.clearedBy} on {formatStageEffectiveDate(production.clearedAt.slice(0, 10))}.</p>
      <p>{production.effectiveOn ? `Clearance date · ${formatStageEffectiveDate(production.effectiveOn)}` : 'Clearance date unknown'}
        {production.submissionRound ? ` · Submission round ${production.submissionRound}` : ''}</p>
      {production.note && <p className="whitespace-pre-wrap">{production.note}</p>}
    </div>}
    {handoff?.current && <p className="text-sm">{approved} of {roster.length} chapter proofs approved</p>}
    {handoff?.approved && production?.approvedAt && <p className="text-sm">Final volume approval recorded by {production.approvedBy} on {formatStageEffectiveDate(production.approvedAt.slice(0, 10))}.</p>}
    {production?.approvedAt && !handoff?.approved && <p className="text-sm">A prior volume approval is on file. Resolve the current record before final approval.</p>}
    {handoff && (handoff.action === 'submission' || handoff.action === 'publisher-review') && <ProductionHandoff handoff={handoff}
      onOpenHandoff={onOpenHandoff} showStatus={false} />}
    {canOpenEntry && !selection && <button ref={clearButton} type="button" className={actionButton}
      onClick={() => {
        setError('');
        setSelection({ revision, ids: [], effectiveOn: '', note: '' });
        requestAnimationFrame(() => rosterInput.current?.focus());
      }}>{clearLabel}</button>}
    {selection && <fieldset data-review-dirty={dirty || saving} data-recording={saving} onChangeCapture={()=>setDirty(true)} disabled={saving} className="space-y-3 rounded-lg border border-gray-300 p-4">
      <legend className="px-1 text-sm font-semibold">Chapters included in production</legend>
      {!onRecordProduction && <p role="alert">Editing stopped. Copy this entry before leaving.</p>}
    {dirty && <p role="status">Unsaved entry · Record or cancel before leaving.</p>}
      <p className="text-sm">{clearKind === 'reconcile'
        ? 'Confirm the roster covered by the publisher’s clearance. This records a new clearance and preserves the previous decision and proof history.'
        : 'Select the chapters the publisher cleared for production.'}</p>
      <div className="max-h-72 space-y-2 overflow-auto">
        {chapters.map(chapter => {
          const eligible = eligibleIds.includes(chapter.id);
          return <label key={chapter.id} className="flex items-start gap-2 break-words text-sm">
            <input ref={chapter.id === eligibleIds[0] ? rosterInput : undefined} type="checkbox" className="mt-1"
              disabled={!eligible || selection.revision !== revision} checked={selection.ids.includes(chapter.id)}
              onChange={event => setSelection({ ...selection, ids: event.target.checked ? [...selection.ids, chapter.id] : selection.ids.filter(id => id !== chapter.id) })} />
            <span>{chapter.id} · {chapter.title}{!eligible && ' · Outside the current submission'}</span>
          </label>;
        })}
      </div>
      <div aria-live="polite" className="space-y-1 text-sm">
        <p className="font-semibold">Selected roster ({selection.ids.length})</p>
        {selection.ids.length > 0 && <ul className="list-inside list-disc [overflow-wrap:anywhere]">
          {selection.ids.map(id => <li key={id}>{id} · {byId.get(id)?.title ?? 'Chapter unavailable'}</li>)}
        </ul>}
      </div>
      <IsoDate label="Clearance date (optional)" max={today()} value={selection.effectiveOn}
        onChange={effectiveOn=>setSelection({...selection,effectiveOn})} />
      {clearKind === 'reconcile' && <label className="block text-sm font-medium">Reconciliation reason (required)
        <textarea maxLength={4000} rows={3} className={field} value={selection.note}
          onChange={event => setSelection({ ...selection, note: event.target.value })} />
      </label>}
      {!currentSelection && <p role="alert" className="text-sm text-red-800">The project changed while this entry was open. Cancel and reopen the entry to review the current roster.</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={actionButton} disabled={!canOpenEntry || !currentSelection || !selection.ids.length || (clearKind === 'reconcile' && !selection.note.trim())}
          onClick={() => void record(clearKind, selection.ids, selection.revision)}>{saving ? 'Recording…' : clearLabel}</button>
        <button type="button" className={textButton} onClick={async () => {
          if (dirty && !await askEditor('Discard this clearance entry?')) return;
          setDirty(false);
          setSelection(undefined);
          setError('');
          requestAnimationFrame(() => clearButton.current?.focus());
        }}>Cancel entry</button>
      </div>
    </fieldset>}
    {production && <div className="space-y-2"><h3 className="font-semibold">Saved production roster ({roster.length})</h3>
      <ul className="divide-y divide-gray-200 text-sm">
      {roster.map(id => {
        const chapter = byId.get(id);
        const current = chapter && currentProductionProof(chapter, production);
        return <li key={id} className="break-words py-2">
          {chapter ? <button type="button" className={textButton} aria-label={`Open proofs for ${id}: ${chapter.title}`}
            onClick={event => onOpenChapter(chapter, event.currentTarget, 'proofs')}>{id} · {chapter.title}</button>
            : <p className="font-medium">{id}</p>}
          <p className="mt-1 text-gray-600">{current && `Proof round ${current.round} · `}{chapter
            ? handoff?.current ? proofStatus(current, Boolean(currentProofApproval(chapter)), Boolean(chapter.proofCycles?.length)) : 'Proof history available'
            : 'Chapter unavailable'}</p>
        </li>;
      })}
    </ul></div>}
    {clearanceHistory.length > 0 && <details className="border-t border-gray-200 pt-3 text-sm">
      <summary className="cursor-pointer font-medium text-accent">Earlier production decisions</summary>
      <ol className="mt-2 divide-y divide-gray-200">
        {[...clearanceHistory].reverse().map((entry, index) => <li key={`${entry.clearedAt}-${index}`} className="space-y-1 break-words py-2">
          <p className="font-medium">Clearance recorded by {entry.clearedBy} on {formatStageEffectiveDate(entry.clearedAt.slice(0, 10))}</p>
          <p>Roster ({entry.chapterIds.length}) · {entry.chapterIds.join(', ') || 'No chapters recorded'}</p>
          {entry.submissionRound && <p>Submission round {entry.submissionRound}</p>}
          {entry.effectiveOn && <p>Clearance date · {formatStageEffectiveDate(entry.effectiveOn)}</p>}
          {entry.approvedAt && <p>Volume approval recorded by {entry.approvedBy} on {formatStageEffectiveDate(entry.approvedAt.slice(0, 10))}</p>}
          {entry.note && <p className="whitespace-pre-wrap">{entry.note}</p>}
        </li>)}
      </ol>
    </details>}
    {onRecordProduction && handoff?.current && !handoff.approved && roster.length > 0 && approved === roster.length && <button type="button" className={actionButton}
      disabled={saving} onClick={() => void record('approve', roster, revision)}>{saving ? 'Recording…' : 'Record final volume approval'}</button>}
    {error && <p role="alert" className="break-words text-sm text-red-800">{error}</p>}
  </section>;
}

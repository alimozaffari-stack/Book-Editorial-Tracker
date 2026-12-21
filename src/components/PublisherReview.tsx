import { askEditor, resumeEntry, useDraftProtection } from './useDecision';
import { IsoDate, today, invalidEntry } from './EditorialDate';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatStageEffectiveDate } from '../domain/chapterStageHistory';
import { publisherDocument } from '../domain/manuscriptCompiler';
import { canAcceptPublisherManuscript, isPublisherEligible } from '../domain/publisherAcceptance';
import { publisherMinimumDate, publisherReviewState, publisherSignOffCurrent, publisherSubmittedChapterCurrent } from '../domain/publisherWorkflow';
import type { Chapter, PublisherCommand, PublisherEvent } from '../types';
import type { ReturnToChapterProofs } from './ProductionHandoff';
import { reviewSnapshotMatches } from '../../electron/publisher-review-export.mjs';

export interface PublisherReviewAccess {
  events: readonly PublisherEvent[];
  revision: number;
  onRecord?: (command: PublisherCommand, expectedRevision: number) => Promise<void>;
}

const actionText = {
  'first-submission': { title: 'Record first submission', date: 'First submission date', event: 'First submission' },
  feedback: { title: 'Record publisher feedback', date: 'Publisher feedback date', event: 'Publisher feedback' },
  correction: { title: 'Record correction', date: 'Correction date', event: 'Correction recorded' },
  'sign-off': { title: 'Sign off correction', date: 'Sign-off date', event: 'Correction signed off' },
  resubmission: { title: 'Record resubmission', date: 'Resubmission date', event: 'Resubmission' },
} satisfies Record<PublisherCommand['kind'], { title: string; date: string; event: string }>;

const actionButton = 'rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const textButton = 'rounded text-left font-medium text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-focus';
const field = 'mt-1 block w-full max-w-lg rounded-md border border-gray-300 bg-white px-3 py-2';

interface SubmissionChoice { chapterId: string; title: string; file?: string }

function PublisherReviewAction({ kind, revision, onRecord, events, roster = [], historicalRoster = [], chapterId, unavailable, actionTitle, openEntry, children }: {
  kind: PublisherCommand['kind'];
  revision: number;
  onRecord: PublisherReviewAccess['onRecord'];
  events: readonly PublisherEvent[];
  roster?: readonly SubmissionChoice[];
  historicalRoster?: readonly SubmissionChoice[];
  chapterId?: string;
  unavailable?: string;
  actionTitle?: string;
  openEntry?: object;
  children?: ReactNode;
}) {
  const [baseline, setBaseline] = useState<number | undefined>(undefined);
  const [effectiveOn, setEffectiveOn] = useState('');
  const [note, setNote] = useState('');
  const [chapterIds, setChapterIds] = useState<string[]>([]);
  const [historical, setHistorical] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty,setDirty] = useState(false);
  useDraftProtection(dirty || saving);
  const [error, setError] = useState('');
  const dateRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const handledRequest = useRef<object | undefined>(undefined);
  const dateHelpId = `publisher-${kind}-date-help`;
  const labels = actionText[kind];
  const title = actionTitle ?? labels.title;
  const noteRequired = kind === 'feedback' || kind === 'correction';
  const noteLabel = kind === 'correction' ? 'Correction summary' : kind === 'feedback' ? 'Publisher feedback summary' : 'Review note (optional)';
  const details = { effectiveOn, note: note.trim() };
  const selectsChapters = kind === 'first-submission' || kind === 'feedback';
  const selectableRoster = historical ? historicalRoster : roster;
  const command: PublisherCommand | undefined = kind === 'first-submission'
    ? { ...details, kind, chapterIds, ...(historical ? { historical: true } : {}) }
    : kind === 'feedback' ? { ...details, kind, chapterIds }
      : kind === 'resubmission' ? { ...details, kind }
        : chapterId ? { ...details, kind, chapterId } : undefined;
  const minimumDate = command ? publisherMinimumDate(events, command) : '';

  useEffect(() => {
    if (dirty || saving || !openEntry || handledRequest.current === openEntry) return;
    handledRequest.current = openEntry;
    if (onRecord && !unavailable) setBaseline(revision);
    setEffectiveOn('');
    setNote('');
    setChapterIds([]);
    setHistorical(false);
    setError('');
    requestAnimationFrame(() => (dateRef.current ?? document.getElementById('publisher-review'))?.focus());
  }, [openEntry, revision, unavailable]);

  function closeEntry(restoreFocus: boolean) {
    setDirty(false);
    setBaseline(undefined);
    setEffectiveOn('');
    setNote('');
    setChapterIds([]);
    setHistorical(false);
    setError('');
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }

  async function record() {
    if (!onRecord || baseline === undefined || saving || unavailable) return;
    if (baseline !== revision) {
      setError('This project changed while the entry was open. Cancel and reopen the entry to review the current state.');
      return;
    }
    if (invalidEntry(effectiveOn)) {
      setError('Enter a valid date no later than today or leave it blank.');
      dateRef.current?.focus();
      return;
    }
    if (effectiveOn && minimumDate && effectiveOn < minimumDate) {
      setError(`Enter a date on or after ${formatStageEffectiveDate(minimumDate)}.`);
      dateRef.current?.focus();
      return;
    }
    if (noteRequired && !note.trim()) {
      setError(`Enter a ${kind === 'correction' ? 'correction summary' : 'publisher feedback summary'}.`);
      return;
    }
    if (!command || (kind === 'first-submission' && !chapterIds.length)) return;

    setSaving(true);
    setError('');
    try {
      await onRecord(command, baseline);
      closeEntry(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The publisher review entry could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  if (!onRecord && baseline === undefined) return null;
  if (baseline === undefined) return <div className="space-y-2">
    <button ref={triggerRef} type="button" data-publisher-feedback={kind === 'feedback' || undefined} className={actionButton} disabled={Boolean(unavailable)} onClick={event => {
      if (resumeEntry(event.currentTarget)) return;
      setBaseline(revision);
      requestAnimationFrame(() => dateRef.current?.focus());
    }}>{title}</button>
    {unavailable && <p className="text-sm text-gray-700">{unavailable}</p>}
  </div>;

  return <fieldset data-review-dirty={dirty || saving} data-recording={saving} onChangeCapture={()=>setDirty(true)} disabled={saving} className="space-y-3 rounded-lg border border-gray-300 p-4">
    <legend className="px-1 text-sm font-semibold">{title}</legend>
    {dirty && <p role="status">Unsaved entry · Record or cancel before leaving.</p>}
    {!onRecord && <p role="alert">Editing stopped. Copy this entry before leaving.</p>}
    {children}
    <IsoDate label={labels.date} inputRef={dateRef} min={minimumDate} max={today()} hint={dateHelpId} value={effectiveOn} onChange={setEffectiveOn} />
    <p id={dateHelpId} className="text-sm text-gray-600">Leave the date blank if it is unknown.</p>
    <label className="block text-sm font-medium">{noteLabel}
      <textarea rows={3} maxLength={4000} value={note} onChange={event => setNote(event.target.value)} className={field} />
    </label>
    {kind === 'first-submission' && <label className="flex items-start gap-2 text-sm font-medium">
      <input type="checkbox" className="mt-1" checked={historical} onChange={event => {
        setHistorical(event.target.checked);
        setChapterIds([]);
      }} />
      Record a historical submission
    </label>}
    {selectsChapters && <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-semibold">{kind === 'first-submission' ? 'Chapters included in the first submission' : 'Chapters requiring corrections'}</legend>
      <p className="text-sm text-gray-600">{kind === 'first-submission'
        ? historical ? 'Select the listed chapter versions you can confirm were sent to the publisher. The submission and current chapter acceptance are separate decisions.'
          : 'Select the accepted chapters actually sent to the publisher.' : actionTitle
        ? 'Select chapters the publisher asked you to correct. Selecting a chapter again requires a new correction and sign-off. Leave the list clear for volume-level feedback.'
        : 'Select chapters the publisher asked you to correct. Leave the list clear for volume-level feedback.'}</p>
      <div className="max-h-56 space-y-1 overflow-auto">
        {selectableRoster.map(chapter => <label key={chapter.chapterId} className="flex items-start gap-2 break-words text-sm">
          <input type="checkbox" className="mt-1" checked={chapterIds.includes(chapter.chapterId)}
            onChange={event => setChapterIds(event.target.checked
              ? [...chapterIds, chapter.chapterId]
              : chapterIds.filter(id => id !== chapter.chapterId))} />
          <span>{chapter.chapterId} · {chapter.title}
            {historical && <span className="block text-gray-600 [overflow-wrap:anywhere]">{chapter.file || 'Version reference unknown'}</span>}
          </span>
        </label>)}
      </div>
      {kind === 'first-submission' && !selectableRoster.length && <p className="text-sm">Accept a chapter for the publisher manuscript or choose historical submission to record an earlier event.</p>}
    </fieldset>}
    {error && <p role="alert" className="break-words text-sm text-red-800">{error}</p>}
    {unavailable && <p className="text-sm text-gray-700">{unavailable}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={actionButton} disabled={!onRecord || Boolean(unavailable) || (kind === 'first-submission' && !chapterIds.length)} onClick={() => void record()}>{saving ? 'Recording…' : title}</button>
      <button type="button" className={textButton} onClick={async () => { if (!dirty || await askEditor('Discard this publisher entry?')) closeEntry(true); }}>Cancel entry</button>
    </div>
  </fieldset>;
}

function ReviewHistory({ events, chapterId }: { events: readonly PublisherEvent[]; chapterId?: string }) {
  if (!events.length) return null;
  return <details className="border-t border-gray-200 pt-3 text-sm">
    <summary className="cursor-pointer font-medium text-accent">{chapterId ? 'Chapter publisher review history' : 'Publisher review history'}</summary>
    <ol className="mt-2 divide-y divide-gray-200">
      {[...events].reverse().map(event => <li key={`${event.round}-${event.recordedAt}-${event.kind}-${'chapterId' in event ? event.chapterId : ''}`} className="space-y-1 break-words py-2">
        <p className="font-medium">Round {event.round} · {actionText[event.kind].event} · {event.effectiveOn ? formatStageEffectiveDate(event.effectiveOn) : 'Date unknown'}</p>
        <p className="text-gray-600">Recorded by {event.recordedBy}{'chapterId' in event && !chapterId ? ` · ${event.chapterId}` : ''}</p>
        {event.note && <p className="whitespace-pre-wrap">{event.note}</p>}
        {event.kind === 'feedback' && !chapterId && <p>{event.chapterIds.length ? `Corrections requested for ${event.chapterIds.join(', ')}` : 'No chapter corrections requested'}</p>}
        {event.snapshot && event.snapshot.length > 0 && <details>
          <summary className="cursor-pointer">{event.snapshot.length} {event.snapshot.length === 1 ? 'chapter' : 'chapters'} in recorded snapshot</summary>
          <ul className="space-y-2 py-2">
            {event.snapshot.map(row => <li key={row.chapterId} className="[overflow-wrap:anywhere]">
              <p className="font-medium">{row.chapterId} · {row.title}</p>
              <p>{row.file || 'File reference unknown'}</p>
              <p className="text-xs text-gray-600">{row.sha256 ? `Recorded SHA-256 · ${row.sha256}` : 'File fingerprint unknown'}</p>
            </li>)}
          </ul>
        </details>}
      </li>)}
    </ol>
  </details>;
}

function latestSignOff(events: readonly PublisherEvent[], round: number, chapterId: string) {
  return [...events].reverse().find(event => event.kind === 'sign-off' && event.round === round && event.chapterId === chapterId)?.snapshot?.[0];
}

export function PublisherReview({ events, revision, onRecord, chapters, onOpenChapter, openEntry, returnToProofs }: PublisherReviewAccess & {
  chapters: readonly Chapter[];
  onOpenChapter: (chapter: Chapter, trigger: HTMLButtonElement, section: 'publisher-review' | 'readiness') => void;
  openEntry?: object;
  returnToProofs?: ReturnToChapterProofs;
}) {
  const state = publisherReviewState(events);
  const accepted = chapters.filter(isPublisherEligible);
  const missingFile = accepted.filter(chapter => !publisherDocument(chapter));
  const chaptersById = new Map(chapters.map(chapter => [chapter.id, chapter]));
  const awaitingSignOff = state.reopened.filter(id => {
    const chapter = chaptersById.get(id);
    const signature = latestSignOff(events, state.round, id);
    return !state.signed.includes(id) || !publisherSignOffCurrent(chapter, signature);
  });
  const unchanged = state.sent.filter(row => !state.reopened.includes(row.chapterId));
  const changed = unchanged.filter(row => !publisherSubmittedChapterCurrent(chaptersById.get(row.chapterId), row));
  const clearanceMismatches = unchanged.filter(row => {
    const chapter = chaptersById.get(row.chapterId);
    return !chapter || !isPublisherEligible(chapter) || !reviewSnapshotMatches(chapter, row, true);
  });
  const additional = state.round ? accepted.filter(chapter => !state.sent.some(row => row.chapterId === chapter.id)) : [];
  const evidenceMissing = state.sent.filter(row => !row.file || !row.sha256);
  const kind = !state.round ? 'first-submission' : !state.feedback ? 'feedback' : 'resubmission';
  const unavailable = kind === 'first-submission'
    ? !chapters.length ? 'Add at least one chapter to record the submitted roster.' : undefined
    : kind === 'resubmission' && awaitingSignOff.length
      ? 'Sign off all requested chapter corrections before recording a resubmission.'
      : kind === 'resubmission' && changed.length
        ? `Review chapters that changed or lost acceptance before resubmission: ${changed.map(row => row.chapterId).join(', ')}.`
        : undefined;
  const status = !state.round ? 'First submission pending'
    : !state.feedback ? `Round ${state.round} · Awaiting publisher feedback`
      : awaitingSignOff.length ? `Round ${state.round} · Chapter corrections in progress`
        : changed.length ? `Round ${state.round} · Submission roster needs review` : `Round ${state.round} · Ready to record resubmission`;

  return <section aria-labelledby="publisher-review" className="space-y-4 rounded-lg border border-gray-200 bg-white p-4 sm:p-6">
    <h2 id="publisher-review" tabIndex={-1} className="scroll-mt-4 text-xl font-semibold focus-visible:outline-2 focus-visible:outline-focus">Publisher review</h2>
    {returnToProofs && <button type="button" className={textButton} onClick={returnToProofs.navigate}>Back to {returnToProofs.chapterId} {returnToProofs.section === 'readiness' ? 'publisher readiness' : returnToProofs.section === 'publisher-review' ? 'publisher review' : 'proofs'}</button>}
    <p role="status" className="font-semibold text-accent">{status}</p>
    {!state.round && <p className="text-sm text-gray-700">{accepted.length} accepted {accepted.length === 1 ? 'chapter' : 'chapters'} available for the first submission roster.</p>}
    {!state.round && accepted.length > 0 && <details className="text-sm">
      <summary className="cursor-pointer font-medium text-accent">View first submission roster</summary>
      <ul className="mt-2 space-y-1">{accepted.map(chapter => <li key={chapter.id} className="break-words">
        <button type="button" className={textButton} onClick={event => onOpenChapter(chapter, event.currentTarget, 'readiness')}>{chapter.id} · {chapter.title}</button>
      </li>)}</ul>
    </details>}
    {!state.round && missingFile.length > 0 && <p className="text-sm text-gray-700">File evidence is incomplete for {missingFile.map(chapter => chapter.id).join(', ')}.</p>}
    {state.round > 0 && evidenceMissing.length > 0 && <p className="text-sm text-gray-700">The recorded submission has incomplete file evidence for {evidenceMissing.map(row => row.chapterId).join(', ')}.</p>}
    {clearanceMismatches.length > 0 && <div className="space-y-2 text-sm">
      <h3 className="font-semibold">Review chapters against the current submission</h3>
      <ul className="space-y-1">{clearanceMismatches.map(row => {
        const chapter = chaptersById.get(row.chapterId);
        return <li key={row.chapterId} className="break-words">{chapter
          ? <button type="button" className={textButton} aria-label={`Review readiness for ${chapter.id}: ${chapter.title}`}
            onClick={event => onOpenChapter(chapter, event.currentTarget, 'readiness')}>{chapter.id} · {chapter.title}</button>
          : <span>{row.chapterId} · {row.title} · Chapter unavailable</span>}</li>;
      })}</ul>
    </div>}
    {state.reopened.length > 0 && <ul className="space-y-2 text-sm">
      {state.reopened.map(id => {
        const chapter = chaptersById.get(id);
        const row = state.sent.find(chapter => chapter.chapterId === id);
        return <li key={id} className="break-words">
          {chapter
            ? <button type="button" className={textButton} aria-label={`Open corrections for ${id}: ${chapter.title}`} onClick={event => onOpenChapter(chapter, event.currentTarget, 'publisher-review')}>{id} · {chapter.title}</button>
            : <span>{id} · {row?.title ?? 'Chapter unavailable'}</span>}
          <p className="text-gray-600">{!awaitingSignOff.includes(id) ? 'Correction signed off' : state.corrected.includes(id) ? 'Sign-off needed' : 'Correction needed'}</p>
        </li>;
      })}
    </ul>}
    {state.feedback && additional.length > 0 && <div className="text-sm">
      <p className="mb-2 font-semibold">Accepted chapters outside the submitted roster</p>
      <ul className="space-y-1">{additional.map(chapter => <li key={chapter.id} className="break-words">
        <button type="button" className={textButton} onClick={event => onOpenChapter(chapter, event.currentTarget, 'readiness')}>{chapter.id} · {chapter.title}</button>
      </li>)}</ul>
    </div>}
    {<PublisherReviewAction key={`${state.round}-${kind}`} kind={kind} revision={revision} onRecord={onRecord} events={events}
      openEntry={kind === 'first-submission' ? openEntry : undefined}
      historicalRoster={kind === 'first-submission' ? chapters.map(chapter => ({ chapterId: chapter.id, title: chapter.title, file: chapter.manuscriptReadyFile })) : undefined}
      roster={kind === 'first-submission' ? accepted.map(chapter => ({ chapterId: chapter.id, title: chapter.title })) : state.sent.filter(row => chaptersById.has(row.chapterId))} unavailable={unavailable}>
      {kind === 'first-submission' && <p className="text-sm text-gray-600">Confirm that the volume was submitted to the publisher. The entry saves your selected roster and any recorded file evidence.</p>}
      {kind === 'resubmission' && <p className="text-sm text-gray-600">Record the date you resubmitted the volume to the publisher. To record additional publisher feedback, finish or cancel this resubmission entry first.</p>}
    </PublisherReviewAction>}
    {state.feedback && <PublisherReviewAction
      key={`${state.round}-additional`} kind="feedback" actionTitle="Record additional publisher feedback" revision={revision} onRecord={onRecord}
      roster={state.sent.filter(row => chaptersById.has(row.chapterId))} events={events} />}
    <ReviewHistory events={events} />
  </section>;
}

export function ChapterPublisherReview({ events, revision, onRecord, chapter, hasEditableChanges, onOpenReadiness, onOpenEditorialWork }: PublisherReviewAccess & {
  chapter: Chapter;
  hasEditableChanges: boolean;
  onOpenReadiness: () => void;
  onOpenEditorialWork: () => void;
}) {
  const state = publisherReviewState(events);
  const included = state.sent.some(row => row.chapterId === chapter.id);
  const reopened = state.reopened.includes(chapter.id);
  const corrected = state.corrected.includes(chapter.id);
  const signature = latestSignOff(events, state.round, chapter.id);
  const signed = state.signed.includes(chapter.id) && publisherSignOffCurrent(chapter, signature);
  const feedback = [...events].reverse().find(event => event.kind === 'feedback' && event.round === state.round && event.chapterIds.includes(chapter.id));
  const chapterEvents = events.filter(event => event.kind === 'feedback' ? event.chapterIds.includes(chapter.id)
    : 'chapterId' in event ? event.chapterId === chapter.id : event.snapshot?.some(row => row.chapterId === chapter.id));
  const blocked = hasEditableChanges ? 'Save your chapter changes before recording the publisher review entry.'
    : corrected && !canAcceptPublisherManuscript(chapter) ? 'Settle the editorial work before signing off the correction.' : undefined;

  return <div className="space-y-4">
    <p role="status" className="font-semibold text-accent">
      {!state.round ? 'First volume submission pending'
        : !included ? 'Outside the submitted volume roster'
          : !reopened ? `Round ${state.round} · ${state.feedback ? 'No correction requested' : 'Awaiting publisher feedback'}`
            : `Round ${state.round} · ${signed ? 'Correction signed off' : corrected ? 'Sign-off needed' : 'Correction needed'}`}
    </p>
    {reopened && feedback?.note && <div>
      <p className="text-sm font-semibold">Publisher feedback</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm">{feedback.note}</p>
    </div>}
    {reopened && !signed && <div className="flex flex-wrap gap-4 text-sm">
      <button type="button" className={textButton} onClick={onOpenReadiness}>Review publisher readiness</button>
      <button type="button" className={textButton} onClick={onOpenEditorialWork}>Review editorial work</button>
    </div>}
    {reopened && !signed && <PublisherReviewAction
      key={`${state.round}-${corrected ? 'sign-off' : 'correction'}`} kind={corrected ? 'sign-off' : 'correction'}
      revision={revision} onRecord={onRecord} chapterId={chapter.id} events={events} unavailable={blocked}>
      {corrected && <p className="text-sm text-gray-600">Sign off the correction to restore acceptance for the publisher manuscript.</p>}
      {corrected && !publisherDocument(chapter) && <p className="text-sm text-gray-700">This sign-off will have incomplete file evidence.</p>}
    </PublisherReviewAction>}
    {reopened && corrected && !signed && signature && <PublisherReviewAction
      kind="correction" actionTitle="Record another correction" revision={revision} onRecord={onRecord}
      chapterId={chapter.id} events={events} unavailable={hasEditableChanges ? 'Save your chapter changes before recording the correction.' : undefined} />}
    <ReviewHistory events={chapterEvents} chapterId={chapter.id} />
  </div>;
}

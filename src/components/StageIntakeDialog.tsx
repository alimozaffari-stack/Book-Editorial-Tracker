import { askEditor, useDraftProtection } from './useDecision';
import { IsoDate } from './EditorialDate';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChapterStage, ChapterStageRecord } from '../types';
import { inspectDocx, InspectionResult } from '../utils/docxInspection';
import { createFeedbackRecord, createSubmissionRecord } from '../utils/submissionUtils';
import { isCalendarDate, isSafeFeedbackEmailLink } from '../domain/chapterValidation';

const STAGES: Array<{ value: ChapterStage; label: string }> = [
  { value: 'abstract', label: 'Abstract' },
  { value: 'initial-manuscript', label: 'Initial manuscript' },
  { value: 'feedback-sent', label: 'Feedback sent' },
  { value: 'revision', label: 'Revision' },
  { value: 'final-manuscript', label: 'Final manuscript' },
  { value: 'publisher-submission', label: 'Publisher submission' },
  { value: 'typeset-submission', label: 'Typeset submission' },
];

export interface StageIntakeValues { stage: ChapterStage; round: string; effectiveOn: string; wordCount: string; }

export function inferStageFromFileName(fileName: string): { stage: ChapterStage; round?: number } {
  const name = fileName.toLowerCase();
  const roundMatch = /(?:feedback|revision|rev)[ _-]*0*(\d+)/i.exec(fileName)?.[1];
  const round = roundMatch === undefined ? undefined : Number(roundMatch);
  if (name.includes('typeset')) return { stage: 'typeset-submission' };
  if (name.includes('publisher')) return { stage: 'publisher-submission' };
  if (name.includes('final')) return { stage: 'final-manuscript' };
  if (name.includes('feedback')) return { stage: 'feedback-sent', round };
  if (name.includes('revision') || /\brev\s*0*\d+/i.test(fileName)) return { stage: 'revision', round };
  if (name.includes('abstract')) return { stage: 'abstract' };
  return { stage: 'initial-manuscript' };
}

export function validateStageIntake(values: StageIntakeValues): { field?: 'round' | 'effectiveOn' | 'wordCount'; message?: string } {
  if (values.stage === 'revision' && (!/^\d+$/.test(values.round) || Number(values.round) < 1)) return { field: 'round', message: 'Enter a whole-number revision round of 1 or more.' };
  if (values.stage === 'feedback-sent' && (!/^\d+$/.test(values.round) || Number(values.round) < 0)) return { field: 'round', message: 'Enter a whole-number feedback round of 0 or more.' };
  if (!isCalendarDate(values.effectiveOn)) return { field: 'effectiveOn', message: 'Confirm a valid calendar date.' };
  if (!/^\d+$/.test(values.wordCount) || Number(values.wordCount) < 0) return { field: 'wordCount', message: 'Enter a valid whole-number word count.' };
  return {};
}

export type StageDocument = { file: SelectedDocx; inspection: InspectionResult };

export async function pickStageDocument(): Promise<StageDocument | null> {
  if (!window.editorialTracker) throw new Error('Selecting a Word document requires the desktop app.');
  const file = await window.editorialTracker.selectDocx();
  if (!file) return null;
  const inspection = await inspectDocx(file.bytes);
  if (!inspection.valid) throw new Error(inspection.errors.join(' ') || 'The Word document could not be inspected.');
  return { file, inspection };
}

interface Props {
  suspended?: boolean;
  canEdit: boolean;
  chapterId: string;
  chapterTitle: string;
  onAdd: (record: ChapterStageRecord) => Promise<{ ok: boolean; message?: string }>;
  onClose: () => void;
  recordedBy: string;
  feedbackOnly?: boolean;
  initialDocument?: StageDocument;
  initialFeedbackLink?: string;
  initialFeedbackDate?: string;
  initialFeedbackRound?: number;
}

export function StageIntakeDialog({ chapterId, chapterTitle, canEdit, onAdd, onClose, recordedBy, feedbackOnly = false, suspended = false,
  initialDocument, initialFeedbackLink = '', initialFeedbackDate = '', initialFeedbackRound = 0 }: Props) {
  const [file, setFile] = useState<SelectedDocx | null>(initialDocument?.file ?? null);
  const [inspection, setInspection] = useState<InspectionResult | null>(initialDocument?.inspection ?? null);
  const [inferred] = useState(() => initialDocument && inferStageFromFileName(initialDocument.file.fileName));
  const [stage, setStage] = useState<ChapterStage>(feedbackOnly ? 'feedback-sent' : inferred?.stage ?? 'initial-manuscript');
  const [round, setRound] = useState(feedbackOnly ? String(initialFeedbackRound) : String(inferred?.round ?? ''));
  const [emailLink, setEmailLink] = useState(isSafeFeedbackEmailLink(initialFeedbackLink) ? initialFeedbackLink : '');
  const [date, setDate] = useState(feedbackOnly ? initialFeedbackDate :
    (initialDocument?.inspection.documentModifiedAt ?? initialDocument?.file.filesystemModifiedAt ?? '').slice(0, 10));
  const [words, setWords] = useState(String(initialDocument?.inspection.calculatedWordCount ?? ''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const roundRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const wordsRef = useRef<HTMLInputElement>(null);
  const inspectionAllowed = useRef(canEdit);
  useLayoutEffect(() => {
    inspectionAllowed.current = canEdit;
    return () => { inspectionAllowed.current = false; };
  }, [canEdit]);

  const dirty = !!file || !!inspection || !!words || stage !== (feedbackOnly ? 'feedback-sent' : 'initial-manuscript')
    || date !== (feedbackOnly ? initialFeedbackDate : '') || round !== (feedbackOnly ? String(initialFeedbackRound) : '')
    || emailLink !== (isSafeFeedbackEmailLink(initialFeedbackLink) ? initialFeedbackLink : '');
  useDraftProtection(dirty || busy);
  const clearAndClose = async () => {
    if (busy || (dirty && !await askEditor('Discard the unsaved stage entry? The original document will stay in place.'))) return;
    setFile(null);
    setInspection(null);
    onClose();
  };

  const stageRef = useRef<HTMLSelectElement>(null);
  useEffect(() => { (feedbackOnly ? dateRef.current : initialDocument ? stageRef.current : chooseRef.current)?.focus(); }, [feedbackOnly, initialDocument]);

  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (panel.current) panel.current.inert = suspended;
    if (suspended) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog[data-decision]')) return;
      if (event.key === 'Escape' && !busy) { event.preventDefault(); void clearAndClose(); }
      if (event.key !== 'Tab' || !panel.current) return;
      const controls = Array.from(panel.current.querySelectorAll<HTMLElement>(
        'button,input,textarea,select,summary,a[href],[tabindex]'
      )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first || !panel.current.contains(document.activeElement) ||
          document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  const choose = async () => {
    if (!canEdit || busy) return;
    setBusy(true); setError('');
    try {
      const document = await pickStageDocument();
      if (!document || !inspectionAllowed.current) return;
      const { file: selected, inspection: result } = document;
      const inferred = inferStageFromFileName(selected.fileName);
      setFile(selected); setInspection(result); setStage(inferred.stage); setRound(inferred.round === undefined ? '' : String(inferred.round));
      setWords(String(result.calculatedWordCount));
      setDate((result.documentModifiedAt ?? selected.filesystemModifiedAt).slice(0, 10));
    } catch (error) {
      if (inspectionAllowed.current) setError('Nothing was saved. ' + (error instanceof Error ? error.message : 'Choose another Word document.'));
    } finally { setBusy(false); }
  };

  const add = async () => {
    if (!canEdit || busy) return;
    if (!feedbackOnly && (!file || !inspection)) { setError('Choose a Word document first.'); return; }
    const validation = validateStageIntake({ stage, round, effectiveOn: date, wordCount: feedbackOnly ? '0' : words });
    if (validation.message) {
      setError(validation.message);
      ({ round: roundRef, effectiveOn: dateRef, wordCount: wordsRef }[validation.field!]).current?.focus();
      return;
    }
    setBusy(true); setError('');
    try {
      const record = feedbackOnly ? createFeedbackRecord(date, Number(round), recordedBy, emailLink)
        : file && inspection ? createSubmissionRecord({
        stage, revisionNumber: round ? Number(round) : undefined, sourceFileName: file.fileName,
        sourceSizeBytes: file.sizeBytes, sourceSha256: file.sha256, filesystemCreatedAt: file.filesystemCreatedAt,
        filesystemModifiedAt: file.filesystemModifiedAt, documentCreatedAt: inspection.documentCreatedAt,
        documentModifiedAt: inspection.documentModifiedAt, documentTitle: inspection.documentTitle,
        documentCreator: inspection.documentCreator, calculatedWordCount: inspection.calculatedWordCount,
        wordCount: Number(words), wordCountSource: words === String(inspection.calculatedWordCount) ? inspection.wordCountSource : 'manual',
        submittedOn: date, recordedBy,
      }) : undefined;
      if (!record) return;
      const outcome = await onAdd(record);
      if (!outcome.ok) { setError(outcome.message ?? 'Nothing was saved — reload the latest chapter and try again.'); return; }
      setFile(null); setInspection(null); onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Nothing was saved. Try again.');
    } finally { setBusy(false); }
  };

  return (
    <div ref={panel} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="stage-intake-title">
      <div className="flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <header className="shrink-0 border-b border-gray-200 px-4 py-3 sm:px-6">
          <h2 id="stage-intake-title" className="text-lg font-semibold">{feedbackOnly ? 'Record feedback sent for' : 'Attach Word document to'} {chapterId}</h2>
          <p className="text-sm">{chapterTitle}</p>
        </header>
        {!canEdit && <p role="alert" className="px-4 pt-3 text-sm">Editing stopped. Review these values before leaving. Cancel or Escape discards this form.</p>}
        <fieldset disabled={!canEdit} className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto p-4 sm:px-6">
          {feedbackOnly ? <p className="text-sm text-gray-600">Use round 0 for feedback on the initial manuscript. Saving a round already in Stage history updates that entry.</p> :
          <><p className="max-w-[65ch] text-sm text-gray-600">Choose a document, then confirm its stage and date. Saving keeps the original file in place.</p>
          <button ref={chooseRef} onClick={choose} disabled={busy} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-accent disabled:opacity-50">
            {busy && !file ? 'Inspecting…' : file ? 'Choose a different document' : 'Choose Word document'}
          </button></>}
          {file && <p className="wrap-anywhere rounded-lg bg-gray-50 p-3 text-sm font-semibold">{file.fileName}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {!feedbackOnly && <label className="block text-sm font-medium">Stage
              <select ref={stageRef} value={stage} onChange={event => setStage(event.target.value as ChapterStage)} disabled={busy} className="mt-1 block w-full rounded-lg border border-gray-300 p-2">
                {STAGES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>}
            {(stage === 'revision' || stage === 'feedback-sent') && <label className="block text-sm font-medium">Round
              <input ref={roundRef} type="number" min={stage === 'feedback-sent' ? 0 : 1} step="1" value={round} onChange={event => setRound(event.target.value)} disabled={busy} className="mt-1 block w-full rounded-lg border border-gray-300 p-2" />
              {stage === 'revision' && round === '0' && <span className="text-red-800">Confirm a revision round of 1 or more before saving.</span>}
            </label>}
            <IsoDate label={feedbackOnly ? 'Date feedback sent' : 'Effective date'} inputRef={dateRef} value={date} onChange={setDate} disabled={busy} />
            {!feedbackOnly && <label className="block text-sm font-medium">Word count
              <input ref={wordsRef} type="number" min="0" step="1" value={words} onChange={event => setWords(event.target.value)} disabled={busy} className="mt-1 block w-full rounded-lg border border-gray-300 p-2" />
            </label>}
          </div>
          {feedbackOnly && <label className="block text-sm font-medium">Email link (optional)
            <input type="url" value={emailLink} onChange={event => setEmailLink(event.target.value)} maxLength={2048}
              disabled={busy} placeholder="https://…" className="mt-1 block w-full rounded-lg border border-gray-300 p-2" />
          </label>}
          {file && inspection && <details className="rounded-lg border border-gray-200 p-3 text-sm">
            <summary className="cursor-pointer font-medium">File details</summary>
            <dl className="mt-2 grid grid-cols-[auto,minmax(0,1fr)] gap-x-3 gap-y-1 text-gray-600">
              <dt>Size</dt><dd>{file.sizeBytes.toLocaleString()} bytes</dd>
              <dt>SHA-256</dt><dd className="break-all font-mono text-xs">{file.sha256}</dd>
              <dt>File created</dt><dd>{file.filesystemCreatedAt ?? 'Not available'}</dd>
              <dt>File modified</dt><dd>{file.filesystemModifiedAt}</dd>
              <dt>Document created</dt><dd>{inspection.documentCreatedAt ?? 'Not available'}</dd>
              <dt>Document modified</dt><dd>{inspection.documentModifiedAt ?? 'Not available'}</dd>
              <dt>Creator</dt><dd className="wrap-anywhere">{inspection.documentCreator ?? 'Not available'}</dd>
              <dt>Title</dt><dd className="wrap-anywhere">{inspection.documentTitle ?? 'Not available'}</dd>
              <dt>Calculated words</dt><dd>{inspection.calculatedWordCount}</dd>
            </dl>
          </details>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </fieldset>
        <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-gray-200 bg-gray-50 px-4 py-3 sm:px-6">
          <button onClick={clearAndClose} disabled={busy} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium">Cancel</button>
          <button onClick={add} disabled={!canEdit || busy || (!feedbackOnly && !file)} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save stage record'}</button>
        </footer>
      </div>
    </div>
  );
}

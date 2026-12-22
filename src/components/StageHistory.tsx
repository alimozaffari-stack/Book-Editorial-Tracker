import { displayDate } from './EditorialDate';
import { useState } from 'react';
import { ChapterStageRecord } from '../types';
import { deriveCurrentStage } from '../domain/chapterStageHistory';
import StageSourceActions from './StageSourceActions';
import { isSafeFeedbackEmailLink } from '../domain/chapterValidation';

interface Props { 
  records?: ChapterStageRecord[]; 
  conflictRecordIds?: string[];
  canEdit?: boolean; 
  onReasonChange?: (dirty: boolean) => void;
  onVoid?: (recordId: string, reason: string) => Promise<{ ok: boolean; message?: string }>; 
}

export function StageHistory({ records = [], conflictRecordIds = [], canEdit = false, onReasonChange, onVoid }: Props) {
  const current = deriveCurrentStage(records);
  const [voidingId, setVoidingId] = useState<string | null>(null); 
  const [reason, setReason] = useState(''); 
  const [busy, setBusy] = useState(false); 
  const [error, setError] = useState('');
  
  const submitVoid = async () => {
    if (!canEdit || busy || !voidingId || !onVoid) return;
    if (!reason.trim()) { 
      setError('Enter a reason before marking this record as entered by mistake.'); 
      return; 
    }
    setBusy(true); 
    setError('');
    try { 
      const outcome = await onVoid(voidingId, reason.trim()); 
      if (!outcome.ok) { 
        setError(outcome.message ?? 'Nothing was changed. Reload the latest chapter and try again.'); 
        return; 
      } 
      setVoidingId(null); onReasonChange?.(false);
      setReason(''); 
    } finally { 
      setBusy(false); 
    }
  };
  
  return (
    <section className="mb-6 rounded-xl border p-4">
      <h3 id="stage-history-heading" tabIndex={-1} className="scroll-mt-4 font-semibold">Stage history</h3>
      <p className="mt-1 text-sm text-gray-600">
        Current state: {current ? current.stage.replaceAll('-', ' ') : 'No confirmed stage'}
      </p>
      
      {records.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500">No stage records yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-gray-500">
                <th>Stage</th>
                <th>Date</th>
                <th>File or link</th>
                <th>Words</th>
                <th>Status</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {[...records]
                .sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn))
                .map(record => (
                  <tr key={record.id} className="border-b align-top">
                    <td className="py-2">
                      {record.stage.replaceAll('-', ' ')}
                      {record.roundNumber ? ` ${record.roundNumber}` : ''}
                      {conflictRecordIds.includes(record.id) ? (
                        <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">Conflict</span>
                      ) : null}
                    </td>
                    <td>{displayDate(record.effectiveOn)}</td>
                     <td>
                       {record.sourceFileName || record.sourceSha256 ? (
                         <StageSourceActions record={record} compact={true} />
                       ) : !isSafeFeedbackEmailLink(record.feedbackEmailLink) ? '—' : null}
                       {isSafeFeedbackEmailLink(record.feedbackEmailLink) && (
                         <a href={record.feedbackEmailLink} target="_blank" rel="noreferrer" className="block text-accent underline">
                           Open feedback email
                         </a>
                       )}
                     </td>
                    <td>{record.wordCount ?? record.calculatedWordCount ?? '—'}</td>
                    <td>
                      <span className="capitalize">{record.state}</span>
                      {record.voidReason ? (
                        <span className="block text-xs text-gray-500">{record.voidReason}</span>
                      ) : null}
                    </td>
                    <td>
                      {canEdit && record.state === 'active' && (
                        <button 
                          type="button" 
                          onClick={() => { 
                            setVoidingId(record.id); 
                            setReason(''); 
                            setError(''); 
                          }} 
                          className="text-xs font-medium text-red-700 underline"
                        >
                          Mark as entered by mistake
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              }
            </tbody>
          </table>
        </div>
      )}
      
      {voidingId && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3">
          <label className="block text-sm font-medium text-red-900">
            Reason
            <input 
              autoFocus 
              value={reason} 
              onChange={event => { setReason(event.target.value); onReasonChange?.(!!event.target.value); }}
              disabled={!canEdit || busy}
              className="mt-1 w-full rounded border bg-white p-2 text-gray-900" 
            />
          </label>
          {error && (
            <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>
          )}
          <div className="mt-3 flex gap-3">
            <button type="button" className="rounded-lg border border-gray-300 bg-white px-4 py-2 font-medium" disabled={busy} onClick={() => { setVoidingId(null); onReasonChange?.(false); }}>
              Cancel
            </button>
            <button 
              type="button" 
              disabled={!canEdit || busy}
              onClick={submitVoid} 
              className="rounded bg-red-700 px-3 py-2 text-sm text-white disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Confirm mistake'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

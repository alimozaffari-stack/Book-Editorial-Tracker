import { confirmedSubmissionChapterIds, replayPublisherEvents } from './publisher-review-history.mjs';

export function reviewSnapshotMatches(c, s, exact) {
  if (!c || !s || c.id !== s.chapterId || c.title !== s.title) return false;
  const file = (c.manuscriptReadyFile || '').trim(), hash = (c.manuscriptReadyFileSha256 || '').trim().toLowerCase();
  return (( !exact && !s.file) || file === s.file) && ((!exact && !s.sha256) || hash === s.sha256);
}
// A renderer request cannot override the recorded publisher-review decision.
export function assertPublisherSignoffs(chapters, events = []) {
  if (!Array.isArray(events)) throw new Error('Invalid publisher review history.');
  const {state, signatures} = replayPublisherEvents(events);
  const {sent,feedback} = state;
  const reviewed = new Map(state.reopened.map(id => [id, signatures.get(id)]));
  const included = new Set(chapters.map(c => c.id));
  for (const [id, signoff] of reviewed) {
    if (!signoff || !included.has(id)) throw new Error('Publisher export blocked: ' + id + ' needs fresh sign-off. Use Working draft for a partial export.');
  }
  const confirmedRoster = confirmedSubmissionChapterIds(events);
  if ((feedback || confirmedRoster) && sent.length) {
    if (sent.length !== chapters.length || sent.some(row => !included.has(row.chapterId))) {
      throw new Error('Publisher export blocked: the accepted chapters differ from the volume under review.');
    }
    for (const row of sent) {
      if (reviewed.has(row.chapterId)) continue;
      const chapter = chapters.find(c => c.id === row.chapterId);
      if (!reviewSnapshotMatches(chapter, row, Boolean(confirmedRoster))) {
        throw new Error('Publisher export blocked: ' + row.chapterId + ' changed after submission. Reopen that chapter for review.');
      }
    }
  }
  for (const chapter of chapters) {
    if (!reviewed.has(chapter.id)) continue;
    const signed = reviewed.get(chapter.id);
    if (!reviewSnapshotMatches(chapter, signed, true)) {
      throw new Error('Publisher export blocked: ' + chapter.id + ' needs fresh sign-off for its publisher corrections.');
    }
  }
}

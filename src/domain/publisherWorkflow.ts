import type { Chapter, PublisherChapterSnapshot, PublisherCommand, PublisherEvent } from '../types';
import { canAcceptPublisherManuscript, isPublisherEligible } from './publisherAcceptance';
import { compareChaptersBySequence } from './manuscriptCompiler';
import { reviewSnapshotMatches } from '../../electron/publisher-review-export.mjs';
import { confirmedSubmissionChapterIds, replayPublisherEvents as replay, stepPublisherEvent as step } from '../../electron/publisher-review-history.mjs';
export { validatePublisherEvents } from '../../electron/publisher-review-history.mjs';

function check(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }
function row(chapter: Chapter): PublisherChapterSnapshot {
  return { chapterId: chapter.id, title: chapter.title, file: chapter.manuscriptReadyFile?.trim() ?? '',
    sha256: chapter.manuscriptReadyFileSha256?.trim().toLowerCase() ?? '' };
}
export function publisherSignOffCurrent(chapter: Chapter | undefined, snapshot: PublisherChapterSnapshot | undefined): boolean {
  return !!chapter && isPublisherEligible(chapter) && reviewSnapshotMatches(chapter, snapshot, true);
}
export function publisherSubmittedChapterCurrent(chapter: Chapter | undefined, snapshot: PublisherChapterSnapshot): boolean {
  return !!chapter && isPublisherEligible(chapter) && reviewSnapshotMatches(chapter, snapshot, false);
}
export const publisherMinimumDate = (events: readonly PublisherEvent[], command: PublisherCommand): string =>
  replay(events).minimum(command);
export function publisherReviewState(events: readonly PublisherEvent[] = []) { return replay(events).state; }
export function applyPublisherCommand(events: PublisherEvent[], chapters: Chapter[], command: PublisherCommand, actor: string, timestamp: string) {
  const {state, signatures, minimum} = replay(events);
  const get = (id: string) => {
    const chapter = chapters.find(c => c.id === id);
    check(chapter, 'The reviewed chapter no longer exists.');
    return chapter;
  };
  const event: PublisherEvent = { ...structuredClone(command), round: state.round, recordedAt: timestamp, recordedBy: actor };
  if (command.kind === 'first-submission') {
    event.round++;
    const rosterCandidates = (command.historical ? [...chapters] : chapters.filter(isPublisherEligible)).sort(compareChaptersBySequence);
    if (command.historical || command.chapterIds !== undefined) {
      check(Array.isArray(command.chapterIds) && command.chapterIds.length > 0
        && new Set(command.chapterIds).size === command.chapterIds.length
        && command.chapterIds.every(id => rosterCandidates.some(chapter => chapter.id === id)),
      command.historical ? 'Confirm which recorded chapters were historically submitted.' : 'Confirm a submission roster made up of accepted chapters.');
    }
    event.snapshot = rosterCandidates.filter(chapter => command.chapterIds === undefined || command.chapterIds.includes(chapter.id)).map(row);
  } else if (command.kind === 'resubmission') {
    event.round++;
    check(confirmedSubmissionChapterIds(events) || !chapters.some(c => isPublisherEligible(c) && !state.sent.some(s => s.chapterId === c.id)),
      'The accepted chapters differ from the first publisher submission. Review the submission roster before resubmission.');
    event.snapshot = state.sent.map(previous => {
      const chapter = get(previous.chapterId);
      if (!state.reopened.includes(previous.chapterId)) {
        check(publisherSubmittedChapterCurrent(chapter, previous), 'A previously submitted chapter changed or lost acceptance. Reopen it in publisher feedback before resubmission.');
        return { ...previous };
      }
      const signed = signatures.get(chapter.id);
      check(signed && publisherSignOffCurrent(chapter, signed), 'The corrected chapter needs fresh sign-off before resubmission.');
      return { ...signed };
    });
  } else if (command.kind === 'sign-off') {
    const chapter = get(command.chapterId);
    check(canAcceptPublisherManuscript(chapter), 'Settle editorial work before signing off the correction.');
    event.snapshot = [row(chapter)];
  } else if (command.kind === 'feedback') command.chapterIds.forEach(get);
  else if (command.kind === 'correction') get(command.chapterId);
  check(!event.effectiveOn || event.effectiveOn >= minimum(command), 'A publisher event predates an earlier required step.');
  step(state, event, signatures);
  const affected = command.kind === 'feedback' ? command.chapterIds : 'chapterId' in command ? [command.chapterId] : [];
  return { events: [...events,event], chapters: chapters.map(c => affected.includes(c.id)
    ? { ...c, publisherManuscriptAcceptance: command.kind === 'sign-off' ? 'accepted' as const : undefined,
        updatedBy: actor, updatedAt: timestamp, dataRevision: (c.dataRevision ?? 0) + 1 }
    : c) };
}

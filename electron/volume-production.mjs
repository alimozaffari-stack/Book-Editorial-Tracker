import { currentProofApproval } from './proof-approval.mjs';
import { reviewSnapshotMatches } from './publisher-review-export.mjs';
import { replayPublisherEvents } from './publisher-review-history.mjs';

const validTime = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT.*Z$/.test(value) && Number.isFinite(Date.parse(value));
const named = value => typeof value === 'string' && !!value.trim() && value.length <= 500;
const uniqueIds = ids => Array.isArray(ids) && ids.length > 0 && ids.every(named) && ids.length === new Set(ids).size;
const validDate = value => value === '' || (typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

function validateRecord(record) {
  if (!record || !validTime(record.clearedAt) || !named(record.clearedBy) || !uniqueIds(record.chapterIds)
    || ((record.submissionRound !== undefined || record.publisherEventCount !== undefined)
      && (!positiveInteger(record.submissionRound) || !positiveInteger(record.publisherEventCount)))
    || (record.submissionRecordedAt !== undefined && (!validTime(record.submissionRecordedAt) || record.submissionRound === undefined))
    || (record.effectiveOn !== undefined && !validDate(record.effectiveOn))
    || (record.note !== undefined && (typeof record.note !== 'string' || record.note.length > 4000))
    || (record.changedChapterIds !== undefined && !uniqueIds(record.changedChapterIds))
    || (record.supersededProofs !== undefined && (!Array.isArray(record.supersededProofs)
      || record.supersededProofs.some(proof => !proof || !record.chapterIds.includes(proof.chapterId) || !named(proof.cycleId))
      || new Set(record.supersededProofs.map(proof => proof.chapterId)).size !== record.supersededProofs.length))
    || ((record.approvedAt !== undefined || record.approvedBy !== undefined)
      && (!validTime(record.approvedAt) || !named(record.approvedBy) || Date.parse(record.approvedAt) < Date.parse(record.clearedAt)))) {
    throw new Error('Invalid volume production record.');
  }
  return {
    clearedAt: record.clearedAt, clearedBy: record.clearedBy, chapterIds: [...record.chapterIds],
    ...(record.submissionRound !== undefined ? {submissionRound: record.submissionRound, publisherEventCount: record.publisherEventCount} : {}),
    ...(record.submissionRecordedAt !== undefined ? {submissionRecordedAt: record.submissionRecordedAt} : {}),
    ...(record.effectiveOn !== undefined ? {effectiveOn: record.effectiveOn} : {}),
    ...(record.note !== undefined ? {note: record.note} : {}),
    ...(record.changedChapterIds ? {changedChapterIds: [...record.changedChapterIds]} : {}),
    ...(record.supersededProofs ? {supersededProofs: record.supersededProofs.map(({chapterId, cycleId}) => ({chapterId, cycleId}))} : {}),
    ...(record.approvedAt ? {approvedAt: record.approvedAt, approvedBy: record.approvedBy} : {}),
  };
}

export function validateProduction(production) {
  const current = validateRecord(production);
  if (production.history === undefined) return current;
  if (!Array.isArray(production.history) || production.history.length > 5000) throw new Error('Invalid production clearance history.');
  return {...current, history: production.history.map(validateRecord)};
}

function currentVersion(chapter, row) {
  return chapter?.publisherManuscriptAcceptance === 'accepted' && chapter.editorialWorkStatus !== 'open'
    && chapter.editorialWorkStatus !== 'not-started'
    && (chapter.editorialWorkScope !== 'introduction' || chapter.editorialWorkStatus === 'settled')
    && reviewSnapshotMatches(chapter, row, true);
}

function submissionForRound(events, round) {
  return events.find(event => event.round === round && (event.kind === 'first-submission' || event.kind === 'resubmission'));
}

function submittedRows(events, round) {
  return submissionForRound(events, round)?.snapshot ?? [];
}

function pendingProofs(production, chapters) {
  return production.chapterIds.filter(id => {
    const chapter = chapters.find(item => item.id === id);
    const superseded = production.supersededProofs?.some(proof => proof.chapterId === id && proof.cycleId === chapter?.proofCycles?.at(-1)?.id);
    return superseded || !currentProofApproval(chapter);
  });
}

export function productionStatus(project, chapters) {
  const production = project.production;
  const events = project.publisherEvents ?? [];
  const {state} = replayPublisherEvents(events);
  const blocked = (action, message, eligibleChapterIds = []) => ({action, message, eligibleChapterIds, current: false, approved: false});
  if (!state.round) {
    const message = production ? 'The saved production clearance has no recorded publisher submission. Record first submission.' : 'Record first submission before clearing the volume for production.';
    return blocked('submission', message);
  }
  if (state.reopened.length) {
    const conflict = production ? 'The saved production clearance is suspended. ' : '';
    return blocked('publisher-review', `${conflict}Record the revised publisher submission after corrections and fresh sign-off for ${state.reopened.join(', ')}.`);
  }
  const changed = state.sent.filter(row => !currentVersion(chapters.find(chapter => chapter.id === row.chapterId), row));
  if (changed.length) {
    const conflict = production ? 'The saved production clearance is suspended. ' : '';
    return blocked('publisher-review', `${conflict}Chapter versions or acceptance differ from the publisher submission for ${changed.map(row => row.chapterId).join(', ')}. Review the chapter records against the submission, or record actual publisher feedback and any revised submission.`);
  }
  const eligibleChapterIds = state.sent.map(row => row.chapterId);
  if (!production) return blocked('clear', 'Record production clearance for the current publisher submission.', eligibleChapterIds);
  const outside = production.chapterIds.filter(id => !eligibleChapterIds.includes(id));
  if (outside.length) return blocked('reconcile', `The saved production roster includes ${outside.join(', ')}, which are outside the current publisher submission. Reconcile the production clearance.`, eligibleChapterIds);
  if (!production.submissionRecordedAt) return blocked('reconcile', 'The saved production clearance is not linked to a publisher submission. Reconcile the production clearance.', eligibleChapterIds);
  if (production.submissionRound !== state.round || production.publisherEventCount > events.length
    || events[production.publisherEventCount - 1]?.round !== state.round
    || production.submissionRecordedAt !== submissionForRound(events, state.round)?.recordedAt
    || Date.parse(production.submissionRecordedAt) > Date.parse(production.clearedAt)) {
    return blocked('reconcile', 'The publisher submission differs from the one recorded at clearance. Reconcile the production clearance.', eligibleChapterIds);
  }
  if (events.slice(production.publisherEventCount).some(event => event.kind === 'feedback')) {
    return blocked('reconcile', 'Publisher feedback was recorded after clearance. Review the feedback and reconcile the production clearance.', eligibleChapterIds);
  }
  if (production.changedChapterIds?.length) {
    return blocked('reconcile', `Submitted chapter versions or acceptance changed after clearance for ${production.changedChapterIds.join(', ')}. Reconcile the production clearance.`, eligibleChapterIds);
  }
  const pending = pendingProofs(production, chapters);
  if (production.approvedAt && pending.length) {
    return blocked('reconcile', `The saved volume approval lacks valid current chapter proof approval for ${pending.join(', ')}. Reconcile the production clearance.`, eligibleChapterIds);
  }
  const approved = Boolean(production.approvedAt);
  return {action: 'proofs', message: approved ? 'Final volume proof approval recorded.' : 'Production clearance recorded for the current publisher submission.', eligibleChapterIds, current: true, approved};
}

export function preserveProductionConflict(project, chapters, previousChapters = chapters) {
  const {production, publisherEvents = []} = project;
  if (!production?.submissionRound) return production;
  const prior = production.changedChapterIds ?? [];
  const changed = submittedRows(publisherEvents, production.submissionRound)
    .filter(row => !currentVersion(chapters.find(chapter => chapter.id === row.chapterId), row)
      || !currentVersion(previousChapters.find(chapter => chapter.id === row.chapterId), row))
    .map(row => row.chapterId);
  const changedChapterIds = [...new Set([...prior, ...changed])];
  return changedChapterIds.length > prior.length ? {...production, changedChapterIds} : production;
}

export function productionDecision(project, chapters, kind, ids, actor, now, details = {}) {
  const prior = project.production;
  const status = productionStatus(project, chapters);
  if (kind === 'clear' || kind === 'reconcile') {
    if (status.action !== kind) throw new Error(status.message);
    if (!uniqueIds(ids) || ids.some(id => !status.eligibleChapterIds.includes(id))) {
      throw new Error('Select the chapters in the typeset volume from the current publisher submission.');
    }
    if (details.note !== undefined && typeof details.note !== 'string') throw new Error('Enter a valid clearance note.');
    const note = details.note?.trim();
    if (kind === 'reconcile' && !note) throw new Error('Record the reason for reconciling the production clearance.');
    const events = project.publisherEvents;
    const effectiveOn = details.effectiveOn ?? '';
    if (!validDate(effectiveOn)) throw new Error('Enter a valid clearance date.');
    if (effectiveOn && events.some(event => event.effectiveOn > effectiveOn)) throw new Error('Clearance predates a recorded publisher event.');
    const {state} = replayPublisherEvents(events);
    const submissionRecordedAt = submissionForRound(events, state.round).recordedAt;
    if (Date.parse(submissionRecordedAt) > Date.parse(now)) throw new Error('The current submission has a future recording timestamp. Review it before clearing production.');
    const history = prior ? [...(prior.history ?? []), validateRecord(prior)] : undefined;
    const supersededProofs = ids.flatMap(chapterId => {
      const chapter = chapters.find(item => item.id === chapterId);
      const oldProofId = chapter?.proofCycles?.at(-1)?.id;
      if (!oldProofId) return [];
      const inclusionIndex = history?.findLastIndex(record => record.chapterIds.includes(chapterId)) ?? -1;
      const inclusion = history?.[inclusionIndex];
      const earlierSubmission = inclusion?.submissionRound && submissionForRound(events, inclusion.submissionRound);
      const previous = earlierSubmission && earlierSubmission.recordedAt === inclusion.submissionRecordedAt
        && earlierSubmission.snapshot.find(row => row.chapterId === chapterId);
      const invalid = !previous || !currentVersion(chapter, previous) || history.slice(inclusionIndex).some(record =>
        record.changedChapterIds?.includes(chapterId)
        || record.supersededProofs?.some(proof => proof.chapterId === chapterId && proof.cycleId === oldProofId));
      return invalid ? [{chapterId, cycleId: oldProofId}] : [];
    });
    return validateProduction({chapterIds: ids, clearedAt: now, clearedBy: actor,
      submissionRound: state.round, submissionRecordedAt,
      publisherEventCount: events.length, effectiveOn, note, history,
      ...(supersededProofs.length ? {supersededProofs} : {})});
  }
  if (kind !== 'approve' || !status.current || status.approved) throw new Error(status.message);
  if (!uniqueIds(ids) || ids.length !== prior.chapterIds.length || prior.chapterIds.some(id => !ids.includes(id))) {
    throw new Error('The production roster changed.');
  }
  const pending = pendingProofs(prior, chapters);
  if (pending.length) throw new Error(`Record final chapter proof approval for ${pending.join(', ')}.`);
  return validateProduction({...prior, approvedAt: now, approvedBy: actor});
}

export function assertChapterProofAvailable(project, chapters, chapterId, action) {
  const status = productionStatus(project, chapters);
  if (!status.current) throw new Error(status.message);
  if (status.approved) throw new Error('Production is approved; proof records are read-only.');
  if (!project.production.chapterIds.includes(chapterId)) throw new Error('This chapter is not in the production proof set.');
  const latest = chapters.find(chapter => chapter.id === chapterId)?.proofCycles?.at(-1);
  const superseded = project.production.supersededProofs?.some(proof => proof.chapterId === chapterId && proof.cycleId === latest?.id) ?? false;
  if (action !== 'typeset-proof-received' && superseded) {
    throw new Error('Record the revised typeset proof for this chapter before continuing proof review.');
  }
  return superseded;
}

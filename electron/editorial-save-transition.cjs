const { createHash } = require('node:crypto');
const { isDeepStrictEqual: same } = require('node:util');
const {
  assertChapterProofAvailable, preserveProductionConflict, productionDecision, productionStatus, validateProduction,
} = require('./volume-production.mjs');
const { currentProofApproval, proofApprovalBlocker, proofCycleOrderIsValid, validateProofCycles } = require('./proof-approval.mjs');

const deletionReceipts = new Map();
const proofDigest = cycles => createHash('sha256').update(JSON.stringify(cycles)).digest('hex');
const prefixMatches = (prior, next) => prior.length <= next.length && same(prior, next.slice(0, prior.length));

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function clearEditorialDeletionReceipts(filePath) {
  deletionReceipts.delete(filePath);
}

function validateProofTransition(prior, chapter, action) {
  const existing = prior.chapters.find(item => item?.id === chapter.id);
  const before = existing.proofCycles ?? [];
  const after = chapter.proofCycles;
  check(validateProofCycles(before) && proofCycleOrderIsValid(before)
    && Array.isArray(after) && validateProofCycles(after) && proofCycleOrderIsValid(after),
  'Proof rounds must be in order and have valid records with distinct IDs.');
  const superseded = assertChapterProofAvailable(prior.project, prior.chapters, chapter.id, action);
  const previous = before.at(-1);
  const latest = after.at(-1);
  if (action === 'typeset-proof-received') {
    check(after.length === before.length + 1 && prefixMatches(before, after) && latest.round === (previous?.round ?? 0) + 1
      && !latest.reviews.length && !latest.corrections.length && latest.finalApproval === undefined,
    'Record the new proof as a fresh round without reviews, corrections or approval.');
    check(superseded || !previous?.reviews.some(review => review.status === 'corrections-requested') || previous.corrections.length,
      'Return proof corrections before recording a revised proof cycle.');
    return;
  }

  check(previous && latest && after.length === before.length && prefixMatches(before.slice(0, -1), after),
    'Only the latest proof round can be changed.');
  if (action === 'proof-review-recorded') {
    const review = latest.reviews.at(-1);
    check(!previous.finalApproval && !previous.corrections.length && latest.reviews.length === previous.reviews.length + 1
      && review.id && review.reviewer && !previous.reviews.some(item => item.role === review.role || item.id === review.id)
      && same(latest, { ...previous, reviews: [...previous.reviews, review] }),
    'Record one new reviewer decision against the latest proof.');
  } else if (action === 'proof-corrections-returned') {
    const correction = latest.corrections[0];
    check(!currentProofApproval(existing) && !previous.corrections.length
      && previous.reviews.some(review => review.status === 'corrections-requested')
      && correction?.id && same(latest, { ...previous, corrections: [correction] }),
    'Record the return of requested corrections against the latest proof.');
  } else if (action === 'final-proof-approved') {
    check(!previous.finalApproval && latest.finalApproval?.approvedBy
      && same(latest, { ...previous, finalApproval: latest.finalApproval }),
    'Explicit final approval must apply to the latest unapproved proof.');
    const blocker = proofApprovalBlocker(previous);
    check(!blocker, blocker);
  } else {
    throw new Error('Use the dedicated proof actions to record proof evidence.');
  }
}

function validateProductionTransition(prior, next, activity, priorEvents, nextEvents) {
  const before = prior.project.production && validateProduction(prior.project.production);
  const after = next.project.production && validateProduction(next.project.production);
  const carriedForward = before && preserveProductionConflict(
    { ...prior.project, production: before }, next.chapters, prior.chapters);
  if (same(carriedForward, after)) {
    if (before) {
      check(productionStatus(prior.project, prior.chapters).current || !productionStatus(next.project, next.chapters).current,
        'Reconcile the saved production clearance before it can apply again.');
    }
    return;
  }
  const kind = { 'production-clear': 'clear', 'production-reconcile': 'reconcile', 'production-approve': 'approve' }[activity?.action];
  check(kind && after, 'Save the current production record and use the dedicated production action for a new decision.');
  check(same(priorEvents, nextEvents), 'Save publisher events before recording the production decision.');
  check(same(after.chapterIds, activity.chapterIds), 'The production roster changed. Review the selected chapters again.');
  const actor = kind === 'approve' ? after.approvedBy : after.clearedBy;
  const timestamp = kind === 'approve' ? after.approvedAt : after.clearedAt;
  check(actor === activity.actorEmail, 'The production decision is missing its editor attribution.');
  const expected = productionDecision({ ...prior.project, production: before }, prior.chapters, kind,
    after.chapterIds, actor, timestamp, { effectiveOn: after.effectiveOn, note: after.note });
  check(same(expected, after), 'The production decision does not match the saved publisher submission and proof records.');
  check(productionStatus(next.project, next.chapters).current, 'Resolve the production conflict before recording a new decision.');
}

// Only these in-memory receipts permit Undo to reintroduce proof records removed by a saved deletion.
// Receipt updates are committed after the atomic file write succeeds.
function prepareEditorialSave(prior, next, filePath, owner, currentHash) {
  const last = deletionReceipts.get(filePath);
  const receipts = new Map(last?.owner === owner && last.hash === currentHash ? last.receipts : []);
  const activity = next.activity[0];
  const newActivity = activity?.id && !prior.activity.some(item => item?.id === activity.id) ? activity : undefined;
  const priorEvents = prior.project.publisherEvents ?? [];
  const nextEvents = next.project.publisherEvents ?? [];

  const reset = newActivity?.action === 'project-started' && typeof next.project.generationId === 'string'
    && next.project.generationId !== prior.project.generationId && !next.chapters.length
    && !nextEvents.length && next.project.production === undefined;
  if (reset) return () => clearEditorialDeletionReceipts(filePath);

  check(prefixMatches(priorEvents, nextEvents), 'Saved publisher events must be preserved.');
  if (nextEvents.length > priorEvents.length) {
    check(nextEvents.length === priorEvents.length + 1 && newActivity?.action === 'publisher-' + nextEvents.at(-1).kind,
      'Record each publisher event with its dedicated action before continuing.');
  }

  const nextChapters = new Map(next.chapters.map(chapter => [chapter?.id, chapter]));
  const priorChapters = new Map(prior.chapters.map(chapter => [chapter?.id, chapter]));
  check(priorChapters.size === prior.chapters.length && nextChapters.size === next.chapters.length,
    'Chapter IDs must be distinct before saving editorial decisions.');
  validateProductionTransition(prior, next, newActivity, priorEvents, nextEvents);

  for (const [id, existing] of priorChapters) {
    if (nextChapters.has(id) || !(existing?.proofCycles?.length)) continue;
    check(newActivity?.action === 'chapter-deleted' && Array.isArray(newActivity.chapterIds) && newActivity.chapterIds.includes(id),
      'Remove a chapter with proof records through the chapter deletion action.');
    receipts.set(id, proofDigest(existing.proofCycles));
  }
  let changedProofCount = 0;
  for (const [id, chapter] of nextChapters) {
    const existing = priorChapters.get(id);
    const before = existing?.proofCycles ?? [];
    const after = chapter?.proofCycles ?? [];
    if (same(before, after)) continue;
    if (!existing) {
      check(newActivity?.action === 'chapter-restored' && Array.isArray(newActivity.chapterIds) && newActivity.chapterIds.includes(id)
        && receipts.get(id) === proofDigest(after), 'This chapter has no matching saved deletion to restore its proof records.');
      receipts.delete(id);
      continue;
    }
    changedProofCount += 1;
    check(changedProofCount === 1 && newActivity?.chapterId === id && same(priorEvents, nextEvents),
      'Record each proof action separately for its chapter.');
    validateProofTransition(prior, chapter, newActivity.action);
    assertChapterProofAvailable(next.project, next.chapters, id, newActivity.action);
  }
  // A fresh chapter using a deleted ID cannot later recover the former chapter's evidence.
  for (const id of nextChapters.keys()) receipts.delete(id);

  return hash => {
    clearEditorialDeletionReceipts(filePath);
    if (!receipts.size) return;
    // Match the bounded recent-project list while paths contain live Undo state.
    if (deletionReceipts.size >= 50) deletionReceipts.delete(deletionReceipts.keys().next().value);
    deletionReceipts.set(filePath, { owner, hash, receipts });
  };
}

module.exports = { clearEditorialDeletionReceipts, prepareEditorialSave };

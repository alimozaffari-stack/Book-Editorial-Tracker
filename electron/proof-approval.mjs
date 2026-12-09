export const validProofDate = value => value === undefined || (typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));
export const validProofText = (value, max = 2048) => value === undefined || (typeof value === 'string' &&
  value.trim().length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value));
export const validProofReference = value => value === undefined || (validProofText(value) &&
  !value.includes('\\') && (!/^https:/i.test(value) || /^https:\/\/[^\s/]+(?:\/[^\s]*)?$/i.test(value)));
export const validProofHash = value => value === undefined || (typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value));

function validReview(review) {
  return review && validProofText(review.id, 300) && (review.role === 'editor' || review.role === 'author') &&
    validProofText(review.reviewer, 120) && ['approved', 'corrections-requested', 'not-applicable'].includes(review.status) &&
    validProofDate(review.reviewedOn) && validProofText(review.note) && validProofReference(review.reference);
}

function validCorrection(correction) {
  return correction && validProofText(correction.id, 300) && validProofDate(correction.returnedOn) &&
    validProofText(correction.note) && validProofReference(correction.reference);
}

function validApprovalDetails(approval) {
  return validProofText(approval.approvedBy, 120) && validProofDate(approval.approvedOn) &&
    validProofReference(approval.reference);
}

function validCycle(cycle) {
  return cycle && typeof cycle === 'object' && typeof cycle.id === 'string' && cycle.id.trim() &&
    Number.isInteger(cycle.round) && cycle.round > 0 && validProofDate(cycle.proofReceivedOn) &&
    validProofReference(cycle.proofReference) && validProofHash(cycle.proofSha256) &&
    Array.isArray(cycle.reviews) && cycle.reviews.length <= 20 && cycle.reviews.every(validReview) &&
    Array.isArray(cycle.corrections) && cycle.corrections.length <= 100 && cycle.corrections.every(validCorrection) &&
    (!cycle.finalApproval || validApprovalDetails(cycle.finalApproval));
}

// Shape validation lets projects open with unsupported approval evidence on record.
export function validateProofCycles(value) {
  return value === undefined || (Array.isArray(value) && value.length <= 100 && value.every(validCycle));
}

export function proofCycleOrderIsValid(cycles) {
  return new Set(cycles.map(cycle => cycle.id)).size === cycles.length &&
    cycles.every((cycle, index) => index === 0 || cycles[index - 1].round < cycle.round);
}

export function proofApprovalBlocker(cycle) {
  const reviews = cycle.reviews.filter(review => review.id && review.reviewer && validReview(review));
  if (!reviews.some(review => review.role === 'editor' && review.status === 'approved')) {
    return 'Final production clearance requires an explicit approved editor proof review.';
  }
  if (!reviews.some(review => review.role === 'author' && (review.status === 'approved' || review.status === 'not-applicable'))) {
    return 'Record explicit author approval or author review not-applicable before final approval.';
  }
  if (cycle.corrections.length || cycle.reviews.some(review => review.status === 'corrections-requested')) {
    return 'Resolve proof corrections before final approval.';
  }
  return undefined;
}

export function currentProofApproval(chapter) {
  const cycles = chapter?.proofCycles;
  if (!cycles || !validateProofCycles(cycles) || !proofCycleOrderIsValid(cycles)) return undefined;
  const current = cycles.at(-1);
  const approval = current?.finalApproval;
  return approval?.approvedBy && validApprovalDetails(approval) && !proofApprovalBlocker(current) ? approval : undefined;
}

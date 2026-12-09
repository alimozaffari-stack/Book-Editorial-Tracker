import test from 'node:test';
import assert from 'node:assert/strict';
import { addProofCorrection, addProofReview, addTypesetProof, approveFinalProof, currentProofApproval, validateProofCycles } from '../src/domain/proofProduction';
import type { Chapter, PublisherEvent } from '../src/types';
import { productionDecision } from '../electron/volume-production.mjs';

const chapter = (): Chapter => ({ id: 'CH-01', contributorId: 'A', contributorName: 'Author', contributorEmail: 'author@example.com', title: 'Chapter', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' });

const submittedAt = '2026-01-01T00:00:00Z';
const clearedAt = '2026-01-02T00:00:00Z';
const approvedAt = '2026-01-03T00:00:00Z';

function submittedChapter() {
  const accepted: Chapter = { ...chapter(), publisherManuscriptAcceptance: 'accepted' };
  const submission: PublisherEvent = {
    kind: 'first-submission', round: 1, effectiveOn: '', note: '', recordedAt: submittedAt, recordedBy: 'Editor',
    snapshot: [{ chapterId: accepted.id, title: accepted.title, file: '', sha256: '' }],
  };
  const publisherEvents = [submission];
  const production = productionDecision({ publisherEvents }, [accepted], 'clear', [accepted.id], 'Editor', clearedAt);
  return { accepted, project: { publisherEvents, production } };
}

test('proof production records cycles, role reviews, correction returns, and explicit clearance', () => {
  const { accepted, project } = submittedChapter();
  let current = addTypesetProof(accepted, { proofReference: 'proof-round-1.pdf' });
  const first = current.proofCycles![0].id;
  current = addProofReview(current, first, { role: 'author', reviewer: 'Author', status: 'not-applicable' });
  current = addProofReview(current, first, { role: 'editor', reviewer: 'Editor', status: 'corrections-requested', note: 'Fix caption' });
  current = addProofCorrection(current, first, { note: 'Caption correction returned' });
  assert.throws(() => approveFinalProof(current, first, { approvedBy: 'Editor' }), /approved editor/);
  current = addTypesetProof(current, {});
  const second = current.proofCycles![1].id;
  assert.equal(currentProofApproval(current), undefined);
  assert.throws(() => approveFinalProof(current, first, { approvedBy: 'Editor' }), /latest unapproved proof cycle/);
  current = addProofReview(current, second, { role: 'author', reviewer: 'Author', status: 'not-applicable' });
  current = addProofReview(current, second, { role: 'editor', reviewer: 'Editor', status: 'approved' });
  current = approveFinalProof(current, second, { approvedBy: 'Editor' });
  assert.equal(current.proofCycles![1].finalApproval?.approvedBy, 'Editor');
  assert.equal(currentProofApproval(current)?.approvedBy, 'Editor');
  assert.equal(productionDecision(project, [current], 'approve', [current.id], 'Editor', approvedAt).approvedAt, approvedAt);
  assert.throws(() => addProofReview(current, first, { role: 'editor', reviewer: 'Other', status: 'approved' }), /latest proof cycle/);
});

test('revised proof cannot be recorded before correction return', () => {
  let current = addTypesetProof(chapter(), {});
  const id = current.proofCycles![0].id;
  current = addProofReview(current, id, { role: 'editor', reviewer: 'Editor', status: 'corrections-requested' });
  assert.throws(() => addTypesetProof(current, {}), /Return proof corrections/);
});

test('an imported final approval without the required reviews cannot approve the volume', () => {
  const { accepted, project } = submittedChapter();
  const current = addTypesetProof(accepted, {});
  current.proofCycles![0].finalApproval = { approvedBy: 'Editor' };
  assert.equal(validateProofCycles(current.proofCycles), true);
  assert.equal(currentProofApproval(current), undefined);

  assert.throws(
    () => productionDecision(project, [current], 'approve', [current.id], 'Editor', approvedAt),
    /final chapter proof approval/,
  );
});

test('an imported approval on a proof with outstanding corrections stays historical after correction return', () => {
  let current = addTypesetProof(chapter(), {});
  const first = current.proofCycles![0].id;
  current = addProofReview(current, first, { role: 'author', reviewer: 'Author', status: 'corrections-requested' });
  current = addProofReview(current, first, { role: 'editor', reviewer: 'Editor', status: 'approved' });
  current.proofCycles![0].finalApproval = { approvedBy: 'Editor' };
  assert.equal(currentProofApproval(current), undefined);

  current = addProofCorrection(current, first, { note: 'Corrections returned' });
  current = addTypesetProof(current, {});
  assert.equal(current.proofCycles![0].finalApproval?.approvedBy, 'Editor');
  assert.deepEqual(current.proofCycles![1].reviews, []);
  assert.equal(currentProofApproval(current), undefined);
});

test('an imported superseded proof cannot be approved by moving it to the end of history', () => {
  let current = addTypesetProof(chapter(), {});
  const first = current.proofCycles![0].id;
  current = addProofReview(current, first, { role: 'author', reviewer: 'Author', status: 'approved' });
  current = addProofReview(current, first, { role: 'editor', reviewer: 'Editor', status: 'approved' });
  current = addTypesetProof(current, {});
  current.proofCycles!.reverse();

  assert.throws(() => approveFinalProof(current, first, { approvedBy: 'Editor' }), /proof.*order/i);
});

test('a valid approval remains on record when a new proof supersedes it', () => {
  let current = addTypesetProof(chapter(), {});
  const first = current.proofCycles![0].id;
  current = addProofReview(current, first, { role: 'author', reviewer: 'Author', status: 'approved' });
  current = addProofReview(current, first, { role: 'editor', reviewer: 'Editor', status: 'approved' });
  current = approveFinalProof(current, first, { approvedBy: 'Editor' });
  current = addTypesetProof(current, {});

  assert.equal(current.proofCycles![0].finalApproval?.approvedBy, 'Editor');
  assert.equal(currentProofApproval(current), undefined);
});

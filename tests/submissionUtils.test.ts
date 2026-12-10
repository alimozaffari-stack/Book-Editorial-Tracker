import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFeedbackRecord, createSubmissionRecord, CreateSubmissionParams, syncFeedbackFromForm } from '../src/utils/submissionUtils';
import { createChapter } from '../src/utils/chapterImport';

test('saving outgoing feedback creates one history record and a repeat save changes nothing', () => {
  const chapter = {
    ...createChapter({ id: 'CH01', title: 'Chapter', contributorName: 'Author' }),
    publisherManuscriptAcceptance: 'accepted' as const,
  };
  const edited = { ...chapter, feedbackSent: 'Yes', dateFeedbackSent: '22/05/2026',
    feedbackLink: 'https://example.com/feedback' };
  const submissions = syncFeedbackFromForm(edited, chapter, 'Editor');
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].effectiveOn, '2026-05-22');
  assert.equal(submissions[0].feedbackEmailLink, edited.feedbackLink);
  const saved = { ...edited, submissions };
  assert.equal(syncFeedbackFromForm(saved, saved, 'Editor'), submissions);
  assert.equal(syncFeedbackFromForm({ ...edited, dateFeedbackSent: '' }, chapter, 'Editor').length, 0);
});

test('feedback can be recorded with a date and no document or link', () => {
  const record = createFeedbackRecord('2026-12-10', 0, 'Editor');
  assert.equal(record.stage, 'feedback-sent');
  assert.equal(record.effectiveOn, '2026-12-10');
  assert.equal(record.roundNumber, 0);
  assert.equal(record.sourceFileName, undefined);
  assert.equal(record.sourceSha256, undefined);
  assert.equal(record.feedbackEmailLink, undefined);
  assert.equal(record.wordCount, undefined);
  assert.throws(() => createFeedbackRecord('2026-02-30', 0, 'Editor'));
  assert.throws(() => createFeedbackRecord('2026-12-10', 0, 'Editor', 'javascript:alert(1)'));
  assert.throws(() => createFeedbackRecord('2026-12-10', 0, 'Editor', 'https://user:password@example.com'));
});

test('createSubmissionRecord generates correct fields', () => {
  const params: CreateSubmissionParams = {
    stage: 'revision',
    revisionNumber: 2,
    sourceFileName: 'test.docx',
    sourceSizeBytes: 12345,
    sourceSha256: 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
    filesystemCreatedAt: '2023-01-01T00:00:00.000Z',
    filesystemModifiedAt: '2023-01-02T00:00:00.000Z',
    documentCreatedAt: undefined,
    documentModifiedAt: undefined,
    documentTitle: undefined,
    documentCreator: undefined,
    calculatedWordCount: 1000,
    wordCount: 950,
    wordCountSource: 'manual',
    submittedOn: '2023-01-03',
    recordedBy: 'tester@example.com',
  };
  const record = createSubmissionRecord(params);
  assert.equal(record.id, `revision:2:${params.sourceSha256}`);
  assert.equal(record.stage, 'revision');
  assert.equal(record.roundNumber, 2);
  assert.equal(record.sourceFileName, 'test.docx');
  assert.equal(record.wordCount, 950);
  assert.equal(record.wordCountSource, 'manual');
  assert.equal(record.recordedBy, 'tester@example.com');
  assert.equal(record.state, 'active');
});

test('createSubmissionRecord omits optional metadata that is unavailable', () => {
  const record = createSubmissionRecord({
    stage: 'initial-manuscript',
    sourceFileName: 'chapter.docx',
    sourceSizeBytes: 12345,
    sourceSha256: 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
    filesystemModifiedAt: '2023-01-02T00:00:00.000Z',
    calculatedWordCount: 1000,
    wordCount: 1000,
    wordCountSource: 'calculated',
    submittedOn: '2023-01-03',
    recordedBy: 'tester@example.com',
  });

  assert.ok(
    Object.values(record).every(value => value !== undefined),
    'Firestore-bound records must not contain undefined values',
  );
  assert.ok(!('roundNumber' in record));
  assert.ok(!('sourceRelativePath' in record));
  assert.ok(!('documentTitle' in record));
});

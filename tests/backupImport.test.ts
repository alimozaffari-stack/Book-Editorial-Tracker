import assert from 'node:assert/strict';
import test from 'node:test';
import { backupCollectionCounts, chaptersFromBackup } from '../src/domain/backupImport';
import { createChapter } from '../src/utils/chapterImport';

test('chaptersFromBackup accepts and normalizes only the chapter collection', () => {
  const chapters = chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author' }], users: [{ id: 'u' }] } });
  assert.deepEqual(chapters, [createChapter({ id: 'CH01', title: 'One', contributorName: 'Author' })]);

  const v2Chapters = chaptersFromBackup({
    format: 'editorial-review-tracker-backup',
    version: 2,
    project: {
      name: 'Project',
      generationId: 'g1',
      startedAt: '2026-08-11T00:00:00.000Z',
      startedBy: 'owner@example.com',
      updatedAt: '2026-08-12T00:00:00.000Z',
    },
    collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author' }], users: [{ id: 'u' }] },
  });
  assert.deepEqual(v2Chapters, [createChapter({ id: 'CH01', title: 'One', contributorName: 'Author' })]);
});

test('chaptersFromBackup accepts version 2 backup without top-level project metadata', () => {
  assert.deepEqual(chaptersFromBackup({
    format: 'editorial-review-tracker-backup',
    version: 2,
    collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author' }] },
  }), [createChapter({ id: 'CH01', title: 'One', contributorName: 'Author' })]);
});

test('chaptersFromBackup rejects invalid top-level project metadata when provided', () => {
  assert.throws(() => chaptersFromBackup({
    format: 'editorial-review-tracker-backup',
    version: 2,
    project: { name: '', generationId: 'g1', startedAt: '2026-08-11T00:00:00.000Z', startedBy: 'owner@example.com', updatedAt: '2026-08-12T00:00:00.000Z' },
    collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author' }] },
  }), /project/i);
});

test('chaptersFromBackup rejects malformed backups', () => {
  assert.throws(() => chaptersFromBackup({ format: 'other', version: 1, collections: { chapters: [] } }));
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 3, collections: { chapters: [] } }), /format/i);
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{}] } }));
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author', folderUrl: 'G:\\Book\\C01' }] } }), /reference/i);
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author', feedbackLink: 'file:///G:/Book/feedback.docx' }] } }), /reference/i);
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author', feedbackSent: 42 }] } }), /invalid chapter/i);
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author', submissions: [{ id: 'x', stage: 'wrong' }] }] } }), /stage history/i);
  const invalidRecord = (changes: Record<string, unknown>) => ({ id: 'x', stage: 'revision', roundNumber: 1, effectiveOn: '2026-08-13', recordedAt: '2026-08-13T00:00:00Z', recordedBy: 'editor@example.com', state: 'active', ...changes });
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author', submissions: [invalidRecord({ effectiveOn: 'not-a-date' })] }] } }), /stage history/i);
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author', submissions: [invalidRecord({ roundNumber: 1.5 })] }] } }), /stage history/i);
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author', submissions: [invalidRecord({ roundNumber: undefined })] }] } }), /stage history/i);
  assert.throws(() => chaptersFromBackup({ format: 'editorial-review-tracker-backup', version: 1, collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author', submissions: [invalidRecord({ sourceFileName: 'C:\\secret.docx' })] }] } }), /stage history/i);
});

test('backupCollectionCounts reports users and activity as informational only', () => {
  assert.deepEqual(backupCollectionCounts({ collections: { chapters: [1], users: [1, 2], auditEvents: [1, 2, 3] } }), { chapters: 1, users: 2, auditEvents: 3 });
});

test('backup import preserves and validates feedback links for each round', () => {
  const record = {
    id: 'feedback-0', stage: 'feedback-sent', roundNumber: 0, state: 'active',
    effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00Z', recordedBy: 'Editor',
    feedbackEmailLink: 'https://example.com/message/1',
  };
  const backup = (feedbackEmailLink: string) => ({
    format: 'editorial-review-tracker-backup', version: 2,
    collections: { chapters: [{ id: 'CH01', title: 'One', contributorName: 'Author', submissions: [{ ...record, feedbackEmailLink }] }] },
  });
  assert.deepEqual(chaptersFromBackup(backup(record.feedbackEmailLink))[0].submissions, [record]);
  assert.throws(() => chaptersFromBackup(backup('file:///private.docx')), /stage history/i);
});

test('chapter-only JSON import keeps internal history and excludes authority recorded for the source volume', () => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const original = {
    ...createChapter({id:'CH03',title:'Shared chapter',contributorName:'Author'}),
    abstractText: 'Chapter abstract',
    publisherManuscriptAcceptance: 'accepted',
    publisherSubmission: 'Yes', publisherSubmissionDate: '2026-01-01',
    typesetSubmission: 'Yes', typesetSubmissionDate: '2026-01-01',
    requirementChecks: {publisherSpecificApproval:'complete'},
    proofCycles: [{id:'proof-a',round:1,reviews:[],corrections:[],finalApproval:{approvedBy:'Book A editor'}}],
    submissions: ['initial-manuscript','publisher-submission','typeset-submission'].map((stage,index)=>({
      id:`stage-${index}`,stage,state:'active',recordedAt:timestamp,recordedBy:'Book A editor',effectiveOn:'2026-01-01',
    })),
    historyResolutions: ['initialChapterSubmission','publisherSubmission','typesetSubmission'].map(field=>({
      field,previous:'No',value:'Yes',source:'Recorded in Book A',confirmedBy:'Book A editor',confirmedAt:timestamp,
    })),
  };
  const [chapter] = chaptersFromBackup({format:'editorial-review-tracker-backup',version:2,collections:{chapters:[original]}});
  for (const key of ['publisherManuscriptAcceptance','publisherSubmission','publisherSubmissionDate','typesetSubmission',
    'typesetSubmissionDate','requirementChecks','proofCycles'] as const) assert.equal(chapter[key],undefined,key);
  assert.deepEqual(chapter.submissions?.map(record=>record.stage),['initial-manuscript']);
  assert.deepEqual(chapter.historyResolutions?.map(record=>record.field),['initialChapterSubmission']);
  assert.equal(chapter.abstractText,original.abstractText);
  assert.equal(original.publisherManuscriptAcceptance,'accepted');
});

test('backup chapter intake retains reviewed tasks, editorial scope and the readiness decision', () => {
  const chapter = {
    ...createChapter({ id: 'CH01', title: 'Example', contributorName: 'Example Author' }),
    editorialWorkScope: 'contributor', editorialWorkStatus: 'open', editorialNextAction: 'editor-update', editorialActionNote: 'Check the revised conclusion.',
    imageListRequirement: 'required', indexingTermsRequirement: 'not-applicable', manuscriptReadiness: 'not-ready',
  };
  const backup = (record: unknown) => ({ format: 'editorial-review-tracker-backup', version: 2, collections: { chapters: [record] } });
  assert.deepEqual(chaptersFromBackup(backup(chapter)), [chapter]);
  const introduction = { ...chapter, editorialWorkScope: 'introduction', editorialWorkStatus: 'not-started', editorialActionNote: 'Verify which draft to use.' };
  delete (introduction as Partial<typeof chapter>).editorialNextAction;
  assert.deepEqual(chaptersFromBackup(backup(introduction)), [introduction]);
  for (const overrides of [{ editorialActionNote: 'x'.repeat(2001) }, { editorialActionNote: '   ' },
    { editorialWorkStatus: 'settled' }, { editorialNextAction: undefined }]) {
    assert.throws(() => chaptersFromBackup(backup({ ...chapter, ...overrides })), /invalid chapter metadata/i);
  }
  assert.throws(() => chaptersFromBackup(backup({ ...chapter, editorialNextAction: 'invalid' })), /invalid chapter metadata/i);
});

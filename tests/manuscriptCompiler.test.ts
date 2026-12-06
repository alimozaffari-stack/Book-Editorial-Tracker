import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCompileManuscriptRequest, latestCompilerSource, publisherEligibilityConflicts, publisherRoster } from '../src/domain/manuscriptCompiler';
import type { Chapter, ChapterStageRecord } from '../src/types';

const chapter = (id: string, submissions: ChapterStageRecord[]): Chapter => ({
  id, submissions, title: `Title ${id}`, contributorId: id, contributorName: 'Writer', contributorEmail: 'writer@example.test',
  folderUrl: '', leadEditor: '', initialAbstractSubmitted: '', updatedAbstractSubmitted: '', initialChapterSubmission: '',
  initialChapterDate: '', submittedWordCount: '', followUpForInitialSubmission: '', followUpDate: '', feedbackSent: '',
  dateFeedbackSent: '', feedbackLink: '', revision01Submitted: '', dateRevision01Submitted: '', followUpContacted: '',
  dateFollowUpContacted: '', decisionToProceed: '', reasonIfNo: '', imageListSubmitted: '', imagesMeetQc: '',
  indexingTermsSubmitted: '', abstractText: `Abstract ${id}`,
});

test('publisher roster keeps eligible chapters without stage history visible; export uses only the approved file fingerprint', () => {
  const items = Array.from({ length: 12 }, (_, i) => chapter('X' + i, []));
  for (const item of items.slice(1, 9)) {
    item.editorialWorkStatus = 'settled';
    item.manuscriptReadiness = 'ready';
  }
  for (const item of items.slice(1, 3)) {
    item.manuscriptReadyFile = 'approved/' + item.id + '.docx';
    item.manuscriptReadyFileSha256 = 'c'.repeat(64);
  }
  items[0].editorialWorkScope = 'introduction';
  items[9].editorialWorkStatus = 'open';
  items[9].manuscriptReadiness = 'ready';
  items[10].editorialWorkStatus = 'settled';
  items[10].manuscriptReadiness = 'not-ready';
  items[11].editorialWorkStatus = 'settled';
  assert.deepEqual(publisherRoster(items).map(c => c.id), items.slice(1, 9).map(c => c.id));
  assert.throws(
    () => buildCompileManuscriptRequest(items, 'Test', 'docx', new Set(), true, true, 'publisher'),
    /X3.*X4.*X5.*X6.*X7.*X8/,
  );
  for (const item of items.slice(3, 9)) {
    item.manuscriptReadyFile = 'approved/' + item.id + '.docx';
    item.manuscriptReadyFileSha256 = 'c'.repeat(64);
  }
  const complete = buildCompileManuscriptRequest(items, 'Test', 'zip', new Set(), true, true, 'publisher');
  assert.equal(complete.mode, 'publisher');
  assert.deepEqual(complete.chapters.map(c => c.id), items.slice(1, 9).map(c => c.id));
  assert.deepEqual(complete.chapters.map(c => c.source.stage), Array(8).fill('publisher-ready-file'));
  assert.equal(complete.chapters[0].source.sourceSha256, 'c'.repeat(64));
  assert.equal(complete.chapters[0].source.effectiveOn, undefined);
});

const record = (id: string, stage: ChapterStageRecord['stage'], effectiveOn: string, state: ChapterStageRecord['state'] = 'active'): ChapterStageRecord => ({
  id, stage, effectiveOn, state, recordedAt: `${effectiveOn}T12:00:00.000Z`, recordedBy: 'editor',
  sourceRelativePath: `${id}.docx`,
});

test('selects the highest latest active source within the selected stages', () => {
  const item = chapter('CH01', [
    record('initial', 'initial-manuscript', '2026-01-01'),
    record('revision-old', 'revision', '2026-02-01'),
    record('revision-new', 'revision', '2026-03-01'),
    record('final-void', 'final-manuscript', '2026-04-01', 'voided'),
  ]);
  assert.equal(latestCompilerSource(item, new Set(['initial-manuscript', 'revision']))?.id, 'revision-new');
  assert.equal(latestCompilerSource(item, new Set(['initial-manuscript']))?.id, 'initial');
});

test('builds a naturally ordered request and omits chapters without matching sources', () => {
  const request = buildCompileManuscriptRequest([
    chapter('CH10', [record('ten', 'revision', '2026-01-01')]),
    chapter('CH02', [record('two', 'initial-manuscript', '2026-01-01')]),
    chapter('CH01', []),
  ], 'Book', 'docx', new Set(['initial-manuscript', 'revision']), true, false);
  assert.deepEqual(request.chapters.map(item => item.id), ['CH02', 'CH10']);
  assert.equal(request.chapters[0].abstractText, 'Abstract CH02');
  assert.equal(request.chapters[0].contributorName, undefined);
});

test('settled contributor with blank readiness joins publisher roster; contradictions are surfaced without override', () => {
  const settledBlank = { ...chapter('CH01', []), editorialWorkScope: 'contributor' as const, editorialWorkStatus: 'settled' as const };
  const settledNotReady = { ...chapter('CH02', []), editorialWorkScope: 'contributor' as const, editorialWorkStatus: 'settled' as const, manuscriptReadiness: 'not-ready' as const };
  const openReady = { ...chapter('CH03', []), editorialWorkScope: 'contributor' as const, editorialWorkStatus: 'open' as const, manuscriptReadiness: 'ready' as const };
  const unfinishedIntro = { ...chapter('CH00', []), editorialWorkScope: 'introduction' as const, editorialWorkStatus: 'not-started' as const };
  const introReady = { ...chapter('CH00B', []), editorialWorkScope: 'introduction' as const, editorialWorkStatus: 'not-started' as const, manuscriptReadiness: 'ready' as const };
  const unclassifiedSettled = { ...chapter('CH04', []), editorialWorkStatus: 'settled' as const };

  const all = [unfinishedIntro, introReady, settledBlank, settledNotReady, openReady, unclassifiedSettled];
  assert.deepEqual(publisherRoster(all).map(c => c.id), ['CH01']);
  assert.equal(settledBlank.manuscriptReadiness, undefined);
  assert.deepEqual(publisherEligibilityConflicts(all).map(c => c.id), ['CH00B', 'CH02', 'CH03']);
});

test('enforces compilation limits', () => {
  const lotsOfChapters = Array.from({ length: 101 }, (_, i) => chapter(`CH${i}`, [record('s', 'revision', '2026-01-01')]));
  assert.throws(() => buildCompileManuscriptRequest(lotsOfChapters, 'Book', 'docx', new Set(['revision']), true, false), /Maximum compiler limit is 100 chapters/);

  const bigAbstractChapters = [
    chapter('CH01', [record('s', 'revision', '2026-01-01')]),
  ];
  bigAbstractChapters[0].abstractText = 'a'.repeat(500001);
  assert.throws(() => buildCompileManuscriptRequest(bigAbstractChapters, 'Book', 'docx', new Set(['revision']), true, false), /Aggregate abstract length exceeds 500,000 characters limit/);
});

test('desktop CommonJS publisher roster policy stays in exact parity with TypeScript domain rules', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const policy = require('../electron/publisher-compile-policy.cjs');
  const { isPublisherEligible, publisherDocument } = await import('../src/domain/manuscriptCompiler');

  const cases = [
    { ...chapter('CH10', []), editorialWorkScope: 'contributor' as const, editorialWorkStatus: 'settled' as const, manuscriptReadyFile: 'a/ten.docx', manuscriptReadyFileSha256: 'A'.repeat(64) },
    { ...chapter('CH2', []), editorialWorkScope: 'contributor' as const, editorialWorkStatus: 'settled' as const, manuscriptReadiness: 'ready' as const, manuscriptReadyFile: 'https://example.test/two.docx', manuscriptReadyFileSha256: 'b'.repeat(64) },
    { ...chapter('CH00', []), editorialWorkScope: 'introduction' as const, editorialWorkStatus: 'not-started' as const },
    { ...chapter('CH00B', []), editorialWorkScope: 'introduction' as const, editorialWorkStatus: 'open' as const, manuscriptReadiness: 'ready' as const },
    { ...chapter('CH03', []), editorialWorkScope: 'contributor' as const, editorialWorkStatus: 'settled' as const, manuscriptReadiness: 'not-ready' as const },
    { ...chapter('CH04', []), editorialWorkScope: 'contributor' as const, editorialWorkStatus: 'open' as const, manuscriptReadiness: 'ready' as const },
    { ...chapter('CH05', []), editorialWorkStatus: 'settled' as const },
  ];

  for (const item of cases) {
    assert.equal(policy.isPublisherEligible(item), isPublisherEligible(item), `eligibility mismatch for ${item.id}`);
    assert.deepEqual(policy.publisherDocument(item), publisherDocument(item), `document mismatch for ${item.id}`);
  }
  assert.deepEqual(policy.publisherRoster(cases).map((c: Chapter) => c.id), publisherRoster(cases).map(c => c.id));
  assert.deepEqual(policy.publisherEligibilityConflicts(cases).map((c: Chapter) => c.id), publisherEligibilityConflicts(cases).map(c => c.id));
});

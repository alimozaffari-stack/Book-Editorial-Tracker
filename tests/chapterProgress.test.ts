import assert from 'node:assert/strict';
import test from 'node:test';
import * as chapterProgress from '../src/domain/chapterProgress';
import { activeStageConflicts } from '../src/domain/chapterStageHistory';
import { Chapter } from '../src/types';
import { materialsStatus, nextActionOwner, validateRequirements } from '../src/domain/publisherRequirements';
import { createFeedbackRecord } from '../src/utils/submissionUtils';

const chapter = (overrides: Partial<Chapter> = {}): Chapter => ({
  id: 'CH01', contributorId: 'C01', contributorName: 'A', contributorEmail: '', title: 'T', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'Yes', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No', ...overrides,
});

test('editorial handoff follows feedback and the received revision, ignoring voided records', () => {
  const base = { recordedAt: '2026-02-01T10:00Z', recordedBy: 'Editor', state: 'active' } as const;
  const item = chapter({ leadEditor: 'Sam', contributorName: 'Alex', editorialNextAction: 'revision',
    submissions: [{ ...base, id: 'feedback', stage: 'feedback-sent', effectiveOn: '2026-01-01' }] });
  assert.match(nextActionOwner(item), /Alex.*return revised chapter/);
  item.submissions!.push({ ...base, id: 'r2', stage: 'revision', effectiveOn: '2026-02-01', sourceFileName: 'revision-2.docx' });
  assert.match(nextActionOwner(item), /Sam.*review revision-2.docx/);
  item.submissions![1].state = 'voided';
  assert.match(nextActionOwner(item), /Alex.*return revised chapter/);
  assert.equal(nextActionOwner(chapter()), 'Next action unassigned');
});

test('project checklist distinguishes unassessed, outstanding, complete and inapplicable materials', () => {
  const rules = validateRequirements([{ id: 'a', label: 'Abstract' }, { id: 'b', label: 'Image rights' }]);
  assert.equal(materialsStatus(chapter(),rules),'2 to assess');
  assert.match(materialsStatus(chapter({requirementChecks:{a:'required',b:'not-applicable'}}),rules),/Outstanding: Abstract/);
  assert.equal(materialsStatus(chapter({requirementChecks:{a:'complete',b:'not-applicable'}}),rules),'Chapter checklist complete');
  assert.throws(()=>validateRequirements([...rules,{id:'c',label:'abstract'}]));
});

test('flags a later imported milestone without changing history or the chapter', () => {
  const item = chapter({ publisherSubmission: 'Yes', submissions: [{ id: 'initial', stage: 'initial-manuscript', effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00Z', recordedBy: 'editor', state: 'active' }] });
  const before = JSON.stringify(item);
  const progress = chapterProgress.deriveChapterProgress(item);
  assert.equal(progress.currentStage.label, 'Initial manuscript');
  assert.match(progress.discrepancies.find(issue => issue.code === 'legacy-stage-ahead')?.message ?? '', /Publisher submission.*Initial manuscript/);
  assert.equal(JSON.stringify(item), before);
  assert.equal(chapterProgress.findChapterDiscrepancies(chapter({ publisherSubmission: 'Yes' })).some(issue => issue.code === 'legacy-stage-ahead'), false);
});

test('a dated feedback record without a Word file reconciles an imported feedback milestone', () => {
  const item = chapter({ feedbackSent: 'Yes', submissions: [{
    id: 'initial', stage: 'initial-manuscript', effectiveOn: '2026-01-01',
    recordedAt: '2026-01-01T00:00:00Z', recordedBy: 'Editor', state: 'active',
  }] });
  assert.equal(chapterProgress.findChapterDiscrepancies(item).some(issue => issue.code === 'legacy-stage-ahead'), true);
  const feedback = createFeedbackRecord('2026-02-01', 0, 'Editor');
  const updated = { ...item, submissions: [...item.submissions!, feedback] };
  assert.equal(chapterProgress.deriveCurrentStage(updated).key, 'feedback-sent');
  assert.equal(chapterProgress.findChapterDiscrepancies(updated).some(issue => issue.code === 'legacy-stage-ahead'), false);
});

test('combines imported and recorded versions of the same production stage without changing their records', () => {
  const cases = [
    ['initial-manuscript', 'initialChapterSubmission', 'Initial manuscript'],
    ['publisher-submission', 'publisherSubmission', 'Publisher submission'],
    ['typeset-submission', 'typesetSubmission', 'Typeset submission'],
  ] as const;
  for (const [stage, field, label] of cases) {
    const imported = chapter({ [field]: 'Yes' });
    const recorded = chapter({ submissions: [{
      id: 'recorded', stage, effectiveOn: '2026-12-08', state: 'active',
      recordedAt: '2026-12-08T00:00:00Z', recordedBy: 'Test editor',
    }] });
    const before = JSON.stringify([imported, recorded]);
    const stages = [imported, recorded].map(chapterProgress.deriveCurrentStage);
    assert.deepEqual(stages.map(item => item.label), [label, label]);
    assert.deepEqual([...chapterProgress.orderedStageCounts(stages)], [[label, 2]]);
    assert.equal(JSON.stringify([imported, recorded]), before);
  }
});

test('prefers active history and its latest manuscript word count', () => {
  const result = chapterProgress.deriveChapterProgress(chapter({ submissions: [
    { id: 'initial', stage: 'initial-manuscript', effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00Z', recordedBy: 'a', state: 'active', wordCount: 1000 },
    { id: 'revision', stage: 'revision', roundNumber: 2, effectiveOn: '2026-02-01', recordedAt: '2026-02-01T00:00:00Z', recordedBy: 'a', state: 'active', wordCount: 1200 },
    { id: 'void', stage: 'typeset-submission', effectiveOn: '2026-03-01', recordedAt: '2026-03-01T00:00:00Z', recordedBy: 'a', state: 'voided', wordCount: 900 },
  ] }));
  assert.equal(result.currentStage.label, 'Revision 02');
  assert.equal(result.currentWordCount, 1200);
});

test('uses an active feedback-sent record word count when no manuscript record is active', () => {
  const result = chapterProgress.deriveChapterProgress(chapter({
    submittedWordCount: '0',
    submissions: [
      { id: 'old-manuscript', stage: 'initial-manuscript', effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00Z', recordedBy: 'a', state: 'voided', wordCount: 16004 },
      { id: 'feedback', stage: 'feedback-sent', roundNumber: 1, effectiveOn: '2026-02-05', recordedAt: '2026-02-05T00:00:00Z', recordedBy: 'a', state: 'active', wordCount: 16006 },
    ],
  }));

  assert.equal(result.currentWordCount, 16006);
});

test('a later feedback event without a word count does not erase the latest recorded manuscript count', () => {
  const result = chapterProgress.deriveChapterProgress(chapter({ submittedWordCount: '0', submissions: [
    { id: 'initial', stage: 'initial-manuscript', effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00Z', recordedBy: 'a', state: 'active', wordCount: 16004 },
    { id: 'feedback', stage: 'feedback-sent', roundNumber: 1, effectiveOn: '2026-02-05', recordedAt: '2026-02-05T00:00:00Z', recordedBy: 'a', state: 'active' },
  ] }));

  assert.equal(result.currentWordCount, 16004);
});

test('excludes blank legacy word counts and keeps a recorded zero', () => {
  assert.equal(chapterProgress.deriveChapterProgress(chapter()).currentWordCount, undefined);
  assert.equal(chapterProgress.deriveChapterProgress(chapter({ submittedWordCount: '  ' })).currentWordCount, undefined);
  assert.equal(chapterProgress.deriveChapterProgress(chapter({ submittedWordCount: '0' })).currentWordCount, 0);
  assert.equal(chapterProgress.deriveChapterProgress(chapter({ submittedWordCount: '1200' })).currentWordCount, 1200);
});

test('derives abstract presence from text despite an imported No status', () => {
  const api = chapterProgress as Record<string, unknown>;
  const deriveAbstractPresence = api.deriveAbstractPresence as ((value: Chapter) => unknown) | undefined;
  assert.equal(typeof deriveAbstractPresence, 'function');
  assert.deepEqual(deriveAbstractPresence?.(chapter({ abstractText: 'Text', initialAbstractSubmitted: 'No' })), {
    present: true,
    evidence: ['abstract-text'],
    legacyStatus: 'No',
  });
  const result = chapterProgress.deriveChapterProgress(chapter({ abstractText: 'Text', initialAbstractSubmitted: ' no ' }));
  assert.equal(result.discrepancies[0].message, 'Abstract text is present. The imported legacy status is No.');
});

test('derives abstract presence from an active abstract stage', () => {
  const api = chapterProgress as Record<string, unknown>;
  const deriveAbstractPresence = api.deriveAbstractPresence as ((value: Chapter) => unknown) | undefined;
  assert.equal(typeof deriveAbstractPresence, 'function');
  assert.deepEqual(deriveAbstractPresence?.(chapter({ submissions: [
    { id: 'abstract', stage: 'abstract', effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00Z', recordedBy: 'a', state: 'active' },
  ] })), {
    present: true,
    evidence: ['active-abstract-stage'],
    legacyStatus: 'No',
  });
});

test('uses legacy Yes only when no stronger abstract evidence exists', () => {
  const api = chapterProgress as Record<string, unknown>;
  const deriveAbstractPresence = api.deriveAbstractPresence as ((value: Chapter) => unknown) | undefined;
  assert.equal(typeof deriveAbstractPresence, 'function');
  assert.deepEqual(deriveAbstractPresence?.(chapter({ initialAbstractSubmitted: 'Yes' })), {
    present: true,
    evidence: ['legacy-yes'],
    legacyStatus: 'Yes',
  });
});

test('treats an initial manuscript without abstract evidence as cleanup, not an absent abstract claim', () => {
  const result = chapterProgress.deriveChapterProgress(chapter({ initialChapterSubmission: 'Yes' }));
  assert.deepEqual(result.discrepancies, [{
    code: 'missing-abstract-evidence',
    severity: 'cleanup',
    field: 'initialAbstractSubmitted',
    message: 'Initial manuscript is marked complete, but no abstract evidence is recorded.',
  }]);
});

test('selects only independently evidenced abstract statuses for reconciliation', () => {
  const api = chapterProgress as Record<string, unknown>;
  const abstractStatusReconciliationIds = api.abstractStatusReconciliationIds as ((values: Chapter[]) => unknown) | undefined;
  assert.equal(typeof abstractStatusReconciliationIds, 'function');
  assert.deepEqual(abstractStatusReconciliationIds?.([
    chapter({ id: 'CH01', abstractText: 'Text' }),
    chapter({ id: 'CH02', submissions: [{ id: 'abstract', stage: 'abstract', effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00Z', recordedBy: 'a', state: 'active' }] }),
    chapter({ id: 'CH03', initialChapterSubmission: 'Yes' }),
    chapter({ id: 'CH04', initialAbstractSubmitted: 'Yes', abstractText: 'Text' }),
  ]), ['CH01', 'CH02']);
});

test('names duplicate active initial-manuscript records deterministically', () => {
  const records = [
    { id: 'first', stage: 'initial-manuscript' as const, effectiveOn: '2026-01-22', recordedAt: '2026-01-22T00:00:00Z', recordedBy: 'a', state: 'active' as const, wordCount: 7936 },
    { id: 'second', stage: 'initial-manuscript' as const, effectiveOn: '2026-04-14', recordedAt: '2026-04-14T00:00:00Z', recordedBy: 'b', state: 'active' as const, wordCount: 9604 },
  ];
  const discrepancy = chapterProgress.deriveChapterProgress(chapter({ submissions: records })).discrepancies[0];

  assert.equal(discrepancy.message, 'Duplicate active stage: Initial manuscript. Two records are active (22 Jan 2026, 7,936 words; 14 Apr 2026, 9,604 words). Choose the canonical record.');
  assert.equal(discrepancy.severity, 'blocking');
  assert.equal(discrepancy.code, 'duplicate-active-rank');
  assert.deepEqual(discrepancy.recordIds, ['first', 'second']);

  const conflicts = activeStageConflicts(records);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0].records.map(record => record.id), ['first', 'second']);
});

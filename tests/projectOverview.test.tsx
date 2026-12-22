import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createChapter } from '../src/utils/chapterImport';
import { projectOverview } from '../src/domain/projectOverview';
import { allTasks, filterTaskReport, taskReportCsv } from '../src/domain/remainingTasks';
import { Dashboard } from '../src/components/Dashboard';
import { TasksView } from '../src/components/TasksView';
import CompileManuscriptModal from '../src/components/CompileManuscriptModal';
import { ChapterProofReview, VolumeProduction } from '../src/components/ProofReview';
import { ChapterList } from '../src/components/ChapterList';
import { PublisherReview } from '../src/components/PublisherReview';
import type { Chapter } from '../src/types';

const openIds = ['CH04', 'CH08', 'CH10'];
const eligibleIds = ['CH01', 'CH02', 'CH03', 'CH05', 'CH06', 'CH07', 'CH09', 'CH11'];
const fixture = Array.from({ length: 12 }, (_, i) => {
  const id = 'CH' + String(i).padStart(2, '0');
  const chapter = createChapter({
    id, title: 'Fictional chapter ' + i, contributorName: 'Fictional writer ' + i,
    initialAbstractSubmitted: 'Yes', initialChapterSubmission: i ? 'Yes' : 'No',
    feedbackSent: i >= 1 && i <= 7 ? 'Yes' : 'No', revision01Submitted: i >= 1 && i <= 3 ? 'Yes' : 'No',
  });
  chapter.editorialWorkScope = i ? 'contributor' : 'introduction';
  chapter.editorialWorkStatus = !i ? 'not-started' : openIds.includes(id) ? 'open' : 'settled';
  chapter.manuscriptReadiness = eligibleIds.includes(id) ? 'ready' : i ? 'not-ready' : undefined;
  if (i === 1 || i === 2) {
    chapter.manuscriptReadyFile = 'sources/' + id + '.docx';
    chapter.manuscriptReadyFileSha256 = 'a'.repeat(64);
  }
  return chapter;
});
const ids = (chapters: {id: string}[]) => chapters.map(c => c.id);

test('Proofs offers the same direct first-submission action as volume production', () => {
  const handoff = {
    action: 'submission' as const,
    eligibleChapterIds: [], current: false, approved: false,
    message: 'Record first submission before recording production clearance.',
  };
  const chapter = fixture[3];
  const access = { revision: 0, handoff, onOpenHandoff: () => {}, onRecordProduction: async () => {} };
  for (const html of [
    renderToStaticMarkup(<ChapterProofReview {...access} chapter={chapter} blocked={false} actorLabel="Editor" />),
    renderToStaticMarkup(<VolumeProduction {...access} chapters={fixture} onOpenChapter={() => {}} />),
  ]) {
    assert.match(html, /<button[^>]*>Record first submission<\/button>/);
    assert.match(html, /Record first submission before recording production clearance\./);
    assert.doesNotMatch(html, /<button[^>]*>Record production clearance<\/button>/);
  }
});

test('an inconsistent clearance remains visible as a saved record and cannot enable chapter proof entry', () => {
  const handoff = {
    action: 'reconcile' as const,
    eligibleChapterIds: [], current: false, approved: false,
    message: 'Recorded production clearance has no publisher submission.',
  };
  const production = { chapterIds: ['CH03'], clearedBy: 'Editor', clearedAt: '2026-12-07T08:00:00Z' };
  const access = { revision: 0, production, handoff, onOpenHandoff: () => {}, onRecordChapterProof: async () => {} };
  const html = renderToStaticMarkup(<ChapterProofReview {...access} chapter={fixture[3]} blocked={false} actorLabel="Editor" />);
  assert.match(html, /Recorded production clearance has no publisher submission\./);
  assert.doesNotMatch(html, /Record typeset proof receipt/);
});

test('the saved production roster is consistent on Dashboard, Chapters, Proofs and Tasks', () => {
  const handoff = {
    action: 'proofs' as const, current: true, approved: false, eligibleChapterIds: ['CH00', 'CH03'],
    message: 'Production clearance recorded for the current publisher submission.',
  };
  const production = { chapterIds: ['CH03'], clearedBy: 'Editor', clearedAt: '2026-12-07T08:00:00Z' };
  const productionHandoff = { handoff, production };
  const roster = fixture.slice(0, 4);
  const editorAccess = { ...productionHandoff, revision: 1, onRecordChapterProof: async () => {} };
  const screens = [
    renderToStaticMarkup(<VolumeProduction {...editorAccess} chapters={roster} onOpenChapter={() => {}} />),
    renderToStaticMarkup(<ChapterList chapters={roster} productionHandoff={productionHandoff} projectName="Fictional"
      canEdit={false} canDelete={false} onEdit={() => {}} onBatchUpdate={async () => {}} onCreate={async () => ({ created: [], skipped: [] })}
      onDelete={async () => {}} onImportChapters={() => {}} />),
    renderToStaticMarkup(<ChapterProofReview {...editorAccess} chapter={roster[3]} blocked={false} actorLabel="Editor" />),
    renderToStaticMarkup(<TasksView chapters={roster} productionHandoff={productionHandoff} />),
  ];
  assert.match(screens[0], /Saved production roster \(1\)<\/h3>.*Open proofs for CH03:/);
  assert.doesNotMatch(screens[0], /Open proofs for CH00:/);
  for (const html of screens) assert.match(html, /Production clearance recorded for the current publisher submission\./);
  for (const html of screens.slice(1)) assert.match(html, /Saved production roster \(1\) · CH03/);
  assert.match(screens[2], /<button[^>]*>Record typeset proof receipt<\/button>/);
  const outside = renderToStaticMarkup(<ChapterProofReview {...editorAccess} chapter={roster[0]} blocked={false} actorLabel="Editor" />);
  assert.match(outside, /Chapter is outside the saved production roster/);
  assert.doesNotMatch(outside, /Record typeset proof receipt/);
});

test('the chapter list explains a stage history mismatch separately from publisher acceptance', () => {
  const chapter: Chapter = {
    ...fixture[3],
    publisherManuscriptAcceptance: 'accepted',
    editorialWorkStatus: 'settled',
    revision01Submitted: 'Yes',
    submissions: [{
      id: 'first-draft', stage: 'initial-manuscript', state: 'active',
      effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00Z', recordedBy: 'Editor',
    }],
  };
  const html = renderToStaticMarkup(<ChapterList chapters={[chapter]} projectName="Fictional"
    canEdit={false} canDelete={false} onEdit={() => {}} onBatchUpdate={async () => {}}
    onCreate={async () => ({ created: [], skipped: [] })} onDelete={async () => {}}
    onImportChapters={() => {}} />);
  assert.match(html, /Accepted for publisher manuscript/);
  assert.match(html, /<summary[^>]*>.*Stage history mismatch<\/summary>/);
  assert.match(html, /Imported milestone: Revision 01\. Active stage history: Initial manuscript\./);
  assert.match(html, /<button[^>]*aria-label="Open Stage history for CH03"[^>]*>Open Stage history<\/button>/);
  assert.match(html, /This warning is separate from publisher acceptance\./);
});

test('historical submission links to the chapter whose current acceptance needs review', () => {
  const chapter = fixture[3];
  const html = renderToStaticMarkup(<PublisherReview revision={1} chapters={[chapter]} onOpenChapter={() => {}} events={[{
    kind: 'first-submission', historical: true, chapterIds: [chapter.id], round: 1, effectiveOn: '',
    note: '', recordedBy: 'Editor', recordedAt: '2026-12-07T08:00:00Z', snapshot: [{ chapterId: chapter.id, title: chapter.title, file: '', sha256: '' }],
  }]} />);
  assert.match(html, /Review chapters against the current submission/);
  assert.match(html, /aria-label="Review readiness for CH03: Fictional chapter 3"/);
});

test('unsupported stored approval offers corrections and superseded proof offers revised receipt only', () => {
  const chapter: Chapter = { ...fixture[3], proofCycles: [{ id: 'old-proof', round: 1, corrections: [],
    reviews: [{ id: 'review', role: 'editor', reviewer: 'Editor', status: 'corrections-requested' }],
    finalApproval: { approvedBy: 'Editor' },
  }] };
  const handoff = { current: true, approved: false, eligibleChapterIds: [chapter.id], action: 'proofs' as const, message: 'Production clearance recorded.' };
  const production = { chapterIds: [chapter.id], clearedBy: 'Editor', clearedAt: '2026-12-07T08:00:00Z' };
  const access = { handoff, chapter, revision: 0, blocked: false, actorLabel: 'Editor', onRecordChapterProof: async () => {} };
  const unsupported = renderToStaticMarkup(<ChapterProofReview {...access} production={production} />);
  assert.match(unsupported, /Recorded proof approval requires review/);
  assert.match(unsupported, /<button[^>]*>Record corrections returned<\/button>/);
  assert.doesNotMatch(unsupported, /Record final proof approval|Record revised proof receipt/);

  const superseded = renderToStaticMarkup(<ChapterProofReview {...access}
    production={{ ...production, supersededProofs: [{ chapterId: chapter.id, cycleId: 'old-proof' }] }} />);
  assert.match(superseded, /Awaiting revised proof/);
  assert.match(superseded, /<button[^>]*>Record revised proof receipt<\/button>/);
  assert.match(superseded, /Proof round history/);
  assert.doesNotMatch(superseded, /Record final proof approval|Record corrections returned/);
});

test('Chapters highlights the peeked row and recognises bio text despite a legacy No', () => {
  const chapter = {...fixture[4], bioText: 'Biography', biographicalStatement: 'No'};
  const html = renderToStaticMarkup(<ChapterList chapters={[chapter]} activeChapterId={chapter.id} projectName="Fictional"
    canEdit={false} canDelete={false} onEdit={() => {}} onBatchUpdate={async () => {}}
    onCreate={async () => ({ created: [], skipped: [] })} onDelete={async () => {}}
    onImportChapters={() => {}} />);
  assert.match(html, /<tr class="group bg-accent-soft"/);
  assert.match(html, /<td[^>]*><span[^>]*>Yes<\/span><\/td>/);
});

test('legacy book keeps editorial counts and has no publisher acceptance until recorded', () => {
  const before = JSON.stringify(fixture);
  const o = projectOverview(fixture);
  assert.deepEqual(ids(o.open), openIds);
  assert.deepEqual(ids(o.unclassified), openIds);
  assert.deepEqual(ids(o.introductions), ['CH00']);
  assert.deepEqual(ids(o.eligible), []);
  assert.deepEqual(ids(o.references), []);
  assert.equal(o.needsAcceptance.length, 12);
  assert.equal(o.missingReferences.length, 0);
  assert.equal(o.productionChecks.length, 12);
  const rendered = [
    renderToStaticMarkup(<Dashboard chapters={fixture} onOpenChapter={() => {}}/>),
    renderToStaticMarkup(<TasksView chapters={fixture}/>),
    renderToStaticMarkup(<CompileManuscriptModal chapters={fixture} projectName="Fictional" onClose={() => {}}/>),
  ];
  for (const view of rendered.slice(0, 2)) {
    assert.match(view, /File checks begin once at least one chapter is accepted/);
    assert.doesNotMatch(view, /0 recorded · 0 missing|0 still needed/);
  }
  for (const html of rendered) {
    for (const label of ['Editorial work and file preparation', 'Accepted for publisher manuscript', 'Under revision', 'Acceptance needed', 'Open contributor chapters',
      'Next action unclassified', 'Introduction work', 'Approved file references recorded', 'Approved file references missing']) assert.ok(html.includes(label));
    assert.match(html, /CH04, CH08, CH10/);
  }
  const work = rendered[0].indexOf('Editorial work</h2>');
  assert.ok(work >= 0 && work < rendered[0].indexOf('Recorded milestones'));
  assert.match(rendered[1], /Chapter evidence/);
  assert.equal(JSON.stringify(fixture), before);
});

test('classification and report filters change action names without losing work or changing CSV counts', () => {
  const records = fixture.map(chapter => openIds.includes(chapter.id)
    ? {...chapter, editorialNextAction: chapter.id === 'CH10' ? 'send-feedback' as const : 'editor-update' as const} : chapter);
  for (const chapters of [fixture, records]) {
    const report = filterTaskReport(chapters, allTasks);
    assert.deepEqual(ids(report.map(row => row.chapter)), openIds);
    const query = filterTaskReport(chapters, allTasks, 'CH08');
    assert.deepEqual(taskReportCsv(query, allTasks).match(/"CH\d\d"/g), ['"CH08"']);
  }
  assert.equal(projectOverview(records).unclassified.length, 0);
  assert.deepEqual(ids(filterTaskReport(records, 'Editor Updates').map(row => row.chapter)), ['CH04','CH08']);
  assert.deepEqual(ids(filterTaskReport(records, 'Feedback to Send').map(row => row.chapter)), ['CH10']);
});

test('acceptance survives reopen separately from legacy decisions and unfinished introduction work', async () => {
  const { parsePortableProjectFile, serializePortableProjectFile } = await import('../src/storage/projectFileFormat');
  const legacySettledBlank = createChapter({ id: 'CH01', title: 'Legacy settled blank', contributorName: 'Writer A' });
  legacySettledBlank.editorialWorkScope = 'contributor';
  legacySettledBlank.editorialWorkStatus = 'settled';
  legacySettledBlank.publisherManuscriptAcceptance = 'accepted';

  const legacySettledWithFile = createChapter({ id: 'CH02', title: 'Legacy settled with file', contributorName: 'Writer B' });
  legacySettledWithFile.editorialWorkScope = 'contributor';
  legacySettledWithFile.editorialWorkStatus = 'settled';
  legacySettledWithFile.manuscriptReadyFile = 'sources/CH02.docx';
  legacySettledWithFile.manuscriptReadyFileSha256 = 'b'.repeat(64);

  const explicitNotReadyConflict = createChapter({ id: 'CH03', title: 'Settled but explicit not-ready', contributorName: 'Writer C' });
  explicitNotReadyConflict.editorialWorkScope = 'contributor';
  explicitNotReadyConflict.editorialWorkStatus = 'settled';
  explicitNotReadyConflict.manuscriptReadiness = 'not-ready';

  const openReadyConflict = createChapter({ id: 'CH04', title: 'Open but explicit ready', contributorName: 'Writer D' });
  openReadyConflict.editorialWorkScope = 'contributor';
  openReadyConflict.editorialWorkStatus = 'open';
  openReadyConflict.manuscriptReadiness = 'ready';

  const introUnfinished = createChapter({ id: 'CH00', title: 'Introduction', contributorName: 'Editors' });
  introUnfinished.editorialWorkScope = 'introduction';
  introUnfinished.editorialWorkStatus = 'not-started';

  const introReadyConflict = createChapter({ id: 'CH00B', title: 'Introduction marked ready', contributorName: 'Editors' });
  introReadyConflict.editorialWorkScope = 'introduction';
  introReadyConflict.editorialWorkStatus = 'open';
  introReadyConflict.manuscriptReadiness = 'ready';

  const chapters = [introUnfinished, introReadyConflict, legacySettledBlank, legacySettledWithFile, explicitNotReadyConflict, openReadyConflict];
  const timestamp = '2026-01-01T00:00:00.000Z';
  const serialized = serializePortableProjectFile({
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 5,
    savedAt: timestamp,
    savedBy: 'Editor',
    project: { name: 'Legacy Book', generationId: 'legacy-book', startedAt: timestamp, startedBy: 'Editor', updatedAt: timestamp },
    chapters,
    activity: [],
  });
  const reopened = parsePortableProjectFile(serialized);
  assert.equal(reopened.chapters.find(c => c.id === 'CH01')?.manuscriptReadiness, undefined);
  assert.equal(reopened.chapters.find(c => c.id === 'CH02')?.manuscriptReadiness, undefined);

  const o = projectOverview(reopened.chapters);
  assert.deepEqual(ids(o.eligible), ['CH01']);
  assert.deepEqual(ids(o.references), []);
  assert.deepEqual(ids(o.missingReferences), ['CH01']);
  assert.deepEqual(ids(o.open), ['CH04']);
  assert.deepEqual(ids(o.introductions), ['CH00', 'CH00B']);
  assert.deepEqual(ids(o.conflicts), ['CH00B', 'CH03', 'CH04']);
  assert.equal(filterTaskReport(reopened.chapters, allTasks).some(row => row.chapter.id === 'CH01'), false);

  const modalHtml = renderToStaticMarkup(<CompileManuscriptModal chapters={[introUnfinished, legacySettledBlank]} projectName="Legacy Book" onClose={() => {}} />);
  assert.match(modalHtml, /1 accepted for publisher manuscript · 0 file references recorded/);
});

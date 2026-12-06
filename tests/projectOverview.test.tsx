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

test('legacy-shaped book shows three open chapters, eight eligible and unresolved file references in each overview', () => {
  const before = JSON.stringify(fixture);
  const o = projectOverview(fixture);
  assert.deepEqual(ids(o.open), openIds);
  assert.deepEqual(ids(o.unclassified), openIds);
  assert.deepEqual(ids(o.introductions), ['CH00']);
  assert.deepEqual(ids(o.eligible), eligibleIds);
  assert.deepEqual(ids(o.references), ['CH01','CH02']);
  assert.equal(o.missingReferences.length, 6);
  assert.equal(o.productionChecks.length, 12);
  const rendered = [
    renderToStaticMarkup(<Dashboard chapters={fixture} onOpenChapter={() => {}} onViewChapters={() => {}}/>),
    renderToStaticMarkup(<TasksView chapters={fixture}/>),
    renderToStaticMarkup(<CompileManuscriptModal chapters={fixture} projectName="Fictional" onClose={() => {}}/>),
  ];
  for (const html of rendered) {
    for (const label of ['Current work and readiness', 'Eligible for publisher compilation', 'Open contributor chapters',
      'Next action unclassified', 'Introduction work', 'File references recorded', 'File references missing']) assert.ok(html.includes(label));
    assert.match(html, /CH04, CH08, CH10/);
  }
  assert.ok(rendered[0].indexOf('Recorded milestones') < rendered[0].indexOf('Current work and readiness'));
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

test('settled contributor with blank readiness is eligible while preserving explicit decisions, conflicts and unfinished introduction separation', async () => {
  const { parsePortableProjectFile, serializePortableProjectFile } = await import('../src/storage/projectFileFormat');
  const legacySettledBlank = createChapter({ id: 'CH01', title: 'Legacy settled blank', contributorName: 'Writer A' });
  legacySettledBlank.editorialWorkScope = 'contributor';
  legacySettledBlank.editorialWorkStatus = 'settled';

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
  assert.deepEqual(ids(o.eligible), ['CH01', 'CH02']);
  assert.deepEqual(ids(o.references), ['CH02']);
  assert.deepEqual(ids(o.missingReferences), ['CH01']);
  assert.deepEqual(ids(o.open), ['CH04']);
  assert.deepEqual(ids(o.introductions), ['CH00', 'CH00B']);
  assert.deepEqual(ids(o.conflicts), ['CH00B', 'CH03', 'CH04']);
  assert.equal(filterTaskReport(reopened.chapters, allTasks).some(row => row.chapter.id === 'CH01'), false);

  const modalHtml = renderToStaticMarkup(<CompileManuscriptModal chapters={[introUnfinished, legacySettledBlank]} projectName="Legacy Book" onClose={() => {}} />);
  assert.match(modalHtml, /1 eligible for publisher compilation · 0 file references recorded · 1 file pending/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Chapter } from '../src/types';
import { TasksView } from '../src/components/TasksView';
import { chapterTasks, allTasks, filterTaskReport, taskCategories, taskReportCsv } from '../src/domain/remainingTasks';
import { createChapter } from '../src/utils/chapterImport';

function chapter(id: string, extra: Partial<Chapter> = {}): Chapter {
  return { ...createChapter({ id, title: 'Example ' + id, contributorName: 'Writer ' + id }), editorialWorkScope: 'contributor', editorialWorkStatus: 'settled', ...extra };
}

const chapters = Array.from({length: 12}, (_, i) => chapter('CH' + String(i).padStart(2,'0')));
Object.assign(chapters[0], {editorialWorkScope: 'introduction', editorialWorkStatus: 'not-started'});
Object.assign(chapters[4], {editorialWorkStatus: 'open', editorialNextAction: 'editor-update'});
Object.assign(chapters[8], {editorialWorkStatus: 'open', editorialNextAction: 'revision'});
Object.assign(chapters[10], {editorialWorkStatus: 'open', editorialNextAction: 'send-feedback'});
const ids = (category: Parameters<typeof filterTaskReport>[1], query = '') => filterTaskReport(chapters, category, query).map(row => row.chapter.id);

test('eight settled chapters have zero editorial chases; introduction and the three distinct actions have separate rows', () => {
  assert.deepEqual(ids(allTasks), ['CH04','CH08','CH10']);
  assert.deepEqual(ids('Introduction'), ['CH00']);
  assert.deepEqual(ids('Editor Updates'), ['CH04']);
  assert.deepEqual(ids('Revisions'), ['CH08']);
  assert.deepEqual(ids('Feedback to Send'), ['CH10']);
  assert.deepEqual(ids('Production Requirements to Check'), chapters.map(c=>c.id));
  assert.deepEqual(taskCategories.map(category=>ids(category).length), [0,0,1,1,0,0]);
});

test('review uncertified materials separately, preserving explicit receipt and applicability', () => {
  for (const receipt of ['', 'No']) {
    const c = chapter('CH20', { imageListSubmitted: receipt });
    assert.equal(filterTaskReport([c], 'Image Lists').length, 0);
    assert.ok(chapterTasks(c).some(t=>t.category === 'Production Requirements to Check' && t.action === 'Check image list'));
  }
  for (const receipt of ['Yes','N/A']) {
    assert.equal(chapterTasks(chapter('CH20', { imageListSubmitted: receipt })).some(t=>t.action.includes('image list')), false);
  }
  const c = chapter('CH20', { imageListSubmitted: 'No', imageListRequirement: 'required', indexingTermsRequirement: 'not-applicable' });
  assert.deepEqual(chapterTasks(c).map(t=>t.category), ['Image Lists']);
  assert.equal(filterTaskReport([{...c,imageListSubmitted:''}], 'Production Requirements to Check').length, 1);
});

test('an open chapter without an explicit action is flagged for review, and settlement suppresses a stale action', () => {
  const c=chapter('CH20',{editorialWorkStatus:'open',initialChapterSubmission:'Yes'});
  assert.equal(filterTaskReport([c], 'Feedback to Send').length, 0);
  assert.ok(chapterTasks(c).some(t=>t.action === 'Classify next editorial action'));
  assert.equal(filterTaskReport([{...c,editorialWorkStatus:'settled',editorialNextAction:'revision'}], 'Revisions').length, 0);
});

test('filtered export carries the displayed IDs, category actions and reasons, with spreadsheet escaping', () => {
  assert.deepEqual(ids(allTasks,' writer ch08 '), ['CH08']);
  const rows = filterTaskReport([{...chapters[8], title:'=1+1, "quoted"'}], 'Revisions');
  const csv=taskReportCsv(rows,'Revisions');
  assert.match(csv,/^\uFEFF/);
  assert.match(csv,/"'=1\+1, ""quoted"""/);
  assert.match(csv,/CH08/);
  assert.match(csv,/Recorded as the current editorial action/);
  const noted = filterTaskReport([{...chapters[8], editorialActionNote: 'Check the new conclusion.'}], 'Revisions');
  assert.equal(noted[0].tasks[0].reason, 'Check the new conclusion.');
  assert.match(taskReportCsv(noted, 'Revisions'), /Check the new conclusion/);
  assert.doesNotMatch(csv,/Check image list/);
  assert.equal(taskReportCsv([], 'Image Lists').split('\r\n').length, 2);
});

test('task screen exposes category buttons, search, review, result count and CSV save', () => {
  const html = renderToStaticMarkup(<TasksView chapters={chapters} />);
  for (const label of [...taskCategories,'Production Requirements to Check','Introduction','Save report as CSV','3 chapters match']) assert.ok(html.includes(label),label);
});

test('legacy open contributors remain visible before the editor classifies their actions', () => {
  const legacy = chapters.map(ch => {
    const copy = { ...ch };
    delete copy.editorialNextAction;
    delete copy.imageListRequirement;
    delete copy.indexingTermsRequirement;
    return copy;
  });
  const openIds = ['CH04', 'CH08', 'CH10'];
  const idsFor = (category: Parameters<typeof filterTaskReport>[1]) =>
    filterTaskReport(legacy, category).map(row => row.chapter.id);
  assert.deepEqual(idsFor(allTasks), openIds);
  assert.deepEqual(idsFor('Unclassified Editorial Actions'), openIds);
  assert.deepEqual(idsFor('Chapter Content Review'), []);
  assert.deepEqual(idsFor('Introduction'), ['CH00']);
  const intro = filterTaskReport([{ ...legacy[0], editorialActionNote: 'Verify the opening draft.' }], 'Introduction');
  assert.equal(intro[0].tasks[0].reason, 'Verify the opening draft.');
  assert.match(taskReportCsv(intro, 'Introduction'), /Verify the opening draft/);
  assert.deepEqual(idsFor('Production Requirements to Check'), legacy.map(ch => ch.id));
  const rows = filterTaskReport(legacy, allTasks, 'writer ch08');
  assert.deepEqual(rows.map(row => row.chapter.id), ['CH08']);
  assert.match(taskReportCsv(rows, allTasks), /Classify next editorial action/);
});

test('chapter content review is explicitly selected and counted independently of production checks', () => {
  const ch = chapter('CH20', { editorialWorkStatus: 'open', editorialNextAction: 'content-review' });
  const review = filterTaskReport([ch], 'Chapter Content Review');
  assert.equal(review.length, 1);
  assert.deepEqual(review[0].tasks.map(task => task.action), ['Review chapter content']);
  assert.equal(filterTaskReport([ch], 'Revisions').length, 0);
  const csv = taskReportCsv(review, 'Chapter Content Review');
  assert.match(csv, /Review chapter content/);
  assert.doesNotMatch(csv, /Check image list/);
});

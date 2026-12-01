import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TasksView, filterTaskReport, getRemainingTasks, taskCategories, taskReportCsv } from '../src/components/TasksView';
import { createChapter } from '../src/utils/chapterImport';

const chapters = [
  createChapter({id:'CH01', title:'An unfinished chapter', contributorName:'Alex Example'}),
  createChapter({id:'CH02', title:'Chapter with submission', contributorName:'Morgan Example', initialChapterSubmission:'Yes', imageListSubmitted:'Yes'}),
  createChapter({id:'CH03', title:'Revised chapter', contributorName:'Taylor Example', revision01Submitted:'Yes', indexingTermsSubmitted:'Yes'}),
];

test('category reports use the same task rules as the displayed counts', () => {
  for (const category of taskCategories) assert.deepEqual(filterTaskReport(chapters, category.label, ''), chapters.filter(chapter => getRemainingTasks(chapter).includes(category.task)));
  assert.deepEqual(filterTaskReport(chapters, 'Chapter Submissions', '').map(chapter => chapter.id), ['CH01']);
  assert.deepEqual(filterTaskReport(chapters, 'Feedback to Send', '').map(chapter => chapter.id), ['CH01', 'CH02']);
  assert.deepEqual(filterTaskReport(chapters, 'Chapter Submissions', 'morgan'), []);
  assert.deepEqual(filterTaskReport(chapters, 'All remaining tasks', ' MORGAN ').map(chapter => chapter.id), ['CH02']);
});

test('report CSV exports only selected rows and quotes spreadsheet formulas', () => {
  const result = filterTaskReport(chapters, 'Chapter Submissions', '');
  const csv = taskReportCsv([{...result[0], title:'=1+1, "quoted"'}], 'Chapter Submissions');
  assert.match(csv, /^\uFEFF/);
  assert.match(csv, /"'=1\+1, ""quoted"""/);
  assert.match(csv, /CH01/);
  assert.doesNotMatch(csv, /CH02/);
  assert.equal(taskReportCsv([], 'Images').split('\r\n').length, 2);
});

test('task screen exposes keyboard buttons, a query, result count and CSV save', () => {
  const html = renderToStaticMarkup(<TasksView chapters={chapters} />);
  assert.match(html, /aria-pressed="false"/);
  assert.match(html, /Work in progress report/);
  assert.match(html, /Find a chapter or contributor/);
  assert.match(html, /Save report as CSV/);
  assert.match(html, /3 chapters match/);
});

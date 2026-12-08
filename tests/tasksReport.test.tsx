import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Chapter, ChapterStageRecord } from '../src/types';
import { TasksView, taskDestinationSection, reportGroups } from '../src/components/TasksView';
import { chapterTasks, allTasks, filterTaskReport, evidenceMetrics, openContributors, unclassifiedContributors, reportCategories, taskCategories, taskReportCsv } from '../src/domain/remainingTasks';
import { createChapter, parseRows } from '../src/utils/chapterImport';

function chapter(id: string, extra: Partial<Chapter> = {}): Chapter {
  return { ...createChapter({ id, title: 'Example ' + id, contributorName: 'Writer ' + id }), editorialWorkScope: 'contributor', editorialWorkStatus: 'settled', ...extra };
}

const chapters = Array.from({length: 12}, (_, i) => chapter('CH' + String(i).padStart(2,'0')));
Object.assign(chapters[0], {editorialWorkScope: 'introduction', editorialWorkStatus: 'not-started'});
Object.assign(chapters[4], {editorialWorkStatus: 'open', editorialNextAction: 'editor-update'});
Object.assign(chapters[8], {editorialWorkStatus: 'open', editorialNextAction: 'revision'});
Object.assign(chapters[10], {editorialWorkStatus: 'open', editorialNextAction: 'send-feedback'});
const ids = (category: Parameters<typeof filterTaskReport>[1], query = '') => filterTaskReport(chapters, category, query).map(row => row.chapter.id);

test('filtered results summarize common evidence once and keep differing chapter notes and CSV rows', () => {
  const category = 'Revisions without a receipt';
  const rows = [chapter('CH01', { revision01Submitted: 'No' }), chapter('CH02', { revision01Submitted: 'No' })];
  const report = () => renderToStaticMarkup(<TasksView chapters={rows} category={category} />).split('id="shared-report-finding"')[1].split('</table>')[0];
  assert.equal(report().split(category).length - 1, 1);
  assert.equal(report().split('Marked No in the chapter record.').length - 1, 1);
  assert.doesNotMatch(report(), /Chapter note/);
  rows[1].revision01Submitted = '';
  assert.match(report(), /Chapter note/);
  assert.match(report(), /No positive evidence/);
  assert.match(report(), /Marked No in the chapter record/);
  const csv = taskReportCsv(filterTaskReport(rows, category), category);
  assert.match(csv, /CH01/);
  assert.match(csv, /CH02/);
});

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
  for (const label of ['Find a report','Report group','Records missing','Introduction','Save report as CSV','3 chapters match']) assert.ok(html.includes(label),label);
  for (const category of [...taskCategories, 'Production Requirements to Check'] as const) {
    const selected = renderToStaticMarkup(<TasksView chapters={chapters} category={category} />);
    assert.ok(selected.includes('value="' + category + '" selected'), category);
  }
});

test('Tasks groups every existing report and offers a direct review for unclassified work', () => {
  const chapter = { ...chapters[0], editorialWorkScope: undefined, editorialWorkStatus: undefined };
  const html = renderToStaticMarkup(<TasksView chapters={[chapter]} onOpenChapter={() => {}} />);
  const values = reportGroups.flatMap(group => group.categories);
  assert.deepEqual(values.sort(), [...reportCategories].sort());
  for (const group of reportGroups) {
    assert.ok(group.categories.length <= 6);
    const rendered = renderToStaticMarkup(<TasksView chapters={[chapter]} category={group.categories[0]} />);
    assert.ok(rendered.includes(group.label));
    const reportChoices = [...rendered.matchAll(/<select[^>]*>([\s\S]*?)<\/select>/g)][1][1];
    for (const entry of group.categories) assert.ok(reportChoices.includes('value="'+entry+'"'));
    assert.equal((reportChoices.match(/<option /g) ?? []).length, group.categories.length);
  }
  assert.match(html, /chapter needs editorial classification/);
  assert.ok(html.includes(`Review ${chapter.id}:`));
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

function stage(stage: ChapterStageRecord['stage'], state: ChapterStageRecord['state'] = 'active'): ChapterStageRecord {
  return { id: stage + '-' + state, stage, state, effectiveOn: '2025-06-01', recordedAt: '2025-06-02', recordedBy: 'editor' };
}

test('saved evidence is counted once per chapter, independently of current actions and latest stage', () => {
  const legacy = chapter('A', {
    updatedAbstractSubmitted: 'Yes', initialChapterSubmission: 'Yes', feedbackSent: 'Yes',
    revision01Submitted: 'Yes', imageListSubmitted: 'Yes', indexingTermsSubmitted: 'Yes',
  });
  delete legacy.submissions;
  delete legacy.editorialNextAction;
  delete legacy.imageListRequirement;
  delete legacy.indexingTermsRequirement;
  const current = chapter('B', {
    submissions: [stage('initial-manuscript'), stage('feedback-sent'), stage('revision'), { ...stage('revision'), roundNumber: 2 }],
    abstractText: 'An abstract saved in the chapter.',
    imageListSubmitted: 'N/A', indexingTermsRequirement: 'not-applicable',
  });
  const noReceipt = chapter('C', {
    submissions: [stage('initial-manuscript', 'voided'), stage('feedback-sent', 'voided'), stage('revision', 'voided')],
    feedbackLink: 'editorial/draft.docx', initialChapterDate: '2025-04-01', folderUrl: 'chapters/C',
    manuscriptReadiness: 'ready', submittedWordCount: '3000',
  });
  const records = [legacy, current, noReceipt];
  const before = JSON.stringify(records);
  for (const [index, metric] of evidenceMetrics.entries()) {
    const expected = index < 4 ? ['A', 'B'] : ['A'];
    const positives = filterTaskReport(records, metric.recorded);
    assert.deepEqual(positives.map(row => row.chapter.id), expected, metric.recorded);
    const negatives = filterTaskReport(records, metric.missing);
    assert.deepEqual(negatives.map(row => row.chapter.id), records.filter(ch => !expected.includes(ch.id)).map(ch => ch.id));
    if (index >= 4) assert.match(negatives.find(r => r.chapter.id === 'B')!.tasks[0].reason, /not applicable/i);
    assert.deepEqual(filterTaskReport(records, metric.recorded, 'no such author'), []);
  }
  assert.equal(JSON.stringify(records), before);
  assert.match(filterTaskReport([{ ...noReceipt, initialChapterSubmission: 'Yes' }], 'Chapter submissions received')[0].tasks[0].reason, /Voided stage entries are excluded/);
  const revisionOnly = chapter('D', { submissions: [stage('revision')] });
  assert.deepEqual(filterTaskReport([revisionOnly], 'Chapter submissions received'), []);
  assert.deepEqual(filterTaskReport([revisionOnly], 'Feedback sent'), []);
  assert.equal(filterTaskReport([chapter('E', { submissions: [stage('abstract')] })], 'Abstracts on record').length, 1);
});

test('each recorded or missing evidence button, report rows and CSV use the same chapter selection', () => {
  const sample = [
    chapter('F1', { initialAbstractSubmitted: 'Yes', initialChapterSubmission: 'Yes', feedbackSent: 'Yes', revision01Submitted: 'Yes', imageListSubmitted: 'Yes', indexingTermsSubmitted: 'Yes' }),
    chapter('F2', { title: 'Complete draft sought', initialChapterDate: '2025-03-01' }),
  ];
  for (const metric of evidenceMetrics) {
    for (const category of [metric.recorded, metric.missing]) {
      const expected = category === metric.recorded ? 'F1' : 'F2';
      const html = renderToStaticMarkup(<TasksView chapters={sample} initialCategory={category} />);
      assert.ok(html.includes('aria-label="' + category + ': 1"'), category);
      const table = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1];
      assert.ok(table?.includes('>' + expected + '</span>'), category);
      assert.equal(table.includes('>' + (expected === 'F1' ? 'F2' : 'F1') + '</span>'), false);
      for (const query of ['', 'writer f1', 'writer f2', 'no match']) {
        const rows = filterTaskReport(sample, category, query);
        const csv = parseRows(taskReportCsv(rows, category));
        const expectedIds = ['', 'writer ' + expected.toLowerCase()].includes(query) ? [expected] : [];
        assert.deepEqual(rows.map(r => r.chapter.id), expectedIds);
        assert.deepEqual(csv.slice(1).map(cells => cells[1]), expectedIds);
        for (const cells of csv.slice(1)) assert.equal(cells[0], category);
      }
    }
  }
});

test('overview drill-downs include exactly their open contributors across mixed scopes and production tasks', () => {
  const records = [
    chapter('F1', {editorialWorkStatus:'open'}),
    chapter('F2', {editorialWorkStatus:'open', editorialWorkScope:undefined}),
    chapter('F3', {editorialWorkStatus:'not-started', editorialNextAction:'content-review'}),
    chapter('F4', {editorialWorkScope:'introduction',editorialWorkStatus:'open'}),
    chapter('F5', {imageListRequirement:'required',imageListSubmitted:'No'}),
  ];
  assert.deepEqual(filterTaskReport(records, openContributors).map(r => r.chapter.id), ['F1', 'F3']);
  assert.deepEqual(filterTaskReport(records, unclassifiedContributors).map(r => r.chapter.id), ['F1']);
  assert.deepEqual(filterTaskReport(records, allTasks).map(r => r.chapter.id), ['F1','F2','F3','F5']);
  for (const category of reportCategories) {
    const rows = filterTaskReport(records, category, 'writer f');
    assert.deepEqual(parseRows(taskReportCsv(rows, category)).slice(1).map(cells => cells[1]), rows.map(r => r.chapter.id));
  }
});

test('actionable tasks screen puts Next actions first, separates Introduction, maps destinations, and keeps audit concepts distinct', () => {
  const html = renderToStaticMarkup(<TasksView chapters={chapters} onOpenChapter={() => {}} />);
  assert.ok(html.indexOf('Next actions') < html.indexOf('Reports and checks'));
  assert.ok(html.indexOf('Introduction (tracked separately)') < html.indexOf('Reports and checks'));
  assert.match(html, /aria-label="CH10: Record sent feedback"[^>]*>Record sent feedback/);
  assert.equal(html.includes('Opens Feedback'), false);
  assert.ok(html.includes('aria-label="CH04: Editor update"'));
  assert.ok(html.includes('Editorial readiness'));
  assert.ok(html.includes('Recorded file references'));
  assert.ok(html.includes('Compiler-verified files'));
  assert.equal(html.includes('Per Chapter Tasks'), false);

  assert.equal(taskDestinationSection('Feedback to Send'), 'feedback');
  assert.equal(taskDestinationSection('Revisions without a receipt'), 'feedback');
  assert.equal(taskDestinationSection('Editor Updates'), 'editorial-work');
  assert.equal(taskDestinationSection('Introduction'), 'editorial-work');
  assert.equal(taskDestinationSection('Abstracts'), 'abstract');
  assert.equal(taskDestinationSection('Production Requirements to Check'), 'production');
  assert.equal(taskDestinationSection(allTasks), undefined);
});

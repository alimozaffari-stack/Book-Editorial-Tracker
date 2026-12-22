import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Chapter, ChapterStageRecord } from '../src/types';
import { leaveReview } from '../src/components/useDecision';
import { CorrespondenceView } from '../src/components/EditorialTools';
import { ChapterSidePeek, canLeavePeek, peekNeighbours, peekTab } from '../src/components/ChapterSidePeek';
import { savedQueues, savedViews, taskReportDocument } from '../src/domain/remainingTasks';
import { TasksView, taskDestinationSection, reportGroups } from '../src/components/TasksView';
import { chapterTasks, allTasks, filterTaskReport, evidenceMetrics, openContributors, unclassifiedContributors, reportCategories, taskCategories, taskReportCsv } from '../src/domain/remainingTasks';
import { createChapter, parseRows } from '../src/utils/chapterImport';
import { changeCheck, correspondenceFor, fillTemplate, loadTemplate, projectBrief, recordSent, renderBrief, saveTemplate, templates } from '../src/domain/editorialTools';
import { projectOverview } from '../src/domain/projectOverview';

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
    const reportChoices = rendered.match(/<select id="task-report-category"[^>]*>([\s\S]*?)<\/select>/)![1];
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
  assert.ok(html.includes('Publisher readiness'));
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

test('editorial brief follows the whole saved project, task gaps and dashboard counts', () => {
  const project = {name:'Research & <script>',generationId:'book',startedBy:'Ed',startedAt:'2026-01-01',updatedAt:'2026-04-01'};
  const book = [chapter('A',{publisherManuscriptAcceptance:'accepted'}),chapter('B',{editorialWorkStatus:'open',
    editorialNextAction:'revision',editorialActionNote:'Fix [link](danger)\n# forged heading',contributorEmail:'private@example.org'})];
  const before = JSON.stringify(book);
  const report = projectBrief(project,book,9);
  assert.equal(report.length,5);
  assert.ok(report[0].rows.includes('Under revision · '+projectOverview(book).underRevision.length));
  assert.ok(report[0].rows.includes('Accepted for publisher manuscript · 1'));
  assert.ok(report[0].rows.includes('Accepted chapters without a linked manuscript · 1'));
  for (const m of evidenceMetrics) assert.ok(report[2].rows.includes(m.missing+' · '+filterTaskReport(book,m.missing).length));
  const md = renderBrief(report,'md');
  assert.match(md,/Saved revision 9/);
  assert.ok(md.includes('Fix') && !md.includes('[link]') && !md.includes('\n# forged'));
  const doc = renderBrief(report,'doc');
  assert.ok(doc.includes('Research &amp; &lt;script&gt;'));
  assert.doesNotMatch(doc,/<script>|private@example.org/);
  assert.equal(JSON.stringify(book),before);
  assert.equal(projectBrief(project,[],0).length,2);
});

test('templates substitute once, require requested facts and never infer deadlines', () => {
  const c = chapter('C',{contributorName:'A $& {due}',followUpDate:'2025-01-01'});
  assert.equal(fillTemplate('{contributor} / {due}',c,'2026-03-02',''),'A $& {due} / 2026-03-02');
  assert.throws(()=>fillTemplate('{due}',c,'',''),/Supply/);
  assert.throws(()=>fillTemplate('{send}',c,'',''),/Unknown/);
  assert.throws(()=>fillTemplate('{evidence}',c,'',''),/Supply/);
  assert.throws(()=>fillTemplate('{chapter',c,'',''),/braces/);
  assert.equal(templates.length,6);
  for (const t of templates) assert.ok(fillTemplate(t.text,c,'','Plate 1').includes('C · Example C'));
});

test('brief includes publisher requirements and distinguishes pending from unchecked in both exports', () => {
  const project = {name:'Volume',generationId:'book',startedBy:'Ed',startedAt:'2026-01-01',updatedAt:'2026-01-01',
    publisherRequirements:[{id:'a',label:'Map licence'},{id:'b',label:'Index'},{id:'c',label:'Done item'}]};
  const brief = projectBrief(project,[chapter('CH01',{requirementChecks:{a:'required',c:'complete'}})],2);
  for (const format of ['md','doc'] as const) {
    const text = renderBrief(brief,format);
    assert.match(text,/Map licence.*Outstanding/);
    assert.match(text,/Index.*To decide/);
    assert.match(text,/Done item.*Complete/);
  }
});

import { editDecision, linkedRules, restoreImageDecisions } from '../src/domain/publisherRequirements';

test('links protect manual choices, restore automatic values and leave other records alone', () => {
  const rules = linkedRules([{id:'a',label:'Figure permissions'},{id:'i',label:'Index'}]);
  const original=chapter('CH01',{requirementChecks:{a:'required',i:'required'},indexingTermsRequirement:'required',imageListSubmitted:'No',indexingTermsSubmitted:'No'});
  const image={field:'imageListRequirement'} as const;
  const terms={field:'indexingTermsRequirement'} as const;
  const excluded=editDecision(original,rules,{},image,'no-images');
  for (const evidence of [{imageListSubmitted:'Yes'},{materials:[{kind:'figure'}]},{materials:[{kind:'photo'}]}]) {
    const changed={...excluded.chapter,...evidence} as Chapter;
    const restored=restoreImageDecisions(changed,rules,excluded.links)!;
    assert.equal(restored.chapter.requirementChecks!.a,'required');
    assert.equal(restored.chapter.imageListRequirement,original.imageListRequirement);
    assert.equal(restored.chapter.materials,changed.materials);
    assert.equal(restored.chapter.imageListSubmitted,changed.imageListSubmitted);
    assert.equal(restored.links.permissions,undefined);
  }
  assert.equal(excluded.chapter.requirementChecks!.a,'not-applicable');
  assert.equal(editDecision(excluded.chapter,rules,excluded.links,image,'required').chapter.requirementChecks!.a,'required');
  const done=editDecision(excluded.chapter,rules,excluded.links,{rule:'a'},'complete');
  for (const value of ['required','no-images'] as const)
    assert.equal(editDecision(done.chapter,rules,done.links,image,value).chapter.requirementChecks!.a,'complete');
  const index=editDecision(original,rules,{},{rule:'i'},'not-applicable');
  assert.equal(chapterTasks(index.chapter).some(t=>/indexing terms/i.test(t.action)),false);
  const restored=editDecision(index.chapter,rules,index.links,{rule:'i'},'required');
  assert.ok(chapterTasks(restored.chapter).some(t=>/indexing terms/i.test(t.action)));
  for (const receipt of ['Yes','N/A']) {
    const reversed=editDecision({...index.chapter,indexingTermsSubmitted:receipt},rules,index.links,{rule:'i'},'required');
    assert.equal(reversed.chapter.indexingTermsSubmitted,receipt);
    assert.equal(reversed.chapter.indexingTermsRequirement,'required');
    assert.ok(chapterTasks({...reversed.chapter,indexingTermsSubmitted:'No'}).some(t=>/indexing terms/i.test(t.action)));
  }
  const manual=editDecision(index.chapter,rules,index.links,terms,'');
  assert.equal(editDecision(manual.chapter,rules,manual.links,{rule:'i'},'required').chapter.indexingTermsRequirement,undefined);
  assert.equal(editDecision({...original,indexingTermsSubmitted:'Yes'},rules,{},{rule:'i'},'not-applicable').chapter.indexingTermsRequirement,'required');
  assert.equal(original.requirementChecks!.a,'required');
  assert.equal(linkedRules([{id:'a',label:'Permissions'}]).image,undefined);
  assert.equal(linkedRules([{id:'a',label:'Figure permissions'},{id:'b',label:'Image licence'}]).image,undefined);
});

test('a chapter with no images can exclude its licence and image list without changing other checks', () => {
  const project = {name:'Volume',generationId:'book',startedBy:'Ed',startedAt:'2026-01-01',updatedAt:'2026-01-01T12:00:00Z',
    publisherRequirements:[{id:'a',label:'Image licence'}]};
  const original=chapter('CH01',{requirementChecks:{a:'required'},imageListRequirement:'required',imageListSubmitted:'No'});
  const brief=(c:Chapter)=>projectBrief(project,[c],1);
  assert.deepEqual(brief(original)[1].checks!.map(r=>r.label),['Image list','Permissions','Indexing terms']);
  const next=changeCheck(brief(original)[1].checks![1],'not-applicable');
  assert.equal(original.requirementChecks!.a,'required');
  assert.equal(next.imageListRequirement,'required');
  const done=changeCheck(brief(next)[1].checks![0],'not-applicable');
  const sections=brief(done);
  assert.equal(sections[1].checks![2].status,'');
  assert.ok(sections[2].rows.includes('Image lists without a receipt · 0'));
  assert.doesNotMatch(sections[3].rows.join(' '),/image list/i);
  assert.equal(changeCheck(sections[1].checks![1],'').requirementChecks!.a,undefined);
  for (const format of ['md','doc'] as const) {
    const text=renderBrief(sections,format);
    assert.equal(text.match(/Not applicable/g)?.length,2);
    assert.doesNotMatch(text,/2026-01-01T|Evidence gaps/);
  }
});

test('acceptance designation survives customisation and legacy stock template import', () => {
  const acceptance = templates.find(t=>t.acceptance)!;
  assert.ok(loadTemplate(acceptance.text).acceptance);
  const edited = 'Decision for {chapter}\nDear {contributor}, we are ready.';
  assert.deepEqual(loadTemplate(saveTemplate(edited,true)),{text:edited,acceptance:true});
  assert.deepEqual(loadTemplate(saveTemplate(edited,false)),{text:edited,acceptance:false});
});

test('ordinary link names cannot assert dispatch or move confirmed correspondence', () => {
  const incoming = {id:'ref',kind:'correspondence' as const,label:'[C1] 2026-01-02 · Query',reference:'letter.eml'};
  assert.deepEqual(correspondenceFor([incoming],'C1'),[]);
  const next = recordSent([incoming],'C]2','2026-01-02','Sent','out.eml',true,'2026-02-01');
  assert.equal(correspondenceFor(next,'C]2').length,1);
  assert.deepEqual(correspondenceFor([{...next[1],label:'[C1] Sent'}],'C1'),[]);
});

test('dispatch requires confirmed evidence, guards dates, preserves other links and separates IDs', () => {
  const links = [{id:'proposal',kind:'proposal' as const,label:'Book',reference:'proposal.pdf'}];
  const sent = (confirmed=true,ref='mail/message.eml',date='2026-02-01')=>
    recordSent(links,'C1',date,'Revisions',ref,confirmed,'2026-03-01');
  assert.throws(()=>sent(false),/Confirm/);
  assert.throws(()=>sent(true,'../message.eml'),/HTTPS/);
  assert.throws(()=>sent(true,'file.eml','2026-02-30'),/date/);
  assert.throws(()=>sent(true,'file.eml','2027-01-01'),/date/);
  const next = sent();
  assert.equal(links.length,1);
  assert.deepEqual(next[0],links[0]);
  assert.equal(correspondenceFor(next,'C1').length,1);
  assert.equal(correspondenceFor(next,'C10').length,0);
  assert.throws(()=>recordSent(next,'C1','2026-02-01','Revisions','mail/message.eml',true,'2026-03-01'),/already/);
});

test('Correspondence navigation blocks pending writes and respects both answers to the discard prompt', async () => {
  const root = (dirty:boolean, busy:boolean) => ({
    querySelector(selector:string) {
      if (selector === '[data-recording="true"]') return busy;
      return dirty && selector.includes('[data-review-dirty="true"]');
    },
  }) as unknown as ParentNode;
  const questions: string[] = [];
  const ask = async (question:string) => {questions.push(question); return questions.length === 2;};
  assert.equal(await leaveReview(root(false,false),ask),true);
  assert.equal(await leaveReview(root(true,true),ask),false);
  assert.equal(questions.length,0);
  assert.equal(await leaveReview(root(true,false),ask),false);
  assert.equal(await leaveReview(root(true,false),ask),true);
  assert.match(questions[0],/unsaved draft and any unrecorded details/);
});

test('Correspondence selects the requested chapter and keeps editable drafts separate from sent evidence', () => {
  const at = '2026-01-01T12:00:00.000Z';
  const project = {name:'Book',generationId:'book',startedBy:'Editor',startedAt:at,updatedAt:at,
    correspondenceDrafts:[{id:'d',chapterId:'CH04',templateLabel:'Revision request',subject:'Unsent subject',
      body:'Unsent body',updatedAt:at,updatedBy:'Co-editor'}],
    recordLinks:recordSent([],'CH04','2026-01-01','Earlier message','mail.eml',true,'2026-01-02')};
  const props = {project,chapters,revision:3,editable:true,save:async()=>{},saveDraft:async()=>{},
    pick:async()=>undefined,exportFile:async()=>({cancelled:true})};
  const html = renderToStaticMarkup(<CorrespondenceView {...props} initialChapterId="CH04" />);
  assert.match(html,/^<div[^>]+data-correspondence/);
  assert.match(html, /<details(?![^>]* open)[^>]*><summary[^>]*>Customize template<\/summary>/);
  assert.doesNotMatch(html, /Revert edits|published version 0\.6\.2/);
  assert.doesNotMatch(html,/<dialog[^>]+editorial-title|<textarea[^>]+readonly/i);
  for (const label of ['Correspondence','Save template','Load template','Copy draft','Save email draft',
    'Delete draft','Draft · Not sent','Co-editor','Unsent subject','Unsent body','Sent correspondence · CH04',
    'Earlier message','Subject as sent','Sent date','Choose file','Record sent message'])
    assert.ok(html.includes(label),label);
  assert.doesNotMatch(html.split('Sent correspondence · CH04')[1],/Unsent subject|Unsent body/);
  assert.match(html,/data-review-dirty="false"/);
  const other = renderToStaticMarkup(<CorrespondenceView {...props} initialChapterId="CH01" />);
  assert.doesNotMatch(other,/Delete draft|Unsent body|Draft · Not sent|Earlier message/);
  const locked = renderToStaticMarkup(<CorrespondenceView {...props} editable={false} initialChapterId="CH04" />);
  assert.match(locked,/Draft · Not sent/);
  assert.doesNotMatch(locked,/Save email draft|Delete draft|Record sent message/);
  const peek = renderToStaticMarkup(<ChapterSidePeek chapter={chapters[4]} ids={['CH04']} project={project}
    section="editorial-work" canEdit actor="Editor" guard={{current:null}} onCorrespondence={()=>{}}
    onClose={()=>{}} onExpand={()=>{}} onStep={()=>{}} onSave={async chapter=>({chapter})}
    onAppend={async()=>chapters[4]} onVoid={async()=>chapters[4]} />);
  assert.match(peek,/1 sent · Saved draft \(not sent\)/);
});

test('chapter peek uses the supplied order, exposes section handoffs and protects draft navigation', async () => {
  const ids = ['CH10', 'CH04', 'CH08'];
  const props = {
    chapter: chapters[4], chapters, ids, canEdit: true, actor: 'Editor', guard: {current:null},
    onClose() {}, onExpand() {}, onStep() {}, onSave: async (chapter: Chapter) => ({chapter}),
    onAppend: async () => chapters[4], onVoid: async () => chapters[4],
  };
  const html = renderToStaticMarkup(<ChapterSidePeek {...props} section="editorial-work" />);
  for (const [bioText, biographicalStatement, expected] of [['Bio', 'No', 'On record'], [' ', 'Yes', 'On record'], [' ', 'No', 'No text']]) {
    const chapter = {...props.chapter, bioText, biographicalStatement};
    const peek = renderToStaticMarkup(<ChapterSidePeek {...props} chapter={chapter} section="editorial-work" />);
    assert.ok(peek.includes('<dt>Bio</dt><dd>' + expected + '</dd>'));
  }
  for (const label of ['← Prev', '2 of 3', 'Next →', 'Expand', 'Close', 'Save Changes', 'Correspondence', 'Example CH04'])
    assert.ok(html.includes(label), label);
  assert.deepEqual(peekNeighbours(ids, 'CH04'), {previous:'CH10', next:'CH08', position:2});
  assert.equal(peekNeighbours(ids, 'CH10').previous, undefined);
  assert.equal(peekNeighbours(ids, 'CH08').next, undefined);
  assert.equal(peekTab('feedback'), 'Stage & rounds');
  assert.equal(peekTab('abstract'), 'Materials & Bio');
  const stage = renderToStaticMarkup(<ChapterSidePeek {...props} section="history" />);
  assert.match(stage, /aria-pressed="true">Stage &amp; rounds/);
  assert.match(stage, /Attach Word document/);
  let prompts = 0;
  const cancel = async () => { prompts++; return false; };
  assert.equal(await canLeavePeek(true, true, cancel), false);
  assert.equal(await canLeavePeek(false, false, cancel), true);
  assert.equal(await canLeavePeek(false, true, cancel), false);
  assert.equal(prompts, 1);
  assert.equal(await canLeavePeek(false, true, async () => true), true);
});

test('saved queue counts follow search, ownership, acceptance and approved file links', () => {
  const book = [...chapters, chapter('Ready', {publisherManuscriptAcceptance:'accepted',
    manuscriptReadyFile:'ready.docx', manuscriptReadyFileSha256:'a'.repeat(64)})];
  const queues = savedQueues(book);
  assert.deepEqual(queues['Waiting on contributors'].map(r=>r.chapter.id), ['CH08']);
  assert.deepEqual(queues['With editors'].map(r=>r.chapter.id), ['CH04','CH10']);
  assert.ok(queues.Settled.some(r=>r.chapter.id==='Ready'));
  assert.ok(!queues['Publisher blockers'].some(r=>r.chapter.id==='Ready'));
  assert.equal(savedQueues(book, 'writer CH08')['All open'].length, 1);
  const html = renderToStaticMarkup(<TasksView chapters={book} />);
  for (const view of savedViews) assert.ok(html.includes(view+' <span class="tabular-nums">'+queues[view].length));
  for (const format of ['CSV','Markdown','Word']) assert.ok(html.includes('>'+format+'</option>'));
});

test('each task format includes only filtered findings and handles markup safely', () => {
  const rows = filterTaskReport([chapter('X',{title:'<em> | A', editorialWorkStatus:'open', editorialNextAction:'revision',
    editorialActionNote:'Check & review'}), chapters[8]], 'Revisions', 'Writer X');
  const md = taskReportDocument(rows,'Revisions','md');
  const doc = taskReportDocument(rows,'Revisions','doc');
  for (const output of [md, doc, taskReportCsv(rows,'Revisions')]) {
    assert.match(output, /Writer X/);
    assert.match(output, /Revision \/ editorial work/);
    assert.doesNotMatch(output, /CH08/);
  }
  assert.ok(md.includes('&lt;em&gt; \\| A'));
  assert.match(doc, /<html.*&lt;em&gt;.*Check &amp; review/);
});

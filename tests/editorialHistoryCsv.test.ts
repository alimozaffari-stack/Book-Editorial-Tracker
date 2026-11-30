import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChapter } from '../src/utils/chapterImport';
import { confirmHistoryResolution, exportHistory, historyTemplate, planHistory } from '../src/domain/editorialHistoryCsv';
import { chaptersFromBackup } from '../src/domain/backupImport';
import { buildProjectBackup } from '../src/utils/backupExport';
import { LocalFileTrackerBackend } from '../src/storage/LocalFileTrackerBackend';
import { parsePortableProjectFile, serializePortableProjectFile, PortableProjectFile } from '../src/storage/projectFileFormat';
const project = { name:'Synthetic', generationId:'synthetic-project', startedAt:'2026-01-01T00:00:00.000Z', startedBy:'Tester', updatedAt:'2026-01-01T00:00:00.000Z' };
const csv = (status='Yes',date='2026-03-19',evidence='https://example.org/evidence') => historyTemplate + `1,synthetic-project,CH01,Author,feedback-sent,${status},${date},${evidence}\n`;
const chapter = () => ({...createChapter({id:'CH01',title:'Synthetic chapter',contributorName:'Author'}), feedbackSent:'', feedbackLink:'', dateFeedbackSent:'', folderUrl:'https://example.org/folder', dataRevision:0});
test('validates headers, identity, values, dates, source, duplicate and conflicts', () => {
  const c=chapter();
  for (const text of [csv('maybe'),csv('No','2026-03-19',''),csv('Yes','2026-02-30',''),csv('Yes','2026-03-19','http://unsafe'),csv().replace('Author','Different'),csv().replace('synthetic-project','wrong'),csv()+csv().split('\n')[1]+'\n',csv().replace('evidence','unsupported'),csv()+'"']) assert.notEqual(planHistory(text,project,[c])[0].outcome,'update');
  assert.equal(planHistory(csv(),project,[{...c,feedbackSent:'No'}])[0].outcome,'review');
  assert.equal(planHistory(csv('', '', ''),project,[c])[0].outcome,'unchanged');
});
test('reviewed update survives reopen and export/reimport is idempotent', async () => {
  const c=chapter(); const file: PortableProjectFile = {format:'book-editorial-tracker-project',version:1,projectRevision:0,savedAt:project.startedAt,savedBy:'Tester',project,chapters:[c],activity:[]};
  let disk=serializePortableProjectFile(file); let hash='initial';
  const backend = new LocalFileTrackerBackend({fileToken:'test',contents:disk,initialHash:hash,editorLabel:'Tester',fileApi:{saveProjectFile:async (_token,expected,contents) => { assert.equal(expected,hash); disk=contents; hash='next'; return {ok:true,hash,message:'saved'}; }}});
  const row=planHistory(csv(),project,[c])[0]; assert.equal(row.outcome,'update');
  const result=await backend.saveChapter({...c,...row.changes},0,'Tester'); assert.equal(result.kind,'ok');
  const reopened=parsePortableProjectFile(disk); assert.equal(reopened.project.generationId,project.generationId); assert.equal(reopened.chapters[0].dateFeedbackSent,'2026-03-19'); assert.equal(reopened.chapters[0].folderUrl,c.folderUrl); assert.ok(reopened.activity.length);
  assert.equal(planHistory(csv(),project,reopened.chapters)[0].outcome,'unchanged');
  assert.ok(planHistory(exportHistory(project,reopened.chapters),project,reopened.chapters).every(row => row.outcome==='unchanged'));
  assert.equal((await backend.saveChapter({...c,...row.changes},0,'Tester')).kind,'conflict');
});
test('each supported stage can round-trip its explicit status and date', () => {
  for (const stage of ['initial-manuscript','feedback-sent','revision-01','final-manuscript','publisher-submission','typeset-submission']) {
    const c = {...chapter(), initialChapterSubmission:'', feedbackSent:'', revision01Submitted:'', manuscriptSubmission:'', publisherSubmission:'', typesetSubmission:''};
    const input = historyTemplate + `1,synthetic-project,CH01,Author,${stage},Yes,2026-04-01,\n`;
    const row = planHistory(input,project,[c])[0]; assert.equal(row.outcome,'update',stage);
    const updated = {...c,...row.changes};
    assert.equal(planHistory(input,project,[updated])[0].outcome,'unchanged');
    assert.ok(planHistory(exportHistory(project,[updated]),project,[updated]).every(r => r.outcome==='unchanged'));
  }
});


test('legacy defaults require independent sourced confirmation, persist decisions, and preserve unresolved fields', async () => {
  const old = {...createChapter({id:'CH01',title:'Legacy',contributorName:'Author'}), folderUrl:'https://example.org/folder', dataRevision:0};
  const file: PortableProjectFile = {format:'book-editorial-tracker-project',version:1,projectRevision:0,savedAt:project.startedAt,savedBy:'Tester',project,chapters:[old],activity:[]};
  let disk=serializePortableProjectFile(file); let hash='initial';
  const backend = new LocalFileTrackerBackend({fileToken:'test',contents:disk,initialHash:hash,editorLabel:'Tester',fileApi:{saveProjectFile:async (_t,expected,contents) => { assert.equal(expected,hash); disk=contents; hash='next'; return {ok:true,hash,message:'saved'}; }}});
  const input=historyTemplate + '1,synthetic-project,CH01,Author,feedback-sent,Yes,2026-03-19,https://example.org/mail\n1,synthetic-project,CH01,Author,revision-01,Yes,2026-04-17,https://example.org/revision\n';
  const [feedback, revision] = planHistory(input,project,[old]);
  assert.equal(feedback.outcome,'review'); assert.equal(revision.outcome,'review');
  assert.equal(planHistory(input.replace('https://example.org/mail',''),project,[old])[0].outcome,'conflict');
  assert.equal(planHistory(input.replace('Author','Other'),project,[old])[0].outcome,'conflict');
  assert.throws(() => confirmHistoryResolution({...feedback,outcome:'conflict'},'Tester','2026-11-30T20:00:00.000Z'));
  const resolution = confirmHistoryResolution(feedback,'Tester','2026-11-30T20:00:00.000Z');
  const update = {...old,...feedback.changes,historyResolutions:[resolution]};
  assert.equal((await backend.saveChapter(update,0,'Tester')).kind,'ok');
  const reopened=parsePortableProjectFile(disk); const saved=reopened.chapters[0];
  assert.equal(saved.feedbackSent,'Yes'); assert.equal(saved.dateFeedbackSent,'2026-03-19'); assert.equal(saved.feedbackLink,'https://example.org/mail');
  assert.equal(saved.revision01Submitted,'No'); assert.equal(saved.dateRevision01Submitted,''); assert.equal(saved.folderUrl,old.folderUrl);
  assert.equal(saved.historyResolutions?.[0].source,'https://example.org/mail'); assert.equal(saved.historyResolutions?.[0].previous,'No'); assert.ok(reopened.activity.length);
  const again=planHistory(input,project,[saved]); assert.equal(again[0].outcome,'unchanged'); assert.equal(again[1].outcome,'review');
  assert.equal((await backend.saveChapter(update,0,'Tester')).kind,'conflict');
  const revisionDecision=confirmHistoryResolution(again[1],'Tester','2026-11-30T20:01:00.000Z');
  assert.equal((await backend.saveChapter({...saved,...again[1].changes,historyResolutions:[...saved.historyResolutions!,revisionDecision]},saved.dataRevision!,'Tester')).kind,'ok');
  const final=parsePortableProjectFile(disk).chapters[0]; assert.equal(final.revision01Submitted,'Yes'); assert.equal(final.historyResolutions?.[1].source,'https://example.org/revision');
  assert.ok(planHistory(input,project,[final]).every(row => row.outcome==='unchanged'));
  assert.ok(planHistory(exportHistory(project,[final]),project,[final]).every(row => row.outcome==='unchanged'));
  const backup = buildProjectBackup({chapters:[final as unknown as Record<string, unknown>], users:[], auditEvents:[], exportedBy:'Tester', exportedAt:'2026-11-30T20:02:00.000Z', project});
  assert.deepEqual(chaptersFromBackup(backup)[0].historyResolutions, final.historyResolutions);
  assert.throws(() => chaptersFromBackup({...backup, collections: {...backup.collections, chapters: [{...final, historyResolutions:[{...revisionDecision,source:'http://unsafe'}]}]}}));
});
test('identity, source, dates and active stage conflicts cannot be confirmed', () => {
  const old = createChapter({id:'CH01',title:'Old',contributorName:'Author'});
  const record = {id:'synthetic',stage:'feedback-sent' as const,roundNumber:0,effectiveOn:'2026-03-18',recordedAt:'2026-03-18T00:00:00.000Z',recordedBy:'Tester',state:'active' as const};
  for (const row of [planHistory(csv(),project,[{...old,submissions:[record]}])[0], planHistory(csv().replace('synthetic-project','wrong'),project,[old])[0], planHistory(csv().replace('Author','Different'),project,[old])[0], planHistory(csv('Yes','2026-02-30','https://example.org/evidence'),project,[old])[0], planHistory(csv('Yes','2026-03-19','http://unsafe'),project,[old])[0]]) {
    assert.notEqual(row.outcome,'review');
    assert.throws(() => confirmHistoryResolution(row,'Tester','2026-11-30T20:00:00.000Z'));
  }
});

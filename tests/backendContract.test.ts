import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chapter, ChapterStageRecord, ProjectRecordLink, ProjectState } from '../src/types';
import { createBackend } from '../src/storage/backendFactory';
import { ActivityViewEvent } from '../src/domain/activityView';
import { ProjectImportResult, ProjectImportPlan } from '../src/domain/projectImportPlan';
import { planIntake } from '../src/domain/assistedIntake';
import { LocalFileTrackerBackend } from '../src/storage/LocalFileTrackerBackend';
import { SharedFolderTrackerBackend } from '../src/storage/SharedFolderTrackerBackend';
import { PortableProjectFile, assertPortableProjectRevision, parsePortableProjectFile, preparePortableProjectOpen, serializePortableProjectFile } from '../src/storage/projectFileFormat';
import { recordSent, correspondenceFor } from '../src/domain/editorialTools';
import { restoreBackup } from '../src/storage/restoreBackup';
import { buildProjectBackup } from '../src/utils/backupExport';
import { applyPublisherCommand, validatePublisherEvents } from '../src/domain/publisherWorkflow';
import { productionStatus } from '../electron/volume-production.mjs';

for (const storage of ['local','shared']) {
  test(storage+' assisted intake is atomic, stale-safe and preserves two stages for one chapter',async()=>{
    const at='2026-12-19T00:00:00.000Z';
    const ch=inventoryChapter('CH01','Harbour economies');
    let contents=serializePortableProjectFile({format:'book-editorial-tracker-project',version:1,projectRevision:0,savedAt:at,savedBy:'Editor',
      project:{name:'Intake',generationId:'intake',startedAt:at,startedBy:'Editor',updatedAt:at},chapters:[ch],activity:[]});
    let saves=0, changed=true;
    const save=(next:string)=>{contents=next;saves++;return {ok:true,hash:'hash'+saves,message:'saved'};};
    const base={fileToken:'test',contents,initialHash:'hash0',editorLabel:'Editor'};
    const verifyIntakeDocx=async(token:string)=>!changed||token!=='second';
    const backend=storage==='local' ? new LocalFileTrackerBackend({...base,fileApi:{verifyIntakeDocx,saveProjectFile:async(_t,_h,next)=>save(next)}})
      : new SharedFolderTrackerBackend({...base,instanceId:'editor',canEdit:true,fileApi:{verifyIntakeDocx,
        verifySharedOwnership:async()=>({ok:true}),
        saveSharedProjectFileAs:async()=>({cancelled:true}),saveSharedProjectFile:async(_t,_i,_h,_r,next)=>save(next)}});
    const plan=planIntake([{token:'second',size:10,name:'CH01 Harbour economies revision 1.docx'},
      {token:'first',size:10,name:'CH01 Harbour economies initial.docx'}],[ch],0);
    plan.entries.forEach((e,i)=>{
      e.selected=e.inspected=e.reviewed=true;
      e.record={id:[e.proposal!.stage,i,String(i+1).repeat(64)].join(':'),sourceSizeBytes:10,stage:e.proposal!.stage,roundNumber:e.proposal!.roundNumber,recordedAt:at,
        recordedBy:'Editor',effectiveOn:'2026-12-19',state:'active',sourceFileName:e.file.relativePath,sourceSha256:String(i+1).repeat(64)};
    });
    const apply=()=>backend.applyProjectImport(plan,'Editor');
    await assert.rejects(apply,/changed/);
    assert.equal(saves,0);
    changed=false;
    const valid=plan.entries[1].record!.sourceSha256;
    plan.entries[1].record!.sourceSha256=plan.entries[0].record!.sourceSha256;
    await assert.rejects(apply,/match/);
    plan.entries[1].record!.sourceSha256=valid;
    assert.equal(saves,0);
    const result=await apply();
    assert.equal(result.chaptersChanged,1);
    assert.equal(result.changedChapters[0].submissions?.length,2);
    assert.equal(parsePortableProjectFile(contents).chapters[0].submissions?.length,2);
    await assert.rejects(apply,/changed/);
    assert.equal(saves,1);
    if(storage==='shared'){
      let checked=0;
      const lost = new SharedFolderTrackerBackend({...base,instanceId:'lost',canEdit:true,fileApi:{
        verifySharedOwnership:async()=>({ok:true}),
        verifyIntakeDocx:async()=>{ checked++; if(checked===2) lost.setCanEdit(false,'Access stopped'); return true; },
        saveSharedProjectFileAs:async()=>({cancelled:true}),
        saveSharedProjectFile:async(_t,_i,_h,_r,next)=>save(next),
      }});
      await assert.rejects(lost.applyProjectImport(plan,'Editor'),/Access stopped/);
      assert.equal(checked,2);
      assert.equal(saves,1);
    }
  });
}

function inventoryChapter(id: string, title = `Title ${id}`, contributorName = `Contributor ${id}`): Chapter {
  return {
    id,
    dataRevision: 0,
    contributorId: '',
    contributorName,
    contributorEmail: '',
    title,
    folderUrl: '',
    leadEditor: '',
    initialAbstractSubmitted: 'No',
    updatedAbstractSubmitted: 'No',
    initialChapterSubmission: 'No',
    initialChapterDate: '',
    submittedWordCount: '0',
    followUpForInitialSubmission: 'No',
    followUpDate: '',
    feedbackSent: 'No',
    dateFeedbackSent: '',
    feedbackLink: '',
    revision01Submitted: 'No',
    dateRevision01Submitted: '',
    followUpContacted: 'No',
    dateFollowUpContacted: '',
    decisionToProceed: 'No',
    reasonIfNo: '',
    imageListSubmitted: 'No',
    imagesMeetQc: 'No',
    indexingTermsSubmitted: 'No',
  };
}

test('Publisher workflow rejects shifted rosters and impossible dates, permits independent corrections and unknown dates', () => {
  const stamp = '2026-06-01T00:00:00.000Z';
  const chapters: Chapter[] = ['A','B'].map(id => ({...inventoryChapter(id), publisherManuscriptAcceptance:'accepted',
    manuscriptReadyFile: id+'.docx', manuscriptReadyFileSha256:'a'.repeat(64)}));
  const submit = {kind:'first-submission' as const,effectiveOn:'2026-01-02',note:''};
  const feed = {kind:'feedback' as const,effectiveOn:'2026-01-10',note:'Review',chapterIds:[] as string[]};
  const resend = {kind:'resubmission' as const,effectiveOn:'',note:''};
  const apply = (s:{events:import('../src/types').PublisherEvent[];chapters:Chapter[]}, c:import('../src/types').PublisherCommand) =>
    applyPublisherCommand(s.events,s.chapters,c,'Editor',stamp);
  let state = apply({events:[],chapters},submit);
  assert.throws(()=>apply(state,{...feed,effectiveOn:'2026-01-01'}),/predates/);
  assert.throws(()=>apply(state,{...feed,effectiveOn:'2026-02-31'}),/valid event date/);
  state = apply(state,feed);
  assert.throws(()=>apply({...state,chapters:chapters.slice(0,1)},resend),/no longer exists/);
  assert.throws(()=>apply({...state,chapters:[...chapters,{...chapters[0],id:'C'}]},resend),/accepted chapters differ/);
  assert.throws(()=>apply({...state,chapters:[{...chapters[0],manuscriptReadyFileSha256:'b'.repeat(64)},chapters[1]]},resend),/chapter changed/);
  assert.throws(()=>apply({...state,chapters:[{...chapters[0],publisherManuscriptAcceptance:undefined},chapters[1]]},resend),/lost acceptance/);
  state = apply(state,{...feed,chapterIds:['A','B']});
  const fix = {kind:'correction' as const,note:'Amended',effectiveOn:'2026-02-15',chapterId:'A'};
  state = apply(state,fix);
  state = apply(state,{...fix,chapterId:'B',effectiveOn:'2026-02-05'});
  assert.throws(()=>apply(state,{...fix,kind:'sign-off',effectiveOn:'2026-02-14'}),/predates/);
  state = apply(state,{...fix,kind:'sign-off',effectiveOn:''});
  state = apply(state,{...fix,kind:'sign-off',chapterId:'B',effectiveOn:'2026-02-06'});
  assert.throws(()=>apply(state,{...resend,effectiveOn:'2026-02-07'}),/predates/);
  const signedHistory = structuredClone(state.events);
  const untouched = structuredClone(state.chapters[1]);
  state = apply(state,{...feed,note:'Follow-up on A only',effectiveOn:'2026-03-01',chapterIds:['A']});
  assert.deepEqual(state.events.slice(0,-1),signedHistory);
  assert.deepEqual(state.chapters[1],untouched);
  assert.equal(state.chapters[0].publisherManuscriptAcceptance,undefined);
  assert.throws(()=>apply(state,{...fix,kind:'sign-off',effectiveOn:''}),/correction before/);
  assert.throws(()=>apply(state,resend),/fresh sign-off/);
  state = apply(state,{...fix,effectiveOn:''});
  state = apply(state,{...fix,kind:'sign-off',effectiveOn:''});
  state = apply(state,resend);
  assert.deepEqual(validatePublisherEvents(state.events),state.events);
});

test('explicit historical roster preserves current acceptance and excludes other accepted chapters during resubmission', () => {
  const stamp = '2026-06-01T00:00:00.000Z';
  const chapters: Chapter[] = [{...inventoryChapter('CH00'),publisherManuscriptAcceptance:'accepted'}, inventoryChapter('CH03')];
  const details = {effectiveOn:'',note:''};
  assert.throws(()=>applyPublisherCommand([],chapters,{...details,kind:'first-submission',chapterIds:['CH03']},'Editor',stamp), /accepted chapters/);
  const first = applyPublisherCommand([],chapters,{...details,kind:'first-submission',historical:true,chapterIds:['CH03']},'Editor',stamp);
  assert.deepEqual(first.chapters,chapters);
  assert.deepEqual(first.events[0].snapshot?.map(chapter=>chapter.chapterId),['CH03']);
  const feedback = applyPublisherCommand(first.events,first.chapters,{...details,kind:'feedback',note:'Confirm the chapter correction.',chapterIds:['CH03']},'Editor',stamp);
  const corrected = applyPublisherCommand(feedback.events,feedback.chapters,{...details,kind:'correction',note:'Correction made.',chapterId:'CH03'},'Editor',stamp);
  const signed = applyPublisherCommand(corrected.events,corrected.chapters,{...details,kind:'sign-off',chapterId:'CH03'},'Editor',stamp);
  const sent = applyPublisherCommand(signed.events,signed.chapters,{...details,kind:'resubmission'},'Editor',stamp);
  assert.deepEqual(sent.events.at(-1)?.snapshot?.map(chapter=>chapter.chapterId),['CH03']);
  assert.equal(sent.chapters[0].publisherManuscriptAcceptance,'accepted');
});

for (const mode of ['local', 'shared'] as const) {
  test(`${mode} chapter-only import from Book A requires a new acceptance decision in Book B`, async () => {
    const timestamp = '2026-01-01T00:00:00.000Z';
    const project = {name:'Book B',generationId:'book-b',startedAt:timestamp,startedBy:'Book B editor',updatedAt:timestamp};
    const accepted: Chapter = {...inventoryChapter('CH03'),publisherManuscriptAcceptance:'accepted',
      manuscriptReadyFile:'shared-chapter.docx',manuscriptReadyFileSha256:'a'.repeat(64),publisherSubmission:'Yes',
      typesetSubmission:'Yes',proofCycles:[{id:'book-a-proof',round:1,reviews:[],corrections:[]}]};
    const fixture = {format:'book-editorial-tracker-project' as const,version:1 as const,projectRevision:0,
      savedAt:timestamp,savedBy:'Book B editor',project,chapters:[],activity:[]};
    const portableBookA = serializePortableProjectFile({...fixture,project:{...project,name:'Book A',generationId:'book-a'},chapters:[accepted]});
    let contents = serializePortableProjectFile(fixture);
    const save = async (next:string) => { contents=next; return {ok:true,hash:'next',message:'saved'}; };
    const base = {contents,initialHash:'before',fileToken:'book-b',editorLabel:'Book B editor'};
    const backend = mode === 'local' ? new LocalFileTrackerBackend({...base,fileApi:{saveProjectFile:(_t,_h,next)=>save(next)}})
      : new SharedFolderTrackerBackend({...base,canEdit:true,instanceId:'book-b',fileApi:{verifySharedOwnership:async()=>({ok:true}),
        saveSharedProjectFileAs:async()=>({cancelled:true}),saveSharedProjectFile:(_t,_i,_h,_r,next)=>save(next)}});
    const source = parsePortableProjectFile(portableBookA).chapters[0];
    assert.deepEqual(await backend.createChapters([source],'Book B editor','backup-import'),{created:['CH03'],skipped:[]});
    const chapter = parsePortableProjectFile(contents).chapters[0];
    assert.equal(chapter.publisherManuscriptAcceptance,undefined);
    assert.equal(chapter.proofCycles,undefined);
    assert.equal(chapter.publisherSubmission,undefined);
    assert.equal(chapter.typesetSubmission,undefined);
    assert.equal(chapter.manuscriptReadyFileSha256,accepted.manuscriptReadyFileSha256);
    const submission = {kind:'first-submission' as const,effectiveOn:'',note:''};
    await assert.rejects(backend.recordPublisherEvent(submission,1,'Book B editor'),/needs an accepted chapter/i);
    await backend.saveChapter({...chapter,publisherManuscriptAcceptance:'accepted'},chapter.dataRevision!,'Book B editor');
    await backend.recordPublisherEvent(submission,2,'Book B editor');
    assert.deepEqual(parsePortableProjectFile(contents).project.publisherEvents?.[0].snapshot?.map(row=>row.chapterId),['CH03']);
    const reopenedBookA = (await preparePortableProjectOpen(portableBookA)).file;
    assert.equal(reopenedBookA.chapters[0].publisherManuscriptAcceptance,'accepted');
    assert.deepEqual(reopenedBookA.chapters[0].proofCycles,accepted.proofCycles);
  });

  test(`${mode} publisher rounds persist atomically and only reopened chapters need fresh sign-off`, async () => {
    const timestamp = '2026-01-01T00:00:00.000Z';
    const a: Chapter = { ...inventoryChapter('CH01'), publisherManuscriptAcceptance: 'accepted',
      manuscriptReadyFile: 'one.docx', manuscriptReadyFileSha256: 'a'.repeat(64) };
    const b: Chapter = { ...inventoryChapter('CH02'), publisherManuscriptAcceptance: 'accepted' };
    let contents = serializePortableProjectFile({ format: 'book-editorial-tracker-project', version: 1, projectRevision: 0,
      savedAt: timestamp, savedBy: 'Editor', project: {name:'Test',generationId:'test',startedAt:timestamp,updatedAt:timestamp,startedBy:'Editor'},
      chapters: [a,b,inventoryChapter('CH03')], activity: [] });
    const read = () => parsePortableProjectFile(contents);
    const original = read();
    const save = async (next: string) => { contents = next; return {ok:true, hash: String(read().projectRevision), message:'saved'}; };
    const reopen = (canEdit = true) => {
      const base = {contents,initialHash:String(read().projectRevision),fileToken:'copy',editorLabel:'Editor'};
      return mode === 'local' ? new LocalFileTrackerBackend({...base,fileApi:{saveProjectFile:(_t,_h,next)=>save(next)}})
        : new SharedFolderTrackerBackend({...base,canEdit,instanceId:'copy',fileApi:{verifySharedOwnership:async()=>({ok:true}),
          saveSharedProjectFileAs:async()=>({cancelled:true}),saveSharedProjectFile:(_t,_i,_h,_r,next)=>save(next)}});
    };
    let backend = reopen();
    const details = {note:'',effectiveOn:''};
    const first = {...details,kind:'first-submission' as const};
    const feedback = {...details,kind:'feedback' as const,note:'Check citation',chapterIds:['CH01']};
    const correct = {...details,kind:'correction' as const,note:'Citation amended',chapterId:'CH01'};
    const sign = {...details,kind:'sign-off' as const,chapterId:'CH01'};
    const resend = {...details,kind:'resubmission' as const};
    await assert.rejects(backend.recordProductionDecision('clear',['CH01'],0,'Editor'),/Record first submission/i);
    await assert.rejects(backend.recordTypesetProof('CH01',{},0,'Editor'),/Record first submission/i);
    await assert.rejects(backend.recordPublisherEvent(feedback,0,'Editor'), /before feedback/);
    if (mode === 'shared') await assert.rejects(reopen(false).recordPublisherEvent(first,0,'Editor'),/read-only/i);
    await backend.recordPublisherEvent(first,0,'Editor');
    const firstRecord = read().project.publisherEvents![0];
    assert.deepEqual(firstRecord.snapshot?.map(s=>s.chapterId),['CH01','CH02']);
    assert.deepEqual(read().chapters,original.chapters);
    await assert.rejects(backend.recordPublisherEvent(feedback,0,'Editor'),/project changed/i);
    assert.equal(read().projectRevision,1);
    await backend.recordPublisherEvent(feedback,1,'Editor');
    await assert.rejects(backend.recordProductionDecision('clear',['CH02'],2,'Editor'),/revised publisher submission/i);
    assert.equal(read().chapters[0].publisherManuscriptAcceptance,undefined);
    assert.deepEqual(read().chapters.slice(1),original.chapters.slice(1));
    await assert.rejects(backend.saveChapter({...read().chapters[0],publisherManuscriptAcceptance:'accepted'},1,'Editor'),/fresh sign-off/);
    await assert.rejects(backend.recordPublisherEvent(sign,2,'Editor'),/correction before/);
    await assert.rejects(backend.recordPublisherEvent(resend,2,'Editor'),/fresh sign-off/);
    await backend.recordPublisherEvent(correct,2,'Editor');
    const corrected = {...read().chapters[0],manuscriptReadyFile:'corrected.docx',manuscriptReadyFileSha256:'b'.repeat(64)};
    await backend.saveChapter(corrected,corrected.dataRevision!,'Editor');
    await backend.recordPublisherEvent(sign,4,'Editor');
    backend = reopen();
    await backend.recordPublisherEvent(resend,5,'Editor');
    const history = read().project.publisherEvents!;
    assert.deepEqual(history[0],firstRecord);
    assert.equal(history.at(-1)!.snapshot![0].file,'corrected.docx');
    assert.deepEqual(history.at(-1)!.snapshot![1],firstRecord.snapshot![1]);
    assert.deepEqual(read().chapters.slice(1),original.chapters.slice(1));
    await backend.recordPublisherEvent({...feedback, chapterIds:['CH02']},6,'Editor');
    assert.equal(read().chapters[0].publisherManuscriptAcceptance,'accepted');
    assert.equal(read().chapters[1].publisherManuscriptAcceptance,undefined);
    const malformed = read(); malformed.chapters[1].publisherManuscriptAcceptance='accepted';
    assert.throws(()=>serializePortableProjectFile(malformed),/fresh sign-off/);
    const tampered = read(); tampered.project.publisherEvents![4].snapshot![1].title = 'wrong';
    assert.throws(()=>serializePortableProjectFile(tampered),/retain the reviewed/);
  });

  test(`${mode} clearance is explicit and historical conflicts reconcile without changing previous records`, async () => {
    const stamp = '2026-01-01T00:00:00.000Z';
    const legacy = {clearedAt:stamp,clearedBy:'Previous editor',chapterIds:['CH00','CH03']};
    const project = { name:'Test',generationId:'test',startedAt:stamp,updatedAt:stamp,startedBy:'Editor',production:legacy };
    const historicalProof = {id:'historical-proof',round:1,corrections:[],reviews:[
      {id:'old-review',role:'editor' as const,reviewer:'Previous editor',status:'corrections-requested' as const},
    ]};
    const third: Chapter = {...inventoryChapter('CH03'),publisherManuscriptAcceptance:'accepted',
      manuscriptReadyFile:'three.docx',manuscriptReadyFileSha256:'a'.repeat(64),proofCycles:[historicalProof]};
    let contents = serializePortableProjectFile({format:'book-editorial-tracker-project',version:1,projectRevision:0,
      savedAt:stamp,savedBy:'Editor',project,chapters:[inventoryChapter('CH00'),third],activity:[]});
    const read = () => parsePortableProjectFile(contents);
    let saves = 0;
    const save = async (hash: string, next: string) => {
      if (hash !== String(read().projectRevision)) return {ok:false, message:'The project file changed on disk. Save As to keep your changes.'};
      saves++;
      contents = next;
      return {ok:true, hash:String(read().projectRevision), message:'saved'};
    };
    const reopen = () => {
      const base = {contents,initialHash:String(read().projectRevision),fileToken:'copy',editorLabel:'Editor'};
      return mode === 'local' ? new LocalFileTrackerBackend({...base,fileApi:{saveProjectFile:(_t,hash,next)=>save(hash,next)}})
        : new SharedFolderTrackerBackend({...base,canEdit:true,instanceId:'copy',fileApi:{verifySharedOwnership:async()=>({ok:true}),
          saveSharedProjectFileAs:async()=>({cancelled:true}),saveSharedProjectFile:(_t,_i,hash,_r,next)=>save(hash,next)}});
    };
    let backend = reopen();
    const original = contents;
    await assert.rejects(backend.recordTypesetProof('CH03',{},0,'Editor'),/Record first submission/i);
    assert.equal(contents,original);
    assert.equal(saves,0);
    await backend.recordPublisherEvent({kind:'first-submission',effectiveOn:'',note:'Historical submission confirmed',chapterIds:['CH03']},0,'Editor');
    assert.deepEqual(read().project.production,legacy);
    assert.equal(read().project.publisherEvents![0].effectiveOn,'');
    assert.deepEqual(read().project.publisherEvents![0].snapshot?.map(row=>row.chapterId),['CH03']);
    await assert.rejects(backend.recordProductionDecision('reconcile',['CH00'],1,'Editor',{note:'Check roster'}),/submission/i);
    await assert.rejects(backend.recordProductionDecision('reconcile',['CH03'],1,'Editor'),/reason/i);
    const stale = reopen();
    await backend.recordProductionDecision('reconcile',['CH03'],1,'Editor',{note:'Compared with publisher email.'});
    await assert.rejects(stale.recordProductionDecision('reconcile',['CH03'],1,'Other editor',{note:'Older view.'}),/changed|revision/i);
    const clearance = read().project.production!;
    assert.deepEqual(clearance.chapterIds,['CH03']);
    assert.deepEqual(clearance.history,[legacy]);
    assert.equal(read().activity.some(entry=>entry.action==='production-reconcile'),true);
    backend = reopen();
    await assert.rejects(backend.recordTypesetProof('CH00',{},0,'Editor'),/production proof set/i);
    await assert.rejects(backend.recordProofReview('CH03',historicalProof.id,{role:'editor',reviewer:'Editor',status:'approved'},0,'Editor'),/revised typeset proof/i);
    assert.equal((await backend.recordTypesetProof('CH03',{},0,'Editor')).kind,'ok');
    const chapter = read().chapters.find(item=>item.id==='CH03')!;
    const proof = chapter.proofCycles!.at(-1)!;
    await backend.recordPublisherEvent({kind:'feedback',effectiveOn:'',note:'Check layouts.',chapterIds:[]},3,'Editor');
    assert.deepEqual(read().project.production,clearance);
    assert.equal(read().project.publisherEvents!.at(-1)!.note,'Check layouts.');
    await assert.rejects(backend.recordProofReview('CH03',proof.id,{role:'editor',reviewer:'Editor',status:'approved'},chapter.dataRevision!,'Editor'),/feedback/i);
    backend = reopen();
    await assert.rejects(backend.recordProductionDecision('approve',['CH03'],4,'Editor'),/feedback/i);
    await backend.recordProductionDecision('reconcile',['CH03'],4,'Editor',{note:'Publisher confirmed no revised manuscript needed.'});
    assert.deepEqual(read().chapters.find(item=>item.id==='CH03')!.proofCycles,[historicalProof,proof]);
    assert.deepEqual(read().project.production!.history?.[0],legacy);
    const recovery = await preparePortableProjectOpen(backend.recoveryContents());
    assert.deepEqual(recovery.file.project.production,read().project.production);
    assert.deepEqual(recovery.file.chapters,read().chapters);
    const ordinaryEdit = {...read().chapters[0],title:'Edited without injecting proof',proofCycles:[historicalProof]};
    assert.equal((await backend.saveChapter(ordinaryEdit,ordinaryEdit.dataRevision!,'Editor')).kind,'ok');
    assert.equal(read().chapters[0].proofCycles,undefined);
    const unchanged = read().chapters.find(item=>item.id==='CH03')!;
    await backend.saveChapter({...unchanged,title:'A different manuscript title'},unchanged.dataRevision!,'Editor');
    const drifted = read().chapters.find(item=>item.id==='CH03')!;
    await assert.rejects(backend.recordTypesetProof('CH03',{},drifted.dataRevision!,'Editor'),/clearance is suspended.*CH03/i);
    await backend.saveChapter({...drifted,title:unchanged.title},drifted.dataRevision!,'Editor');
    backend = reopen();
    assert.deepEqual(read().project.production!.changedChapterIds,['CH03']);
    const restored = read().chapters.find(item=>item.id==='CH03')!;
    await assert.rejects(backend.recordTypesetProof('CH03',{},restored.dataRevision!,'Editor'),/changed after clearance.*CH03/i);
    await backend.recordProductionDecision('reconcile',['CH03'],8,'Editor',{note:'Verified the restored submitted version with the publisher.'});
    await assert.rejects(backend.approveFinalProof('CH03',proof.id,{approvedBy:'Editor'},restored.dataRevision!,'Editor'),/revised typeset proof/i);
    assert.deepEqual(read().chapters.find(item=>item.id==='CH03')!.proofCycles,[historicalProof,proof]);
    const readThird = () => read().chapters.find(item=>item.id==='CH03')!;
    const revision = () => readThird().dataRevision!;
    const latest = () => readThird().proofCycles!.at(-1)!;
    await backend.recordTypesetProof('CH03',{},revision(),'Editor');
    const firstNewCycle = latest().id;
    await backend.recordProofReview('CH03',firstNewCycle,{role:'editor',reviewer:'Editor',status:'corrections-requested'},revision(),'Editor');
    await assert.rejects(backend.approveFinalProof('CH03',firstNewCycle,{approvedBy:'Editor'},revision(),'Editor'),/proof review|corrections/i);
    await backend.recordProofCorrections('CH03',firstNewCycle,{},revision(),'Editor');
    await backend.recordTypesetProof('CH03',{},revision(),'Editor');
    const latestCycle = latest().id;
    assert.notEqual(latestCycle,firstNewCycle);
    assert.deepEqual(latest().reviews,[]);
    await assert.rejects(backend.approveFinalProof('CH03',firstNewCycle,{approvedBy:'Editor'},revision(),'Editor'),/latest/i);
    await assert.rejects(backend.recordProductionDecision('approve',['CH03'],read().projectRevision,'Editor'),/approval for CH03/i);
    await backend.recordProofReview('CH03',latestCycle,{role:'editor',reviewer:'Editor',status:'approved'},revision(),'Editor');
    await backend.recordProofReview('CH03',latestCycle,{role:'author',reviewer:'Contributor',status:'not-applicable'},revision(),'Editor');
    await backend.approveFinalProof('CH03',latestCycle,{approvedBy:'Editor'},revision(),'Editor');
    await backend.recordProductionDecision('approve',['CH03'],read().projectRevision,'Editor');
    const finalVolume = read().project.production;
    backend = reopen();
    assert.equal(productionStatus(read().project,read().chapters).approved,true);
    await backend.recordPublisherEvent({kind:'feedback',effectiveOn:'',note:'New publisher query after final approval.',chapterIds:[]},read().projectRevision,'Editor');
    assert.deepEqual(read().project.production,finalVolume);
    assert.equal(productionStatus(read().project,read().chapters).approved,false);
  });
  test(`${mode} preserves project records through saves, reopen and backup without changing chapter metadata`, async () => {
    const timestamp = '2026-01-01T00:00:00.000Z';
    const project = { name: 'Book', generationId: 'record-test', startedAt: timestamp, startedBy: 'Editor', updatedAt: timestamp };
    let contents = serializePortableProjectFile({ format: 'book-editorial-tracker-project', version: 1, projectRevision: 0,
      savedAt: timestamp, savedBy: 'Editor', project, chapters: [inventoryChapter('CH01')], activity: [] });
    const originalChapter = parsePortableProjectFile(contents).chapters[0];
    let hash = 'initial';
    let saves = 0;
    const save = (next: string, expectedHash: string) => {
      assert.equal(expectedHash, hash);
      contents = next;
      hash = `test-hash-${++saves}`;
      return { ok: true, hash, message: 'saved' };
    };
    let preserved = false;
    const preservePriorProject = async () => preserved;
    const reopen = (canEdit = true, ownsLock = true) => {
      const base = { fileToken: 'record-test-token', contents, initialHash: hash, editorLabel: 'Editor' };
      return mode === 'local'
        ? new LocalFileTrackerBackend({ ...base, fileApi: { preservePriorProject, saveProjectFile: async (_token, expectedHash, next) => save(next, expectedHash) } })
        : new SharedFolderTrackerBackend({ ...base, canEdit, instanceId: 'record-test-instance', fileApi: { preservePriorProject,
          saveSharedProjectFile: async (_token, _instance, expectedHash, _revision, next) => save(next, expectedHash),
          verifySharedOwnership: async () => ({ ok: ownsLock, message: 'Lost lock' }), saveSharedProjectFileAs: async () => ({ cancelled: true }),
        } });
    };
    const links: ProjectRecordLink[] = [
      { id: 'proposal', kind: 'proposal', label: 'Original proposal', reference: 'https://publisher.example.org/restricted/proposal' },
      { id: 'contract', kind: 'contract', label: 'Signed contract', reference: 'Book administration/Contract.pdf' },
    ];
    const backend = reopen();
    for (const reference of ['file:///Contract.pdf', '../Contract.pdf', 'https://editor:secret@publisher.example.org', 'https:///publisher.example.org', 'Book administration/Contract.exe']) {
      await assert.rejects(backend.saveProjectRecordLinks([{ ...links[0], reference }], 0, 'Editor'), /valid HTTPS link/);
    }
    assert.equal(saves, 0);
    await backend.saveProjectRecordLinks(links, 0, 'Editor');
    await assert.rejects(backend.saveProjectRecordLinks([], 0, 'Editor'), /project changed/);
    const saved = parsePortableProjectFile(contents);
    assert.deepEqual(saved.project.recordLinks, links);
    assert.equal(saved.project.generationId, project.generationId);
    assert.equal(saved.project.startedAt, timestamp);
    assert.deepEqual(saved.chapters, [originalChapter]);
    assert.equal(saved.activity[0].action, 'project-record-links-updated');
    assert.equal(saved.projectRevision, 1);
    const backup = buildProjectBackup({ project: saved.project, chapters: [], users: [], auditEvents: [], exportedBy: 'Editor', exportedAt: timestamp });
    assert.deepEqual(backup.project?.recordLinks, links);
    if (mode === 'shared') await assert.rejects(reopen(false).saveProjectRecordLinks([], 1, 'Editor'), /read-only/i);
    await reopen().saveProjectRecordLinks([...links, { id: 'amendment', kind: 'amendment', label: 'Amendment', reference: 'Book administration/Amendment.docx' }], 1, 'Editor');
    assert.equal(parsePortableProjectFile(contents).project.recordLinks?.length, 3);
    assert.equal(saves, 2);
    const active = () => parsePortableProjectFile(contents).project.recordLinks!;
    const sent = recordSent(active(),'CH01','2026-01-01','Proof request','request.eml',true,'2026-01-02');
    const prior = contents;
    const input = {templateLabel:'Revision request', subject:'New subject', body:'Dear Author,\nPlease revise.'};
    await assert.rejects(reopen().saveEmailDraft('CH01',input,2,'Editor'),/recovery copy/);
    assert.equal(contents,prior);
    await assert.rejects(reopen().saveProjectRecordLinks(sent,2,'Editor'),/recovery copy/);
    assert.equal(contents,prior);
    preserved = true;
    await reopen().saveProjectRecordLinks(sent,2,'Editor');
    assert.equal(correspondenceFor(active(),'CH01').length,1);
    const beforeDraft = parsePortableProjectFile(contents);
    const backupOf = (file: PortableProjectFile) => buildProjectBackup({
      project:file.project, chapters:file.chapters.map(c=>({...c})), users:[], auditEvents:file.activity.map(e=>({...e})),
      exportedBy:'Editor', exportedAt:timestamp,
    });
    assert.ok(!Object.hasOwn(restoreBackup(JSON.stringify(backupOf(beforeDraft))).project,'correspondenceDrafts'));
    const beforeWrite = contents;
    await assert.rejects(reopen().saveEmailDraft('CH01',input,2,'Editor'),/project changed/);
    await assert.rejects(reopen().saveEmailDraft('CH02',input,3,'Editor'),/one chapter/);
    if (mode === 'shared') {
      await assert.rejects(reopen(false).saveEmailDraft('CH01',input,3,'Editor'),/read-only/i);
      await assert.rejects(reopen(true,false).saveEmailDraft('CH01',input,3,'Editor'),/Lost lock/);
    }
    assert.equal(contents,beforeWrite);
    await reopen().saveEmailDraft('CH01',input,3,'Editor');
    const withDraft = parsePortableProjectFile(contents);
    const [draft] = withDraft.project.correspondenceDrafts!;
    assert.deepEqual(draft,{...input,chapterId:'CH01',updatedBy:'Editor',updatedAt:draft.updatedAt,id:draft.id});
    assert.ok(draft.id && Number.isFinite(Date.parse(draft.updatedAt)));
    assert.deepEqual(withDraft.chapters,beforeDraft.chapters);
    assert.deepEqual(withDraft.project.recordLinks,beforeDraft.project.recordLinks);
    assert.deepEqual(restoreBackup(JSON.stringify(backupOf(withDraft))).project,withDraft.project);
    await assert.rejects(reopen().deleteChapters([originalChapter],'Editor'),/saved email draft/);
    await reopen().saveEmailDraft('CH01',{...input,body:'Edited'},4,'Co-editor');
    const revised = parsePortableProjectFile(contents).project.correspondenceDrafts!;
    assert.equal(revised.length,1);
    assert.equal(revised[0].id,draft.id);
    assert.equal(revised[0].body,'Edited');
    assert.equal(revised[0].updatedBy,'Co-editor');
    await assert.rejects(reopen().saveEmailDraft('CH01',null,4,'Editor'),/project changed/);
    await reopen().saveEmailDraft('CH01',null,5,'Editor');
    const deleted = parsePortableProjectFile(contents);
    assert.equal(deleted.projectRevision,6);
    assert.ok(!Object.hasOwn(deleted.project,'correspondenceDrafts'));
    assert.deepEqual(deleted.project.recordLinks,beforeDraft.project.recordLinks);
    assert.deepEqual(deleted.chapters,beforeDraft.chapters);
    await reopen().deleteChapters([originalChapter],'Editor');
    assert.equal(active().at(-1)?.dispatch?.archived,true);
    await reopen().createChapters([originalChapter],'Editor','test');
    assert.equal(correspondenceFor(active(),'CH01').length,0);
    assert.equal(active().at(-1)?.reference,'request.eml');
  });

  test(`${mode} historical edits preserve acceptance; new revisions, reopening or replacing the approved file clear it`, async () => {
    const timestamp = '2026-01-01T00:00:00.000Z';
    const chapter: Chapter = { ...inventoryChapter('CH01'), editorialWorkScope: 'contributor', editorialWorkStatus: 'settled',
      manuscriptReadiness: 'ready', manuscriptReadyFile: 'original.docx', manuscriptReadyFileSha256: 'a'.repeat(64) };
    const initial: PortableProjectFile = {
      format: 'book-editorial-tracker-project', version: 1, projectRevision: 0, savedAt: timestamp, savedBy: 'Editor',
      project: { name: 'Acceptance test', generationId: 'acceptance-test', startedAt: timestamp, startedBy: 'Editor', updatedAt: timestamp },
      chapters: [chapter], activity: [],
    };
    let contents = serializePortableProjectFile(initial);
    let saves = 0;
    const save = (next: string) => {
      contents = next;
      saves += 1;
      return { ok: true, hash: `test-hash-${saves}`, message: 'saved' };
    };
    const base = { fileToken: 'acceptance-test-token', contents, initialHash: 'initial-hash', editorLabel: 'Editor' };
    const backend = mode === 'local'
      ? new LocalFileTrackerBackend({ ...base, fileApi: {
        saveProjectFile: async (_fileToken, _hash, next) => save(next),
        verifyScannedFile: async () => true,
      } })
      : new SharedFolderTrackerBackend({ ...base, canEdit: true, instanceId: 'acceptance-test-instance', fileApi: {
        saveSharedProjectFile: async (_fileToken, _instanceId, _hash, _revision, next) => save(next),
        verifySharedOwnership: async () => ({ ok: true }),
        saveSharedProjectFileAs: async () => ({ cancelled: true }),
        verifyScannedFile: async () => true,
      } });
    const current = () => parsePortableProjectFile(contents).chapters[0];
    const update = async (changes: Partial<Chapter>) => {
      const before = current();
      const result = await backend.saveChapter({ ...before, ...changes }, before.dataRevision ?? 0, 'Editor');
      assert.equal(result.kind, 'ok');
    };
    const accept = async () => {
      await update({ publisherManuscriptAcceptance: 'accepted' });
      assert.equal(current().publisherManuscriptAcceptance, 'accepted');
    };
    const revision = (round: number): ChapterStageRecord => ({
      id: `revision-${round}`, stage: 'revision', roundNumber: round, effectiveOn: '2026-01-02',
      recordedAt: timestamp, recordedBy: 'Editor', state: 'active',
      sourceRelativePath: `revision-${round}.docx`, sourceSha256: String(round).repeat(64),
    });

    assert.equal(current().publisherManuscriptAcceptance, undefined);
    await accept();
    await update({ revision01Submitted: 'Yes', dateRevision01Submitted: '2026-01-03' });
    assert.equal(current().publisherManuscriptAcceptance, 'accepted');
    assert.equal(current().dateRevision01Submitted, '2026-01-03');
    await update({ dateRevision01Submitted: '2026-01-02' });
    assert.equal(current().publisherManuscriptAcceptance, 'accepted');
    const append = await backend.appendStageRecord('CH01', revision(1), current().dataRevision!, 'Editor');
    assert.equal(append.kind, 'ok');
    assert.equal(current().publisherManuscriptAcceptance, undefined);
    assert.deepEqual(current().submissions?.map(item => item.id), ['revision-1']);
    assert.equal(current().manuscriptReadyFile, 'original.docx');

    await accept();
    const second = revision(2);
    const imported = await backend.applyProjectImport({
      expectedRevisions: { CH01: current().dataRevision! },
      entries: [{
        chapterId: 'CH01', file: { relativePath: second.sourceRelativePath!, extension: '.docx', sizeBytes: 200, filesystemModifiedAt: timestamp },
        disposition: 'Ready', message: 'Reviewed', selected: true, inspected: true, reviewed: true, record: second,
      }],
    }, 'Editor');
    assert.equal(imported.stageRecordsAdded, 1);
    assert.equal(current().publisherManuscriptAcceptance, undefined);
    assert.deepEqual(current().submissions?.map(item => item.id), ['revision-1', 'revision-2']);

    await accept();
    await update({ manuscriptReadyFile: 'replacement.docx', manuscriptReadyFileSha256: 'b'.repeat(64) });
    assert.equal(current().publisherManuscriptAcceptance, undefined);
    assert.equal(current().manuscriptReadyFile, 'replacement.docx');

    await accept();
    await update({ editorialWorkStatus: 'open', editorialNextAction: 'revision' });
    assert.equal(current().publisherManuscriptAcceptance, undefined);
    await update({ editorialWorkStatus: 'settled', editorialNextAction: undefined });
    assert.equal(current().publisherManuscriptAcceptance, undefined);
    await accept();
    await backend.batchUpdateChapterFields(['CH01'], 'chapterRevision', 'Rev03', 'Editor');
    assert.equal(current().publisherManuscriptAcceptance, 'accepted');
    assert.equal(current().chapterRevision, 'Rev03');
    await assert.rejects(backend.batchUpdateChapterFields(['CH01'], 'publisherManuscriptAcceptance', 'accepted', 'Editor'), /recorded on each chapter/);
    assert.equal(current().publisherManuscriptAcceptance, 'accepted');
    const { createFeedbackRecord } = await import('../src/utils/submissionUtils');
    const feedbackLink = 'https://example.com/mail/message';
    const feedback = createFeedbackRecord('2026-01-01', 0, 'Editor', feedbackLink);
    assert.equal((await backend.appendStageRecord('CH01', feedback, current().dataRevision!, 'Editor')).kind, 'ok');
    assert.deepEqual(current().submissions?.find(item => item.id === feedback.id), feedback);
    assert.equal(current().feedbackSent, 'Yes');
    assert.equal(current().dateFeedbackSent, '2026-01-01');
    assert.equal(current().feedbackLink, feedbackLink);
    assert.equal(current().publisherManuscriptAcceptance, 'accepted');
    await update({ feedbackSent: 'Yes', dateFeedbackSent: '3/01/2026' });
    assert.equal(current().submissions?.find(item => item.id === feedback.id)?.effectiveOn, '2026-01-03');
    const corrected = createFeedbackRecord('2026-01-04', 0, 'Editor', feedbackLink);
    assert.equal((await backend.appendStageRecord('CH01', corrected, current().dataRevision!, 'Editor')).kind, 'ok');
    assert.equal(current().dateFeedbackSent, '2026-01-04');
    assert.equal((await backend.appendStageRecord('CH01', corrected, current().dataRevision!, 'Editor')).kind, 'unchanged');
    assert.equal(current().submissions?.filter(item => item.stage === 'feedback-sent').length, 1);
    assert.equal(current().publisherManuscriptAcceptance, 'accepted');
    const secondFeedback = createFeedbackRecord('2026-01-02', 1, 'Editor');
    const thirdFeedback = createFeedbackRecord('2026-01-05', 2, 'Editor', feedbackLink);
    assert.equal((await backend.appendStageRecord('CH01', secondFeedback, current().dataRevision!, 'Editor')).kind, 'ok');
    assert.equal((await backend.appendStageRecord('CH01', thirdFeedback, current().dataRevision!, 'Editor')).kind, 'ok');
    await assert.rejects(backend.batchUpdateChapterFields(['CH01'], 'feedbackSent', 'No', 'Editor'), /Update recorded feedback/);
    assert.equal((await backend.voidStageRecord('CH01', thirdFeedback.id, 'Mistake', current().dataRevision!, 'Editor')).kind, 'ok');
    assert.equal(current().dateFeedbackSent, secondFeedback.effectiveOn);
    assert.equal(current().feedbackLink, '');
    assert.equal(current().publisherManuscriptAcceptance, 'accepted');
  });
}

test('LocalFileTrackerBackend creates, saves, reopens, edits, and saves synthetic local project data', async () => {
  const project: ProjectState = { name: 'Local Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'tester', updatedAt: '2026-01-01T00:00:00.000Z' };
  const initial: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 0,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'tester',
    project,
    chapters: [],
    activity: [],
  };
  let storedContents = serializePortableProjectFile(initial);
  let storedHash = 'hash-0';
  const writes: Array<{ expectedHash: string; contents: string }> = [];
  const fileApi = {
    saveProjectFile: async (_fileToken: string, expectedHash: string, contents: string) => {
      assert.equal(expectedHash, storedHash);
      writes.push({ expectedHash, contents });
      storedContents = contents;
      storedHash = `hash-${writes.length}`;
      return { ok: true, hash: storedHash, message: 'saved' };
    },
  };

  const opened = new LocalFileTrackerBackend({ fileToken: 'token-1', contents: storedContents, initialHash: storedHash, editorLabel: 'Local Editor', fileApi });
  assert.equal(opened.kind, 'local-file');
  assert.equal(opened.supportsConcurrentEditing, false);

  const localChapter: Chapter = { id: 'CH-01', dataRevision: 0, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'T', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' };
  await opened.createChapters([localChapter], 'Local Editor', 'manual-entry');
  assert.equal(writes.length, 1);
  assert.equal(JSON.parse(storedContents).chapters.length, 1);

  const reopened = new LocalFileTrackerBackend({ fileToken: 'token-1', contents: storedContents, initialHash: storedHash, editorLabel: 'Local Editor', fileApi });
  const saved = await reopened.saveChapter({ ...localChapter, title: 'Updated title', dataRevision: 1 }, 1, 'Local Editor');
  assert.equal(saved.kind, 'ok');
  assert.equal(writes.length, 2);
  assert.equal(JSON.parse(storedContents).chapters[0].title, 'Updated title');
  assert.equal(JSON.parse(storedContents).projectRevision, 2);

  const worklistSave = await reopened.saveChapter({ ...localChapter, title: 'Updated title', dataRevision: 2, editorialWorkScope: 'contributor', editorialWorkStatus: 'settled', manuscriptReadiness: 'ready' }, 2, 'Local Editor');
  assert.equal(worklistSave.kind, 'ok');
  const afterReopen = parsePortableProjectFile(storedContents);
  assert.equal(afterReopen.chapters[0].editorialWorkStatus, 'settled');
  assert.equal(afterReopen.chapters[0].editorialWorkScope, 'contributor');
  assert.equal(afterReopen.chapters[0].manuscriptReadiness, 'ready');
  assert.equal(afterReopen.chapters[0].manuscriptReadyFile, undefined);
  assert.equal(afterReopen.chapters[0].title, 'Updated title');
  const reviewed = await reopened.saveChapter({
    ...afterReopen.chapters[0], editorialWorkStatus: 'open', editorialNextAction: 'revision', editorialActionNote: 'Review the new outline.',
    imageListRequirement: 'required', indexingTermsRequirement: 'not-applicable',
  }, 3, 'Local Editor');
  assert.equal(reviewed.kind, 'ok');
  const current = parsePortableProjectFile(storedContents).chapters[0];
  assert.equal(current.editorialNextAction, 'revision');
  assert.equal(current.editorialActionNote, 'Review the new outline.');
  assert.equal(current.imageListRequirement, 'required');
  assert.equal(current.indexingTermsRequirement, 'not-applicable');
  delete current.editorialNextAction;
  delete current.editorialActionNote;
  delete current.imageListRequirement;
  delete current.indexingTermsRequirement;
  assert.equal((await reopened.saveChapter(current, 4, 'Local Editor')).kind, 'ok');
  const cleared = parsePortableProjectFile(storedContents).chapters[0];
  assert.equal(cleared.editorialNextAction, undefined);
  assert.equal(cleared.editorialActionNote, undefined);
  assert.equal(cleared.imageListRequirement, undefined);
  assert.equal(cleared.indexingTermsRequirement, undefined);
  assert.equal(cleared.editorialWorkScope, 'contributor');
  assert.equal(cleared.manuscriptReadiness, 'ready');
});

test('bulk undo restores the entire group in order, preserves later edits and refuses ID conflicts', async () => {
  const now = '2026-01-01T00:00:00.000Z';
  const original = ['A', 'B', 'C'].map(id => inventoryChapter(id));
  let contents = serializePortableProjectFile({ format: 'book-editorial-tracker-project', version: 1, projectRevision: 0,
    savedAt: now, savedBy: 'tester', project: { name: 'Undo', generationId: 'g', startedAt: now, startedBy: 'tester', updatedAt: now },
    chapters: original, activity: [] });
  const backend = new LocalFileTrackerBackend({ fileToken: 'test', initialHash: 'initial', contents, editorLabel: 'tester',
    fileApi: { saveProjectFile: async (_token, _hash, next) => { contents = next; return { ok: true, hash: 'next', message: 'saved' }; } } });
  const entries = [0, 2].map(index => ({ chapter: original[index], index }));
  await backend.deleteChapters(entries.map(({ chapter }) => chapter), 'tester');
  await backend.saveChapter({ ...original[1], title: 'Later edit' }, 0, 'tester');
  await assert.rejects(backend.restoreDeletedChapters(entries, 'other', 'tester'), /another project/);
  await backend.restoreDeletedChapters(entries, 'g', 'tester');
  assert.deepEqual(JSON.parse(contents).chapters.map((chapter: Chapter) => chapter.title), ['Title A', 'Later edit', 'Title C']);
  const checkpoint = contents;
  await assert.rejects(backend.restoreDeletedChapters(entries, 'g', 'tester'), /already uses/);
  assert.equal(contents, checkpoint);
});

test('LocalFileTrackerBackend initializes a local project as one local mutation', async () => {
  const starter: ProjectState = { name: 'Draft project', generationId: 'g0', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' };
  const file: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 0,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'editor',
    project: starter,
    chapters: [],
    activity: [],
  };
  let storedContents = serializePortableProjectFile(file);
  let storedHash = 'hash-initial';
  const fileApi = {
    saveProjectFile: async (_fileToken: string, expectedHash: string, contents: string) => {
      assert.equal(expectedHash, storedHash);
      storedContents = contents;
      storedHash = `hash-${Date.now()}`;
      return { ok: true, hash: storedHash, message: 'saved' };
    },
  };
  const backend = new LocalFileTrackerBackend({ fileToken: 'token-1', contents: storedContents, initialHash: storedHash, editorLabel: 'Local Editor', fileApi });
  const snapshots: any[] = [];
  const unsubscribe = backend.subscribe((snapshot) => snapshots.push(snapshot), () => { throw new Error('not expected'); });

  const project = await backend.createInitialProject('Main Project', 'Local Editor');
  const parsed = parsePortableProjectFile(storedContents);

  assert.equal(project.name, 'Main Project');
  assert.equal(parsed.projectRevision, 1);
  assert.equal(parsed.project.name, 'Main Project');
  assert.equal(parsed.activity.length, 1);
  assert.equal(parsed.activity[0].action, 'project-started');
  assert.equal(parsed.activity[0].actorEmail, 'Local Editor');
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[1].project?.name, 'Main Project');

  assertPortableProjectRevision(parsed, 1);
  unsubscribe();
});

test('LocalFileTrackerBackend rejects inventory rows when any selected chapter already exists and performs no write', async () => {
  const starter: ProjectState = { name: 'Local Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' };
  const base: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'editor',
    project: starter,
    chapters: [{ id: 'CH-01', dataRevision: 1, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Existing', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' }],
    activity: [],
  };

  let saves = 0;
  let snapshotRevisions: number[] = [];
  const contents = serializePortableProjectFile(base);
  const backend = new LocalFileTrackerBackend({
    fileToken: 'token-conflict',
    contents,
    initialHash: 'hash-local',
    editorLabel: 'Local Editor',
    fileApi: {
      saveProjectFile: async () => {
        saves += 1;
        return { ok: true, hash: `hash-${Date.now()}`, message: 'ok' };
      },
    },
  });
  const unsubscribe = backend.subscribe((snapshot) => snapshotRevisions.push(snapshot.revision), () => { throw new Error('not expected'); });

  await assert.rejects(async () => {
    await backend.createChaptersFromInventory([
      { id: 'CH-01', dataRevision: 1, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Existing', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
      { id: 'CH-02', dataRevision: 1, contributorId: 'B', contributorName: 'Two', contributorEmail: 'b@example.com', title: 'New', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
    ], 'Local Editor');
  }, /already exists/);

  const finalState = parsePortableProjectFile(contents);
  assert.equal(finalState.chapters.length, 1);
  assert.equal(finalState.chapters[0].id, 'CH-01');
  assert.equal(finalState.activity.length, 0);
  assert.equal(saves, 0);
  assert.equal(snapshotRevisions.length, 1);

  unsubscribe();
});

test('LocalFileTrackerBackend rejects a case-insensitive existing inventory id with no save or snapshot emission', async () => {
  const starter: ProjectState = { name: 'Local Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' };
  const base: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'editor',
    project: starter,
    chapters: [inventoryChapter('ch-01', 'Existing', 'One')],
    activity: [],
  };
  let saves = 0;
  const contents = serializePortableProjectFile(base);
  const backend = new LocalFileTrackerBackend({
    fileToken: 'token-case-conflict',
    contents,
    initialHash: 'hash-local',
    editorLabel: 'Local Editor',
    fileApi: {
      saveProjectFile: async () => {
        saves += 1;
        return { ok: true, hash: 'unused', message: 'ok' };
      },
    },
  });
  const revisions: number[] = [];
  const unsubscribe = backend.subscribe(snapshot => revisions.push(snapshot.revision), () => { throw new Error('not expected'); });

  await assert.rejects(
    () => backend.createChaptersFromInventory([inventoryChapter('CH-01')], 'Local Editor'),
    /already exists/i,
  );

  const after = parsePortableProjectFile(contents);
  assert.equal(after.chapters.length, 1);
  assert.equal(after.chapters[0].id, 'ch-01');
  assert.equal(after.activity.length, 0);
  assert.equal(saves, 0);
  assert.equal(revisions.length, 1);
  unsubscribe();
});

test('LocalFileTrackerBackend rejects duplicate inventory ids and oversized batches atomically', async () => {
  const starter: ProjectState = { name: 'Local Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' };
  const base: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'editor',
    project: starter,
    chapters: [],
    activity: [],
  };
  let saves = 0;
  const contents = serializePortableProjectFile(base);
  const backend = new LocalFileTrackerBackend({
    fileToken: 'token-bounds',
    contents,
    initialHash: 'hash-local',
    editorLabel: 'Local Editor',
    fileApi: {
      saveProjectFile: async () => {
        saves += 1;
        return { ok: true, hash: 'unused', message: 'ok' };
      },
    },
  });
  const revisions: number[] = [];
  const unsubscribe = backend.subscribe(snapshot => revisions.push(snapshot.revision), () => { throw new Error('not expected'); });

  await assert.rejects(
    () => backend.createChaptersFromInventory([inventoryChapter('CH-01'), inventoryChapter('ch-01')], 'Local Editor'),
    /already exists|unique/i,
  );
  await assert.rejects(
    () => backend.createChaptersFromInventory(Array.from({ length: 51 }, (_, index) => inventoryChapter(`CH-${String(index + 1).padStart(2, '0')}`)), 'Local Editor'),
    /50|at most/i,
  );

  const after = parsePortableProjectFile(contents);
  assert.equal(after.chapters.length, 0);
  assert.equal(after.activity.length, 0);
  assert.equal(saves, 0);
  assert.equal(revisions.length, 1);
  unsubscribe();
});

test('LocalFileTrackerBackend stale hash failure restores local memory and disk state with no new snapshot', async () => {
  const starter: ProjectState = { name: 'Local Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' };
  const file: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'editor',
    project: starter,
    chapters: [],
    activity: [],
  };
  let storedContents = serializePortableProjectFile(file);
  let storedHash = 'hash-0';
  const fileApi = {
    saveProjectFile: async (_fileToken: string, expectedHash: string, contents: string) => {
      assert.equal(typeof expectedHash, 'string');
      return { ok: false, message: 'The project file changed on disk. Save As to keep your changes.' };
    },
    saveProjectFileAs: async () => ({ cancelled: true }),
  };
  const backend = new LocalFileTrackerBackend({ fileToken: 'token-2', contents: storedContents, initialHash: storedHash, editorLabel: 'Local Editor', fileApi });
  const snapshots: Array<number> = [];
  const unsubscribe = backend.subscribe((snapshot) => snapshots.push(snapshot.revision), () => { throw new Error('not expected'); });
  const localChapter: Chapter = { id: 'CH-01', dataRevision: 0, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'T', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' };
  await assert.rejects(async () => {
    await backend.createChapters([localChapter], 'Local Editor', 'manual-entry');
  }, /changed on disk/);

  const finalState = parsePortableProjectFile(storedContents);
  assert.equal(finalState.projectRevision, 1);
  assert.equal(finalState.chapters.length, 0);
  assert.equal(snapshots.length, 1);

  unsubscribe();
});

test('LocalFileTrackerBackend can open and save a minified portable project without a false stale conflict', async () => {
  const minifiedContents = JSON.stringify({
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'Local Editor',
    project: { name: 'Local Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'Local Editor', updatedAt: '2026-01-01T00:00:00.000Z' },
    chapters: [],
    activity: [],
  });
  const opened = await preparePortableProjectOpen(minifiedContents);
  let sawSave = false;
  const backend = new LocalFileTrackerBackend({
    fileToken: 'token-minified',
    contents: minifiedContents,
    initialHash: opened.originalHash,
    editorLabel: 'Local Editor',
    fileApi: {
      saveProjectFile: async (_fileToken: string, expectedHash: string, contents: string) => {
        assert.equal(expectedHash, opened.originalHash);
        sawSave = true;
        return { ok: true, hash: '1'.repeat(64), message: contents };
      },
    },
  });

  await backend.createChapters([
    { id: 'CH-LOCAL', dataRevision: 0, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'T', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
  ], 'Local Editor', 'manual-entry');

  assert.equal(sawSave, true);
});

test('createBackend supports shared-folder mode with no concurrent editing and read-only fallbacks', () => {
  const backend = createBackend('shared-folder', {
    sharedFile: {
      fileToken: 'shared-token-1',
      contents: serializePortableProjectFile({
        format: 'book-editorial-tracker-project',
        version: 1,
        projectRevision: 0,
        savedAt: '2026-01-01T00:00:00.000Z',
        savedBy: 'editor',
        project: { name: 'Current', generationId: 'g0', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' },
        chapters: [],
        activity: [],
      }),
      editorLabel: 'editor',
      instanceId: 'shared-instance',
      initialHash: 'shared-hash',
      fileApi: {
        verifySharedOwnership: async () => ({ ok: true, lock: { instanceId: 'shared-instance', editorLabel: 'editor', acquiredAt: '2026-01-01T00:00:00.000Z', heartbeatAt: '2026-01-01T00:00:00.000Z' } }),
        saveSharedProjectFile: async () => ({ ok: true, hash: 'shared-hash', message: 'saved' }),
        saveSharedProjectFileAs: async () => ({ cancelled: true }),
      },
      canEdit: true,
    },
  });
  assert.equal(backend.kind, 'shared-folder');
  assert.equal(backend.supportsConcurrentEditing, false);
  backend.close();
});

test('SharedFolderTrackerBackend rejects stale hashes and stale revisions without emitting a replacement snapshot', async () => {
  const starter: ProjectState = { name: 'Shared Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' };
  const original: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'editor',
    project: starter,
    chapters: [
      { id: 'CH-01', dataRevision: 1, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Title', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
    ],
    activity: [],
  };

  let storedContents = serializePortableProjectFile(original);
  const staleHashBackend = new SharedFolderTrackerBackend({
    fileToken: 'shared-token-1',
    contents: storedContents,
    initialHash: 'stale-hash',
    editorLabel: 'Shared Editor',
    instanceId: 'instance-owner',
    canEdit: true,
    fileApi: {
      verifySharedOwnership: async () => ({ ok: true, lock: { instanceId: 'instance-owner', editorLabel: 'Shared Editor', acquiredAt: '2026-01-01T00:00:00.000Z', heartbeatAt: '2026-01-01T00:00:00.000Z' } }),
      saveSharedProjectFile: async (_fileToken: string, _instanceId: string, expectedHash: string) => {
        assert.equal(expectedHash, 'stale-hash');
        return { ok: false, message: 'The project file changed on disk. Save As to keep your changes.' };
      },
      saveSharedProjectFileAs: async () => ({ cancelled: true }),
    },
  });
  const staleSnapshots: number[] = [];
  const staleUnsub = staleHashBackend.subscribe((snapshot) => staleSnapshots.push(snapshot.revision), () => { throw new Error('not expected'); });

  await assert.rejects(async () => {
    await staleHashBackend.saveChapter(
      { id: 'CH-01', dataRevision: 1, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Updated title', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
      1,
      'Shared Editor',
    );
  }, /changed on disk/);
  const staleAfter = parsePortableProjectFile(storedContents);
  assert.equal(staleAfter.chapters[0].title, 'Title');
  assert.equal(staleAfter.projectRevision, 1);
  assert.equal(staleSnapshots.length, 1);
  await staleUnsub();

  let revisionStoredContents = serializePortableProjectFile(original);
  const revisionBackend = new SharedFolderTrackerBackend({
    fileToken: 'shared-token-2',
    contents: revisionStoredContents,
    initialHash: 'shared-hash',
    editorLabel: 'Shared Editor',
    instanceId: 'instance-owner',
    canEdit: true,
    fileApi: {
      verifySharedOwnership: async () => ({ ok: true, lock: { instanceId: 'instance-owner', editorLabel: 'Shared Editor', acquiredAt: '2026-01-01T00:00:00.000Z', heartbeatAt: '2026-01-01T00:00:00.000Z' } }),
      saveSharedProjectFile: async () => ({ ok: true, hash: 'shared-hash', message: 'saved' }),
      saveSharedProjectFileAs: async () => ({ cancelled: true }),
    },
  });
  const revisionSnapshots: number[] = [];
  const revisionUnsub = revisionBackend.subscribe((snapshot) => revisionSnapshots.push(snapshot.revision), () => { throw new Error('not expected'); });
  const conflict = await revisionBackend.saveChapter(
    { id: 'CH-01', dataRevision: 0, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Another title', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
    0,
    'Shared Editor',
  );
  const revisionAfter = parsePortableProjectFile(revisionStoredContents);
  assert.equal(conflict.kind, 'conflict');
  assert.equal(revisionAfter.chapters[0].title, 'Title');
  assert.equal(revisionAfter.projectRevision, 1);
  assert.equal(revisionSnapshots.length, 1);
  await revisionUnsub();
});

test('SharedFolderTrackerBackend becomes read-only after shared ownership loss and blocks later mutations', async () => {
  const starter: ProjectState = { name: 'Shared Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' };
  const original: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'editor',
    project: starter,
    chapters: [
      { id: 'CH-01', dataRevision: 1, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Title', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
    ],
    activity: [],
  };

  let storedContents = serializePortableProjectFile(original);
  let verificationCalls = 0;
  const backend = new SharedFolderTrackerBackend({
    fileToken: 'shared-token-3',
    contents: storedContents,
    initialHash: 'shared-hash',
    editorLabel: 'Shared Editor',
    canEdit: true,
    instanceId: 'instance-owner',
    fileApi: {
      verifySharedOwnership: async () => {
        verificationCalls += 1;
        return { ok: false, message: 'Shared editing access was lost. No further shared saves are permitted until this file is reopened and a lock is acquired.' };
      },
      saveSharedProjectFile: async () => ({ ok: true, hash: 'shared-hash-next', message: 'saved' }),
      saveSharedProjectFileAs: async () => ({ cancelled: true }),
    },
  });
  const snapshots: number[] = [];
  const unsubscribe = backend.subscribe((snapshot) => snapshots.push(snapshot.revision), () => { throw new Error('not expected'); });

  await assert.rejects(async () => {
    await backend.saveChapter(
      { id: 'CH-01', dataRevision: 1, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Updated title', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
      1,
      'Shared Editor',
    );
  }, /No further shared saves are permitted/);

  const afterLoss = parsePortableProjectFile(storedContents);
  assert.equal(backend.hasPendingRecovery(), true);
  assert.equal(parsePortableProjectFile(backend.recoveryContents()).chapters[0].title, 'Updated title');
  await assert.rejects(backend.close(), /conflict copy/);
  assert.equal(verificationCalls, 1);
  assert.equal(afterLoss.chapters[0].title, 'Title');
  assert.equal(snapshots.length, 1);

  await assert.rejects(async () => {
    await backend.saveChapter(
      { id: 'CH-01', dataRevision: 1, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Second update', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
      1,
      'Shared Editor',
    );
  }, /No further shared saves are permitted/);

  assert.equal(verificationCalls, 1);
  unsubscribe();
});

test('SharedFolderTrackerBackend rejects inventory with an already-existing selected chapter and performs no write', async () => {
  const starter: ProjectState = { name: 'Shared Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' };
  const base: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'editor',
    project: starter,
    chapters: [{ id: 'CH-01', dataRevision: 1, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Existing', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' }],
    activity: [],
  };
  let saves = 0;
  let verifyCalls = 0;
  const contents = serializePortableProjectFile(base);
  const backend = new SharedFolderTrackerBackend({
    fileToken: 'shared-conflict-token',
    contents,
    initialHash: 'hash-shared',
    editorLabel: 'Shared Editor',
    instanceId: 'instance-owner',
    canEdit: true,
    fileApi: {
      verifySharedOwnership: async () => {
        verifyCalls += 1;
        return { ok: true, lock: { instanceId: 'instance-owner', editorLabel: 'Shared Editor', acquiredAt: '2026-01-01T00:00:00.000Z', heartbeatAt: '2026-01-01T00:00:00.000Z' } };
      },
      saveSharedProjectFile: async () => {
        saves += 1;
        return { ok: true, hash: 'hash-shared', message: 'not used' };
      },
      saveSharedProjectFileAs: async () => ({ cancelled: true }),
    },
  });
  const snapshotRevisions: number[] = [];
  const unsubscribe = backend.subscribe((snapshot) => snapshotRevisions.push(snapshot.revision), () => { throw new Error('not expected'); });

  await assert.rejects(async () => {
    await backend.createChaptersFromInventory([
      { id: 'CH-01', dataRevision: 1, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'Existing', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
      { id: 'CH-02', dataRevision: 1, contributorId: 'B', contributorName: 'Two', contributorEmail: 'b@example.com', title: 'New', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
    ], 'Shared Editor');
  }, /already exists/);

  const finalState = parsePortableProjectFile(contents);
  assert.equal(verifyCalls, 1);
  assert.equal(saves, 0);
  assert.equal(finalState.chapters.length, 1);
  assert.equal(finalState.chapters[0].id, 'CH-01');
  assert.equal(finalState.activity.length, 0);
  assert.equal(snapshotRevisions.length, 1);

  unsubscribe();
});

test('SharedFolderTrackerBackend rejects a case-insensitive existing inventory id with no save or snapshot emission', async () => {
  const starter: ProjectState = { name: 'Shared Project', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'editor', updatedAt: '2026-01-01T00:00:00.000Z' };
  const base: PortableProjectFile = {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'editor',
    project: starter,
    chapters: [inventoryChapter('ch-01', 'Existing', 'One')],
    activity: [],
  };
  let saves = 0;
  let verifyCalls = 0;
  const contents = serializePortableProjectFile(base);
  const backend = new SharedFolderTrackerBackend({
    fileToken: 'shared-case-conflict',
    contents,
    initialHash: 'hash-shared',
    editorLabel: 'Shared Editor',
    instanceId: 'instance-owner',
    canEdit: true,
    fileApi: {
      verifySharedOwnership: async () => {
        verifyCalls += 1;
        return { ok: true, lock: { editorLabel: 'Shared Editor', acquiredAt: '2026-01-01T00:00:00.000Z', heartbeatAt: '2026-01-01T00:00:00.000Z' } };
      },
      saveSharedProjectFile: async () => {
        saves += 1;
        return { ok: true, hash: 'unused', message: 'ok' };
      },
      saveSharedProjectFileAs: async () => ({ cancelled: true }),
    },
  });
  const revisions: number[] = [];
  const unsubscribe = backend.subscribe(snapshot => revisions.push(snapshot.revision), () => { throw new Error('not expected'); });

  await assert.rejects(
    () => backend.createChaptersFromInventory([inventoryChapter('CH-01')], 'Shared Editor'),
    /already exists/i,
  );

  const after = parsePortableProjectFile(contents);
  assert.equal(verifyCalls, 1);
  assert.equal(saves, 0);
  assert.equal(after.chapters.length, 1);
  assert.equal(after.chapters[0].id, 'ch-01');
  assert.equal(after.activity.length, 0);
  assert.equal(revisions.length, 1);
  unsubscribe();
});

test('SharedFolderTrackerBackend can open and save a differently formatted portable project without a false stale conflict', async () => {
  const spacedContents = `{
    "format": "book-editorial-tracker-project",
    "version": 1,
    "projectRevision": 1,
    "savedAt": "2026-01-01T00:00:00.000Z",
    "savedBy": "Shared Editor",
    "project": {
      "name": "Shared Project",
      "generationId": "g1",
      "startedAt": "2026-01-01T00:00:00.000Z",
      "startedBy": "Shared Editor",
      "updatedAt": "2026-01-01T00:00:00.000Z"
    },
    "chapters": [],
    "activity": []
  }
`;
  const opened = await preparePortableProjectOpen(spacedContents);
  let sawSave = false;
  const backend = new SharedFolderTrackerBackend({
    fileToken: 'shared-token-open',
    contents: spacedContents,
    initialHash: opened.originalHash,
    editorLabel: 'Shared Editor',
    instanceId: 'instance-owner',
    canEdit: true,
    fileApi: {
      verifySharedOwnership: async () => ({ ok: true, lock: { instanceId: 'instance-owner', editorLabel: 'Shared Editor', acquiredAt: '2026-01-01T00:00:00.000Z', heartbeatAt: '2026-01-01T00:00:00.000Z' } }),
      saveSharedProjectFile: async (_fileToken: string, _instanceId: string, expectedHash: string) => {
        assert.equal(expectedHash, opened.originalHash);
        sawSave = true;
        return { ok: true, hash: '2'.repeat(64), message: 'saved' };
      },
      saveSharedProjectFileAs: async () => ({ cancelled: true }),
    },
  });

  await backend.createChapters([
    { id: 'CH-SHARED', dataRevision: 0, contributorId: 'A', contributorName: 'One', contributorEmail: 'a@example.com', title: 'T', folderUrl: '', leadEditor: '', initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0', followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '', followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No' },
  ], 'Shared Editor', 'manual-entry');

  assert.equal(sawSave, true);
});

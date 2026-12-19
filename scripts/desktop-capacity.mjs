// Invoked by verify-packaged-desktop.mjs with node --import tsx.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createChapter} from '../src/utils/chapterImport.ts';

const limit=25*1024*1024;
const cases=new Map([
  ['below',[49,99,5000]], ['full',[50,100,6000]],
  ['near',[50,100,20000,limit-65536]], ['exact',[50,100,20000,limit]],
  ['control',[50,100,20000,limit]], ['bytes',[50,100,20000,limit+1,'25 MiB']],
  ['chapters',[51,100,6000,0,'50 chapters']], ['records',[50,101,6000,0,'100 stage records']],
]);

export function volume(base,name) {
  assert.ok(cases.has(name),'Unknown capacity case');
  const [count,rounds,events,target]=cases.get(name);
  const chapters=Array.from({length:count},(_,i)=>{
    const id='CH'+String(i+1).padStart(2,'0');
    const chapter=createChapter({id,title:'Histories of place '+id,contributorName:'Author '+id});
    chapter.submissions=Array.from({length:rounds},(_,j)=>({
      id:id+'-r'+j,stage:'revision',roundNumber:j+1,state:'active',effectiveOn:'2026-12-01',
      recordedBy:'Test',sourceFileName:'revision'+j+'.docx',sourceRelativePath:id+'/revision'+j+'.docx',
      sourceSha256:'a'.repeat(64),
    }));
    return chapter;
  });
  const activity=Array.from({length:events},(_,i)=>({
    id:'event-'+i,action:'chapter-updated',actorEmail:'Test',clientAt:base.savedAt,
    chapterId:chapters[i%count].id,summary:'Reviewed editorial notes فصل 一 '+i,
  }));
  const encode=()=>JSON.stringify({...base,chapters,activity},null,2)+'\n';
  if(target) {
    const extra=target-Buffer.byteLength(encode());
    activity.forEach((event,i)=>{
      const n=Math.floor(extra/events)+Number(i<extra%events);
      event.summary+=' Source and citation checked.'.repeat(Math.ceil(n/29)).slice(0,n);
    });
    assert.equal(Buffer.byteLength(encode()),target);
  }
  return encode();
}

export async function measure({a,capacity,output,file,click,enter,saveDialog,waitFor,hash,log,pass}) {
  const read=f=>fs.readFileSync(f,'utf8');
  const digest=f=>hash(fs.readFileSync(f));
  const original=digest(file);
  const atLimit=capacity==='exact' || capacity==='control';
  const reviewer=capacity==='control' ? 'Test' : 'Reviewer';
  const times={};
  let start=performance.now();
  function mark(step) {
    times[step]=Math.round(performance.now()-start);
    log(step+'='+times[step]+'ms');
    start=performance.now();
  }
  function finish() {
    fs.writeFileSync(path.join(output,'timings.json'),JSON.stringify(times),{flag:'wx'});
    pass(capacity+' capacity checks');
  }
  const visible=text=>a.evaluate('document.body.innerText.includes('+JSON.stringify(text)+')');
  const waitText=text=>waitFor(()=>visible(text),text,30000);
  const edit='Keep the evidence';
  const textarea='section[aria-label="Publisher requirements"] textarea';
  try {
    await enter(a,'#project-editor-name',reviewer);
    start=performance.now();
    await click(a,'Synthetic.betp.json');
    const refusal=cases.get(capacity)[4];
    if(refusal) {
      await waitText(refusal);
      mark('refuseOpen');
      assert.equal(await visible('Project & Help'),false);
      assert.equal(digest(file),original);
      return finish();
    }
    await waitText('Project & Help');
    mark('load');
    await click(a,'Project & Help');
    await click(a,'Edit publisher requirements');
    await enter(a,textarea,edit);
    await click(a,'Cancel');
    assert.equal(digest(file),original);
    await click(a,'Edit publisher requirements');
    await enter(a,textarea,edit);
    assert.equal(await a.evaluate('document.querySelector('+JSON.stringify(textarea)+').value'),edit);
    mark('editAndCancelThenEdit');
    if(capacity==='below') {
      const saving=click(a,'Save requirements');
      const warning=await waitFor(()=>a.dialogs.shift(),'compatibility warning');
      assert.match(warning.message,/v0\.6\.2 cannot open/);
      assert.equal(digest(file),original);
      await a.send('Page.handleJavaScriptDialog',{accept:true});
      await saving;
      const prior=path.join(output,'prior.betp.json');
      await saveDialog(a,prior);
      assert.equal(digest(prior),original);
    } else await click(a,'Save requirements');
    if(atLimit) {
      await waitText('25 MiB');
      await waitFor(()=>a.evaluate('/larger than 25 MiB|exceeds 25 MiB/.test(document.body.innerText)'),'size refusal');
      mark('refuseSave');
      assert.equal(digest(file),original);
      assert.equal(await a.evaluate('document.querySelector('+JSON.stringify(textarea)+').value'),edit);
      await click(a,'Cancel');
    } else {
      await waitFor(()=>fs.statSync(file).size!==fs.statSync(path.join(output,'seed.json')).size,'new revision');
      await waitText('Edit publisher requirements');
      mark('save');
    }
    const saved=digest(file);
    const current=JSON.parse(read(file));
    assert.equal(current.projectRevision,atLimit ? 0 : 1);
    if(!atLimit) assert.ok(JSON.stringify(current.project).includes(edit));
    const backup=path.join(output,'backup.json');
    const copy=path.join(output,'restored.betp.json');
    await click(a,'Backups & intake');
    start=performance.now();
    await click(a,'Save JSON backup');
    await saveDialog(a,backup);
    await waitFor(()=>read(backup).trimEnd().endsWith('}'),'backup bytes');
    mark('export');
    const backupHash=digest(backup);
    await click(a,'Close project');
    await enter(a,'#project-editor-name',reviewer);
    const {root}=await a.send('DOM.getDocument');
    const input=await a.send('DOM.querySelector',{nodeId:root.nodeId,selector:'input[type=file][aria-label="Choose Tracker JSON backup"]'});
    const preview=async()=>{
      await a.send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[backup]});
      await waitText('Review backup');
    };
    start=performance.now();
    await preview();
    mark('preview');
    await click(a,'Cancel');
    assert.equal(digest(file),saved);
    assert.equal(digest(backup),backupHash);
    start=performance.now();
    await preview();
    await click(a,'Save as new copy');
    if(capacity==='exact' && await waitFor(async()=>await visible('larger than 25 MiB') || false,'restore size check',1800).catch(()=>false)) {
      mark('refuseRestore');
      assert.equal(digest(file),saved);
      assert.equal(digest(backup),backupHash);
      assert.equal(fs.existsSync(copy),false);
      log('DISCREPANCY backup preview succeeds but restore exceeds 25 MiB');
      fs.writeFileSync(path.join(output,'timings.json'),JSON.stringify(times),{flag:'wx'});
      throw Error('Restore failed at the project limit');
    }
    await saveDialog(a,copy);
    // A native save dialog can briefly create and remove an empty target.
    // Confirm the restored project actually opened before reading its bytes.
    await waitText('Project & Help');
    assert.ok(read(copy).trimEnd().endsWith('}'));
    mark('restoreWithPreview');
    const restored=JSON.parse(read(copy));
    for(const key of ['project','chapters','activity']) {
      assert.ok(JSON.stringify(restored[key])===JSON.stringify(current[key]),key+' changed on restore');
    }
    assert.equal(digest(file),saved);
    assert.equal(digest(backup),backupHash);
    finish();
  } catch(error) {
    log(await a.evaluate('document.body.innerText.slice(0,1400)'));
    throw error;
  }
}

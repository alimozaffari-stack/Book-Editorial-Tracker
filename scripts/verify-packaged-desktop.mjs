// Windows packaged acceptance. No live profiles, renderer patches or installed app.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { buildDocx } from '../electron/manuscript-compiler.cjs';
import JSZip from 'jszip';

const [exe, output, variant, revision, scenario] = process.argv.slice(2);
if (!path.isAbsolute(exe) || !path.isAbsolute(output) || fs.existsSync(output)
    || !['public','team'].includes(variant) || !/^[a-f0-9]{40}$/.test(revision)
    || !fs.statSync(exe).isFile() || /[\\/]portable-exe/i.test(exe)) throw Error('Supply an unpacked Forge executable, fresh absolute output folder, variant and full SHA.');
fs.mkdirSync(output);
const log = message => {
  fs.appendFileSync(path.join(output,'acceptance.log'), new Date().toISOString()+' '+message+'\n');
  console.log(message);
};
let passed = 0;
const pass = message => { passed++; log('PASS '+message); };
const hash = data => createHash('sha256').update(data).digest('hex');
const children = [];
const at = '2026-12-19T00:00:00.000Z';
const original = { format:'book-editorial-tracker-project', version:1, projectRevision:0, savedBy:'Test', savedAt:at,
  project:{name:'Synthetic volume', generationId:'test-volume', startedAt:at, startedBy:'Test', updatedAt:at},
  chapters:[], activity:[] };
const bookDir = path.join(output,'book');
fs.mkdirSync(bookDir);
const file = path.join(bookDir,'Synthetic.betp.json');
const shared = path.join(bookDir,'Shared.betp.json');
const writeNew = (file,data) => fs.writeFileSync(file,data,{flag:'wx'});
async function waitFor(fn,label,ms=15000) {
  const end=Date.now()+ms;
  while (Date.now()<end) {
    const value=await fn();
    if (value) return value;
    await delay(100);
  }
  throw Error('Timed out waiting for '+label);
}
async function launch(name, localFile=file, sharedFile=shared) {
  const profile=path.join(output,name);
  fs.mkdirSync(profile);
  const local=randomUUID(), token=randomUUID(), publisher=randomUUID();
  writeNew(path.join(profile,'project-file-tokens.json'),JSON.stringify({
    [local]:{filePath:localFile,mode:'local'}, [token]:{filePath:sharedFile,mode:'shared'},
    [publisher]:{filePath:path.join(bookDir,'Publisher.betp.json'),mode:'local'},
  }));
  const launched=Date.now();
  const child=spawn(exe,['--user-data-dir='+profile,'--remote-debugging-port=0','--disable-single-instance'],{
    cwd:profile,windowsHide:!['heartbeat','ownership','intake'].includes(scenario),env:{...process.env,APPDATA:profile,LOCALAPPDATA:profile},
    stdio:['ignore','ignore','pipe'],
  });
  children.push(child);
  child.stderr.on('data',data=>fs.appendFileSync(path.join(profile,'electron.log'),data));
  const portFile=path.join(profile,'DevToolsActivePort');
  const port=await waitFor(()=> {
    if(child.exitCode!==null) throw Error('Early exit '+child.exitCode);
    return fs.existsSync(portFile) && Number(fs.readFileSync(portFile,'utf8').split('\n')[0]);
  },'isolated desktop port');
  const page=await waitFor(async()=> {
    const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    return pages.find(p=>p.type==='page' && /^http:\/\/localhost:\d+\/$/.test(p.url));
  },'Tracker window');
  const socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;
  const pending=new Map();
  const dialogs=[];
  socket.onmessage=({data})=>{
    const msg=JSON.parse(data);
    if (msg.method==='Page.javascriptDialogOpening') dialogs.push(msg.params);
    if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  async function send(method,params={}) {
    const seq=++id;
    const reply=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Timeout '+method)),20000);
      pending.set(seq,msg=>{clearTimeout(timer);resolve(msg);});
      socket.send(JSON.stringify({id:seq,method,params}));
    });
    if(reply.error) throw Error(reply.error.message);
    return reply.result;
  }
  async function evaluate(expression) {
    const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  const api=(method,...args)=>evaluate('window.editorialTracker.'+method+'(...'+JSON.stringify(args)+')');
  await waitFor(()=>evaluate('document.body?.innerText.includes('+JSON.stringify(path.basename(localFile))+')'),'recent synthetic project');
  const version=JSON.parse(fs.readFileSync(path.join(import.meta.dirname,'..','package.json'),'utf8')).version;
  assert.equal(await evaluate("document.querySelector('meta[name=bet-renderer]').content"),variant+':'+version+':'+revision);
  assert.equal(await evaluate("typeof require + typeof process + typeof window.editorialTracker.invoke"),'undefinedundefinedundefined');
  assert.ok(fs.existsSync(path.join(profile,'editorial-review-tracker.log')));
  pass(name+' isolated '+variant+' renderer '+(Date.now()-launched)+'ms');
  await send('Page.enable');
  return {api,evaluate,send,profile,child,token,local,publisher,socket,dialogs};
}

async function driveSnapshot() {
  const [, , , , , , , supplied, expected] = process.argv;
  const source = supplied || path.join(bookDir,'My Drive','Drive.betp.json');
  if (!supplied) {
    fs.mkdirSync(path.dirname(source));
    writeNew(source,JSON.stringify(original));
  }
  assert.ok(path.isAbsolute(source) && source.split(path.sep).includes('My Drive'));
  const seed = fs.readFileSync(source);
  if (supplied) assert.equal(hash(seed),expected);
  log('snapshot='+source+' sha256='+hash(seed));
  const entries = () => fs.readdirSync(path.dirname(source)).sort();
  const before = entries();
  writeNew(file,JSON.stringify(original));
  const a = await launch('alpha',file,source);
  const visible = text => a.evaluate('document.body.innerText.includes('+JSON.stringify(text)+')');
  await enter(a,'#project-editor-name','Reviewer');
  await click(a,path.basename(source));
  await waitFor(()=>visible('Google Drive snapshot'),'read-only banner');
  assert.equal(await visible('FORCE UNLOCK'),false);
  assert.equal((await a.api('acquireSharedProjectLock',a.token,'Alpha',randomUUID())).code,'drive-read-only');
  pass('Drive snapshot refuses ownership and hides force unlock');
  const copy = path.join(output,'working.betp.json');
  await click(a,'Save a local working copy');
  nativeAction(a,'cancel');
  await waitFor(()=>visible('Copy cancelled.'),'cancel');
  await click(a,'Save a local working copy');
  await saveDialog(a,copy);
  await waitFor(()=>visible('Local copy verified'),'copy verification');
  assert.deepEqual(fs.readFileSync(copy),seed);
  writeNew(path.join(output,'verified.bin'),fs.readFileSync(copy));
  pass('cancel, separate copy and exact bytes');
  const b = await launch('beta',copy);
  const opened = await b.api('openRecentProject',b.local,'local');
  assert.equal(opened.contents,seed.toString());
  const book = JSON.parse(opened.contents);
  book.project.name += ' local edit';
  book.projectRevision++;
  const next = JSON.stringify(book);
  assert.equal((await b.api('saveProjectFile',b.local,hash(seed),next)).hash,hash(next));
  assert.equal(fs.readFileSync(copy,'utf8'),next);
  await click(a,'Close project');
  await waitFor(()=>visible('Open local project'),'close snapshot');
  assert.deepEqual(fs.readFileSync(source),seed);
  assert.deepEqual(entries(),before);
  pass('local reopen and edit, unchanged Drive source and directory after close');
}

async function acceptance(a) {
  const b=await launch('beta');
  const local=await a.api('openRecentProject',a.local,'local');
  const changed={...original,projectRevision:1, project:{...original.project,name:'Notes / prose'}};
  const candidate=JSON.stringify(changed);
  const saved=await a.api('saveProjectFile',a.local,hash(local.contents),candidate);
  assert.equal(saved.hash,hash(candidate),JSON.stringify(saved));
  assert.equal((await a.api('openRecentProject',a.local,'local')).contents,candidate);
  assert.equal((await a.api('saveProjectFile',a.local,hash(local.contents),candidate)).ok,false);
  assert.equal(fs.readFileSync(file,'utf8'),candidate);
  pass('local edit, persisted reopen and stale write refusal');
  for (const c of [a,b]) await c.api('openRecentProject',c.token,'shared');
  const owner=randomUUID();
  assert.equal((await a.api('acquireSharedProjectLock',a.token,'Alpha',owner)).ok,true);
  assert.equal((await b.api('acquireSharedProjectLock',b.token,'Beta','beta')).ok,false);
  assert.equal((await b.api('releaseSharedProjectLock',b.token,owner)).ok,false);
  assert.equal((await b.api('saveSharedProjectFile',b.token,'beta',hash(JSON.stringify(original)),0,candidate)).ok,false);
  assert.equal(fs.readFileSync(shared,'utf8'),JSON.stringify(original));
  const heartbeat=await a.api('heartbeatSharedProjectLock',a.token,owner);
  assert.equal(heartbeat.ok,true,JSON.stringify(heartbeat));
  assert.equal((await a.api('saveSharedProjectFile',a.token,owner,hash(JSON.stringify(original)),0,candidate)).ok,true);
  assert.equal((await a.api('releaseSharedProjectLock',a.token,owner)).ok,true);
  assert.equal((await b.api('acquireSharedProjectLock',b.token,'Beta','beta')).ok,true);
  assert.equal(await b.api('readCurrentProject',b.token,'beta'),candidate);
  assert.equal((await b.api('releaseSharedProjectLock',b.token,'beta')).ok,true);
  pass('two independent processes, exclusive editing and fresh read on handoff');
  await workflows(a,b,owner,candidate);
}

async function click(c,text) {
  const query = '[...document.querySelectorAll("button")].find(b=>!b.disabled && b.innerText.trim().startsWith('+JSON.stringify(text)+'))';
  try { await waitFor(()=>c.evaluate('!!('+query+')'),text,scenario ? 30000 : 5000); }
  catch (error) { log(await c.evaluate('document.body.innerText.slice(0,1200)')); throw error; }
  await c.evaluate('('+query+').click()');
}
async function enter(c,selector,value) {
  await waitFor(()=>c.evaluate('!!document.querySelector('+JSON.stringify(selector)+')'),selector);
  await c.evaluate('document.querySelector('+JSON.stringify(selector)+').select()');
  await c.send('Input.insertText',{text:value});
}
function nativeAction(c,action,target=path.join(output,'unused.json')) {
  const helper=spawnSync('rtk',['proxy','python',path.join(import.meta.dirname,'accept-test-save.py'),String(c.child.pid),target,action],
    {encoding:'utf8',timeout:15000,windowsHide:true});
  assert.equal(helper.status,0,helper.stderr);
}
async function saveDialog(c,target) {
  nativeAction(c,'save',target);
  await waitFor(()=>fs.existsSync(target),'save '+target);
}

async function workflows(a,b,owner,candidate) {
  await enter(b,'#project-editor-name','Reviewer');
  assert.equal((await a.api('acquireSharedProjectLock',a.token,'Alpha',owner)).ok,true);
  await click(b,'Shared.betp.json');
  await waitFor(()=>b.evaluate("document.body.innerText.includes('Current shared lock owner: Alpha')"),'visible shared owner');
  await click(b,'Project & Help');
  await waitFor(()=>b.evaluate("document.body.innerText.includes('Publisher requirements')"),'read-only details');
  assert.equal(await b.evaluate("document.body.innerText.includes('Edit publisher requirements')"),false);
  await click(b,'Close project');
  assert.equal((await a.api('verifySharedProjectLock',a.token,owner)).ok,true);
  assert.equal((await a.api('releaseSharedProjectLock',a.token,owner)).ok,true);
  pass('second window shows the owner and hides edit controls without releasing their lock');
  await enter(b,'#project-editor-name','Reviewer');
  const backupFile=path.join(output,'backup.json');
  const backup=JSON.stringify({format:'editorial-review-tracker-backup',version:2,exportedAt:at,exportedBy:'Tester',
    project:original.project,collections:{chapters:[],users:[],auditEvents:[
      {id:'event-1',actorEmail:'Reviewer',action:'chapter-updated',summary:'Notes / فصل 一'}
    ]}});
  writeNew(backupFile,backup);
  const {root}=await b.send('DOM.getDocument');
  const input=await b.send('DOM.querySelector',{nodeId:root.nodeId,selector:'input[type=file][aria-label="Choose Tracker JSON backup"]'});
  const chooseBackup=()=>b.send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[backupFile]});
  await chooseBackup();
  await waitFor(()=>b.evaluate("document.body.innerText.includes('Review backup')"),'backup preview');
  await click(b,'Cancel');
  assert.equal(fs.readFileSync(backupFile,'utf8'),backup);
  await chooseBackup();
  await click(b,'Save as new copy');
  const copy=path.join(output,'restored.betp.json');
  await saveDialog(b,copy);
  const restored=JSON.parse(fs.readFileSync(copy,'utf8'));
  assert.deepEqual(restored.project,original.project);
  assert.deepEqual(restored.activity,JSON.parse(backup).collections.auditEvents);
  assert.equal(fs.readFileSync(backupFile,'utf8'),backup);
  assert.equal(fs.readFileSync(file,'utf8'),candidate);
  pass('backup preview, cancel and restore to separate destination');
  await enter(a,'#project-editor-name','Reviewer');
  await click(a,'Synthetic.betp.json');
  await click(a,'Project & Help');
  await click(a,'Edit publisher requirements');
  const textarea='section[aria-label="Publisher requirements"] textarea';
  await enter(a,textarea,'Keep the evidence');
  assert.equal(fs.readFileSync(file,'utf8'),candidate);
  await click(a,'Close project');
  await waitFor(()=>a.evaluate("document.body.innerText.includes('Save or cancel your publisher requirements')"),'unsaved draft warning',2500);
  assert.equal(await a.evaluate('document.querySelector('+JSON.stringify(textarea)+').value'),'Keep the evidence');
  pass('unsaved edit survives blocked project close');
  await click(a,'Cancel');
  assert.equal(fs.readFileSync(file,'utf8'),candidate);
  await click(a,'Edit publisher requirements');
  await enter(a,textarea,'Keep the evidence');
  // Hold a Windows read handle without delete sharing to force a real rename refusal.
  const blocker=spawn('rtk',['proxy','python','-u','-c',
    "import sys; f=open(sys.argv[1],'rb'); print('ready'); sys.stdin.readline(); f.close()",file],
    {windowsHide:true,stdio:['pipe','pipe','inherit']});
  try {
    await new Promise((resolve,reject)=>{
      blocker.stdout.once('data',resolve);
      blocker.once('exit',()=>reject(Error('Could not hold the test file')));
    });
    const saving=click(a,'Save requirements');
    const dialog=await waitFor(()=>a.dialogs.shift(),'retry confirmation',7000);
    assert.match(dialog.message,/Retry this exact edit/);
    assert.equal(fs.readFileSync(file,'utf8'),candidate);
    const released=new Promise(resolve=>blocker.once('exit',resolve));
    blocker.stdin.end('\n');
    await released;
    await a.send('Page.handleJavaScriptDialog',{accept:true});
    await saving;
  } finally {
    blocker.stdin.end();
  }
  await waitFor(()=>fs.readFileSync(file,'utf8').includes('Keep the evidence'),'saved requirement');
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).activity.length,1);
  pass('transient Windows sharing refusal and explicit retry committed once');
  await click(a,'Close project');
  await enter(a,'#project-editor-name','Reviewer');
  await click(a,'Synthetic.betp.json');
  await click(a,'Project & Help');
  await waitFor(()=>a.evaluate("document.body.innerText.includes('Keep the evidence')"),'reopened requirement');
  pass('UI cancel, save, close and reopen');
  await click(a,'Edit publisher requirements');
  await enter(a,textarea,'Recover this edit');
  fs.appendFileSync(file,'\n');
  const external=fs.readFileSync(file,'utf8');
  await click(a,'Save requirements');
  await click(a,'Save As conflict copy');
  const conflict=path.join(output,'conflict.betp.json');
  await saveDialog(a,conflict);
  assert.ok(fs.readFileSync(conflict,'utf8').includes('Recover this edit'));
  assert.equal(fs.readFileSync(file,'utf8'),external);
  pass('real external change, failed save and separate conflict copy');
  const publisherFile=path.join(bookDir,'compiled-source.docx');
  const clean=await buildDocx('Verified clean source',[],{});
  writeNew(publisherFile,clean);
  const sourceName=path.basename(publisherFile);
  const projectBytes=JSON.stringify({...original,chapters:[{id:'CH01',title:'First',
    publisherManuscriptAcceptance:'accepted',editorialWorkScope:'contributor',editorialWorkStatus:'settled',
    manuscriptReadyFile:sourceName,manuscriptReadyFileSha256:hash(clean)}]});
  writeNew(path.join(bookDir,'Publisher.betp.json'),projectBytes);
  const pub=await b.api('openRecentProject',b.publisher,'local');
  assert.equal(pub.contents,projectBytes);
  const stored={hash:hash(pub.contents)};
  const request={mode:'publisher',publisherHandoffConfirmed:true,projectName:'Synthetic',format:'md',
    projectContext:{fileToken:b.publisher,storageMode:'local',expectedProjectRevision:0,expectedProjectHash:stored.hash},
    chapters:[{id:'CH01',title:'First',source:{stage:'publisher-ready-file',sourceRelativePath:sourceName,sourceSha256:hash(clean)}}]};
  for (const format of ['md','docx','zip']) {
    const target=path.join(output,'compiled.'+format);
    const pending=b.api('compileManuscript',{...request,format});
    await saveDialog(b,target);
    const result=await pending;
    assert.equal(result.includedChapters,1);
    assert.equal(result.filePath,target);
    const bytes=fs.readFileSync(target);
    if(format==='md') assert.match(bytes.toString('utf8'),/Verified clean source/);
    else assert.equal(bytes.subarray(0,2).toString(),'PK');
  }
  assert.deepEqual(fs.readFileSync(publisherFile),clean);
  const before=fs.readdirSync(output);
  fs.appendFileSync(publisherFile,'changed');
  await assert.rejects(b.api('compileManuscript',request),/CH01.*changed/i);
  assert.deepEqual(fs.readdirSync(output),before);
  pass('publisher Markdown, Word, ZIP and refusal of a changed approved document');
  const marked=await JSZip.loadAsync(clean);
  marked.file('word/footer1.xml','<x:ftr xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><x:del/></x:ftr>');
  const unresolved=await marked.generateAsync({type:'nodebuffer'});
  writeNew(path.join(bookDir,'marked.docx'),unresolved);
  const next=JSON.parse(projectBytes);
  next.projectRevision++;
  next.chapters[0].manuscriptReadyFile='marked.docx';
  next.chapters[0].manuscriptReadyFileSha256=hash(unresolved);
  const updated=await b.api('saveProjectFile',b.publisher,stored.hash,JSON.stringify(next));
  assert.equal(updated.ok,true,updated.message);
  request.projectContext.expectedProjectRevision=next.projectRevision;
  request.projectContext.expectedProjectHash=updated.hash;
  request.chapters[0].source.sourceRelativePath='marked.docx';
  request.chapters[0].source.sourceSha256=hash(unresolved);
  for (const format of ['zip','docx','md']) {
    await assert.rejects(b.api('compileManuscript',{...request,format}),/CH01.*revision.*footer1/i);
  }
  assert.deepEqual(fs.readdirSync(output),before);
  assert.deepEqual(fs.readFileSync(path.join(bookDir,'marked.docx')),unresolved);
  pass('three publisher formats reject matching approved bytes containing a tracked footer deletion');
}

async function lostOwnership() {
  const {createChapter}=await import('../src/utils/chapterImport.ts');
  const chapter=createChapter({id:'CH01',title:'First',contributorName:'Author'});
  chapter.submissions=[{id:'initial',stage:'initial-manuscript',effectiveOn:'2026-01-01',
    recordedAt:'2026-01-01T00:00:00.000Z',recordedBy:'Reviewer',state:'active'}];
  const seed=JSON.stringify({...original,chapters:[chapter]});
  writeNew(file,JSON.stringify(original));
  writeNew(shared,seed);
  const a=await launch('alpha');
  const lock=shared+'.lock';
  const visible=text=>a.evaluate('document.body.innerText.includes('+JSON.stringify(text)+')');
  const open=async()=>{
    await enter(a,'#project-editor-name','Reviewer');
    await click(a,'Shared.betp.json');
    await click(a,'Chapters');
    await waitFor(()=>a.evaluate('!!document.querySelector(\'button[aria-label="Edit CH01"]\')'),'editable chapter');
  };
  try {
    await open();
    const theme=scenario==='heartbeat'?'classic':'warm';
    await a.evaluate(`(()=>{
      const select=document.querySelector('option[value=classic]').parentElement;
      select.value='${theme}';
      select.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await waitFor(()=>a.evaluate(`(document.documentElement.dataset.appearance||'warm')==='${theme}'`),'appearance');
    await a.evaluate('document.querySelector(\'button[aria-label="Edit CH01"]\').click()');
    const title='#chapter-form input[name=title]';
    await click(a,'Stage history');
    if(scenario==='intake') {
      await click(a,'Record feedback sent');
      const link='[aria-labelledby=stage-intake-title] input[placeholder]';
      await enter(a,link,'https://example.org/message');
      const prior=fs.readFileSync(lock);
      fs.mkdirSync(lock+'.operation');
      await waitFor(()=>visible('Editing stopped. Review these values'),'read-only intake',85000);
      nativeAction(a,'close');
      await delay(1600);
      assert.equal(a.child.exitCode,null);
      assert.ok(await a.evaluate(`(()=>{
        const input=document.querySelector('${link}');
        return input.matches(':disabled') && input.value==='https://example.org/message' &&
          [...document.querySelectorAll('button')].some(b=>b.textContent==='Save stage record' && b.disabled);
      })()`));
      fs.renameSync(lock+'.operation',path.join(output,'held-operation'));
      await a.evaluate('document.querySelector(\'[aria-labelledby=stage-intake-title] footer button\').click()');
      await waitFor(()=>a.evaluate('!document.querySelector("#stage-intake-title")'),'cancel intake');
      assert.deepEqual(fs.readFileSync(lock),prior);
      assert.equal(fs.readFileSync(shared,'utf8'),seed);
      pass('interrupted heartbeat froze stage intake, retained text through WM_CLOSE and allowed cancellation');
      return;
    }
    await click(a,'Mark as entered by mistake');
    await enter(a,'#stage-history-section input','Test reason');
    await click(a,'Chapter details');
    await enter(a,title,'Retain my draft');
    const correctionFrozen=()=>a.evaluate(`document.querySelector('#stage-history-section input').disabled &&
      [...document.querySelectorAll('#stage-history-section button')].some(b=>b.textContent.includes('Confirm mistake') && b.disabled)`);
    await waitFor(correctionFrozen,'dirty draft blocks history correction');
    const originalLock=fs.readFileSync(lock);
    if(scenario==='heartbeat') {
      // Hold only the disposable book operation guard across one real heartbeat.
      const guard=lock+'.operation';
      fs.mkdirSync(guard);
      await waitFor(()=>visible('Shared editing stopped'), 'failed heartbeat',85000);
      assert.deepEqual(fs.readFileSync(lock),originalLock);
      fs.renameSync(guard,path.join(output,'held-operation'));
    } else {
      fs.renameSync(lock,path.join(output,'prior-lock.json'));
      writeNew(lock,JSON.stringify({...JSON.parse(originalLock),instanceId:'successor',editorLabel:'Second'}));
      const frozen=await a.evaluate(`(async()=>{
        document.querySelector('button[form="chapter-form"]').click();
        await Promise.resolve();
        const field=document.querySelector('#chapter-form input[name=title]');
        field.focus();
        return field.matches(':disabled') && document.activeElement!==field;
      })()`);
      assert.equal(frozen,true,'chapter fields must freeze during save');
    }
    await waitFor(()=>visible('Your unsaved draft is still here'),'retained draft');
    assert.equal(await correctionFrozen(),true);
    assert.equal(await a.evaluate(`[...document.querySelectorAll('dialog [role=alert] textarea,dialog [role=alert] button')].filter(el=>{
      const css=getComputedStyle(el);
      return parseFloat(css.borderRadius)>0 && parseFloat(css.borderWidth)>0 && css.backgroundColor!=='rgba(0, 0, 0, 0)';
    }).length`),scenario==='ownership'?2:1);
    pass(theme+' recovery controls and history correction lockout');
    assert.equal(await a.evaluate(`[...document.querySelectorAll('#chapter-form button')].some(b=>
      b.textContent.includes('Choose approved Word file') && b.matches(':disabled'))`),true);
    await a.send('Input.insertText',{text:'unwanted change'});
    assert.ok(await a.evaluate('document.querySelector(\'textarea[aria-label="Unsaved chapter changes"]\').value.includes("Retain my draft")'));
    assert.equal(await a.evaluate('!window.dispatchEvent(new Event("beforeunload",{cancelable:true}))'),true);
    nativeAction(a,'close');
    await delay(1600);
    assert.equal(a.child.exitCode,null);
    assert.equal(await a.evaluate('document.querySelector('+JSON.stringify(title)+').value'),'Retain my draft');
    pass('native WM_CLOSE retained dirty chapter after lock loss');
    await a.evaluate('document.querySelector(\'button[aria-label="Close chapter"]\').click()');
    await click(a,'Return to draft');
    await click(a,'Back to Chapters');
    await waitFor(()=>visible('Escape returns to the draft'),'draft choices');
    await a.send('Page.bringToFront');
    await waitFor(()=>a.evaluate("document.activeElement?.textContent==='Return to draft'"),'focused return action');
    await a.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await a.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await waitFor(async()=>!await visible('Escape returns to the draft'),'escape keeps draft');
    assert.equal(await a.evaluate('document.querySelector('+JSON.stringify(title)+').value'),'Retain my draft');
    pass('read-only draft retained through Escape, Close and cancellable beforeunload');
    if(scenario==='heartbeat') {
      await click(a,'Back to Chapters');
      await click(a,'Discard changes');
      await click(a,'Close project');
      await waitFor(()=>!fs.existsSync(lock),'retained lock release');
      await open();
      await click(a,'Close project');
      await waitFor(()=>!fs.existsSync(lock),'second lock release');
      pass('same window regained editing after interrupted heartbeat and explicit discard');
    } else {
      const copy=path.join(output,'draft.betp.json');
      await a.evaluate('[...document.querySelectorAll("dialog[open] button")].find(b=>b.innerText.trim()==="Save As conflict copy").click()');
      nativeAction(a,'cancel');
      await waitFor(()=>visible('Copy cancelled.'),'cancel preserves draft');
      assert.equal(await a.evaluate('document.querySelector('+JSON.stringify(title)+').value'),'Retain my draft');
      await click(a,'Back to Chapters');
      await click(a,'Close draft and keep pending edit');
      await click(a,'Save As conflict copy');
      await saveDialog(a,copy);
      await waitFor(()=>visible('Conflict copy saved and opened'),'conflict copy opened');
      assert.equal(JSON.parse(fs.readFileSync(copy)).chapters[0].title,'Retain my draft');
      assert.equal(JSON.parse(fs.readFileSync(lock)).instanceId,'successor');
      pass('verified separate draft after pre-write ownership loss, successor lock retained');
    }
    assert.equal(fs.readFileSync(shared,'utf8'),seed);
  } catch(error) {
    log(await a.evaluate('document.body.innerText.slice(-1200)'));
    throw error;
  }
}

async function repairChecks() {
  if (scenario.startsWith('compact')) {
    const event={id:'A',actorEmail:'Test',action:'chapter-updated',summary:'x'};
    const obj={...original,activity:[event]};
    const limit=25*1024*1024;
    event.summary+='a'.repeat(limit-Buffer.byteLength(JSON.stringify(obj)));
    const seed=JSON.stringify(obj);
    assert.equal(Buffer.byteLength(seed),limit);
    const source=scenario==='compact' ? file : shared;
    writeNew(source,seed);
    writeNew(source===file ? shared : file,JSON.stringify(original));
    const linked=path.join(bookDir,'preserve.docx');
    const bytes=await buildDocx('Preserve this manuscript',[],{});
    writeNew(linked,bytes);
    const a=await launch('alpha');
    const visible=text=>a.evaluate('document.body.innerText.includes('+JSON.stringify(text)+')');
    await enter(a,'#project-editor-name','Reviewer'.repeat(9));
    await click(a,path.basename(source));
    await click(a,'Backups & intake');
    await click(a,'Save JSON backup');
    await waitFor(()=>visible('26,214,485 bytes'),'specific size refusal');
    const copy=path.join(output,'verified.betp.json');
    await click(a,'Save verified project copy');
    nativeAction(a,'cancel');
    await waitFor(()=>visible('Copy cancelled.'),'cancel');
    assert.equal(fs.existsSync(copy),false);
    await click(a,'Save verified project copy');
    await saveDialog(a,copy);
    await waitFor(()=>visible('Verified project copy saved'),'verified copy');
    assert.ok(fs.readFileSync(copy,'utf8')===seed);
    const b=await launch('beta',copy);
    await enter(b,'#project-editor-name','Verifier');
    await click(b,path.basename(copy));
    await waitFor(()=>b.evaluate("document.body.innerText.includes('Project & Help')"),'reopened project');
    assert.ok(fs.readFileSync(copy,'utf8')===seed);
    pass('exact compact backup overflow, cancellation, byte copy and separate reopen');
    if(source===shared) {
      const lock=shared+'.lock';
      const before=JSON.parse(fs.readFileSync(lock));
      fs.renameSync(lock,path.join(output,'held-lock.json'));
      writeNew(lock,JSON.stringify({...before,instanceId:'successor',editorLabel:'Second'}));
      await click(a,'Save verified project copy');
      await waitFor(()=>visible('Copy not verified'),'shared ownership refusal');
      assert.equal(JSON.parse(fs.readFileSync(lock)).instanceId,'successor');
    } else {
      fs.renameSync(file,path.join(output,'prior.betp.json'));
      writeNew(file,JSON.stringify(original));
      await click(a,'Save verified project copy');
      await waitFor(()=>visible('saved project changed'),'stale refusal');
      assert.equal(fs.readFileSync(file,'utf8'),JSON.stringify(original));
    }
    assert.deepEqual(fs.readFileSync(linked),bytes);
    await click(a,'Close project');
    await waitFor(()=>visible('Book projects'),'closed source');
    pass('changed source or successor lock blocked another copy');
    return;
  }
  writeNew(file,JSON.stringify(original));
  writeNew(shared,JSON.stringify(original));
  const chapters=[];
  for(const id of ['CH01','CH02']) {
    const name=id+'.docx';
    let bytes;
    if(scenario==='word') {
      const dir=process.argv[7];
      assert.ok(path.isAbsolute(dir),'Supply the synthetic Word fixture directory');
      bytes=fs.readFileSync(path.join(dir,'source-'+Number(id.slice(2))+'.docx'));
    } else {
      const zip=await JSZip.loadAsync(await buildDocx('Source '+id,[],{}));
      if(id==='CH02') {
        const xml=await zip.file('word/document.xml').async('string');
        const choice='<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><mc:Choice Requires="m"><w:r><w:t>Private note</w:t></w:r></mc:Choice><mc:Fallback><w:r><w:t>Public version</w:t></w:r></mc:Fallback></mc:AlternateContent>';
        zip.file('word/document.xml',xml.replace('<w:body>','<w:body><w:p>'+choice+'</w:p>'));
      }
      bytes=await zip.generateAsync({type:'nodebuffer'});
    }
    writeNew(path.join(bookDir,name),bytes);
    chapters.push({id,title:'Synthetic chapter '+Number(id.slice(2)),publisherManuscriptAcceptance:'accepted',
      editorialWorkScope:'contributor',editorialWorkStatus:'settled',manuscriptReadyFile:name,manuscriptReadyFileSha256:hash(bytes)});
  }
  const raw=JSON.stringify({...original,chapters});
  writeNew(path.join(bookDir,'Publisher.betp.json'),raw);
  const a=await launch('alpha');
  await a.api('openRecentProject',a.publisher,'local');
  for(const mode of scenario==='word' ? ['publisher'] : ['publisher','stages']) {
    const request={mode,publisherHandoffConfirmed:true,format:scenario==='word'?'docx':'md',projectName:'Word evidence',
      projectContext:{fileToken:a.publisher,storageMode:'local',expectedProjectRevision:0,expectedProjectHash:hash(raw)},
      chapters:chapters.map(c=>({id:c.id,title:c.title,source:{stage:mode==='publisher'?'publisher-ready-file':'final-manuscript',sourceRelativePath:c.manuscriptReadyFile,sourceSha256:c.manuscriptReadyFileSha256}}))};
    const before=fs.readdirSync(output);
    const pending=a.api('compileManuscript',request);
    if(scenario==='word') {
      await Promise.all([pending,delay(600).then(()=>saveDialog(a,path.join(output,'compiled.docx')))]);
      pass('two-chapter Word handoff');
    } else {
      await assert.rejects(pending,/CH02: Resolve alternate Word content/i);
      assert.deepEqual(fs.readdirSync(output),before);
      pass(mode+' named CH02 and refused conflicting Word alternatives');
    }
    for(const c of chapters) assert.equal(hash(fs.readFileSync(path.join(bookDir,c.manuscriptReadyFile))),c.manuscriptReadyFileSha256);
  }
}

try {
  log('input='+exe+' output='+output+' revision='+revision+' profile='+(scenario || 'acceptance'));
  if (scenario==='drive-readonly') {
    await driveSnapshot();
  } else if (['heartbeat','ownership','intake'].includes(scenario)) {
    await lostOwnership();
  } else if (['compact','compact-shared','markdown','word'].includes(scenario)) {
    await repairChecks();
  } else if (scenario) {
    const capacity=scenario;
    writeNew(shared,JSON.stringify(original));
    const {volume,measure}=await import('./desktop-capacity.mjs');
    const seed=volume(original,capacity);
    writeNew(file,seed);
    writeNew(path.join(output,'seed.json'),seed);
    await measure({a:await launch('alpha'),capacity,output,file,click,enter,saveDialog,waitFor,hash,log,pass});
  } else {
    writeNew(shared,JSON.stringify(original));
    writeNew(file,JSON.stringify(original));
    await acceptance(await launch('alpha'));
  }
} catch(error) {
  log('FAIL '+error.stack);
  process.exitCode=1;
} finally {
  for(const child of children) {
    child.stderr.destroy();
    if(child.exitCode===null) child.kill();
  }
  log('passedChecks='+passed+' failures='+(process.exitCode||0));
}

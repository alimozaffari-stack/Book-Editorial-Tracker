// Windows packaged acceptance. No live profiles, renderer patches or installed app.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { buildDocx } from '../electron/manuscript-compiler.cjs';
import JSZip from 'jszip';

const [exe, output, variant, revision, scenario, extraPath] = process.argv.slice(2);
const sourceApp = scenario === 'word' ? undefined : extraPath;
if (sourceApp && (!path.isAbsolute(sourceApp) || path.basename(exe).toLowerCase() !== 'electron.exe'
    || !fs.existsSync(path.join(sourceApp,'dist','index.html')) || !fs.existsSync(path.join(sourceApp,'electron','main.cjs'))))
  throw Error('Source verification requires Electron and an absolute staged app directory.');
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
  const child=spawn(exe,[...(sourceApp?[sourceApp]:[]),'--user-data-dir='+profile,'--remote-debugging-port=0','--disable-single-instance'],{
    cwd:profile,windowsHide:!['heartbeat','ownership','intake','gate-materials','gate-editorial'].includes(scenario),
    env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,APPDATA:profile,LOCALAPPDATA:profile},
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
  let pageLoads=0;
  socket.onmessage=({data})=>{
    const msg=JSON.parse(data);
    if (msg.method==='Page.loadEventFired') pageLoads++;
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
  return {api,evaluate,send,profile,child,token,local,publisher,socket,dialogs,get pageLoads(){return pageLoads;}};
}

async function gateMaterials() {
  const {createChapter}=await import('../src/utils/chapterImport.ts');
  const chapter={...createChapter({id:'CH01',title:'Harbour & sea',contributorName:'Example Author'}),editorialWorkStatus:'open',editorialWorkScope:'contributor',editorialNextAction:'revision',submissions:[{id:'received',stage:'initial-manuscript',effectiveOn:'2026-01-01',recordedAt:at,recordedBy:'Reviewer',state:'active'}]};
  const seed=JSON.stringify({...original,chapters:[chapter]});

  writeNew(file,seed);writeNew(shared,seed);
  const other=path.join(bookDir,'Other.betp.json'),fork=path.join(bookDir,'Fork.betp.json');
  writeNew(other,JSON.stringify({...original,project:{...original.project,generationId:'other'}}));
  writeNew(fork,JSON.stringify({...original,chapters:[{...chapter,title:'Alternate harbour'},createChapter({id:'CH02',title:'Added chapter',contributorName:'Author B'})]}));
  const state=p=>[hash(fs.readFileSync(p)),fs.statSync(p).mtimeMs];
  const sources=[shared,other,fork],before=sources.map(state);
  let a=await launch('profile');
  const has=text=>waitFor(()=>a.evaluate('document.body.innerText.includes('+JSON.stringify(text)+')'),text,4000);
  const ev=code=>a.evaluate('(()=>{'+code+'})()');
  const summary=async label=>{await ev("const e=[...document.querySelectorAll('summary')].find(e=>e.textContent.trim()==="+JSON.stringify(label)+");e.click()")};
  const selectFile=async(index,target)=>{
    const dom=await a.send('DOM.getDocument');
    const nodes=await a.send('DOM.querySelectorAll',{nodeId:dom.root.nodeId,selector:'details[open] > fieldset input[type=file]'});
    assert.equal(nodes.nodeIds.length,2);
    await a.send('DOM.setFileInputFiles',{nodeId:nodes.nodeIds[index],files:[target]});
  };
  const compare=async(x,y)=>{
    await summary('Compare project copies');await delay(100);
    await selectFile(0,x);await selectFile(1,y);await click(a,'Compare copies');
  };
  const enterField=async(label,text)=>{
    await ev("const t=[...document.querySelectorAll('#chapter-form label')].find(l=>l.innerText.trim().startsWith("+JSON.stringify(label)+")).querySelector('input,textarea');t.focus();t.select()");
    await a.send('Input.insertText',{text});
  };
  const choose=async(selector,value)=>ev("const t=document.querySelector("+JSON.stringify(selector)+");t.value="+JSON.stringify(value)+";t.dispatchEvent(new Event('change',{bubbles:true}))");
  await compare(shared,fork);
  await ev("document.querySelector('details[open] > button').click()");
  await has('Compare linked documents separately');
  await ev("document.querySelector('dialog[open] button').click()");
  log('Comparison help opened in context');
  await has('1 only in B · 1 changed');await has('Only in B · Position 2');
  await summary('Title');await has('Alternate harbour');
  await selectFile(1,other);await click(a,'Compare copies');await has('Different project generations');
  assert.ok(!await a.evaluate("document.body.innerText.includes('Alternate harbour')"));
  await selectFile(1,file);await click(a,'Compare copies');await has('Byte-identical snapshots.');
  await click(a,'Clear comparison');
  assert.deepEqual(sources.map(state),before);
  assert.ok(!fs.readdirSync(bookDir).some(f=>f.endsWith('.lock')));
  pass('same revision fork, added chapter, changed title, mismatch clears result, identical bytes, no locks');
  await enter(a,'#project-editor-name','Reviewer');await click(a,path.basename(file));await click(a,'Chapters');
  await choose('select:has(option[value=classic])',variant==='public'?'warm':'classic');
  const edit=async()=>{
    await waitFor(()=>a.evaluate("!!document.querySelector('button[aria-label=\"Edit CH01\"]')"),'chapter');
    await a.evaluate("document.querySelector('button[aria-label=\"Edit CH01\"]').click()");
    await click(a,'Expand');
    await click(a,'Figures & permissions');await has('Photos, figures and tables');
  };
  await edit();
  await click(a,'Add photo, figure or table');
  await enterField('Number or label','Figure 1');
  await enterField('Caption','Harbour at dusk');
  await choose('#chapter-form select:has(option[value=granted])','granted');
  await click(a,'Chapter details');await click(a,'Save Changes');await has('A granted permission needs');
  assert.equal(fs.readFileSync(file,'utf8'),seed);
  await enterField('Rights-holder permission letter','rights/letter.pdf');
  await click(a,'Add contributor declaration');
  await enterField('Contributor name','Author One');
  await enterField('Contributor declaration letter','rights/declaration.pdf');
  await click(a,'Chapter details');await click(a,'Figures & permissions');
  await click(a,'Back to Chapters');await click(a,'Keep editing');
  assert.equal(await a.evaluate("document.querySelector('#chapter-form textarea[maxlength=\"4000\"]').value"),'Harbour at dusk');
  await click(a,'Save Changes');await has('Changes saved.');
  const after=fs.readFileSync(file,'utf8'),saved=JSON.parse(after);
  assert.equal(saved.projectRevision,1);
  assert.equal(saved.chapters[0].materials[0].permissionReference,'rights/letter.pdf');
  assert.equal(saved.chapters[0].contributorDeclarations[0].reference,'rights/declaration.pdf');
  assert.deepEqual(saved.chapters[0].submissions,chapter.submissions);
  pass('granted rights blocked until referenced, draft preserved, chapter save once, declaration and history');
  for (const item of ['item','declaration']) {
    await click(a,'Remove '+item+' from tracker');
    await has('from the chapter draft?');
    assert.equal(await a.evaluate("document.activeElement.innerText"),'Go back');
    await click(a,'Go back');
    assert.equal(await a.evaluate("document.querySelectorAll('#chapter-form .remove-record').length"),2);
    assert.equal(fs.readFileSync(file,'utf8'),after);
  }
  await enterField('Caption','Discard me');await click(a,'Back to Chapters');await click(a,'Discard changes');
  await click(a,'Figures & Tables');
  await has('Permissions by chapter');
  await has('Figure 1 · Granted');
  await click(a,'CH01 ·');
  await has('Materials & Bio');
  await a.evaluate("document.querySelector('.chapter-peek [data-peek-close]').click()");
  await waitFor(()=>a.evaluate("document.activeElement.dataset.chapter==='CH01'"),'peek return focus');
  await click(a,'Manage materials');
  await has('Back to permissions by chapter');
  await delay(180);
  await waitFor(()=>a.evaluate("document.activeElement.innerText==='Back to permissions by chapter'"),'permissions return focus');
  await click(a,'Back to permissions by chapter');
  await waitFor(()=>a.evaluate("document.activeElement.dataset.chapter==='CH01'"),'chapter link focus');
  await click(a,'Manage materials');
  await has('Figure 1');
  assert.equal(await a.evaluate("document.querySelector('section[aria-labelledby=materials-view-title] textarea[maxlength=\"4000\"]').value"),'Harbour at dusk');
  await click(a,'Backups & intake');await compare(shared,file);await has('1 changed');
  await summary('Figures, tables and permissions');await has('rights/letter.pdf');
  await summary('Contributor declarations');await has('rights/declaration.pdf');
  assert.equal(fs.readFileSync(file,'utf8'),after);
  assert.deepEqual(sources.map(state),before);
  pass('discard, project materials parity, in-book comparison, unchanged sources');

  const contention=path.join(bookDir,'Contention.betp.json');
  writeNew(contention,after);
  a=await launch('second',file,contention);
  await enter(a,'#project-editor-name','Reviewer');await click(a,path.basename(contention));await click(a,'Chapters');
  await choose('select:has(option[value=classic])',variant==='public'?'warm':'classic');
  await edit();
  await enterField('Caption','Recovered caption');
  const lock=contention+'.lock';
  const prior=fs.readFileSync(lock);
  fs.renameSync(lock,path.join(output,'original-lock.json'));
  writeNew(lock,JSON.stringify({...JSON.parse(prior),instanceId:'successor',editorLabel:'Other'}));
  const successor=state(lock);
  await click(a,'Save Changes');await has('Your unsaved draft is still here');
  assert.ok(await a.evaluate("document.querySelector('dialog[open] [role=alert] dl').innerText.includes('Materials')"));
  assert.ok(!await a.evaluate("document.body.innerText.includes('This instance no longer owns the shared lock.')"));
  await has('Another editor may have taken over');
  await a.evaluate("document.querySelector('dialog[open] button').click()");
  await has('Copy unsaved choices or draft text');
  await a.evaluate("document.querySelector('dialog[open] dialog[open] button').click()");
  log('Plain ownership warning and contextual chapter recovery help verified');
  await a.evaluate("document.querySelector('dialog[open] [role=alert] details summary').click()");
  assert.ok(await a.evaluate("document.querySelector('dialog[open] [role=alert] details').open"));
  assert.ok(await a.evaluate('document.querySelector(\'textarea[aria-label="Unsaved chapter changes"]\').value.includes("Recovered caption")'));
  nativeAction(a,'close');await delay(1400);
  assert.equal(a.child.exitCode,null);
  await click(a,'Back to Chapters');await click(a,'Return to draft');
  assert.equal(await a.evaluate("document.querySelector('#chapter-form textarea[maxlength=\"4000\"]').value"),'Recovered caption');
  await delay(150);
  writeNew(path.join(output,'material-draft.png'),Buffer.from((await a.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  pass('lost ownership freezes material draft, native close and return preserve it');
  await a.evaluate('[...document.querySelectorAll("dialog[open] button")].find(b=>b.innerText.trim()==="Save As conflict copy").click()');
  nativeAction(a,'cancel');await has('Copy cancelled.');
  await click(a,'Back to Chapters');await click(a,'Close draft and keep pending edit');
  await click(a,'Save As conflict copy');const copy=path.join(output,'recovery.betp.json');await saveDialog(a,copy);
  await has('Conflict copy saved and opened');
  assert.equal(JSON.parse(fs.readFileSync(copy)).chapters[0].materials[0].caption,'Recovered caption');
  assert.deepEqual(state(lock),successor);assert.equal(fs.readFileSync(contention,'utf8'),after);
  await click(a,'Backups & intake');await compare(contention,copy);await has('1 changed');
  await summary('Figures, tables and permissions');await has('Recovered caption');await has('Harbour at dusk');
  assert.deepEqual(state(lock),successor);assert.equal(fs.readFileSync(contention,'utf8'),after);
  await ev("const e=[...document.querySelectorAll('summary')].find(e=>e.textContent==='Figures, tables and permissions');e.scrollIntoView({block:'center'})");
  await delay(300);
  writeNew(path.join(output,'comparison.png'),Buffer.from((await a.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  pass('cancel retains pending edit, compare real recovery copy, preserve successor lock and original');
}

async function workflowPolish() {
  const {createChapter}=await import('../src/utils/chapterImport.ts');
  const {applyPublisherCommand}=await import('../src/domain/publisherWorkflow.ts');
  const chapter={...createChapter({id:'CH01',title:'Submitted chapter',contributorName:'Author'}),
    editorialWorkScope:'contributor',editorialWorkStatus:'settled',publisherManuscriptAcceptance:'accepted'};
  const first=applyPublisherCommand([], [chapter], {kind:'first-submission',effectiveOn:'',note:''}, 'First editor',at);
  const seed=JSON.stringify({...original,project:{...original.project,publisherEvents:first.events},chapters:first.chapters});
  const second=path.join(bookDir,'Publisher.betp.json');
  writeNew(file,JSON.stringify(original));
  writeNew(shared,JSON.stringify(original));
  writeNew(second,seed);
  const a=await launch('workflow');
  const has=text=>waitFor(()=>a.evaluate('document.body.innerText.includes('+JSON.stringify(text)+')'),text,6500);
  const name='#project-editor-name';
  const value=()=>a.evaluate("document.querySelector('#project-editor-name').value");
  const image=async label=>writeNew(path.join(output,label+'.png'),Buffer.from((await a.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  const read=()=>JSON.parse(fs.readFileSync(second,'utf8'));
  assert.equal(await value(),'');
  await enter(a,name,'First editor');await click(a,path.basename(file));await has('Editorial work');
  await click(a,'Close project');await has('Use my previous name');
  assert.equal(await value(),'');
  await click(a,path.basename(second));await has('Enter your name above before opening');
  await image('identity');
  await click(a,'Use my previous name');
  assert.equal(await value(),'First editor');
  assert.equal(await a.evaluate('document.activeElement.id'),'project-editor-name');
  await enter(a,name,'Second editor');await click(a,path.basename(second));await has('Awaiting publisher feedback');
  pass('Previous identity requires opt-in and remains editable for the next book');
  await click(a,'Chapters');
  await a.evaluate('document.querySelector(\'button[aria-label="Edit CH01"]\').click()');
  await click(a,'Expand');
  await click(a,'Publisher readiness');await has('Go to publisher feedback');
  await delay(200);await image('readiness');
  await click(a,'Reopen for revision');
  await has('Save or discard chapter changes');
  assert.ok(await a.evaluate("[...document.querySelectorAll('dialog button')].find(b=>b.innerText==='Go to publisher feedback').disabled"));
  await click(a,'Back to Chapters');await click(a,'Discard changes');
  assert.equal(fs.readFileSync(second,'utf8'),seed);
  await a.evaluate('document.querySelector(\'button[aria-label="Edit CH01"]\').click()');
  await click(a,'Expand');
  await click(a,'Publisher readiness');await click(a,'Go to publisher feedback');
  await has('Back to CH01 publisher readiness');
  await waitFor(()=>a.evaluate("document.activeElement.innerText==='Record publisher feedback'"),'feedback focus');
  await click(a,'Back to CH01 publisher readiness');await has('Go to publisher feedback');
  assert.equal(fs.readFileSync(second,'utf8'),seed);
  pass('Dirty revision blocks handoff, clean handoff returns to readiness without writing');
  await click(a,'Go to publisher feedback');await click(a,'Record publisher feedback');
  const note='Correct the folio';
  await enter(a,'fieldset[data-review-dirty] textarea',note);
  await a.evaluate("document.querySelector('fieldset[data-review-dirty] input[type=checkbox]').click()");
  await click(a,'Back to CH01 publisher readiness');await click(a,'Go back');
  assert.equal(await a.evaluate("document.querySelector('fieldset[data-review-dirty] textarea').value"),note);
  assert.equal(fs.readFileSync(second,'utf8'),seed);
  await click(a,'Record publisher feedback');await has('Chapter corrections in progress');
  const saved=read();
  assert.equal(saved.savedBy,'Second editor');
  assert.equal(saved.projectRevision,1);
  assert.deepEqual(saved.project.publisherEvents.slice(0,-1),first.events);
  assert.deepEqual(saved.project.publisherEvents.at(-1).chapterIds,['CH01']);
  assert.equal(saved.project.publisherEvents.at(-1).recordedBy,'Second editor');
  assert.ok(!saved.chapters[0].publisherManuscriptAcceptance);
  await click(a,'Close project');await has('Use my previous name');await click(a,'Use my previous name');
  assert.equal(await value(),'Second editor');
  const loads=a.pageLoads;
  await a.send('Page.reload');
  await waitFor(()=>a.pageLoads>loads,'new document loaded');
  await has('Book projects');
  assert.equal(await value(),'');
  assert.equal(await a.evaluate("document.body.innerText.includes('Use my previous name')"),false);
  pass('Explicit feedback only, preserved draft, correct author, reload forgets suggestion');
}

async function gateEditorial() {
  const {createChapter}=await import('../src/utils/chapterImport.ts');
  const chapter={...createChapter({id:'CH01',title:'Harbour & sea',contributorName:'Example Author'}),editorialWorkStatus:'open',editorialWorkScope:'contributor',editorialNextAction:'revision',submissions:[{id:'received',stage:'initial-manuscript',effectiveOn:'2026-01-01',recordedAt:at,recordedBy:'Reviewer',state:'active'}]};
  const seed=JSON.stringify({...original,project:{...original.project,
    publisherRequirements:[{id:'licence',label:'Image licence'},{id:'index',label:'Index'}],
    recordLinks:[{id:'incoming',kind:'correspondence',label:'[CH01] Incoming query',reference:'mail/receipt.eml'}]},
    chapters:[{...chapter,requirementChecks:{licence:'required'}},
      {...createChapter({id:'CH02',title:'Approved',contributorName:'Other'}),submissions:[],editorialWorkStatus:'settled',publisherManuscriptAcceptance:'accepted'}]});
  fs.mkdirSync(path.join(bookDir,'mail'));writeNew(path.join(bookDir,'mail','receipt.eml'),'Subject: Revision request\r\n\r\nSynthetic test only.');writeNew(file,seed);writeNew(shared,seed);
  let a=await launch('profile');
  const open=async()=>{await enter(a,'#project-editor-name','Reviewer');await click(a,path.basename(file));await click(a,'Dashboard');};
  const has=text=>waitFor(()=>a.evaluate('document.body.innerText.includes('+JSON.stringify(text)+')'),text,6500);
  const close=async()=>{await a.evaluate("document.querySelector('dialog[open] header button[data-return]').click()");await waitFor(()=>a.evaluate("!document.querySelector('dialog[open]')"),'close');};
  const save=async(text,name)=>{
    const target=path.join(output,name);
    await click(a,text);
    await saveDialog(a,target);
    await delay(300);
    return fs.readFileSync(target,'utf8');
  };
  await open();
  await click(a,'Project status brief');
  await has('Under revision · 1');
  await click(a,'Save Markdown');nativeAction(a,'cancel');await has('Save cancelled.');
  assert.match(await save('Save Markdown','report.md'),/CH01 · Harbour &amp; sea/);
  assert.match(await save('Save Word-compatible','report.doc'),/<h2>CH01 · Harbour &amp; sea<\/h2>/);
  for (const name of ['report.md','report.doc']) {
    const text=fs.readFileSync(path.join(output,name),'utf8');
    assert.ok(text.includes('Publisher requirements') && /Permissions.*Outstanding/.test(text) && /Index.*To decide/.test(text));
  }
  await close();
  await waitFor(()=>a.evaluate("document.activeElement.innerText==='Project status brief'"),'focus restored');
  pass('cancel, both exports, publisher checklist and keyboard return');
  await click(a,'Tasks & reports');
  await click(a,'Correspondence');await has('Record sent message');
  assert.ok(await a.evaluate("document.querySelector('nav [aria-current=page]').innerText==='Correspondence'"));
  assert.ok(!await a.evaluate("document.body.innerText.includes('Incoming query')"));
  const q='main [data-correspondence]';
  const ev=code=>a.evaluate("(()=>{const d=document.querySelector('main [data-correspondence], dialog[open]');"+code+"})()");
  const select=async(index,value)=>ev("const s=d.querySelectorAll('select')["+index+"];s.value='"+value+"';s.dispatchEvent(new Event('change',{bubbles:true}))");
  await select(0,1);
  await select(1,5);
  const openTemplate = () => ev("d.querySelector('details:has(textarea)').open=true");
  await openTemplate();
  await enter(a,q+' textarea','Custom decision for {chapter}');
  const tagged=await save('Save template','acceptance.md');
  assert.ok(tagged.includes('BET:final-acceptance'));
  await select(0,0);
  await has('Record publisher acceptance');
  await select(1,0);
  const tree=await a.send('DOM.getDocument');
  await openTemplate();
  const input=await a.send('DOM.querySelector',{nodeId:tree.root.nodeId,selector:q+' input[type=file]'});
  await a.send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[path.join(output,'acceptance.md')]});
  await has('Record publisher acceptance');
  assert.ok(await ev("return [...d.querySelectorAll('button')].find(b=>b.innerText==='Copy draft').disabled"));
  pass('unconfirmed link excluded and imported customised acceptance blocked');
  await ev("const s=d.querySelectorAll('select')[1]; s.value='2'; s.dispatchEvent(new Event('change',{bubbles:true}))");
  await has('Supply or remove');
  await enter(a,q+' input:not([type])','Figure 1');
  assert.match(await ev("return d.querySelectorAll('textarea')[1].value"),/Figure 1/);
  await openTemplate();
  await enter(a,q+' textarea','Hello {contributor} about {chapter}');
  const raw=await save('Save template','template.md');
  assert.equal(raw,'Hello {contributor} about {chapter}');
  await ev("const s=d.querySelectorAll('select')[1]; s.value='1'; s.dispatchEvent(new Event('change',{bubbles:true}))");
  const dom=await a.send('DOM.getDocument');
  await openTemplate();
  const node=await a.send('DOM.querySelector',{nodeId:dom.root.nodeId,selector:q+' input[type=file]'});
  await a.send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[path.join(output,'template.md')]});
  await has('Template loaded');
  assert.equal(await ev("return d.querySelectorAll('textarea')[1].value"),'Hello Example Author about CH01 · Harbour & sea');
  assert.equal(fs.readFileSync(file,'utf8'),seed);
  pass('template edits, missing field, save, load, preview and source unchanged');
  await enter(a,q+' section input:not([type])','Revision request');
  await enter(a,q+' input[name=sent]','31/12/2099');
  await has('Sent date cannot be in the future');
  assert.equal(await ev("return d.querySelector('input[name=sent]').getAttribute('aria-invalid')"),'true');
  await waitFor(()=>ev("return ['color','borderColor'].every((key,i)=>getComputedStyle(d.querySelector(i?'input[name=sent]':'.date-warning'))[key]==='rgb(159, 18, 57)')"),'invalid date warning and border');
  await ev("const t=d.querySelector('section input[type=date]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(t,'2026-01-01');t.dispatchEvent(new Event('input',{bubbles:true}))");
  await enter(a,q+' input[name=messageReference]','mail/receipt.eml');
  assert.ok(await ev("return [...d.querySelectorAll('button')].find(b=>b.innerText.includes('Record sent')).disabled"));
  await ev("d.querySelector('input[type=checkbox]').click()");
  async function confirmCompatibility() {
    await click(a,'Record sent message');
    await has('v0.6.2 cannot open');
    await click(a,'Save recovery copy');
  }
  await confirmCompatibility();
  nativeAction(a,'cancel');
  await has('Save cancelled');
  assert.equal(fs.readFileSync(file,'utf8'),seed);
  await confirmCompatibility();
  const prior=path.join(output,'prior.betp.json');
  await saveDialog(a,prior);
  assert.equal(fs.readFileSync(prior,'utf8'),seed);
  await has('Reference recorded');
  await has('[CH01] 01 Jan 2026 · Revision request');
  assert.equal(await ev("return d.querySelector('section fieldset').disabled"),false);
  await click(a,'Tasks & reports');
  await has('Discard the unsaved draft');
  await click(a,'Go back');await delay(200);
  assert.ok(await ev("return !!d?.matches('[data-correspondence]') && !document.querySelector('dialog[open]')"));
  await click(a,'Tasks & reports');
  await has('Discard the unsaved draft');await click(a,'Discard changes');
  await waitFor(()=>a.evaluate("!document.querySelector('[data-correspondence]')"),'discard closes correspondence');
  pass('cancelled dismissal retains draft and explicit discard closes');
  await click(a,'Close project');await open();await click(a,'Correspondence');await has('[CH01] 01 Jan 2026 · Revision request');
  const after=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.deepEqual(after.chapters,JSON.parse(seed).chapters);assert.equal(after.activity.length,1);
  assert.equal(after.projectRevision,1);assert.equal(after.project.recordLinks.length,2);
  assert.equal(after.project.recordLinks[1].reference,'mail/receipt.eml');
  assert.deepEqual(after.project.recordLinks[1].dispatch,{confirmed:true,chapterId:'CH01',sentOn:'2026-01-01',archived:false});
  assert.equal(fs.readFileSync(shared,'utf8'),seed);
  pass('confirmation guard, one link, reopen and no chapter mutation');
  await click(a,'Dashboard');
  await click(a,'Correspondence');await has('Record sent message');
  await waitFor(()=>a.evaluate("document.activeElement===document.querySelector('main')"),'Correspondence page focus');
  await click(a,'Dashboard');
  await click(a,'Project status brief');
  await has('Back to Dashboard');
  await click(a,'Go to publisher requirements');
  assert.ok(await a.evaluate("document.activeElement.id==='brief-requirements' && document.activeElement.getBoundingClientRect().top >= document.querySelector('dialog[open] header').getBoundingClientRect().bottom"));
  await click(a,'Next open requirement');
  const firstOpen=await a.evaluate('document.activeElement.dataset.requirement');
  assert.ok(firstOpen);
  await click(a,'Next open requirement');
  assert.notEqual(await a.evaluate('document.activeElement.dataset.requirement'),firstOpen);
  const statusFor = label => 'select[aria-label="CH01 '+label+'"]';
  const chooseStatus = (label,value) => ev("const s=d.querySelector("+JSON.stringify(statusFor(label))+");s.focus();s.value="+JSON.stringify(value)+";s.dispatchEvent(new Event('change',{bubbles:true}))");
  const readStatus = label => ev("return d.querySelector("+JSON.stringify(statusFor(label))+").value");
  const beforeDecisions=fs.readFileSync(file);
  await chooseStatus('Permissions','complete');
  assert.equal(await ev("return !!d.querySelector('select[aria-label=\"CH01 Image list\"] option[value=no-images]')"),false);
  await chooseStatus('Image list','required');
  assert.equal(await readStatus('Permissions'),'complete');
  await chooseStatus('Indexing terms','required');
  await chooseStatus('Index','not-applicable');
  assert.equal(await readStatus('Indexing terms'),'required');
  await chooseStatus('Index','required');
  assert.equal(await readStatus('Indexing terms'),'required');
  await click(a,'Cancel changes');await click(a,'Discard changes');
  assert.deepEqual(fs.readFileSync(file),beforeDecisions);
  await chooseStatus('Image list','no-images');
  assert.equal(await readStatus('Image list'),'no-images');
  await chooseStatus('Image list','not-applicable');
  assert.equal(await readStatus('Permissions'),'required');
  await chooseStatus('Image list','no-images');
  await chooseStatus('Image list','required');
  assert.equal(await readStatus('Permissions'),'required');
  await click(a,'Undo');await click(a,'Redo');
  assert.equal(await readStatus('Permissions'),'required');
  await chooseStatus('Index','not-applicable');
  await click(a,'Undo');await click(a,'Redo');
  await chooseStatus('Index','required');
  assert.equal(await readStatus('Indexing terms'),'');
  await click(a,'Cancel changes');await click(a,'Discard changes');
  assert.deepEqual(fs.readFileSync(file),beforeDecisions);
  pass('Brief protects pending permissions and manual terms, restores defaults across reversal, undo, redo and discard');
  await chooseStatus('Image list','not-applicable');
  assert.equal(await readStatus('Permissions'),'required');
  await chooseStatus('Image list','no-images');
  assert.equal(await readStatus('Permissions'),'not-applicable');
  await has('2 unsaved changes');
  await click(a,'Next open requirement in CH01');
  assert.equal(await a.evaluate("document.activeElement.getAttribute('aria-label')"),'CH01 Index');
  await click(a,'Next open requirement in CH01');
  assert.equal(await a.evaluate("document.activeElement.getAttribute('aria-label')"),'CH01 Indexing terms');
  assert.ok(await ev("return d.querySelector('select[aria-label=\"CH02 Index\"]').disabled"));
  const beforeCompletion=fs.readFileSync(file);
  await chooseStatus('Index','not-applicable');
  assert.equal(await readStatus('Indexing terms'),'not-applicable');
  await chooseStatus('Indexing terms','required');
  assert.equal(await readStatus('Index'),'not-applicable');
  assert.equal(await readStatus('Indexing terms'),'required');
  await click(a,'Undo');
  await has('4 unsaved changes');
  await click(a,'Next open requirement in CH01');
  await has('No open requirements remain in this chapter. Save or cancel before continuing.');
  assert.ok(await ev("return [...d.querySelectorAll('[role=status]')].some(e=>e.innerText.startsWith('No open requirements remain')) && !d.querySelector('[role=alert]')"));
  assert.equal(await a.evaluate("document.activeElement.innerText"),'Save chapter statuses');
  await delay(350);
  assert.deepEqual(fs.readFileSync(file),beforeCompletion);
  writeNew(path.join(output,'completion.png'),Buffer.from((await a.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  log('1d and 7c: CH01 zero open, four pending, status with Save or cancel, Save chapter statuses focused, original bytes unchanged');
  await click(a,'Undo');await has('2 unsaved changes');
  await click(a,'Undo');
  await has('1 unsaved change');
  await click(a,'Redo');
  await has('2 unsaved changes');
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),after);
  await chooseStatus('Index','not-applicable');
  await chooseStatus('Indexing terms','required');
  await click(a,'Save chapter statuses');
  await has('CH01 · 4 requirements saved.');
  await close();await click(a,'Close project');await open();await click(a,'Project status brief');
  await has('Image lists without a receipt · 1');
  const updated=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(updated.chapters[0].requirementChecks.index,'not-applicable');
  assert.equal(updated.chapters[0].indexingTermsRequirement,'required');
  assert.equal(await readStatus('Indexing terms'),'required');
  assert.equal(updated.projectRevision,2);
  assert.equal(updated.activity.length,2);
  assert.equal(updated.chapters[0].requirementChecks.licence,'not-applicable');
  assert.equal(updated.chapters[0].imageListRequirement,'not-applicable');
  assert.deepEqual(updated.chapters[1],after.chapters[1]);
  assert.deepEqual(updated.project.recordLinks,after.project.recordLinks);
  assert.equal(fs.readFileSync(shared,'utf8'),seed);
  pass('Dashboard brief, no-image chapter, undo, redo, one atomic save and reopen');
  await close();
  const beforeHandoff = fs.readFileSync(file);
  await click(a,'Chapters');
  await a.evaluate("document.querySelector('button[aria-label=\"Edit CH01\"]').click()");
  await has('1 of 2');
  await enter(a,'.chapter-peek textarea','Unsaved test note');
  for (const action of ['Next →', 'Expand', 'Close']) {
    await a.evaluate(`[...document.querySelectorAll('.chapter-peek header button')].find(b=>b.innerText===${JSON.stringify(action)}).click()`);
    await has('Discard unsaved changes to this chapter?');
    await click(a,'Go back');
    assert.equal(await a.evaluate("document.querySelector('.chapter-peek textarea').value"),'Unsaved test note');
  }
  await a.evaluate("[...document.querySelectorAll('.chapter-peek button')].find(b=>b.innerText==='Correspondence').click()");
  await has('Discard unsaved changes to this chapter?');await click(a,'Go back');
  assert.equal(await a.evaluate("document.querySelector('.chapter-peek textarea').value"),'Unsaved test note');
  await a.evaluate("document.querySelector('button[aria-label=\"Edit CH02\"]').click()");
  await has('Discard unsaved changes to this chapter?');
  await click(a,'Discard changes');
  await has('2 of 2');
  await a.evaluate("[...document.querySelectorAll('.chapter-peek button')].find(b=>b.innerText==='Correspondence').click()");
  await has('Sent correspondence · CH02');
  assert.ok(await ev("return d.querySelector('select').selectedOptions[0].innerText.startsWith('CH02')"));
  await click(a,'Chapters');
  await a.evaluate("document.querySelector('button[aria-label=\"Edit CH02\"]').click()");
  await has('2 of 2');
  await click(a,'← Prev'); await has('1 of 2');
  await click(a,'Next →'); await has('2 of 2');
  await click(a,'← Prev'); await has('1 of 2');
  await click(a,'Stage & rounds');
  await click(a,'Expand');
  await waitFor(()=>a.evaluate("document.querySelector('dialog[open] button[aria-current=true]')?.innerText==='Stage history'"),'expand active section');
  const chapterSelect = (selector,value) => ev("const s=d.querySelector("+JSON.stringify(selector)+");if(!s.getClientRects().length)throw Error('Hidden control');s.value="+JSON.stringify(value)+";s.dispatchEvent(new Event('change',{bubbles:true}))");
  await click(a,'Finalisation');
  await chapterSelect('select[name=imageListRequirement]','required');
  await chapterSelect('select[name=imageListRequirement]','no-images');
  assert.equal(await ev("return d.querySelector('select[name=imageListRequirement]').value"),'no-images');
  await chapterSelect('select[name=imageListSubmitted]','Yes');
  assert.equal(await ev("return d.querySelector('select[name=imageListRequirement]').value"),'required');
  await chapterSelect('select[name=imageListSubmitted]','No');
  assert.equal(await ev("return !!d.querySelector('select[name=imageListRequirement] option[value=no-images]')"),true);
  await click(a,'Publisher readiness');
  await chapterSelect('select[aria-label="Permissions"]','complete');
  await chapterSelect('select[aria-label="Index"]','required');
  await chapterSelect('select[aria-label="Index"]','not-applicable');
  await click(a,'Finalisation');
  assert.equal(await ev("return !!d.querySelector('select[name=imageListRequirement] option[value=no-images]')"),false);
  assert.equal(await ev("return d.querySelector('select[name=indexingTermsRequirement]').value"),'not-applicable');
  await chapterSelect('select[name=indexingTermsSubmitted]','Yes');
  await click(a,'Publisher readiness');
  await chapterSelect('select[aria-label="Index"]','required');
  await click(a,'Finalisation');
  assert.equal(await ev("return d.querySelector('select[name=indexingTermsSubmitted]').value"),'Yes');
  await chapterSelect('select[name=indexingTermsSubmitted]','No');
  assert.equal(await ev("return d.querySelector('select[name=indexingTermsRequirement]').value"),'required');
  await chapterSelect('select[name=imageListRequirement]','required');
  await click(a,'Publisher readiness');
  assert.equal(await ev("return d.querySelector('select[aria-label=\"Permissions\"]').value"),'complete');
  await click(a,'Back to Chapters');await click(a,'Discard changes');
  assert.deepEqual(fs.readFileSync(file),beforeHandoff);
  pass('Chapter dialog protects Complete and restores saved required terms on reversal without changing disk');
  await a.evaluate("document.querySelector('button[aria-label=\"Edit CH01\"]').click()");
  await click(a,'Expand');
  await click(a,'Publisher review');
  await click(a,'Record first submission…');
  await has('Back to CH01 publisher review');
  const publisherDate='fieldset[data-review-dirty] input[placeholder="DD/MM/YYYY"]';
  await enter(a,publisherDate,'31/02/2026');await has('Check this date.');
  await enter(a,publisherDate,'19/12/2026');
  await waitFor(()=>a.evaluate("document.querySelector('fieldset[data-review-dirty] input[type=date]').value==='2026-12-19'"),'publisher calendar');
  log('Publisher invalid and valid date matched text and calendar');
  await enter(a,'fieldset[data-review-dirty] textarea','Preserve publisher draft');
  await click(a,'Chapters');
  await has('Discard the unsaved review');
  await click(a,'Go back');
  assert.equal(await a.evaluate("document.querySelector('fieldset[data-review-dirty] textarea').value"),'Preserve publisher draft');
  await click(a,'Cancel entry');
  await has('Discard this publisher entry');
  await click(a,'Discard changes');
  await click(a,'Back to CH01 publisher review');
  await has('Record first submission…');
  assert.ok(await a.evaluate("document.querySelector('dialog[open] button[aria-current=true]')?.innerText === 'Publisher review'"));
  assert.deepEqual(fs.readFileSync(file),beforeHandoff);
  pass('First submission handoff returns to chapter review without a save');
  await click(a,'Chapter details');
  await enter(a,'#chapter-form input[name=title]','Trial edit');
  await delay(180);
  assert.equal(await a.evaluate("document.activeElement.name"),'title');
  await ev("d.querySelector('button').click()");
  await has('Chapter details and contributors');
  assert.equal(await a.evaluate("document.activeElement.id"),'quick-help-search');
  for (const type of ['keyDown','keyUp']) await a.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await waitFor(()=>a.evaluate("document.querySelectorAll('dialog[open]').length===1 && !!document.querySelector('#chapter-form')"),'Escape closes only help');
  assert.equal(await ev("return d.querySelector('input[name=title]').value"),'Trial edit');
  await click(a,'Save Changes');await has('Undo last save');
  const edited=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(edited.chapters[0].title,'Trial edit');
  await click(a,'Undo last save');await has('Review the previous values');
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),edited);
  assert.equal(await ev("return d.querySelector('input[name=title]').value"),updated.chapters[0].title);
  await click(a,'Save Changes');await has('Changes saved.');
  const restored=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(restored.chapters[0].title,updated.chapters[0].title);
  assert.equal(restored.projectRevision,updated.projectRevision+2);
  assert.deepEqual(restored.activity.slice(2),updated.activity);
  assert.deepEqual(restored.chapters[0].submissions,updated.chapters[0].submissions);
  assert.deepEqual(restored.chapters[1],updated.chapters[1]);
  await click(a,'Feedback & revisions');
  await enter(a,'input[name=dateFeedbackSent]','31/02/2026');
  await click(a,'Save Changes');
  await has('Check Date Feedback Sent');
  assert.equal(await a.evaluate('document.activeElement.name'),'dateFeedbackSent');
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),restored);
  await click(a,'Back to Chapters');
  await click(a,'Discard changes');
  await click(a,'Add chapter');
  await enter(a,'dialog[aria-labelledby=chapter-intake-title] input','CH99');
  for (const modifiers of [0,8]) {
    await a.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers});
    assert.ok(await a.evaluate("!!document.activeElement.closest('dialog[aria-labelledby=chapter-intake-title]')"));
  }
  await a.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await has('Discard the new chapter details');
  await click(a,'Go back');
  assert.equal(await a.evaluate("document.querySelector('dialog[aria-labelledby=chapter-intake-title] input').value"),'CH99');
  await click(a,'Cancel');
  await click(a,'Discard changes');
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),restored);
  pass('Contextual help keeps draft and undo records a new revision with preserved history');
  await click(a,'Correspondence');await has('Sent correspondence · CH01');
  await enter(a,'#correspondence-preview','Revised unsent email');
  for (const target of ['Dashboard','Compile Manuscript','Close project']) {
    await click(a,target);await has('Discard the unsaved draft');await click(a,'Go back');
    assert.equal(await ev("return d.querySelector('#correspondence-preview').value"),'Revised unsent email');
  }
  await select(0,1);await has('Discard the unsaved draft');await click(a,'Go back');
  await enter(a,q+' section input:not([type])','Unrecorded message');
  await click(a,'Save email draft');await has('Draft · Not sent');
  const savedDraft=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(savedDraft.project.correspondenceDrafts[0].body,'Revised unsent email');
  assert.deepEqual(savedDraft.project.recordLinks,restored.project.recordLinks);
  assert.deepEqual(savedDraft.chapters,restored.chapters);
  await click(a,'Dashboard');await has('Discard the unsaved draft');await click(a,'Discard changes');
  await click(a,'Correspondence');await has('Draft · Not sent');
  assert.equal(await ev("return d.querySelector('#correspondence-preview').value"),'Revised unsent email');
  await click(a,'Delete draft');await has('Delete the saved draft');
  await a.evaluate("document.querySelector('dialog[data-decision] button:last-child').click()");
  await has('Draft deleted.');
  const deletedDraft=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.ok(!Object.hasOwn(deletedDraft.project,'correspondenceDrafts'));
  assert.deepEqual(deletedDraft.project.recordLinks,restored.project.recordLinks);
  assert.deepEqual(deletedDraft.chapters,restored.chapters);
  pass('Draft guards, saved draft, independent unrecorded subject, reopen and deletion');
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
  await waitFor(()=>b.evaluate("document.body.innerText.includes('Currently editing this file: Alpha')"),'visible shared owner');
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
  await b.evaluate("[...document.querySelectorAll('summary')].find(s=>s.textContent.trim()==='Restore from JSON backup')?.click()");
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
  // Windows can create a temporary destination before the restore has committed.
  await waitFor(()=>b.evaluate("document.body.innerText.includes('Project & Help') && document.body.innerText.includes('Publisher readiness')"),'restored dashboard');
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
  for (const target of ['Close project','Dashboard','Cancel']) {
    await click(a,target);
    await waitFor(()=>a.evaluate("document.querySelector('dialog[data-decision]')?.innerText.includes('Discard the unsaved publisher requirements')"),'requirements confirmation');
    assert.equal(await a.evaluate('document.activeElement.innerText'),'Go back');
    await click(a,'Go back');
    assert.equal(await a.evaluate('document.querySelector('+JSON.stringify(textarea)+').value'),'Keep the evidence');
    assert.equal(fs.readFileSync(file,'utf8'),candidate);
  }
  pass('safe-first close, navigation and Cancel retain requirements and disk');
  await click(a,'Cancel');
  await click(a,'Discard changes');
  await waitFor(()=>a.evaluate('!document.querySelector('+JSON.stringify(textarea)+')'),'explicit discard');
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
    await click(a,'Save requirements');
    await waitFor(()=>a.evaluate("document.body.innerText.includes('Retry this exact edit')"),'retry confirmation',7000);
    assert.equal(fs.readFileSync(file,'utf8'),candidate);
    const released=new Promise(resolve=>blocker.once('exit',resolve));
    blocker.stdin.end('\n');
    await released;
    await click(a,'Retry save');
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
    await click(a,'Expand');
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
      await click(a,'Discard changes');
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
      const dir=extraPath;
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
  if (sourceApp) log('sourceApp='+sourceApp);
  if (scenario==='workflow-polish') {
    await workflowPolish();
  } else if (scenario==='gate-materials') {
    await gateMaterials();
  } else if (scenario==='gate-editorial') {
    await gateEditorial();
  } else if (scenario==='drive-readonly') {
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

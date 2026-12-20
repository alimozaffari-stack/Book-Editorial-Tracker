import { ChapterIntake } from '../src/components/ChapterIntake';
import { BackupIntakeView } from '../src/components/BackupIntakeView';
import { chapterCsvTemplate } from '../src/utils/chapterImport';
import { ProjectImportPreview } from '../src/components/ProjectImportPreview';
import { planProjectImport, markProjectFileInspected, updateProjectInspectedRecord } from '../src/domain/projectImportPlan';
import { ProjectRecordLinks } from '../src/components/ProjectRecordLinks';

function ImportFixture() {
  const plan = planProjectImport({ displayLabel: 'A/B', chapterFolders: [{ name: 'C01 Test', stageFolders: [{ name: 'Revision 02', files: [{ relativePath: 'C01/Revision/file.docx', extension: '.docx', sizeBytes: 20, filesystemModifiedAt: '2026-02-01T00:00:00Z' }] }] }] }, [chapter]);
  const inspected = markProjectFileInspected(plan, 'C01/Revision/file.docx', { fileName: 'file.docx', sizeBytes: 20, sha256: 'same-hash', filesystemModifiedAt: '2026-02-01T00:00:00Z' }, { valid: true, errors: [], hash: 'same-hash', size: 20, xmlSizes: {}, calculatedWordCount: 1000, wordCountSource: 'calculated' }, [chapter], 'editor@example.com');
  const [current,setCurrent]=React.useState(inspected);
  const noop=()=>{};
  return <div id="import-fixture" data-date={current.entries[0].record?.effectiveOn}>
    <ProjectImportPreview plan={current} label="Example" chapters={[chapter]} busy={false} progress="" outcome={null}
      onRecordChange={(path,changes)=>setCurrent(updateProjectInspectedRecord(current,path,changes))}
      onToggle={noop} onClassify={noop} onInspect={noop} onCancelInspection={noop} onApply={noop}
      onChangeFolder={noop} onForgetFolder={noop} onViewChapters={noop} onSaveReport={noop} />
  </div>;
}
// Standalone renderer fixture. The callbacks simulate a rejected stale revision.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChapterDetail } from '../src/components/ChapterDetail';
import { createChapter } from '../src/utils/chapterImport';

const chapter = {...createChapter({id:'CH01',title:'Original',contributorName:'Example'}), dateFeedbackReceived:'circa 2025',
  imageListRequirement:'required' as const, requirementChecks:{rights:'required' as const}};
const conflict = async (): Promise<never> => {
  throw {kind:'conflict',current:{...chapter,title:'Successor',dataRevision:2,
    imageListSubmitted:'Yes',imageListRequirement:undefined,requirementChecks:{rights:'complete'}}};
};
const root=createRoot(document.getElementById('root')!);
root.render(
  <ChapterDetail chapter={chapter} initialSection="history" userEmail="Reviewer"
    requirements={[{id:'rights',label:'Figure permissions'}]}
    onClose={()=>{throw Error('Unexpected close');}} onSave={conflict}
    onAppendStageRecord={conflict} onVoidStageRecord={conflict}/>
);

async function probe() {
  const find = (selector:string) => document.querySelector<HTMLElement>(selector);
  const button = (name:string) => Array.from(document.querySelectorAll('button')).find(b=>b.textContent?.trim()===name);
  const until = async (check:()=>unknown, label:string) => {
    for(let i=0;i<100;i++) {
      if(check()) return;
      await new Promise(resolve=>setTimeout(resolve,30));
    }
    throw Error(label);
  };
  const enter = (selector:string,value:string) => {
    const input=find(selector)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    return input as HTMLInputElement;
  };
  await until(()=>button('Record feedback sent'),'chapter');
  button('Record feedback sent')!.click();
  const intake='[aria-labelledby=stage-intake-title]';
  await until(()=>find(intake),'intake');
  enter(intake+' input[type=date]','2026-01-01');
  const email=enter(intake+' input[type=url]','https://example.org/retained');
  const save=button('Save stage record')!;
  const checkTabLoop=()=>{
    save.focus();
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',cancelable:true}));
    const first=document.activeElement;
    if (!(first instanceof HTMLElement) || first===save || !find(intake)?.contains(first)) throw Error('Tab escaped intake');
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,cancelable:true}));
    if (document.activeElement!==save) throw Error('Shift+Tab escaped intake');
  };
  checkTabLoop();
  save.focus();
  save.click();
  await until(()=>find('#conflict-title') && find(intake)?.inert,'conflict suspends intake');
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}));
  await until(()=>!find('#conflict-title') && document.activeElement===save,'Escape restores intake focus');
  if (!email.isConnected || email.value!=='https://example.org/retained' || find(intake)?.inert) throw Error('intake lost');
  checkTabLoop();
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}));
  await until(()=>find('dialog[data-decision]'),'confirm stage exit');
  button('Go back')!.click();
  if (email.value!=='https://example.org/retained') throw Error('stage entry lost');
  find(intake+' footer button')!.click();
  await until(()=>find('dialog[data-decision]'),'confirm cancel');
  button('Discard changes')!.click();
  await until(()=>!find(intake),'explicit cancel');
  button('Finalisation')!.click();
  const list=find('select[name=imageListRequirement]') as HTMLSelectElement;
  const permission=find('select[aria-label="Permissions"]') as HTMLSelectElement;
  await until(()=>list.getClientRects().length,'show image choice');
  list.value='no-images';
  list.dispatchEvent(new Event('change',{bubbles:true}));
  await until(()=>permission.value==='not-applicable','draft exclusion');
  button('Chapter details')!.click();
  await until(()=>find('#chapter-form input[name=title]')?.getClientRects().length,'details');
  const legacy=find('input[name=dateFeedbackReceived]') as HTMLInputElement;
  if (legacy.value!=='circa 2025' || legacy.hasAttribute('aria-invalid')) throw Error('legacy date mislabelled');
  const title=enter('#chapter-form input[name=title]','Draft');
  for (const action of ['Return to draft','Discard draft and reload']) {
    title.focus();
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,cancelable:true}));
    await until(()=>button(action),action);
    button(action)!.click();
    await until(()=>!find('#conflict-title') && document.activeElement===title,'restore field after '+action);
    if (title.value!==(action==='Return to draft'?'Draft':'Successor')) throw Error('wrong value after '+action);
    if (action==='Return to draft' && list.value!=='no-images') throw Error('lost linked draft');
  }
  if (permission.value!=='complete' || list.value!=='') throw Error('discarded defaults altered successor decisions');
  console.log('PASS conflict preserves linked draft on return and successor decisions on reload');
  root.render(<ImportFixture/>);
  const selector='#import-fixture input[placeholder="DD/MM/YYYY"]';
  await until(()=>find(selector),'import preview date');
  const date=enter(selector,'31/02/2026');
  await until(()=>date.getAttribute('aria-invalid')==='true' && find('#import-fixture')?.textContent?.includes('Confirm a valid date'),'invalid import date');
  enter(selector,'29/02/2024');
  await until(()=>find('#import-fixture')?.dataset.date==='2024-02-29' && !date.hasAttribute('aria-invalid'),'valid import date');
  console.log('PASS mounted import, invalid date and leap day, legacy text and stage Escape');
  const records=(editable:boolean)=><ProjectRecordLinks links={[]} revision={1} editable={editable} onSave={conflict}/>;
  root.render(records(true));
  await until(()=>button('Add record'),'links');
  button('Add record')!.click();
  await until(()=>find('form input'),'link form');
  const label=enter('form input','Editor note');
  await until(()=>find('form[data-review-dirty=true]'),'dirty link');
  root.render(records(false));
  await until(()=>label.isConnected && label.matches(':disabled') && label.value==='Editor note','frozen record');
  button('Close draft')!.click();
  await until(()=>button('Go back'),'confirm discard');
  button('Go back')!.click();
  if (!label.isConnected || label.value!=='Editor note') throw Error('lost link');
  console.log('PASS record link retained after editing access lost');
  const unavailable = async ():Promise<never>=>{throw Error('Simulated write refusal');};
  root.render(<ChapterIntake existingChapters={[]} onCreate={unavailable}/>);
  await until(()=>button('Add chapter'),'chapter intake');
  button('Add chapter')!.click();
  await until(()=>find('dialog[open] input'),'chapter form');
  for (const [index,text] of ['CH99','Draft','Author'].entries()) {
    const field=document.querySelectorAll('dialog[open] input')[index];
    field.id='trial'+index;
    enter('#trial'+index,text);
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  find('dialog[open] footer button:last-child')?.click();
  if (!find('dialog[open] footer')) Array.from(document.querySelectorAll<HTMLButtonElement>('dialog[open] button')).at(-1)!.click();
  await until(()=>document.body.innerText.includes('project file is available and writable'),'manual write refusal');
  root.render(<BackupIntakeView chapters={[]} project={null} onCreate={unavailable} onApplyProject={unavailable}
    onSaveHistory={unavailable} onExport={unavailable} onViewChapters={()=>{}} userEmail="Reviewer" canEdit/>);
  await until(()=>find('input[type=file].hidden'),'backup import');
  const csv=find('input[type=file].hidden') as HTMLInputElement;
  const transfer=new DataTransfer();
  transfer.items.add(new File([chapterCsvTemplate],'trial.csv'));
  csv.dataset.kind='csv';
  csv.files=transfer.files;
  csv.dispatchEvent(new Event('change',{bubbles:true}));
  await until(()=>button('Add 1 new chapter'),'import confirmation');
  button('Add 1 new chapter')!.click();
  await until(()=>document.body.innerText.includes('project folder is available and writable'),'import write refusal');
  console.log('PASS manual and import file-availability guidance');
}
probe().then(()=>{document.title='PASS';},e=>{document.title='FAIL '+String(e);});

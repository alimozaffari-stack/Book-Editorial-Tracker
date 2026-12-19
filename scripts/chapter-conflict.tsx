// Standalone renderer fixture. The callbacks simulate a rejected stale revision.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChapterDetail } from '../src/components/ChapterDetail';
import { createChapter } from '../src/utils/chapterImport';

const chapter = createChapter({id:'CH01',title:'Original',contributorName:'Example'});
const conflict = async (): Promise<never> => {
  throw {kind:'conflict',current:{...chapter,title:'Successor',dataRevision:2}};
};
createRoot(document.getElementById('root')!).render(
  <ChapterDetail chapter={chapter} initialSection="history" userEmail="Reviewer"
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
  find(intake+' footer button')!.click();
  await until(()=>!find(intake),'explicit cancel');
  button('Chapter details')!.click();
  await until(()=>find('#chapter-form input[name=title]')?.getClientRects().length,'details');
  const title=enter('#chapter-form input[name=title]','Draft');
  for (const action of ['Return to draft','Discard draft and reload']) {
    title.focus();
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,cancelable:true}));
    await until(()=>button(action),action);
    button(action)!.click();
    await until(()=>!find('#conflict-title') && document.activeElement===title,'restore field after '+action);
    if (title.value!==(action==='Return to draft'?'Draft':'Successor')) throw Error('wrong value after '+action);
  }
}
probe().then(()=>{document.title='PASS';},e=>{document.title='FAIL '+String(e);});

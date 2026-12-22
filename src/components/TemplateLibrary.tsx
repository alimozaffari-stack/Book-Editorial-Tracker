import { useEffect, useState } from 'react';

export type Template = { name: string; bytes?: Uint8Array; preview?: WordTemplatePreview; error?: string };
type Version = { name: string; id: string; added: number };
type Index = { entries: Version[]; preferred?: string; mapped?: boolean };

async function library<T>(book: string, write: boolean, action: (store: IDBObjectStore, index: Index, finish: (value:T)=>void)=>void) {
  const db = await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('tracker-word-templates',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('versions');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  try {
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction('versions',write?'readwrite':'readonly');
      const store=tx.objectStore('versions');
      let result:T;
      const req=store.get([book,'index']);
      req.onsuccess=()=>{
        const index:Index=req.result ?? {entries:[]};
        action(store,index,value=>{result=value;});
        if(write)store.put(index,[book,'index']);
      };
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

async function fingerprint(bytes:Uint8Array) {
  const hash=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}

export function TemplateLibrary({book,selected,choose,working,setLoading,mapped}:{
  book:string; mapped:boolean; selected:Template|null; choose:(template:Template|null,mapped?:boolean)=>void;
  working:boolean; setLoading:(value:boolean)=>void;
}) {
  const [index,setIndex]=useState<Index>({entries:[]});
  const [message,setMessage]=useState('');
  const [picked,setPicked]=useState('');
  const [remove,setRemove]=useState('');
  async function load(entry:Version) {
    const bytes=await library<Uint8Array>(book,false,(store,_,finish)=>{
      const req=store.get([book,entry.id]);req.onsuccess=()=>finish(req.result);
    });
    if(!bytes || await fingerprint(bytes)!==entry.id)throw new Error('Changed template');
    const preview=await window.editorialTracker!.previewWordTemplate(bytes);
    return {name:entry.name,bytes,preview};
  }
  useEffect(()=>{
    let live=true;
    setLoading(true);
    void (async()=>{
      try {
        const list=await library<Index>(book,false,(_,idx,finish)=>finish(idx));
        if(!live)return;
        setIndex(list);
        const entry=list.entries.find(e=>e.id===list.preferred);
        if(entry) {
          const template=await load(entry);
          if(live){setPicked(entry.id);choose(template,list.mapped);}
        } else if(list.preferred) {
          throw new Error('Missing default');
        }
      } catch {
        if(live)choose({name:'Saved template',error:'Could not load the local default.'});
      } finally {if(live)setLoading(false);}
    })();
    return ()=>{live=false;};
  },[book]);
  async function act(operation:'add'|'default'|'clear'|'use'|'remove') {
    setLoading(true);
    setRemove('');
    try {
      if(operation==='remove'){
        const list=await library<Index>(book,true,(store,idx,finish)=>{
          idx.entries=idx.entries.filter(entry=>entry.id!==picked);
          if(idx.preferred===picked){idx.preferred=undefined;idx.mapped=false;}
          store.delete([book,picked]);
          finish(idx);
        });
        setIndex(list);setPicked('');setMessage('Local version removed. The current export selection and original file are unchanged.');
        return;
      }
      if(operation==='use'){
        const entry=index.entries.find(e=>e.id===picked);
        if(!entry)throw new Error();
        choose(await load(entry),entry.id===index.preferred && index.mapped);setMessage('Selected '+entry.name+'.');return;
      }
      const id=operation==='clear'?'':await fingerprint(selected!.bytes!);
      const list=await library<Index>(book,true,(store,idx,finish)=>{
        if(id && !idx.entries.some(e=>e.id===id)){
          store.add(selected!.bytes,[book,id]);
          idx.entries.unshift({id,added:Date.now(),name:selected!.name});
        }
        if(operation!=='add'){idx.preferred=id;idx.mapped=Boolean(id && mapped);}
        finish(idx);
      });
      setIndex(list);setPicked(id);
      setMessage(operation==='clear'?'Default cleared. Versions retained.':operation==='add'?'Version available in this library.':'Selected template saved as default for this book.');
    } catch {
      if(operation==='use')choose({name:'Saved template',error:'Could not verify this version.'});
      setMessage('Could not use this version. Check available storage or select the original again.');
    }
    finally {setLoading(false);}
  }
  const ready=Boolean(selected?.preview && selected.bytes);
  return <fieldset disabled={working} className="mt-3 space-y-2 border-t pt-3 text-sm">
    <legend className="font-semibold">This book’s templates on this device</legend>
    <p>Choose a replacement and save it as default. Earlier versions stay available. Templates are stored in this app profile, outside the book.</p>
    <div className="flex flex-wrap gap-3">
      <button type="button" disabled={!ready} onClick={()=>void act('add')} className="underline">Add version</button>
      <button type="button" disabled={!ready} onClick={()=>void act('default')} className="underline">Set selected template as default</button>
      {index.preferred && <button type="button" onClick={()=>void act('clear')} className="underline">Clear default</button>}
    </div>
    {index.entries.length>0 && <div className="flex flex-wrap gap-2">
      <select aria-label="Saved template versions" className="max-w-full rounded border p-1" value={picked} onChange={e=>{setPicked(e.target.value);setRemove('');}}>
        <option value="">Choose a saved version</option>
        {index.entries.map(e=><option value={e.id} key={e.id}>{e.id===index.preferred?'Default · ':''}{e.name} · {new Date(e.added).toLocaleString()} · {e.id.slice(0,8)}</option>)}
      </select>
      <button type="button" disabled={!picked} className="underline" onClick={()=>void act('use')}>Use this version</button>
      {picked && (remove===picked ? <div className="flex flex-wrap gap-2">
        <span>Remove this saved copy and its default setting from this device?</span>
        <button type="button" onClick={()=>setRemove('')} className="underline">Keep version</button>
        <button type="button" onClick={()=>void act('remove')} className="text-red-800 underline">Confirm removal</button>
      </div> : <button type="button" className="underline" onClick={()=>setRemove(picked)}>Remove saved version</button>)}
    </div>}
    {message && <p role="status">{message}</p>}
  </fieldset>;
}

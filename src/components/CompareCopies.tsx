import { QuickHelp } from './ProjectHelpView';
import { useRef, useState } from 'react';
import { compareCopies, readCopy, recordChanges, type CopySource, type Difference } from '../domain/compareCopies';

const button = 'rounded-md border border-gray-300 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const fieldNames: Record<string,string> = {
  submissions:'Stage history', materials:'Figures, tables and permissions',
  contributorDeclarations:'Contributor declarations', proofCycles:'Proofs and sign-offs',
  publisherManuscriptAcceptance:'Publisher acceptance', publisherEvents:'Publisher decisions',
  correspondenceDrafts:'Saved email drafts (not sent)',
  recordLinks:'Project links and correspondence', production:'Production clearance and approvals',
};

function humanLabel(field:string) {
  return Object.hasOwn(fieldNames,field) ? fieldNames[field] : field.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
}
const technical = /(?:^id$|Id$|Ids$| IDs$|[Ss]ha256|[Hh]ash$)/;
function describe(value:unknown):string {
  if (value === undefined) return 'Absent';
  if (value === null) return 'No value';
  if (value === '') return 'Empty text';
  if (Array.isArray(value)) return value.map(describe).join('\n\n') || 'No entries';
  if (typeof value !== 'object') return String(value);
  return Object.entries(value).filter(([key])=>!technical.test(key))
    .map(([key,v])=>humanLabel(key)+' · '+describe(v)).join('\n') || 'See exact values';
}

function Snapshot({source,side}: {source:CopySource;side:string}) {
  const {file,name,bytes,hash} = source;
  return <div className="min-w-0 rounded-lg border p-3">
    <h3 className="font-semibold">{side} · {name}</h3>
    <p>{file.project.name} · Revision {file.projectRevision}</p>
    <p>{file.savedBy} · {new Date(file.savedAt).toLocaleString('en-AU')}</p>
    <p>{file.chapters.length} chapters · {file.activity.length} events · {bytes.toLocaleString()} bytes</p>
    <details><summary>File details</summary><p className="mt-2 text-xs">Project ID · {file.project.generationId}</p>
    <p className="mt-1 font-mono text-xs">SHA-256 · {hash}</p></details>
  </div>;
}

function Value({value,side,field}: {value:unknown;side:string;field:string}) {
  const [page,setPage] = useState(0);
  const [exact,setExact] = useState(false);
  const text = exact ? JSON.stringify(value,null,2) ?? 'Absent' : technical.test(field) ? 'Identifier · see exact values' : describe(value);
  const size = 8000;
  const pages = Math.ceil(text.length/size);
  return <div className="min-w-0">
    <strong>Copy {side}</strong>
    <button type="button" className="ml-3 text-accent underline" onClick={()=>{setExact(!exact);setPage(0);}}>{exact ? 'Show summary' : 'Show exact values'}</button>
    <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap rounded border p-2 text-xs">{text.slice(page*size,(page+1)*size)}</pre>
    {pages>1 && <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
      {page+1} / {pages}
      <button type="button" className={button} disabled={page+1===pages} onClick={()=>setPage(page+1)}>Next</button>
    </div>}
  </div>;
}

function Values({change}: {change:Difference}) {
  return <div className="mt-2 grid gap-3 sm:grid-cols-2">
    <Value field={change.field} value={change.left} side="A"/><Value field={change.field} value={change.right} side="B"/>
  </div>;
}

function FieldChange({change}: {change:Difference}) {
  const [open,setOpen] = useState(false);
  const {field} = change;
  const records = open && recordChanges(change);
  const label = humanLabel(field);
  return <details className="border-t py-2" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium text-accent">{label}</summary>
    {open && (records ? records.map((record,i)=><div key={i} className="mt-3 border-l-2 pl-3">
      <p className="font-semibold">{record.title.split(' · ')[0]}</p>
      {record.title.includes(' · ') && <details><summary>Record identifier</summary>{record.title}</details>}
      {record.differences.map(item=><div key={item.field} className="mt-2">
        <p>{humanLabel(item.field)}</p>
        <Values change={item}/>
      </div>)}
    </div>) : <Values change={change}/>)}
  </details>;
}

type Comparison = ReturnType<typeof compareCopies> & {a:CopySource;b:CopySource};
export function CompareCopies({ landing = false }: { landing?: boolean } = {}) {
  const inputs = useRef<HTMLFieldSetElement>(null);
  const [left,setLeft] = useState<File|null>(null);
  const [right,setRight] = useState<File|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [result,setResult] = useState<Comparison|null>(null);
  function clearResult() { setError(''); setResult(null); }
  async function compare() {
    if (busy || !left || !right) return;
    clearResult();
    setBusy(true);
    let source = 'Copy A';
    try {
      const a = await readCopy(left);
      source = 'Copy B';
      const b = await readCopy(right);
      source = 'Comparison';
      setResult({a,b,...compareCopies(a.file,b.file)});
    } catch (e) {
      const reason = e instanceof SyntaxError ? 'Invalid JSON.' : e instanceof Error ? e.message : 'Could not read file.';
      setError(source+' · '+reason);
    } finally { setBusy(false); }
  }
  return <details name={landing ? 'book-projects' : undefined} className={landing ? 'text-sm [overflow-wrap:anywhere]' : 'mt-5 rounded-xl border border-slate-200 bg-white p-4 text-sm [overflow-wrap:anywhere]'}>
    <summary className={landing ? undefined : 'cursor-pointer text-base font-semibold text-accent'}>Compare project copies</summary>
    <QuickHelp topic="compare project copies" />
    <p className="my-3">Choose two saved .betp.json files from the same book. This reads snapshots only. It does not open a book for editing, acquire locks, merge changes or inspect linked documents.</p>
    <fieldset ref={inputs} disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label className="min-w-0 font-medium">Copy A<input type="file" accept=".json" className="mt-1 block w-full" onChange={e=>{clearResult();setLeft(e.target.files?.[0] ?? null);}} /></label>
      <label className="min-w-0 font-medium">Copy B<input type="file" accept=".json" className="mt-1 block w-full" onChange={e=>{clearResult();setRight(e.target.files?.[0] ?? null);}} /></label>
    </fieldset>
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy || !left || !right} className="rounded-md bg-accent px-4 py-2 font-semibold text-white disabled:opacity-50" onClick={compare}>{busy?'Reading…':'Compare copies'}</button>
      <button type="button" disabled={busy} className={button} onClick={()=>{
        inputs.current?.querySelectorAll('input').forEach(input=>{input.value='';});
        setLeft(null);setRight(null);clearResult();
      }}>Clear comparison</button>
    </div>
    {error && <p role="alert" className="mt-3 text-red-800">{error}</p>}
    {result && <div className="mt-4 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2"><Snapshot side="A" source={result.a}/><Snapshot side="B" source={result.b}/></div>
      <p role="status" className="font-semibold">{!result.groups.length ?
        result.a.hash===result.b.hash ? 'Byte-identical snapshots.' : 'Same parsed values, different file bytes.' :
        'Chapters · '+result.onlyA+' only in A · '+result.onlyB+' only in B · '+result.changed+' changed'}</p>
      {result.groups.length>0 && <p>Expand a field to compare its saved values. A higher revision or later timestamp alone cannot establish which changes to keep.</p>}
      {result.groups.map((group,i)=><section key={i}>
        <h3 className="mb-2 font-semibold">{group.title}</h3>
        {group.differences.map(change=><FieldChange key={change.field} change={change}/>)}
      </section>)}
    </div>}
  </details>;
}

import { MAX_PORTABLE_PROJECT_BYTES, validatePortableProjectFile, hashPortableProjectContents,
  type PortableProjectFile } from '../storage/projectFileFormat';

export interface CopySource {
  name: string;
  bytes: number;
  hash: string;
  file: PortableProjectFile;
}

export async function readCopy(input: File): Promise<CopySource> {
  if (!/\.betp\.json$/i.test(input.name)) throw Error('Choose a saved .betp.json project, not a backup or lock.');
  if (input.size > MAX_PORTABLE_PROJECT_BYTES) throw Error('This project exceeds 25 MiB.');
  const bytes = await input.arrayBuffer();
  if (bytes.byteLength !== input.size) throw Error('File size changed. Select the file again.');
  const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const file = JSON.parse(text.replace(/^\uFEFF/, ''));
  // Validate with the normal reader but compare the stored fields, including
  // fields that would otherwise be normalised or omitted during a save.
  validatePortableProjectFile(file);
  return {name:input.name,bytes:input.size,hash:await hashPortableProjectContents(text),file};
}

export interface Difference { field: string; left: unknown; right: unknown }
export interface ChangeGroup { title: string; differences: Difference[] }

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key =>
    Object.hasOwn(b,key) && same(Reflect.get(a,key),Reflect.get(b,key)));
}

function fields(left: object, right: object) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  const changes: Difference[] = [];
  for (const field of keys) {
    const a = Object.hasOwn(left,field) ? Reflect.get(left,field) : undefined;
    const b = Object.hasOwn(right,field) ? Reflect.get(right,field) : undefined;
    if (!same(a,b)) changes.push({field,left:a,right:b});
  }
  return changes;
}

function roster(file: PortableProjectFile) {
  const map = new Map(file.chapters.map(chapter => [chapter.id, chapter]));
  if (map.size !== file.chapters.length || [...map.keys()].some(id => !id.trim()))
    throw Error('Missing or duplicate chapter ID. Cannot match chapters safely.');
  return map;
}

export function compareCopies(left: PortableProjectFile, right: PortableProjectFile) {
  if (!left.project.generationId || left.project.generationId !== right.project.generationId)
    throw Error('Different project generations. Select two copies from the same book.');
  const a = roster(left), b = roster(right);
  const groups: ChangeGroup[] = [];
  const {chapters: ca, project: pa, activity: aa, ...metaA} = left;
  const {chapters: cb, project: pb, activity: ab, ...metaB} = right;
  const metadata = fields(metaA,metaB);
  const project = fields(pa,pb);
  if (metadata.length) groups.push({title:'Save details',differences:metadata});
  if (project.length) groups.push({title:'Project records',differences:project});
  const orderA = ca.filter(c=>b.has(c.id)).map(c=>c.id);
  const orderB = cb.filter(c=>a.has(c.id)).map(c=>c.id);
  if (!same(orderA,orderB)) groups.push({title:'Chapter order',differences:[
    {field:'Shared chapter IDs',left:orderA,right:orderB}]});
  let onlyA = 0, onlyB = 0, changed = 0;
  for (const id of new Set([...a.keys(),...b.keys()])) {
    const first = a.get(id), second = b.get(id);
    if (!first || !second) {
      if (first) onlyA++; else onlyB++;
      groups.push({title:id+' · Only in '+(first?'A':'B')+' · '+(first ?? second)!.title,
        differences:[{field:'Chapter',left:first,right:second}]});
    } else {
      const differences = fields(first,second);
      if (differences.length) {
        changed++;
        groups.push({title:id+' · '+first.title,differences});
      }
    }
  }
  if (!same(aa,ab)) {
    // Omit common runs at both ends of the chronological record.
    let start=0, endA=aa.length, endB=ab.length;
    while (start<endA && start<endB && same(aa[start],ab[start])) start++;
    while (endA>start && endB>start && same(aa[endA-1],ab[endB-1])) { endA--; endB--; }
    groups.push({title:'Activity history',differences:[{field:'Records from position '+(start+1)+' through the last difference',
      left:aa.slice(start,endA),right:ab.slice(start,endB)}]});
  }
  return {groups,onlyA,onlyB,changed};
}

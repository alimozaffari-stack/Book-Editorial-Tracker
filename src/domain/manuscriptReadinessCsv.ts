import { Chapter, ProjectState } from '../types';
import { parseRows } from '../utils/chapterImport';
import { isSafeChapterMetadata, isSafeHistorySource } from './chapterValidation';
import { isPublisherEligible } from './manuscriptCompiler';

const columns=['format_version','project_id','chapter_id','contributor_name','readiness','chapter_file','file_sha256'];
export const readinessTemplate=columns.join(',')+'\n';
export type ReadinessRow={line:number; id:string; chapter?:Chapter; changes?:Partial<Chapter>; outcome:'invalid'|'conflict'|'unchanged'|'update'; details:string};
const quote=(value:string)=>`"${value.replaceAll('"','""')}"`;
export function exportReadiness(project:ProjectState,chapters:Chapter[]):string {
  return readinessTemplate+chapters.filter(c=>c.manuscriptReadiness || c.manuscriptReadyFile).map(c=>['1',project.generationId,c.id,c.contributorName,c.manuscriptReadiness??'',c.manuscriptReadyFile??'',c.manuscriptReadyFileSha256??''].map(quote).join(',')).join('\n')+'\n';
}
export function planReadiness(csv:string,project:ProjectState,chapters:Chapter[]):ReadinessRow[] {
  let quoted=false,start=true,closed=false,bad=false;
  for(let i=0;i<csv.length;i++){const c=csv[i]; if(quoted){if(c==='"'&&csv[i+1]==='"')i++; else if(c==='"'){quoted=false;closed=true;}}else if(c==='"'){if(!start||closed)bad=true;else{quoted=true;start=false;}}else if(c===','||c==='\r'||c==='\n'){start=true;closed=false;}else{if(closed&&c!==' '&&c!=='\t')bad=true;if(c!==' '&&c!=='\t')start=false;}}
  if(quoted||bad)return [{line:1,id:'',outcome:'invalid',details:'Malformed CSV quoting.'}];
  const rows=parseRows(csv), header=rows[0]??[];
  if(header.length!==columns.length||header.some((v,i)=>v!==columns[i]))return [{line:1,id:'',outcome:'invalid',details:'Expected exact version 1 readiness headers.'}];
  const counts=new Map<string,number>(); for(const cells of rows.slice(1)){const id=(cells[2]??'').trim().toLowerCase(); counts.set(id,(counts.get(id)??0)+1);}
  return rows.slice(1).map((cells,i)=>{
    const [version,pid,id,contributor,status,file,sha]=cells; const result:ReadinessRow={line:i+2,id:id??'',outcome:'invalid',details:''};
    const fail=(details:string,outcome:'invalid'|'conflict'='invalid')=>({...result,details,outcome});
    if(cells.length!==columns.length||version!=='1'||pid!==project.generationId)return fail('Column count, version or project identity does not match.');
    if(!id?.trim()||!contributor?.trim()||counts.get(id.trim().toLowerCase())!==1)return fail('Missing or duplicate chapter ID.');
    const found=chapters.filter(c=>c.id.trim().toLowerCase()===id.trim().toLowerCase());
    if(found.length!==1||found[0].contributorName.trim().toLowerCase()!==contributor.trim().toLowerCase())return fail('Chapter ID and contributor do not identify one current chapter.','conflict');
    const chapter=found[0]; result.chapter=chapter;
    if(!['','ready','not-ready'].includes(status))return fail('Readiness must be ready, not-ready or blank.');
    if(file&&(!isSafeHistorySource(file)||!/\.docx$/i.test(file.trim())))return fail('Chapter file must be a safe HTTPS or project-relative .docx reference.');
    if(sha&&!/^[a-f0-9]{64}$/i.test(sha))return fail('File SHA-256 must be 64 hexadecimal characters.');
    const effectiveReadiness = (status || chapter.manuscriptReadiness || undefined) as Chapter['manuscriptReadiness'];
    if (file && !isPublisherEligible({ ...chapter, manuscriptReadiness: effectiveReadiness }) && effectiveReadiness !== 'ready') return fail('A chapter file requires Ready or a settled contributor chapter.');
    const changes:Partial<Chapter>={};
    for(const [key,value] of [['manuscriptReadiness',status],['manuscriptReadyFile',file],['manuscriptReadyFileSha256',sha]] as const){if(!value)continue; const previous=chapter[key]??''; if(previous&&previous!==value)return fail(`${key} already has a different value; edit the chapter manually.`,'conflict'); if(!previous)(changes as Record<string,string>)[key]=value;}
    if(status==='not-ready'&&chapter.manuscriptReadyFile)return fail('Existing file conflicts with not-ready.','conflict');
    if(!isSafeChapterMetadata({...chapter,...changes}))return fail('A file reference and its SHA-256 must be supplied together for a ready chapter.');
    return {...result,changes,outcome:Object.keys(changes).length?'update':'unchanged',details:Object.keys(changes).length?Object.entries(changes).map(([k,v])=>`${k}: (unknown) → ${v}`).join('; '):'No changes.'};
  });
}

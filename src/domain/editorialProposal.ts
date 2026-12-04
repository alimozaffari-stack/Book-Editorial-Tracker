import type {Chapter} from '../types';

type Field = 'editorialNextAction' | 'manuscriptReadiness' | 'editorialActionNote';
export interface ProposalRow {
  chapter: Chapter;
  field: Field;
  value: string;
  evidence: string;
  outcome: 'update' | 'unchanged' | 'conflict' | 'notice';
}
function record(value: unknown, keys: string[]): Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).some(k=>!keys.includes(k)) || keys.some(k=>!(k in value))) {
    throw new Error('Unexpected or missing proposal field.');
  }
  return value as Record<string,unknown>;
}
const actions = ['abstract','initial-manuscript','send-feedback','revision','editor-update','content-review'];

export function planProposal(input: unknown, projectId: string, chapters: Chapter[]): ProposalRow[] {
  const header = record(input,['version','projectId','entries']);
  if (header.version!==1 || !projectId || header.projectId!==projectId || !Array.isArray(header.entries) ||
      !header.entries.length || header.entries.length>2000) throw new Error('Check the proposal version, project identity and row count.');
  const seen = new Set<string>();
  return header.entries.map((entry):ProposalRow=>{
    const {id,contributor,field,value,evidence} = record(entry,['id','contributor','field','value','evidence']);
    const matches = chapters.filter(ch=>ch.id===id);
    if (matches.length!==1 || !contributor || matches[0].contributorName!==contributor) throw new Error('Unmatched or ambiguous chapter identity.');
    if (typeof value!=='string' || typeof evidence!=='string' || !evidence.trim() || evidence.length>2000 ||
        !(field==='editorialNextAction' && actions.includes(value) || field==='manuscriptReadiness' && value==='ready' || field==='editorialActionNote' && value.trim()!=='' && value.length<=2000)) {
      throw new Error('Unsupported proposal or missing evidence.');
    }
    const key = JSON.stringify([id,field]);
    if (seen.has(key)) throw new Error('Duplicate chapter and field.');
    seen.add(key);
    const chapter = matches[0];
    const previous = chapter[field];
    const suitable = field==='editorialActionNote' ? chapter.editorialWorkScope==='introduction' : chapter.editorialWorkScope==='contributor' && (field==='manuscriptReadiness' ?
      chapter.editorialWorkStatus==='settled' : chapter.editorialWorkStatus==='open');
    const noteConflict = field==='editorialNextAction' && chapter.editorialActionNote!==undefined && chapter.editorialActionNote!==evidence;
    const missingNote = field==='editorialNextAction' && chapter.editorialActionNote===undefined;
    const outcome = !suitable || noteConflict ? 'conflict' : previous===value && !missingNote ? 'unchanged' :
      previous===undefined || previous===value ? 'update' : 'conflict';
    return {chapter,field,value,evidence,outcome};
  });
}

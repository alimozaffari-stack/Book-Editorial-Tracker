import { Chapter, HistoryResolution, ProjectState } from '../types';
import { parseRows } from '../utils/chapterImport';
import { isCalendarDate, isSafeHistorySource } from './chapterValidation';

const columns = ['format_version','project_id','chapter_id','contributor_name','stage','status','date','evidence'];
const mapping = {
  'initial-manuscript': ['initialChapterSubmission','initialChapterDate'],
  'feedback-sent': ['feedbackSent','dateFeedbackSent'],
  'revision-01': ['revision01Submitted','dateRevision01Submitted'],
  'final-manuscript': ['manuscriptSubmission','manuscriptSubmissionDate'],
  'publisher-submission': ['publisherSubmission','publisherSubmissionDate'],
  'typeset-submission': ['typesetSubmission','typesetSubmissionDate'],
} as const;
type Stage = keyof typeof mapping;
export type HistoryRow = { line: number; id: string; stage: string; status: string; date: string; evidence: string; outcome: 'update'|'unchanged'|'conflict'|'invalid'|'review'; details: string[]; chapter?: Chapter; changes?: Partial<Chapter>; resolution?: Pick<HistoryResolution, 'field' | 'source'> };
const escape = (s: string) => `"${s.replaceAll('"','""')}"`;
export const historyTemplate = columns.join(',') + '\n';
/** Export is limited to legacy status/date fields and feedback evidence; stage records remain in the project backup. */
export function exportHistory(project: ProjectState, chapters: Chapter[]): string {
  const rows: string[][] = [];
  for (const chapter of chapters) for (const [stage, fields] of Object.entries(mapping)) {
    const [statusKey, dateKey] = fields;
    const status = String(chapter[statusKey] ?? '').trim();
    const date = String(chapter[dateKey] ?? '').trim();
    const historySource = [...(chapter.historyResolutions ?? [])].reverse().find(item => item.field === statusKey)?.source ?? '';
    const evidence = stage === 'feedback-sent' ? chapter.feedbackLink || historySource : historySource;
    if (status || date || evidence) rows.push(['1', project.generationId, chapter.id, chapter.contributorName, stage, status, date, evidence]);
  }
  return historyTemplate + rows.map(row => row.map(escape).join(',')).join('\n') + (rows.length ? '\n' : '');
}
export function planHistory(csv: string, project: ProjectState, chapters: Chapter[]): HistoryRow[] {
  let quoted = false, atStart = true, closed = false, malformed = false;
  for (let i = 0; i < csv.length; i++) { const c = csv[i]; if (quoted) { if (c === '"' && csv[i+1] === '"') i++; else if (c === '"') { quoted = false; closed = true; } } else if (c === '"') { if (!atStart || closed) malformed = true; else { quoted = true; atStart = false; } } else if (c === ',' || c === '\r' || c === '\n') { atStart = true; closed = false; } else { if (closed && c !== ' ' && c !== '\t') malformed = true; if (c !== ' ' && c !== '\t') atStart = false; } }
  if (quoted || malformed) return [{line: 1,id:'',stage:'',status:'',date:'',evidence:'',outcome:'invalid',details:['Malformed CSV quoting.']}];
  const rows = parseRows(csv); const headers = rows[0] ?? [];
  if (headers.length !== columns.length || headers.some((h, i) => h !== columns[i])) return [{line: 1,id:'',stage:'',status:'',date:'',evidence:'',outcome:'invalid',details:['Expected the exact version 1 history headers; unsupported, missing, reordered or duplicate headers are rejected.']}];
  const counts = new Map<string, number>();
  for (const cells of rows.slice(1)) { const key = `${(cells[2] ?? '').toLowerCase()}|${cells[4] ?? ''}`; counts.set(key, (counts.get(key) ?? 0) + 1); }
  return rows.slice(1).map((cells, i) => {
    const [version, projectId, id, contributor, stage, statusRaw, date, evidence] = cells;
    const result: HistoryRow = {line:i+2,id:id ?? '',stage:stage ?? '',status:statusRaw ?? '',date:date ?? '',evidence:evidence ?? '',outcome:'invalid',details:[]};
    const fail = (message: string, outcome: 'invalid'|'conflict' = 'invalid') => { result.outcome=outcome; result.details.push(message); return result; };
    if (cells.length !== columns.length) return fail('Column count does not match header.');
    if (version !== '1' || projectId !== project.generationId) return fail('Version or project identity does not match.');
    if (!id || !contributor || !Object.hasOwn(mapping, stage)) return fail('Chapter, contributor and supported stage are required.');
    if ((counts.get(`${id.toLowerCase()}|${stage}`) ?? 0) !== 1) return fail('Duplicate chapter and stage.');
    const matches = chapters.filter(c => c.id.trim().toLowerCase() === id.trim().toLowerCase());
    if (matches.length !== 1 || matches[0].contributorName.trim().toLowerCase() !== contributor.trim().toLowerCase()) return fail('Chapter ID and contributor do not identify one current chapter.', 'conflict');
    const chapter = matches[0]; result.chapter = chapter;
    const status = statusRaw.toLowerCase();
    if (!['','yes','no'].includes(status)) return fail('Status must be Yes, No or blank.');
    if (date && (!isCalendarDate(date) || status !== 'yes')) return fail('A date requires Yes and a valid YYYY-MM-DD date.');
    if (evidence && (status !== 'yes' || !isSafeHistorySource(evidence))) return fail('Evidence requires Yes and an HTTPS or project-relative reference.');
    const recordStage = stage === 'revision-01' ? 'revision' : stage;
    const active = (chapter.submissions ?? []).filter(record => record.state === 'active' && record.stage === recordStage && (recordStage !== 'revision' || record.roundNumber === 1) && (recordStage !== 'feedback-sent' || record.roundNumber === 0));
    if (active.length > 1 || (active.length && (status === 'no' || (date && active[0].effectiveOn !== date) || (evidence && active[0].sourceRelativePath && active[0].sourceRelativePath !== evidence)))) return fail('Incoming values conflict with existing stage history.', 'conflict');
    const [statusKey,dateKey] = mapping[stage as Stage];
    const priorSource = [...(chapter.historyResolutions ?? [])].reverse().find(item => item.field === statusKey)?.source;
    const isReview = status === 'yes' && String(chapter[statusKey] ?? '').trim().toLowerCase() === 'no';
    if (isReview && !evidence) return fail('A source reference is required to review a No to Yes change.', 'conflict');
    if (stage !== 'feedback-sent' && evidence && !isReview && priorSource !== evidence) return fail('Evidence for this stage can only be recorded with a reviewed No to Yes resolution.', 'conflict');
    const fields: Array<[keyof Chapter,string]> = [[statusKey, status ? status === 'yes' ? 'Yes' : 'No' : ''], [dateKey,date]];
    if (stage === 'feedback-sent') fields.push(['feedbackLink', evidence]);
    const changes: Partial<Chapter> = {};
    for (const [key, value] of fields) {
      if (!value) continue;
      const current = String(chapter[key] ?? '').trim();
      if (current && current.toLowerCase() !== value.toLowerCase()) {
        if (key === statusKey && isReview) { (changes as Record<string, unknown>)[key] = value; result.resolution = { field: statusKey as HistoryResolution['field'], source: evidence }; }
        else return fail(`${key}: current ${current}; incoming ${value}. Resolve manually.`, 'conflict');
      } else if (!current) (changes as Record<string, unknown>)[key] = value;
      result.details.push(`${key}: ${current || '(unknown)'} → ${value}`);
    }
    result.changes = changes; result.outcome = result.resolution ? 'review' : Object.keys(changes).length ? 'update' : 'unchanged';
    if (!result.details.length) result.details.push('No recorded values supplied.');
    return result;
  });
}

/** Only a previously validated review row can create a per-field resolution. */
export function confirmHistoryResolution(row: HistoryRow, actor: string, at: string): HistoryResolution {
  if (row.outcome !== 'review' || !row.resolution || !row.chapter || !row.changes || !actor.trim() || !/^\d{4}-\d{2}-\d{2}T.*Z$/.test(at) || Number.isNaN(Date.parse(at))) throw new Error('This row is not eligible for reviewed resolution.');
  if (String(row.chapter[row.resolution.field] ?? '').trim().toLowerCase() !== 'no' || row.changes[row.resolution.field] !== 'Yes' || !row.resolution.source || !isSafeHistorySource(row.resolution.source)) throw new Error('Invalid resolution.');
  return { field: row.resolution.field, previous: 'No', value: 'Yes', source: row.resolution.source, confirmedBy: actor.trim(), confirmedAt: at };
}

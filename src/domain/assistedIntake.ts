import type { Chapter } from '../types';
import type { ProjectImportEntry, ProjectImportPlan } from './projectImportPlan';
import { isCalendarDate } from './chapterValidation';

type Candidate = { token: string; name: string; size: number };
const normal = (s: string) => s.normalize('NFC').toLowerCase().replace(/[\s_-]+/g, ' ').trim();
const slot = (e: ProjectImportEntry) => JSON.stringify([e.chapterId, e.proposal?.stage, e.proposal?.roundNumber]);

export function planIntake(files: Candidate[], chapters: Chapter[], revision: number): ProjectImportPlan {
  const entries = files.map(({token, name, size}): ProjectImportEntry => {
    const base: ProjectImportEntry = {
      intakeToken: token, file: { relativePath: name, extension: '.docx', sizeBytes: size, filesystemModifiedAt: '' },
      disposition: 'Needs review', inspected: false, selected: false, message: 'Check the chapter ID, full title and stage in the filename.',
    };
    if (!size || size > 25 * 1024 * 1024 || !/\.docx$/i.test(name)) {
      return { ...base, message: 'Use a non-empty Word file of up to 25 MiB without links.' };
    }
    const match = /^(.+) (?:initial(?: manuscript)?|(?:revision|rev) ?([0-9]+))$/.exec(normal(name.slice(0,-5)));
    if (!match) return base;
    const options = chapters.filter(c => c.title.trim() && normal(c.id+' '+c.title) === match[1]);
    if (options.length !== 1) return { ...base, message: 'No unique ID and title match. Check the chapter list or attach manually.' };
    const chapter = options[0];
    const roundNumber = match[2] === undefined ? undefined : Number(match[2]);
    if (roundNumber !== undefined && (!Number.isSafeInteger(roundNumber) || roundNumber < 1))
      return { ...base, message: 'A revision needs a positive round number.' };
    const stage = roundNumber === undefined ? 'initial-manuscript' : 'revision';
    if (chapter.publisherManuscriptAcceptance)
      return { ...base, message: 'Accepted chapter. Review its status in Chapters before attaching a new manuscript.' };
    if (chapter.submissions?.some(r => r.state === 'active' && r.stage === stage && (r.roundNumber ?? 0) === (roundNumber ?? 0)))
      return { ...base, message: 'A record already exists for this chapter, stage and round.' };
    return { ...base, chapterId:chapter.id, proposal:{stage,roundNumber}, disposition:'Ready', message:'Awaiting inspection.' };
  });
  for (const e of entries) {
    if (e.proposal && entries.some(other => other !== e && slot(other) === slot(e))) {
      e.disposition = 'Needs review';
      e.message = 'Several files claim this stage. Resolve the duplicate before importing.';
    }
  }
  entries.sort((a,b) => (a.chapterId ?? '~').localeCompare(b.chapterId ?? '~') ||
    (a.proposal?.roundNumber ?? 0) - (b.proposal?.roundNumber ?? 0));
  return {entries, intakeRevision: revision, expectedRevisions:Object.fromEntries(chapters.map(c=>[c.id,c.dataRevision ?? 0]))};
}

export function intakeConflict(entry: ProjectImportEntry, plan: ProjectImportPlan, chapters: Chapter[]) {
  const hash = entry.record?.sourceSha256;
  if (!hash) return 'Inspect the source first.';
  if (plan.entries.some(e => e !== entry && e.record?.sourceSha256 === hash))
    return 'Identical contents found under another name. Check both files.';
  if (chapters.some(c => c.submissions?.some(r=>r.sourceSha256?.toLowerCase() === hash.toLowerCase())))
    return 'These contents already appear in the book history.';
  if (!isCalendarDate(entry.record?.effectiveOn ?? '')) return 'Check the document date.';
  return '';
}

export async function verifyIntake(plan: ProjectImportPlan, chapters: Chapter[], revision: number,
  actor: string, verify?: (token: string, hash: string, name: string, size: number) => Promise<boolean>) {
  if (plan.intakeRevision === undefined && !plan.entries.some(e=>e.intakeToken)) return;
  if (revision !== plan.intakeRevision || !verify) throw Error('Book changed. Choose the incoming folder again.');
  const expected = planIntake(plan.entries.map(e=>({name:e.file.relativePath,size:e.file.sizeBytes,token:e.intakeToken ?? ''})),chapters,revision);
  for (const e of plan.entries.filter(e=>e.selected)) {
    const r = e.record;
    const match = expected.entries.find(x=>x.intakeToken === e.intakeToken);
    if (!e.intakeToken || !r?.sourceSha256 || !match || match.disposition !== 'Ready' ||
        match.chapterId !== e.chapterId || match.file.relativePath !== r.sourceFileName || r.sourceRelativePath ||
        r.state !== 'active' || r.recordedBy !== actor || r.sourceSizeBytes !== e.file.sizeBytes ||
        r.id !== [r.stage,r.roundNumber ?? 0,r.sourceSha256].join(':') ||
        match.proposal?.stage !== r.stage || match.proposal?.roundNumber !== r.roundNumber ||
        intakeConflict(e,plan,chapters)) throw Error('A manuscript match is no longer valid. Review the folder again.');
    if (!await verify(e.intakeToken,r.sourceSha256,r.sourceFileName!,e.file.sizeBytes)) throw Error('A manuscript changed. Choose the folder again and recheck the batch.');
  }
}

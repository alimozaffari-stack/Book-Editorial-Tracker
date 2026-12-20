import type { Chapter, ProjectRecordLink, ProjectState, RequirementStatus } from '../types';
import { productionStatus } from '../../electron/volume-production.mjs';
import { validDispatchDate, validateProjectRecordLinks } from '../../electron/project-record-links.mjs';
import { currentProductionProof, currentProofApproval, proofStatus } from './proofProduction';
import { permissionStatuses } from './chapterMaterials';
import { projectOverview } from './projectOverview';
import { linkedRules } from './publisherRequirements';
import { publisherAcceptanceLabel } from './publisherAcceptance';
import { chapterTasks, evidenceMetrics, filterTaskReport } from './remainingTasks';

const line = (text: string) => text.replace(/\s+/g, ' ').trim();
export type BriefCheck = {
  chapter: Chapter; label: string; status: RequirementStatus | '';
  target: { rule: string } | { field: 'imageListRequirement' | 'indexingTermsRequirement' };
};
export type BriefSection = { heading: string; rows: string[]; checks?: BriefCheck[] };
export const checkLabels = {
  '': 'To decide', required: 'Outstanding', complete: 'Complete', 'not-applicable': 'Not applicable',
};

export function changeCheck(check: BriefCheck, value: RequirementStatus | ''): Chapter {
  const {chapter,target} = check;
  if ('field' in target) {
    if (value === 'complete' || check.status === 'complete') throw Error('Record receipts in Chapter details.');
    return {...chapter,[target.field]:value || undefined};
  }
  const requirementChecks = {...chapter.requirementChecks};
  if (value) requirementChecks[target.rule] = value;
  else delete requirementChecks[target.rule];
  return {...chapter,requirementChecks};
}

const readableDate = new Intl.DateTimeFormat('en-AU', {
  day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short',
});
function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : readableDate.format(date);
}

export function projectBrief(project: ProjectState, chapters: Chapter[], revision: number): BriefSection[] {
  const overview = projectOverview(chapters);
  const handoff = productionStatus(project, chapters);
  const roster = new Set(handoff.current ? project.production?.chapterIds : []);
  const missing = new Map<Chapter, string[]>();
  const checks: BriefCheck[] = [];
  const rules = project.publisherRequirements ?? [];
  const linked = linkedRules(rules);
  for (const chapter of chapters) {
    const addRule = (rule: typeof rules[number]) => {
      checks.push({chapter,label:linked.label(rule),target:{rule:rule.id},
        status:Object.hasOwn(chapter.requirementChecks ?? {},rule.id) ? chapter.requirementChecks![rule.id] : ''});
    };
    for (const [label,field,receipt] of [
      ['Image list','imageListRequirement',chapter.imageListSubmitted],
      ['Indexing terms','indexingTermsRequirement',chapter.indexingTermsSubmitted],
    ] as const) {
      checks.push({chapter,label,target:{field},status:receipt === 'Yes' ? 'complete'
        : receipt === 'N/A' ? 'not-applicable' : chapter[field] ?? ''});
      if (field === 'imageListRequirement') {
        if (linked.image) addRule(linked.image);
        if (linked.index) addRule(linked.index);
      }
    }
    for (const rule of rules) if (rule !== linked.image && rule !== linked.index) addRule(rule);
  }
  const evidence = evidenceMetrics.map(metric => {
    const absent = filterTaskReport(chapters, metric.missing).filter(({chapter}) => {
      if (metric.field === 'imageListSubmitted') return chapter.imageListRequirement !== 'not-applicable' && chapter.imageListSubmitted !== 'N/A';
      if (metric.field === 'indexingTermsSubmitted') return chapter.indexingTermsRequirement !== 'not-applicable' && chapter.indexingTermsSubmitted !== 'N/A';
      return true;
    });
    for (const {chapter} of absent) missing.set(chapter, [...(missing.get(chapter) ?? []), metric.label]);
    return metric.missing + ' · ' + absent.length;
  });
  const sections = chapters.map(chapter => {
    const rows = [publisherAcceptanceLabel(chapter), 'Contributor · ' + (chapter.contributorName || 'Unrecorded'),
      'Lead editor · ' + (chapter.leadEditor || 'Unassigned')];
    if (chapter.updatedAt) rows.push('Chapter updated · ' + displayDate(chapter.updatedAt));
    for (const task of chapterTasks(chapter)) rows.push(task.action + ' — ' + task.reason);
    if (overview.missingReferences.includes(chapter)) rows.push('No manuscript file linked to this accepted chapter');
    if (overview.conflicts.includes(chapter)) rows.push('Check publisher eligibility conflict');
    if (missing.has(chapter)) rows.push('Missing records · ' + missing.get(chapter)!.join(', '));
    for (const item of chapter.materials ?? []) rows.push(item.label + ' · Permission · ' + permissionStatuses[item.permissionStatus]);
    if (roster.has(chapter.id)) {
      const cycle = currentProductionProof(chapter, project.production);
      rows.push('Proof · ' + proofStatus(cycle, Boolean(cycle && currentProofApproval(chapter)), !!chapter.proofCycles?.length));
    }
    return {heading: line(chapter.id + ' · ' + chapter.title), rows: rows.map(line)};
  });
  return [
    {heading: line(project.name) + ' · Editorial brief', rows: [
      'Saved revision ' + revision + ' · ' + displayDate(project.updatedAt), 'Chapters · ' + chapters.length,
      'Accepted for publisher manuscript · ' + overview.eligible.length, 'Under revision · ' + overview.underRevision.length,
      'Acceptance needed · ' + overview.needsAcceptance.length, 'Open contributor chapters · ' + overview.open.length,
      'Accepted chapters without a linked manuscript · ' + overview.missingReferences.length,
      'Chapters needing image list or indexing checks · ' + overview.productionChecks.length, handoff.message,
    ]},
    ...(checks.length ? [{heading:'Publisher requirements',rows:[],checks}] : []),
    {heading: 'Missing records', rows: [...evidence, 'These counts show what has not been recorded in Tracker. Check with the contributor before requesting files.']},
    ...sections,
  ];
}

export function renderBrief(sections: BriefSection[], format: 'md' | 'doc') {
  const escape = (text: string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  if (format === 'doc') {
    return '<!doctype html><html><head><meta charset="utf-8"><title>Editorial brief</title></head><body>' +
      sections.map(({heading,rows,checks}, i) => {
        if (checks) return '<h2>'+escape(heading)+'</h2><table border="1"><tr><th>Chapter</th><th>Requirement</th><th>Status</th></tr>'+
          checks.map(c=>'<tr><td>'+escape(c.chapter.id)+'</td><td>'+escape(c.label)+'</td><td>'+checkLabels[c.status]+'</td></tr>').join('')+'</table>';
        const tag = i ? 'h2' : 'h1';
        return '<'+tag+'>'+escape(heading)+'</'+tag+'><ul>'+rows.map(r=>'<li>'+escape(r)+'</li>').join('')+'</ul>';
      }).join('') + '</body></html>';
  }
  const md = (text: string) => escape(text).replace(/[\\*_~\x60[\]#!|]/g, '\\$&');
  return sections.map(({heading,rows,checks},i) => (i ? '## ' : '# ') + md(heading) + '\n\n' +
    (checks ? '| Chapter | Requirement | Status |\n| --- | --- | --- |\n' +
      checks.map(c=>'| '+md(line(c.chapter.id))+' | '+md(line(c.label))+' | '+checkLabels[c.status]+' |').join('\n')
      : rows.map(r => '- ' + md(r)).join('\n'))).join('\n\n') + '\n';
}

export const templates = [
  ['Initial submission', 'Could you please send your initial manuscript?'],
  ['Revision request', 'Please send a revised manuscript and a short response to the editorial comments.'],
  ['Figures and permissions', 'Please send the remaining figures, captions, credits and permission evidence for {evidence}.'],
  ['Contributor biography', 'Could you please send a short biography and confirm your current affiliation?'],
  ['Proof corrections', 'Please check the proof and return a list of corrections, or confirm that no corrections are needed.'],
  ['Final acceptance', 'I am pleased to confirm acceptance of your chapter for the publisher manuscript.', 'acceptance'],
].map(([label, request, purpose]) => ({label, acceptance:purpose==='acceptance',
  text: label + ' · {chapter}\n\nDear {contributor},\n\n' + request + '\n\nKind regards,'}));

const acceptanceHeader = '<!-- BET:final-acceptance -->';

export function saveTemplate(text: string, acceptance: boolean) {
  return acceptance ? acceptanceHeader + '\n' + text : text;
}

export function loadTemplate(raw: string) {
  const tagged = raw.startsWith(acceptanceHeader);
  const text = tagged ? raw.slice(acceptanceHeader.length).replace(/^\r?\n/,'') : raw;
  if (!text.trim() || text.length>16000 || text.includes('\0')) throw Error('Choose a text template of 1 to 16,000 characters.');
  // Earlier exports were plain text with the stock subject or body.
  const acceptance = tagged || /^final acceptance\b/i.test(text.trimStart()) ||
    /confirm acceptance of your chapter for the publisher manuscript/i.test(text);
  return {text,acceptance};
}

export function fillTemplate(text: string, chapter: Chapter, due: string, evidence: string) {
  const values = new Map([['chapter',line(chapter.id + ' · ' + chapter.title)],
    ['contributor',line(chapter.contributorName ?? '')],['due',due.trim()],['evidence',evidence.trim()]]);
  if (!text.trim() || text.length > 16000) throw Error('Use a template of 1 to 16,000 characters.');
  if (/[{}]/.test(text.replace(/\{[a-z]+\}/g,''))) throw Error('Check the braces in your template.');
  return text.replace(/\{([a-z]+)\}/g, (_, key) => {
    if (!values.has(key)) throw Error('Unknown template field {' + key + '}.');
    const value = values.get(key);
    if (!value) throw Error('Supply or remove {' + key + '} before copying.');
    return value;
  });
}

export function correspondenceFor(links: readonly ProjectRecordLink[], chapterId: string) {
  return links.filter(link => link.kind === 'sent' && link.dispatch?.confirmed === true &&
    !link.dispatch.archived && link.dispatch.chapterId === chapterId);
}

export function recordSent(links: readonly ProjectRecordLink[], chapterId: string, date: string,
  subject: string, reference: string, confirmed: boolean, today: string): ProjectRecordLink[] {
  if (!confirmed || !subject.trim() || !chapterId.trim()) throw Error('Confirm dispatch, chapter and subject.');
  if (!validDispatchDate(date) || date > today) throw Error('Enter a valid sent date no later than today.');
  const label = line(subject);
  if (label.length > 160) throw Error('Shorten the subject to 160 characters.');
  if (correspondenceFor(links,chapterId).some(link => link.reference === reference.trim() && link.label === label && link.dispatch?.sentOn === date))
    throw Error('This correspondence is already recorded.');
  const next: ProjectRecordLink[] = [...links,{kind:'sent', id:crypto.randomUUID(),label,reference:reference.trim(),
    dispatch:{chapterId,sentOn:date,confirmed:true,archived:false}}];
  validateProjectRecordLinks(next);
  return next;
}

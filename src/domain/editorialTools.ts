import type { Chapter, ProjectRecordLink, ProjectState } from '../types';
import { productionStatus } from '../../electron/volume-production.mjs';
import { validateProjectRecordLinks } from '../../electron/project-record-links.mjs';
import { currentProductionProof, currentProofApproval, proofStatus } from './proofProduction';
import { permissionStatuses } from './chapterMaterials';
import { projectOverview } from './projectOverview';
import { publisherAcceptanceLabel } from './publisherAcceptance';
import { materialsStatus } from './publisherRequirements';
import { chapterTasks, evidenceMetrics, filterTaskReport } from './remainingTasks';

const line = (text: string) => text.replace(/\s+/g, ' ').trim();
export type BriefSection = { heading: string; rows: string[] };

export function projectBrief(project: ProjectState, chapters: Chapter[], revision: number): BriefSection[] {
  const overview = projectOverview(chapters);
  const handoff = productionStatus(project, chapters);
  const roster = new Set(handoff.current ? project.production?.chapterIds : []);
  const missing = new Map<Chapter, string[]>();
  const evidence = evidenceMetrics.map(metric => {
    const absent = filterTaskReport(chapters, metric.missing);
    for (const {chapter} of absent) missing.set(chapter, [...(missing.get(chapter) ?? []), metric.label]);
    return metric.missing + ' · ' + absent.length;
  });
  const sections = chapters.map(chapter => {
    const rows = [publisherAcceptanceLabel(chapter), 'Contributor · ' + (chapter.contributorName || 'Unrecorded'),
      'Lead editor · ' + (chapter.leadEditor || 'Unassigned')];
    if (chapter.updatedAt) rows.push('Chapter updated · ' + chapter.updatedAt);
    const requirements = project.publisherRequirements ?? [];
    rows.push('Publisher checklist · ' + materialsStatus(chapter, requirements));
    const unchecked = requirements.filter(rule => !chapter.requirementChecks?.[rule.id]);
    if (unchecked.length) rows.push('To assess · ' + unchecked.map(rule => rule.label).join(', '));
    for (const task of chapterTasks(chapter)) rows.push(task.action + ' — ' + task.reason);
    if (overview.missingReferences.includes(chapter)) rows.push('Approved file reference missing');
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
      'Saved revision ' + revision + ' · ' + project.updatedAt, 'Chapters · ' + chapters.length,
      'Accepted for publisher manuscript · ' + overview.eligible.length, 'Under revision · ' + overview.underRevision.length,
      'Acceptance needed · ' + overview.needsAcceptance.length, 'Open contributor chapters · ' + overview.open.length,
      'Approved file references missing · ' + overview.missingReferences.length,
      'Production requirements to check · ' + overview.productionChecks.length, handoff.message,
    ]},
    {heading: 'Evidence gaps', rows: [...evidence, 'Missing records can include inapplicable items. File contents have not been verified.']},
    ...sections,
  ];
}

export function renderBrief(sections: BriefSection[], format: 'md' | 'doc') {
  const escape = (text: string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  if (format === 'doc') {
    return '<!doctype html><html><head><meta charset="utf-8"><title>Editorial brief</title></head><body>' +
      sections.map(({heading,rows}, i) => {
        const tag = i ? 'h2' : 'h1';
        return '<'+tag+'>'+escape(heading)+'</'+tag+'><ul>'+rows.map(r=>'<li>'+escape(r)+'</li>').join('')+'</ul>';
      }).join('') + '</body></html>';
  }
  const md = (text: string) => escape(text).replace(/[\\*_~\x60[\]#!|]/g, '\\$&');
  return sections.map(({heading,rows},i) => (i ? '## ' : '# ') + md(heading) + '\n\n' +
    rows.map(r => '- ' + md(r)).join('\n')).join('\n\n') + '\n';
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10) !== date) throw Error('Enter a valid sent date no later than today.');
  const label = line(subject);
  if (label.length > 160) throw Error('Shorten the subject to 160 characters.');
  if (correspondenceFor(links,chapterId).some(link => link.reference === reference.trim() && link.label === label && link.dispatch?.sentOn === date))
    throw Error('This correspondence is already recorded.');
  const next: ProjectRecordLink[] = [...links,{kind:'sent', id:crypto.randomUUID(),label,reference:reference.trim(),
    dispatch:{chapterId,sentOn:date,confirmed:true,archived:false}}];
  validateProjectRecordLinks(next);
  return next;
}

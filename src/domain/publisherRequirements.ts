import type { Chapter, PublisherRequirement, RequirementStatus } from '../types';

export function validateRequirements(value: unknown): PublisherRequirement[] {
  if (!Array.isArray(value) || value.length > 80) throw new Error('Use up to 80 publisher requirements.');
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry.id !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(entry.id) || typeof entry.label !== 'string' || !entry.label.trim() || entry.label.length > 160 || ids.has(entry.id) || labels.has(entry.label.trim().toLowerCase())) throw new Error('Each requirement needs a unique name of up to 160 characters.');
    ids.add(entry.id);
    labels.add(entry.label.trim().toLowerCase());
  }
  return value.map(({id,label}) => ({id,label:label.trim()}));
}

export function validChecks(value: unknown): value is Record<string, RequirementStatus> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([id,status]) => /^[a-z0-9-]{1,64}$/i.test(id) && ['required','complete','not-applicable'].includes(status));
}

export function materialsStatus(chapter: Chapter, requirements: PublisherRequirement[]) {
  if (!requirements.length) return 'Publisher requirements not configured';
  const pending = requirements.filter(r => chapter.requirementChecks?.[r.id] === 'required');
  const unreviewed = requirements.filter(r => !chapter.requirementChecks?.[r.id]);
  return [pending.length && 'Outstanding: ' + pending.map(r => r.label).join(', '), unreviewed.length && unreviewed.length + ' to assess'].filter(Boolean).join(' · ') || 'Chapter checklist complete';
}

export function nextActionOwner(chapter: Chapter): string {
  const records = (chapter.submissions ?? []).filter(r => r.state === 'active').sort((a,b) => b.effectiveOn.localeCompare(a.effectiveOn) || b.recordedAt.localeCompare(a.recordedAt));
  const latest = records[0];
  const editor = chapter.leadEditor?.trim() || 'Volume editor';
  const author = chapter.contributorName?.trim() || 'Contributor';
  if (chapter.publisherManuscriptAcceptance === 'accepted') return 'Text accepted';
  if (chapter.editorialWorkStatus === 'settled') return 'No open editorial action recorded';
  if (chapter.editorialNextAction === 'send-feedback') return editor + ' — send feedback';
  if (chapter.editorialNextAction === 'editor-update' || chapter.editorialNextAction === 'content-review') return editor + ' — review chapter';
  if (latest?.stage === 'revision') return editor + ' — review ' + (latest.sourceFileName || 'revision received');
  if (chapter.editorialNextAction === 'revision' || latest?.stage === 'feedback-sent') return author + ' — return revised chapter';
  if (chapter.editorialNextAction === 'abstract' || chapter.editorialNextAction === 'initial-manuscript') return author + ' — submit ' + (chapter.editorialNextAction === 'abstract' ? 'abstract' : 'manuscript');
  if (latest?.stage === 'initial-manuscript' || latest?.stage === 'final-manuscript') return editor + ' — review ' + (latest.sourceFileName || 'manuscript received');
  return 'Next action unassigned';
}

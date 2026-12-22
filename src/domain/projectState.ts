import { validateProduction } from '../../electron/volume-production.mjs';
import { validateRequirements } from './publisherRequirements';
import { validatePublisherEvents } from './publisherWorkflow';
import { validateCorrespondenceDrafts } from '../../electron/correspondence-drafts.mjs';
import { EmailDraftInput, ProjectState } from '../types';
import { validateProjectRecordLinks } from '../../electron/project-record-links.mjs';

function isSafeText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isIsoTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T.*Z$/.test(value) && !Number.isNaN(Date.parse(value));
}

function isSafeGenerationId(value: string): boolean {
  return value.length <= 100 && /^[A-Za-z0-9._-]+$/.test(value);
}

export function normalizeProjectName(name: string): string {
  return name.trim();
}

export function normalizeProjectState(rawName: string, generationId: string, actor: string, timestamp: string): ProjectState {
  return {
    name: normalizeProjectName(rawName),
    generationId,
    startedBy: actor.trim(),
    startedAt: timestamp,
    updatedAt: timestamp,
  };
}

export function validateProjectState(candidate: unknown): ProjectState {
  if (!candidate || typeof candidate !== 'object') throw new Error('Invalid project state.');
  const project = candidate as Record<string, unknown>;
  const name = isSafeText(project.name) ? normalizeProjectName(project.name) : '';
  const generationId = isSafeText(project.generationId) ? project.generationId.trim() : '';
  const startedBy = isSafeText(project.startedBy) ? (project.startedBy as string).trim() : '';
  if (!name || name.length > 120) throw new Error('Invalid project state.');
  if (!generationId || generationId.length < 1 || generationId.length > 100 || !isSafeGenerationId(generationId)) throw new Error('Invalid project state.');
  if (!startedBy || startedBy.length > 120) throw new Error('Invalid project state.');
  if (!isSafeText(project.startedAt) || !isIsoTimestamp(project.startedAt)) throw new Error('Invalid project state.');
  if (!isSafeText(project.updatedAt) || !isIsoTimestamp(project.updatedAt)) throw new Error('Invalid project state.');
  const drafts = project.correspondenceDrafts === undefined ? [] : validateCorrespondenceDrafts(project.correspondenceDrafts);
  return {
    name,
    generationId,
    startedAt: project.startedAt,
    startedBy,
    updatedAt: project.updatedAt,
    ...(drafts.length ? { correspondenceDrafts: drafts } : {}),
    ...(project.publisherRequirements !== undefined ? { publisherRequirements: validateRequirements(project.publisherRequirements) } : {}),
    ...(project.recordLinks !== undefined ? { recordLinks: validateProjectRecordLinks(project.recordLinks) } : {}),
    ...(project.production !== undefined ? {production:validateProduction(project.production)} : {}),
    ...(project.publisherEvents !== undefined ? { publisherEvents: validatePublisherEvents(project.publisherEvents) } : {}),
  };
}

export function updateEmailDraft(project: ProjectState, chapterId: string, input: EmailDraftInput | null,
  actor: string, timestamp: string, newId: string): ProjectState {
  const drafts = [...(project.correspondenceDrafts ?? [])];
  const index = drafts.findIndex(draft => draft.chapterId === chapterId);
  if (input === null) {
    if (index < 0) throw Error('There is no saved email draft for this chapter.');
    drafts.splice(index, 1);
  } else {
    const draft = { ...input, id: drafts[index]?.id ?? newId, chapterId, updatedBy: actor, updatedAt: timestamp };
    drafts[index < 0 ? drafts.length : index] = draft;
  }
  return validateProjectState({ ...project, correspondenceDrafts: drafts });
}

// Retain the evidence without reattaching it if a chapter ID is reused.
export function archiveDispatches(project: ProjectState, deleted: string[]): ProjectState {
  const blocking = project.correspondenceDrafts?.filter(draft => deleted.includes(draft.chapterId)).map(draft => draft.chapterId) ?? [];
  if (blocking.length)
    throw Error('Delete the saved email draft in Correspondence before deleting ' + blocking.join(', ') + '.');
  if (!project.recordLinks) return project;
  return {...project, recordLinks: project.recordLinks.map(link =>
    link.dispatch && deleted.includes(link.dispatch.chapterId)
      ? {...link, dispatch:{...link.dispatch, archived:true}} : link)};
}

export function isActivityAfterProjectStart(clientAt: string, project: ProjectState): boolean {
  if (!clientAt) return false;
  return !project.startedAt || clientAt >= project.startedAt;
}

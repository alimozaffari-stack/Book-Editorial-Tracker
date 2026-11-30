import type { Chapter, ChapterMaterial, ContributorDeclaration } from '../types';
import { isSafeProjectReference } from './projectReference';

export const MAX_CHAPTER_MATERIALS = 100;
export const MAX_CONTRIBUTOR_DECLARATIONS = 50;
export const materialKinds = { photo: 'Photo', figure: 'Figure', table: 'Table' } as const;
export const permissionStatuses = {
  'not-reviewed': 'Not reviewed',
  'not-required': 'Not required',
  pending: 'Pending',
  granted: 'Granted',
  refused: 'Refused',
} as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const bounded = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max;
const materialFields = new Set(['id', 'kind', 'label', 'reference', 'caption', 'credit', 'permissionStatus', 'permissionReference', 'permissionNotes']);
const declarationFields = new Set(['id', 'contributor', 'reference']);
const identifier = (value: unknown) => bounded(value, 100) && /^[a-z0-9-]+$/i.test(value);

export function chapterMaterialUrl(value: string): string | undefined {
  const trimmed = value.trim();
  if (!/^https:\/\/[^/\\\s][^\\\s]*$/i.test(trimmed) || /[\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}
function validReference(value: unknown): value is string {
  if (!bounded(value, 2048) || /[\u0000-\u001f\u007f]/.test(value)) return false;
  if (/^https:/i.test(value.trim())) return Boolean(chapterMaterialUrl(value));
  return isSafeProjectReference(value);
}
function validMaterial(value: unknown): value is ChapterMaterial {
  if (!isRecord(value) || Object.keys(value).some(key => !materialFields.has(key)) || !identifier(value.id) ||
    typeof value.kind !== 'string' || !Object.hasOwn(materialKinds, value.kind) ||
    !bounded(value.label, 100) || !value.label.trim() ||
    !validReference(value.reference) ||
    !bounded(value.caption, 4000) || !bounded(value.credit, 1000) ||
    typeof value.permissionStatus !== 'string' || !Object.hasOwn(permissionStatuses, value.permissionStatus) ||
    !validReference(value.permissionReference) || !bounded(value.permissionNotes, 2000)) return false;
  return value.permissionStatus !== 'granted' || Boolean(value.permissionReference.trim());
}
function validDeclaration(value: unknown): value is ContributorDeclaration {
  return isRecord(value) && Object.keys(value).every(key => declarationFields.has(key)) && identifier(value.id) && bounded(value.contributor, 250) &&
    Boolean(value.contributor.trim()) && validReference(value.reference) && Boolean(value.reference.trim());
}
function validList<T extends { id: string }>(value: unknown, max: number, valid: (row: unknown) => row is T): value is T[] | undefined {
  if (value === undefined) return true;
  return Array.isArray(value) && value.length <= max && value.every(valid) &&
    new Set(value.map(row => row.id)).size === value.length;
}
export function chapterMaterialsError(chapter: { materials?: unknown; contributorDeclarations?: unknown }): string | undefined {
  if (!validList(chapter.materials, MAX_CHAPTER_MATERIALS, validMaterial))
    return 'Give each photo, figure or table a label and use HTTPS links or project-relative references. A granted permission needs an evidence reference.';
  if (!validList(chapter.contributorDeclarations, MAX_CONTRIBUTOR_DECLARATIONS, validDeclaration))
    return 'Each contributor declaration needs a contributor name and an HTTPS link or project-relative reference.';
}

export function sameEditableChapterField(key: string, incoming: Chapter, current: Chapter | null): boolean {
  if (key === 'materials' || key === 'contributorDeclarations') {
    return JSON.stringify(incoming[key] ?? []) === JSON.stringify(current?.[key] ?? []);
  }
  const read = (chapter: Chapter | null) => (chapter as unknown as Record<string, unknown> | null)?.[key];
  return (read(incoming) ?? '') === (read(current) ?? '');
}

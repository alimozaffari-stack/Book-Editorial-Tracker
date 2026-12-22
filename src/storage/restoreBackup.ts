import {
  MAX_PORTABLE_PROJECT_BYTES, PORTABLE_PROJECT_FORMAT, PORTABLE_PROJECT_VERSION,
  type PortableProjectFile, validatePortableProjectFile,
} from './projectFileFormat';

const BACKUP_FORMAT = 'editorial-review-tracker-backup';
const BACKUP_VERSION = 2;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertKeys(value: Record<string, unknown>, allowed: string[], label: string): void {
  const unsupported = Object.keys(value).filter(key => !allowed.includes(key));
  if (unsupported.length) throw new Error(`The backup contains unsupported ${label}: ${unsupported.join(', ')}.`);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (isRecord(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'undefined';
}

/** Convert a complete v2 backup into an independent revision-zero local project file. */
export function restoreBackup(contents: string): PortableProjectFile {
  if (new TextEncoder().encode(contents).byteLength > MAX_PORTABLE_PROJECT_BYTES) {
    throw new Error('The backup is larger than 25 MiB.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new Error('The backup file is not valid JSON.');
  }
  if (!isRecord(parsed) || parsed.format !== BACKUP_FORMAT || parsed.version !== BACKUP_VERSION) {
    throw new Error('Choose a version 2 Tracker JSON backup. For a .betp.json project, use Open local project.');
  }
  assertKeys(parsed, ['format', 'version', 'exportedAt', 'exportedBy', 'project', 'collections'], 'backup fields');
  if (typeof parsed.exportedAt !== 'string' || typeof parsed.exportedBy !== 'string' || !parsed.exportedBy.trim()) {
    throw new Error('The backup is missing its export timestamp or user.');
  }
  const collections = parsed.collections;
  if (!isRecord(collections)) throw new Error('The backup is missing its collections.');
  assertKeys(collections, ['chapters', 'users', 'auditEvents'], 'collection names');
  const { chapters, users, auditEvents } = collections;
  if (!Array.isArray(chapters) || !Array.isArray(users) || !Array.isArray(auditEvents)) {
    throw new Error('The backup must include chapters, users and audit events.');
  }
  if (users.length) throw new Error('Local projects cannot restore user accounts from this backup.');
  // Empty draft lists have the same meaning as the original v2 format.
  if (isRecord(parsed.project) && Array.isArray(parsed.project.correspondenceDrafts) && !parsed.project.correspondenceDrafts.length)
    delete parsed.project.correspondenceDrafts;
  const file = validatePortableProjectFile({
    format: PORTABLE_PROJECT_FORMAT,
    version: PORTABLE_PROJECT_VERSION,
    projectRevision: 0,
    savedAt: parsed.exportedAt,
    savedBy: parsed.exportedBy,
    project: parsed.project,
    chapters,
    activity: auditEvents,
  });
  const ids = file.chapters.map(chapter => chapter.id.trim().toLowerCase());
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate chapter IDs in the backup.');
  // Project validation reconstructs nested records. Fail if it would discard exported data.
  if (stableJson(file.project) !== stableJson(parsed.project)) {
    throw new Error('The backup project cannot be restored without changing its data.');
  }
  return file;
}

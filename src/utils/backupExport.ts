import { ProjectState } from '../types';
import { MAX_PORTABLE_PROJECT_BYTES } from '../storage/projectFileFormat';

export type ExportDocument = Record<string, unknown>;
export class BackupSizeError extends Error {}

interface BackupInput {
  chapters: ExportDocument[];
  users: ExportDocument[];
  auditEvents: ExportDocument[];
  exportedBy: string;
  exportedAt: string;
  project?: ProjectState;
}

export function buildProjectBackup(input: BackupInput) {
  let project = input.project;
  if (Array.isArray(project?.correspondenceDrafts) && !project.correspondenceDrafts.length) {
    project = { ...project };
    delete project.correspondenceDrafts;
  }
  return {
    format: 'editorial-review-tracker-backup',
    version: 2,
    exportedAt: input.exportedAt,
    exportedBy: input.exportedBy,
    ...(project ? { project } : {}),
    collections: {
      chapters: input.chapters,
      users: input.users,
      auditEvents: input.auditEvents,
    },
  };
}

// The v2 collections wrapper indents each event further than the project file.
// Keep a near-limit backup readable by the restore path without dropping events.
export function serializeProjectBackup(backup: ReturnType<typeof buildProjectBackup>): string {
  const pretty = JSON.stringify(backup, null, 2) + '\n';
  const encoder = new TextEncoder();
  if (encoder.encode(pretty).byteLength <= MAX_PORTABLE_PROJECT_BYTES) return pretty;
  const compact = JSON.stringify(backup);
  const bytes = encoder.encode(compact).byteLength;
  if (bytes > MAX_PORTABLE_PROJECT_BYTES) {
    throw new BackupSizeError(`The backup exceeds 25 MiB even without formatting (${bytes.toLocaleString('en-US')} bytes). No JSON backup was saved.`);
  }
  return compact;
}

function escapeCsv(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function chaptersToCsv(chapters: ExportDocument[]): string {
  // This is a flat report. Keep detailed records and private file references in JSON.
  const summaries = new Map<string, string>([
    ['submissions', 'Stage records (including voided)'],
    ['proofCycles', 'Proof cycles'],
    ['requirementChecks', 'Recorded requirement decisions'],
  ]);
  const headers = Array.from(new Set(chapters.flatMap(chapter => Object.keys(chapter))))
    .filter(key => !['materials', 'contributorDeclarations', 'historyResolutions'].includes(key))
    .filter(key => summaries.has(key) || chapters.every(chapter => chapter[key] == null || typeof chapter[key] !== 'object'));
  if (headers.length === 0) return '';

  return [
    headers.map(key => escapeCsv(summaries.get(key) ?? key)).join(','),
    ...chapters.map(chapter => headers.map(key => {
      const value = chapter[key];
      if (!summaries.has(key)) return escapeCsv(value);
      return String(value && typeof value === 'object' ? Object.keys(value).length : 0);
    }).join(',')),
  ].join('\r\n');
}

export function timestampedBackupFilename(extension: 'json' | 'csv', exportedAt = new Date()): string {
  const stamp = exportedAt.toISOString().replace(/[:.]/g, '-');
  return `editorial-review-tracker-backup-${stamp}.${extension}`;
}

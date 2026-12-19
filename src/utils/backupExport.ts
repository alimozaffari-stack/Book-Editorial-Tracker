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
  return {
    format: 'editorial-review-tracker-backup',
    version: 2,
    exportedAt: input.exportedAt,
    exportedBy: input.exportedBy,
    ...(input.project ? { project: input.project } : {}),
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
  const headers = Array.from(new Set(chapters.flatMap(chapter => Object.keys(chapter))))
    .filter(key => key !== 'materials' && key !== 'contributorDeclarations' && key !== 'historyResolutions');
  if (headers.length === 0) return '';

  return [
    headers.join(','),
    ...chapters.map(chapter => headers.map(header => escapeCsv(chapter[header])).join(',')),
  ].join('\r\n');
}

export function timestampedBackupFilename(extension: 'json' | 'csv', exportedAt = new Date()): string {
  const stamp = exportedAt.toISOString().replace(/[:.]/g, '-');
  return `editorial-review-tracker-backup-${stamp}.${extension}`;
}

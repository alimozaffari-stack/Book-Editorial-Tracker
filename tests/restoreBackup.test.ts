import assert from 'node:assert/strict';
import test from 'node:test';
import { buildProjectBackup, serializeProjectBackup } from '../src/utils/backupExport';
import { MAX_PORTABLE_PROJECT_BYTES, parsePortableProjectFile, serializePortableProjectFile } from '../src/storage/projectFileFormat';
import { restoreBackup } from '../src/storage/restoreBackup';
import { createChapter } from '../src/utils/chapterImport';
import { ProjectState } from '../src/types';

const project: ProjectState = {
  name: 'Synthetic recovery project',
  generationId: 'synthetic-generation',
  startedAt: '2026-02-01T00:00:00.000Z',
  startedBy: 'owner@example.test',
  updatedAt: '2026-02-02T00:00:00.000Z',
  publisherEvents: [{
    kind: 'first-submission', round: 1, effectiveOn: '2026-02-01', note: 'Synthetic first submission',
    snapshot: [
      { chapterId: 'CH01', title: 'Synthetic first chapter', file: '', sha256: '' },
      { chapterId: 'CH02', title: 'Synthetic second chapter', file: '', sha256: '' },
    ],
    recordedAt: '2026-02-01T01:00:00.000Z', recordedBy: 'owner@example.test', historical: true, chapterIds: ['CH01', 'CH02'],
  }],
};

const chapter = (id: string, title: string) => ({
  ...createChapter({ id, title, contributorName: 'Synthetic Author' }),
  submissions: [], dataRevision: 2,
});

const base = buildProjectBackup({
  project: { ...project, publisherEvents: undefined },
  chapters: [], users: [], auditEvents: [],
  exportedAt: project.updatedAt, exportedBy: project.startedBy,
});

test('a full project restores with a longer multibyte exporter without changing attribution or history', () => {
  const backup = structuredClone(base);
  backup.exportedBy = 'Test';
  const event = { id:'event', actorEmail:'Test', action:'chapter-updated', summary:'A' };
  backup.collections.auditEvents.push(event);
  const seed = restoreBackup(JSON.stringify(backup));
  event.summary += 'x'.repeat(MAX_PORTABLE_PROJECT_BYTES - Buffer.byteLength(serializePortableProjectFile(seed)));
  assert.equal(Buffer.byteLength(serializePortableProjectFile(restoreBackup(JSON.stringify(backup)))), MAX_PORTABLE_PROJECT_BYTES);
  backup.exportedBy = 'Reviewer فصل';
  const restored = restoreBackup(serializeProjectBackup(backup));
  const result = parsePortableProjectFile(serializePortableProjectFile(restored, { compactIfNeeded:true }));
  assert.equal(result.savedBy, backup.exportedBy);
  assert.ok(result.activity[0].summary === event.summary);
});

test('restores a valid v2 backup as a revision-zero portable project without losing history', () => {
  const chapters = [chapter('CH01', 'Synthetic first chapter'), chapter('CH02', 'Synthetic second chapter')];
  const activity = [{
    id: 'event-1', actorEmail: 'editor@example.test', action: 'chapter-updated',
    summary: 'Updated synthetic chapter', chapterId: 'CH01', clientAt: '2026-02-02T02:00:00.000Z',
  }];
  const backup = buildProjectBackup({
    chapters,
    users: [],
    auditEvents: activity,
    exportedBy: 'owner@example.test',
    exportedAt: '2026-02-03T00:00:00.000Z',
    project,
  });

  const restored = restoreBackup(JSON.stringify(backup));
  assert.equal(restored.format, 'book-editorial-tracker-project');
  assert.equal(restored.version, 1);
  assert.equal(restored.projectRevision, 0);
  assert.equal(restored.savedAt, '2026-02-03T00:00:00.000Z');
  assert.equal(restored.savedBy, 'owner@example.test');
  assert.deepEqual(restored.project, project);
  assert.deepEqual(restored.chapters, chapters);
  assert.deepEqual(restored.activity, activity);
});

test('rejects malformed and unsupported backup input', () => {
  assert.throws(() => restoreBackup('{not json'), /JSON/i);
  assert.throws(() => restoreBackup('null'), /backup/i);
  assert.throws(() => restoreBackup(JSON.stringify({ format: 'other', version: 2, collections: { chapters: [] } })), /version 2/i);
  assert.throws(() => restoreBackup(JSON.stringify({ format: 'editorial-review-tracker-backup', version: 3, collections: { chapters: [] } })), /version|format/i);
});

test('rejects duplicate chapter identities and missing chapter data while allowing no chapters', () => {
  assert.throws(() => restoreBackup(JSON.stringify({ ...base, collections: { ...base.collections, chapters: [chapter('CH01', 'First'), chapter('CH01', 'Second')] } })), /duplicate/i);
  assert.throws(() => restoreBackup(JSON.stringify({ ...base, collections: { ...base.collections, chapters: undefined } })), /chapter/i);
  const emptyProject = restoreBackup(JSON.stringify({ ...base, collections: { chapters: [], users: [], auditEvents: [] } }));
  assert.deepEqual(emptyProject.chapters, []);
});

test('requires an empty users collection and rejects user records', () => {
  const backup = base;
  assert.deepEqual(restoreBackup(JSON.stringify(backup)).chapters, []);
  assert.throws(() => restoreBackup(JSON.stringify({ ...backup, collections: { ...backup.collections, users: [{ id: 'owner@example.test' }] } })), /user/i);
});

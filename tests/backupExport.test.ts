import assert from 'node:assert/strict';
import test from 'node:test';
import { buildProjectBackup, chaptersToCsv, serializeProjectBackup, timestampedBackupFilename } from '../src/utils/backupExport';
import { restoreBackup } from '../src/storage/restoreBackup';
import { MAX_PORTABLE_PROJECT_BYTES, serializePortableProjectFile } from '../src/storage/projectFileFormat';

test('exact compact v1 ceiling needs a separate project copy for a 72-character editor', () => {
  const at = '2026-12-19T00:00:00.000Z';
  const project = { name:'Synthetic volume', generationId:'test-volume', startedAt:at, startedBy:'Test', updatedAt:at };
  const event = { id:'A', actorEmail:'Test', action:'chapter-updated', summary:'x' };
  const v1 = { format:'book-editorial-tracker-project', version:1, projectRevision:0, savedBy:'Test', savedAt:at, project, chapters:[], activity:[event] };
  event.summary += 'a'.repeat(MAX_PORTABLE_PROJECT_BYTES - Buffer.byteLength(JSON.stringify(v1)));
  assert.equal(Buffer.byteLength(JSON.stringify(v1)), 26214400);
  const backup = buildProjectBackup({ project, chapters:[], users:[], auditEvents:[event], exportedBy:'Reviewer'.repeat(9), exportedAt:at });
  assert.equal(Buffer.byteLength(JSON.stringify(backup)), 26214485);
  assert.throws(() => serializeProjectBackup(backup), /26,214,485 bytes/);
});

test('near-limit v2 backup drops only formatting and restores all events', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const project = { name: 'Book', generationId: 'g1', startedAt: at, startedBy: 'A', updatedAt: at };
  const auditEvents = Array.from({ length: 6000 }, (_, i) => ({ id: String(i), actorEmail: 'A', action: 'edit', summary: 'edit' }));
  const backup = buildProjectBackup({ project, chapters: [], users: [], auditEvents, exportedAt: at, exportedBy: 'A' });
  auditEvents[0].summary += 'x'.repeat(MAX_PORTABLE_PROJECT_BYTES - Buffer.byteLength(JSON.stringify(backup, null, 2)) + 1);
  const restored = restoreBackup(serializeProjectBackup(backup));
  assert.deepEqual(restored.activity, auditEvents);
  assert.ok(Buffer.byteLength(serializePortableProjectFile(restored)) <= MAX_PORTABLE_PROJECT_BYTES);
  auditEvents[0].summary += 'x'.repeat(1024 * 1024);
  assert.throws(() => serializeProjectBackup(backup), /exceeds 25 MiB/);
});

test('builds a versioned project backup with document ids and metadata', () => {
  const backup = buildProjectBackup({
    chapters: [{ id: 'CH01', title: 'A chapter' }],
    users: [{ id: 'editor@example.com', email: 'editor@example.com', role: 'editor' }],
    auditEvents: [{ id: 'event-1', action: 'chapter_saved' }],
    exportedBy: 'owner@example.com',
    exportedAt: '2026-08-11T00:00:00.000Z',
  });

  assert.deepEqual(backup, {
    format: 'editorial-review-tracker-backup',
    version: 2,
    exportedAt: '2026-08-11T00:00:00.000Z',
    exportedBy: 'owner@example.com',
    collections: {
      chapters: [{ id: 'CH01', title: 'A chapter' }],
      users: [{ id: 'editor@example.com', email: 'editor@example.com', role: 'editor' }],
      auditEvents: [{ id: 'event-1', action: 'chapter_saved' }],
    },
  });
});

test('builds a versioned project backup that carries top-level project metadata', () => {
  const backup = buildProjectBackup({
    chapters: [{ id: 'CH01', title: 'A chapter' }],
    users: [],
    auditEvents: [],
    exportedBy: 'owner@example.com',
    exportedAt: '2026-08-11T00:00:00.000Z',
    project: {
      name: 'Project',
      generationId: 'abc-01',
      startedAt: '2026-08-11T00:00:00.000Z',
      startedBy: 'owner@example.com',
      updatedAt: '2026-08-11T00:00:00.000Z',
    },
  });

  assert.deepEqual(backup.project, {
    name: 'Project',
    generationId: 'abc-01',
    startedAt: '2026-08-11T00:00:00.000Z',
    startedBy: 'owner@example.com',
    updatedAt: '2026-08-11T00:00:00.000Z',
  });
});

test('exports chapter data as an Excel-compatible CSV with escaped values', () => {
  const csv = chaptersToCsv([{ id: 'CH01', title: 'A "quoted", chapter', contributorName: 'Ali, M.' }]);

  assert.match(csv, /^id,title,contributorName/m);
  assert.match(csv, /CH01,"A ""quoted"", chapter","Ali, M\."/);
});

test('chapter CSV summarises nested records without exposing file details or changing the source', () => {
  const chapters = [
    { id: 'CH01', submissions: [{ path: 'private.docx' }, { voided: true }],
      proofCycles: [{ reviews: [] }], requirementChecks: { index: 'outstanding', images: 'na' },
      materials: [{ file: 'private.png' }], extra: { internal: true } },
    { id: 'CH02', submissions: [] },
    { id: 'CH03' },
  ];
  const original = structuredClone(chapters);
  assert.equal(chaptersToCsv(chapters), [
    'id,Stage records (including voided),Proof cycles,Recorded requirement decisions',
    'CH01,2,1,2', 'CH02,0,0,0', 'CH03,0,0,0',
  ].join('\r\n'));
  assert.deepEqual(chapters, original);
});

test('uses a Windows-safe timestamped backup filename', () => {
  assert.equal(
    timestampedBackupFilename('json', new Date('2026-08-11T12:34:56.789Z')),
    'editorial-review-tracker-backup-2026-08-11T12-34-56-789Z.json',
  );
});

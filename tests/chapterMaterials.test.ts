import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Chapter, ChapterMaterial } from '../src/types';
import { chapterMaterialsError, chapterMaterialUrl } from '../src/domain/chapterMaterials';
import { chaptersFromBackup } from '../src/domain/backupImport';
import { LocalFileTrackerBackend } from '../src/storage/LocalFileTrackerBackend';
import { parsePortableProjectFile, serializePortableProjectFile } from '../src/storage/projectFileFormat';
import { createChapter } from '../src/utils/chapterImport';
import { buildProjectBackup, chaptersToCsv } from '../src/utils/backupExport';

const now = '2026-01-01T00:00:00.000Z';
const original = createChapter({ id: 'CH-01', title: 'Coastal heritage', contributorName: 'Example Contributor' });
const project = { name: 'Test book', generationId: 'g1', startedAt: now, startedBy: 'Editor', updatedAt: now };
const declaration = { id: 'declaration-1', contributor: 'Example Contributor', reference: 'https://example.org/private/author.pdf' };
const photo: ChapterMaterial = {
  id: 'item-1', kind: 'photo', label: 'Figure 1.1', reference: 'artwork/harbour.jpg', caption: 'Harbour at dusk; transcription uses A\\B.',
  credit: '© Example Photographer', permissionStatus: 'pending', permissionReference: '', permissionNotes: 'Print and ebook requested.',
};

function projectContents(chapter: Chapter) {
  return serializePortableProjectFile({
    format: 'book-editorial-tracker-project', version: 1, projectRevision: 0, savedAt: now, savedBy: 'Editor',
    project, chapters: [chapter], activity: [],
  });
}

test('untouched projects still open with no material records', () => {
  assert.equal(parsePortableProjectFile(projectContents(original)).chapters[0].materials, undefined);
});

test('local save and reopen preserve separate item clearance and contributor declarations, and unchanged saves do not write', async () => {
  let contents = projectContents(original);
  let writes = 0;
  const open = () => new LocalFileTrackerBackend({
    fileToken: 'test', contents, initialHash: 'local', editorLabel: 'Editor',
    fileApi: { saveProjectFile: async (_token, _hash, next) => {
      contents = next;
      writes++;
      return { ok: true, hash: 'local', message: 'saved' };
    } },
  });
  const staged = { ...original, materials: [photo, { ...photo, id: 'item-2', kind: 'table' as const, label: 'Table 1', caption: 'Inventory' }], contributorDeclarations: [declaration] };
  assert.equal((await open().saveChapter(staged, 0, 'Editor')).kind, 'ok');
  const restored = parsePortableProjectFile(contents).chapters[0];
  assert.deepEqual(restored.materials, staged.materials);
  assert.deepEqual(restored.contributorDeclarations, [declaration]);
  assert.equal(restored.materials?.[0].permissionStatus, 'pending');
  assert.equal((await open().saveChapter(structuredClone(restored), 1, 'Editor')).kind, 'unchanged');
  await assert.rejects(open().saveChapter({ ...restored, materials: [{ ...photo, permissionStatus: 'granted' }] }, 1, 'Editor'), /invalid/i);
  assert.equal(writes, 1);
});

test('granted rights require their own evidence; reject unsafe references and duplicate row identifiers', () => {
  const invalid = { ...photo, permissionStatus: 'granted' as const };
  assert.match(chapterMaterialsError({ materials: [invalid], contributorDeclarations: [declaration] }) ?? '', /evidence/);
  assert.equal(chapterMaterialsError({ materials: [{ ...invalid, permissionReference: 'permissions/holder.pdf' }] }), undefined);
  for (const reference of ['../fig.jpg', 'C:/fig.jpg', 'javascript:alert(1)', 'https://user:secret@example.org/a', 'https:///figure.example.org/a']) {
    assert.ok(chapterMaterialsError({ materials: [{ ...photo, reference }] }), reference);
    assert.equal(chapterMaterialUrl(reference), undefined);
  }
  assert.ok(chapterMaterialsError({ materials: [photo, photo] }));
  assert.ok(chapterMaterialsError({ contributorDeclarations: [{ ...declaration, reference: '' }] }));
});

test('JSON backup intake preserves materials and detects invalid records; report CSV omits private links', () => {
  const chapter = { ...original, materials: [photo], contributorDeclarations: [declaration] };
  const backup = buildProjectBackup({ chapters: [{ ...chapter }], users: [], auditEvents: [], exportedBy: 'Editor', exportedAt: now, project });
  const parsed = chaptersFromBackup(JSON.parse(JSON.stringify(backup)))[0];
  assert.deepEqual(parsed.materials, [photo]);
  assert.deepEqual(parsed.contributorDeclarations, [declaration]);
  assert.doesNotMatch(chaptersToCsv([{ ...chapter }]), /author\.pdf|contributorDeclarations|\bmaterials\b/);
  backup.collections.chapters[0].materials = [{ ...photo, permissionReference: 'file:///local.pdf' }];
  assert.throws(() => chaptersFromBackup(backup), /Invalid chapter materials/);
});


test('shared project saves records using the existing write lock and refuses a stale revision', async () => {
  const { SharedFolderTrackerBackend } = await import('../src/storage/SharedFolderTrackerBackend');
  let contents = projectContents(original);
  let writes = 0;
  const backend = new SharedFolderTrackerBackend({
    fileToken: 'shared', instanceId: 'editor-1', contents, initialHash: 'shared-hash', editorLabel: 'Editor', canEdit: true,
    fileApi: {
      verifySharedOwnership: async () => ({ ok: true }),
      saveSharedProjectFile: async (_token, _instance, _hash, expectedProjectRevision, next) => {
        assert.equal(expectedProjectRevision, 0);
        contents = next;
        writes++;
        return { ok: true, hash: 'new-hash', message: 'saved' };
      },
      saveSharedProjectFileAs: async () => ({ cancelled: true }),
    },
  });
  const result = await backend.saveChapter({ ...original, contributorDeclarations: [declaration], materials: [photo] }, 0, 'Editor');
  assert.equal(result.kind, 'ok');
  const saved = parsePortableProjectFile(contents).chapters[0];
  assert.deepEqual(saved.materials, [photo]);
  assert.deepEqual(saved.contributorDeclarations, [declaration]);
  assert.equal((await backend.saveChapter({ ...saved, materials: [] }, 0, 'Editor')).kind, 'conflict');
  assert.equal((await backend.saveChapter(structuredClone(saved), 1, 'Editor')).kind, 'unchanged');
  assert.equal(writes, 1);
});

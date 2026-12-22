import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StorageModeChooser } from '../src/components/StorageModeChooser';
import { buildSharedProjectLockStateForPortableMode, releaseOwnedLock } from '../src/storage/sharedProjectLockState';

test('close after a failed heartbeat checks remaining ownership and reports release failures', async () => {
  let instanceId = 'ours';
  let attempts = 0;
  const api = {
    readSharedProjectLock: async () => ({ok:true, lock:{instanceId,editorLabel:'Tester',acquiredAt:'now',heartbeatAt:'now'}}),
    releaseSharedProjectLock: async () => ({ok:++attempts > 1,message:'Lock busy.'}),
  };
  await assert.rejects(releaseOwnedLock(api, 'book', 'ours'), /Lock busy.*Retry Close project/);
  await releaseOwnedLock(api, 'book', 'ours');
  instanceId = 'successor';
  await releaseOwnedLock(api, 'book', 'ours');
  assert.equal(attempts, 2);
});
import { shouldClearBackendOnStorageChange } from '../src/storage/backendLifecycle';

test('storage chooser offers local and shared files without cloud account setup', () => {
  const html = renderToStaticMarkup(
    React.createElement(StorageModeChooser, {
      busy: false,
      message: '',
      error: null,
      onChooseLocalProjectFolder: async () => ({ cancelled: true }),
      onCreateLocalProject: async () => {},
      onCreateProjectTemplates: async () => {},
      onOpenLocalProject: async () => {},
      onRestoreBackup: async () => {},
      onOpenSharedProject: async () => {},
    }),
  );
  assert.match(html, /Choose project folder/);
  assert.match(html, /Start a new book/);
  const groups = [...html.matchAll(/<details([^>]*name="book-projects"[^>]*)>\s*<summary[^>]*>([^<]+)<\/summary>/g)];
  assert.deepEqual(groups.map(match => match[2]), [
    'Open project', 'Start a new book / Import an existing book', 'Restore from JSON backup', 'Compare project copies',
  ]);
  assert.deepEqual(groups.map(match => /\bopen\b/.test(match[1])), [true, false, false, false]);
  assert.ok(html.indexOf('id="project-editor-name"') < html.indexOf('<details'));
  assert.match(html, /Import an existing book/);
  assert.doesNotMatch(html, />Create project</);
  assert.match(html, /Open local project/);
  assert.match(html, /Restore from JSON backup/);
  assert.match(html, /Open shared project file/);
  assert.doesNotMatch(html, /Firebase|Sign in/i);
  assert.match(html, /Google Drive projects open read-only/);
});

test('storage chooser uses one labeled editor name for all project actions', () => {
  const html = renderToStaticMarkup(
    React.createElement(StorageModeChooser, {
      busy: false,
      message: '',
      error: null,
      onChooseLocalProjectFolder: async () => ({ cancelled: true }),
      onCreateLocalProject: async () => {},
      onCreateProjectTemplates: async () => {},
      onOpenLocalProject: async () => {},
      onRestoreBackup: async () => {},
      onOpenSharedProject: async () => {},
    }),
  );

  assert.equal((html.match(/id="project-editor-name"/g) ?? []).length, 1);
  assert.match(html, /<label for="project-editor-name"[^>]*>Editor&#x27;s name <span[^>]+>\(for the edit history\)<\/span><\/label>/);
  assert.match(html, /id="project-editor-name"[^>]*maxlength="80"/i);
  assert.match(html, /aria-describedby="project-editor-help"/);
});

test('local project mode does not retain a shared-project lock token', () => {
  assert.deepEqual(
    buildSharedProjectLockStateForPortableMode('local-file', 'local-token', true, {
      editorLabel: 'Editor',
      acquiredAt: '2026-01-01T00:00:00.000Z',
      heartbeatAt: '2026-01-01T00:00:00.000Z',
    }),
    {
      canEdit: false,
      fileToken: '',
      lock: null,
    },
  );
});

test('shared project mode keeps the shared lock token and edit state', () => {
  const lock = {
    editorLabel: 'Editor',
    acquiredAt: '2026-01-01T00:00:00.000Z',
    heartbeatAt: '2026-01-01T00:00:00.000Z',
  };

  assert.deepEqual(
    buildSharedProjectLockStateForPortableMode('shared-folder', 'shared-token', true, lock),
    {
      canEdit: true,
      fileToken: 'shared-token',
      lock,
    },
  );
});

test('local and shared modes preserve the backend when storage-kind cleanup runs', () => {
  assert.equal(shouldClearBackendOnStorageChange('local-file'), false);
  assert.equal(shouldClearBackendOnStorageChange('shared-folder'), false);
  assert.equal(shouldClearBackendOnStorageChange(null), true);
});

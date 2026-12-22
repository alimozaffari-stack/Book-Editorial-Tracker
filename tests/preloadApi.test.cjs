const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadPreloadApi() {
  const source = fs.readFileSync(path.resolve(__dirname, '../electron/preload.cjs'), 'utf8');
  const calls = [];
  let exposed;
  const electron = {
    contextBridge: {
      exposeInMainWorld(name, api) {
        exposed = { name, api };
      },
    },
    ipcRenderer: {
      invoke(channel, ...args) {
        calls.push([channel, ...args]);
        return Promise.resolve(null);
      },
    },
  };
  const sandbox = {
    require(id) {
      if (id === 'electron') return electron;
      throw new Error(`Unexpected preload dependency: ${id}`);
    },
  };

  vm.runInNewContext(source, sandbox, { filename: 'electron/preload.cjs' });
  return { exposed, calls };
}

test('template preview passes bytes only', async () => {
  const { exposed, calls } = loadPreloadApi();
  const bytes = new Uint8Array([7, 8]);
  await exposed.api.previewWordTemplate(bytes);
  assert.deepEqual(calls, [['preview-word-template', bytes]]);
});

test('desktop preload exposes the complete project-folder intake API', async () => {
  const { exposed, calls } = loadPreloadApi();
  assert.equal(exposed.name, 'editorialTracker');

  await exposed.api.scanProjectFolder();
  await exposed.api.resumeProjectFolder();
  await exposed.api.inspectProjectDocx('CH01/Initial/file.docx');
  await exposed.api.forgetProjectFolder();
  await exposed.api.openFolderForFile('C:\\Reports\\scan.csv');

  assert.deepEqual(calls, [
    ['scan-project-folder'],
    ['resume-project-folder'],
    ['inspect-project-docx', 'CH01/Initial/file.docx'],
    ['forget-project-folder'],
    ['open-folder-for-file', 'C:\\Reports\\scan.csv'],
  ]);
});

test('desktop preload sends Save As exports in the main-process payload shape', async () => {
  const { exposed, calls } = loadPreloadApi();

  await exposed.api.saveLocalExport('report.csv', 'chapter_id,title');

  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'save-local-export');
  assert.equal(calls[0][1].filename, 'report.csv');
  assert.equal(calls[0][1].contents, 'chapter_id,title');
});

test('desktop preload confirms reviewed Templates setup with a token only', async () => {
  const { exposed, calls } = loadPreloadApi();
  await exposed.api.planLocalProjectSetup();
  await exposed.api.createProjectTemplatesFromPlan('preview-token');
  assert.deepEqual(calls, [
    ['plan-local-project-setup'],
    ['create-project-templates-from-plan', 'preview-token'],
  ]);
});

test('desktop appearance uses dedicated preference channels without project data', async () => {
  const { exposed, calls } = loadPreloadApi();
  await exposed.api.getAppearance();
  await exposed.api.setAppearance('classic');
  assert.deepEqual(calls, [['get-appearance'], ['set-appearance', 'classic']]);
  await exposed.api.getSpacing();
  await exposed.api.setSpacing('compact');
  assert.deepEqual(calls.slice(2), [['get-spacing'], ['set-spacing', 'compact']]);
});

test('desktop preload forwards bounded manuscript compiler requests', async () => {
  const { exposed, calls } = loadPreloadApi();
  const request = { format: 'docx', projectName: 'Book', chapters: [] };
  const source = { sourceSha256: 'a'.repeat(64) };

  await exposed.api.checkCompilerSources(request);
  await exposed.api.compileManuscript(request);
  await exposed.api.locateCompilerSource(source);

  assert.deepEqual(calls, [['check-compiler-sources', request], ['compile-manuscript', request], ['locate-compiler-source', source]]);
});

test('the chapter materials file picker and reveal do not use manuscript intake', async () => {
  const { exposed, calls } = loadPreloadApi();
  const project = { fileToken: 'token', mode: 'local', instanceId: 'editor' };
  const reference = { ...project, reference: 'Tracker chapter materials/example.jpg' };
  await exposed.api.uploadChapterMaterial(project);
  await exposed.api.revealChapterMaterial(reference);
  assert.deepEqual(calls, [['upload-chapter-material', project], ['reveal-chapter-material', reference]]);
});

test('the proposal and contract picker and opening IPCs are scoped to the active project', async () => {
  const { exposed, calls } = loadPreloadApi();
  const context = { fileToken: 'active-token', generationId: 'active-generation' };
  const entry = { ...context, recordId: 'contract', reference: 'Proposal/Contract.pdf' };
  await exposed.api.pickProjectRecordFile(context);
  await exposed.api.openProjectRecord(entry);
  await exposed.api.closeProjectRecordContext(context.fileToken);
  assert.deepEqual(calls, [['pick-project-record-file', context], ['open-project-record', entry], ['close-project-record-context', context.fileToken]]);
});

test('preload exposes only named operations and forwards lock observations unchanged', async () => {
  const { exposed, calls } = loadPreloadApi();
  assert.equal(exposed.name, 'editorialTracker');
  assert.deepEqual(Object.keys(exposed.api).filter(key => /firebase|^(invoke|on|send|ipcRenderer|require)$/i.test(key)), []);
  const observed = { instanceId: 'other', heartbeatAt: '2026-12-19T00:00:00Z' };
  await exposed.api.forceUnlockSharedProjectLock('token','this','FORCE UNLOCK',observed);
  assert.deepEqual(calls, [['force-unlock-shared-project-lock','token','this','FORCE UNLOCK',observed]]);
});

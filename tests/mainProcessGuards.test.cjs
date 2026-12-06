const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadMainHarness(t) {
  const electronDir = path.resolve(__dirname, '../electron');
  const mainPath = path.join(electronDir, 'main.cjs');
  const distIndexPath = path.join(electronDir, '..', 'dist', 'index.html');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-main-guards-'));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));

  const ipcHandlers = new Map();
  const webContentsListeners = new Map();
  const appListeners = new Map();
  const openExternalCalls = [];
  let dialogOpenResult = { canceled: true, filePaths: [] };
  let dialogSaveResult = { canceled: true };
  let saveDialogCalls = 0;

  let resolveLocalServer;
  const localServerDeferred = new Promise((resolve) => {
    resolveLocalServer = resolve;
  });

  class MockBrowserWindow {
    static fromWebContents() {
      return null;
    }
    static getAllWindows() {
      return [];
    }
    constructor() {
      this.webContents = {
        setWindowOpenHandler() {},
        on(event, handler) {
          const list = webContentsListeners.get(event) ?? [];
          list.push(handler);
          webContentsListeners.set(event, list);
        },
      };
    }
    loadURL() {
      return Promise.resolve();
    }
    focus() {}
  }

  const mockElectron = {
    app: {
      getPath(name) {
        if (name === 'userData') return userDataDir;
        if (name === 'documents') return userDataDir;
        return userDataDir;
      },
      setPath() {},
      setName() {},
      disableHardwareAcceleration() {},
      requestSingleInstanceLock() {
        return true;
      },
      whenReady() {
        return Promise.resolve();
      },
      on(event, handler) {
        const list = appListeners.get(event) ?? [];
        list.push(handler);
        appListeners.set(event, list);
      },
      quit() {},
    },
    BrowserWindow: MockBrowserWindow,
    Menu: { setApplicationMenu() {} },
    shell: {
      openExternal(url) {
        openExternalCalls.push(url);
        return Promise.resolve();
      },
      showItemInFolder() {},
      openPath() {
        return Promise.resolve('');
      },
    },
    dialog: {
      async showOpenDialog() {
        return dialogOpenResult;
      },
      async showSaveDialog() {
        saveDialogCalls += 1;
        return dialogSaveResult;
      },
    },
    ipcMain: {
      handle(channel, handler) {
        ipcHandlers.set(channel, handler);
      },
    },
  };

  const mockFs = {
    ...fs,
    existsSync(target) {
      if (path.resolve(target) === path.resolve(distIndexPath)) {
        return true;
      }
      return fs.existsSync(target);
    },
  };

  const realRequire = Module.createRequire(mainPath);
  const customRequire = (request) => {
    if (request === 'electron') return mockElectron;
    if (request === 'node:fs' || request === 'fs') return mockFs;
    if (request === './local-server.cjs') {
      return {
        startLocalAppServer() {
          return localServerDeferred;
        },
      };
    }
    return realRequire(request);
  };

  const source = fs.readFileSync(mainPath, 'utf8');
  const wrapped = `(function (exports, require, module, __filename, __dirname) {\n${source}\n})`;
  const compiled = vm.runInThisContext(wrapped, { filename: mainPath });
  const moduleObj = { exports: {} };
  compiled(moduleObj.exports, customRequire, moduleObj, mainPath, electronDir);

  return {
    userDataDir,
    ipcHandlers,
    webContentsListeners,
    openExternalCalls,
    setOpenDialogResult(result) {
      dialogOpenResult = result;
    },
    setSaveDialogResult(result) {
      dialogSaveResult = result;
    },
    getSaveDialogCalls() {
      return saveDialogCalls;
    },
    resetSaveDialogCalls() {
      saveDialogCalls = 0;
    },
    async resolveServer(url = 'http://localhost:43119') {
      resolveLocalServer({ url, server: { close() {} } });
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

test('isSafeText / save-firebase-profile accepts realistic mixed-case/digit fields and rejects control chars', async (t) => {
  const harness = loadMainHarness(t);
  const saveHandler = harness.ipcHandlers.get('save-firebase-profile');
  const loadHandler = harness.ipcHandlers.get('load-firebase-profile');

  const validProfile = {
    apiKey: 'TestKey_AbC0123456789-XyZ',
    authDomain: 'MyBook2026.firebaseapp.com',
    projectId: 'MyBook-Project-2026',
    appId: '1:987654321012:web:Ab12Cd34Ef56',
    firestoreDatabaseId: 'MainDb-2026',
  };

  const saved = await saveHandler({}, validProfile);
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.profile, {
    ...validProfile,
    authDomain: 'https://mybook2026.firebaseapp.com',
  });
  const loaded = await loadHandler();
  assert.equal(loaded.ok, true);
  assert.deepEqual(loaded.profile, saved.profile);

  for (const badChar of ['\u0000', '\u001F', '\u007F', '\n']) {
    const rejected = await saveHandler({}, {
      ...validProfile,
      authDomain: `MyBook2026${badChar}.firebaseapp.com`,
    });
    assert.deepEqual(rejected, { ok: false, message: 'Invalid Firebase profile.' });
  }
});

test('will-navigate fails closed before localAppServer is ready and enforces exact origin match', async (t) => {
  const harness = loadMainHarness(t);
  await new Promise((resolve) => setImmediate(resolve));

  const listeners = harness.webContentsListeners.get('will-navigate') ?? [];
  assert.equal(listeners.length, 1);
  const willNavigate = listeners[0];

  const emitNavigate = (url) => {
    let prevented = false;
    willNavigate({ preventDefault() { prevented = true; } }, url);
    return prevented;
  };

  // Before localAppServer is ready, all navigations must be prevented (fail closed).
  assert.equal(emitNavigate('http://localhost:43119/'), true);
  assert.equal(emitNavigate('https://example.com/docs'), true);
  assert.deepEqual(harness.openExternalCalls, [
    'http://localhost:43119/',
    'https://example.com/docs',
  ]);
  harness.openExternalCalls.length = 0;

  await harness.resolveServer('http://localhost:43119');

  // Same origin is allowed without opening externally.
  assert.equal(emitNavigate('http://localhost:43119/index.html?tab=chapters'), false);
  assert.deepEqual(harness.openExternalCalls, []);

  // Prefix collisions, scheme mismatches, non-http, and malformed URLs must fail closed.
  assert.equal(emitNavigate('http://localhost:431199/'), true);
  assert.equal(emitNavigate('http://localhost:43119.evil.example/'), true);
  assert.equal(emitNavigate('https://localhost:43119/'), true);
  assert.equal(emitNavigate('file:///C:/Windows/win.ini'), true);
  assert.equal(emitNavigate('not a valid url'), true);

  assert.deepEqual(harness.openExternalCalls, [
    'http://localhost:431199/',
    'http://localhost:43119.evil.example/',
    'https://localhost:43119/',
  ]);
});

test('scan-project-folder only updates and persists selectedProjectRoot after scanning succeeds', async (t) => {
  const harness = loadMainHarness(t);
  const scanHandler = harness.ipcHandlers.get('scan-project-folder');
  const inspectHandler = harness.ipcHandlers.get('inspect-project-docx');
  const prefsPath = path.join(harness.userDataDir, 'project-folder-preferences.json');

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-scan-root-'));
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }));
  const notADir = path.join(workDir, 'not-a-folder.txt');
  fs.writeFileSync(notADir, 'plain file', 'utf8');

  // Initial failed scan must not persist preferences or assign selectedProjectRoot.
  harness.setOpenDialogResult({ canceled: false, filePaths: [notADir] });
  await assert.rejects(() => scanHandler(), /regular project folder/i);
  assert.equal(fs.existsSync(prefsPath), false);
  await assert.rejects(() => inspectHandler({}, 'CH01/Drafts/file.docx'), /Choose the project folder again/);

  // Valid scan succeeds and persists selectedProjectRoot.
  const validRoot = path.join(workDir, 'BookRoot');
  const chapterDir = path.join(validRoot, 'CH01', 'Initial');
  fs.mkdirSync(chapterDir, { recursive: true });
  fs.writeFileSync(path.join(validRoot, '..draft.docx'), 'docx-bytes', 'utf8');
  harness.setOpenDialogResult({ canceled: false, filePaths: [validRoot] });
  const scanResult = await scanHandler();
  assert.equal(scanResult.displayLabel.endsWith('BookRoot'), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(prefsPath, 'utf8')), { selectedProjectRoot: validRoot });

  // A later failing scan must preserve the previously selected root and preferences file.
  harness.setOpenDialogResult({ canceled: false, filePaths: [notADir] });
  await assert.rejects(() => scanHandler(), /regular project folder/i);
  assert.deepEqual(JSON.parse(fs.readFileSync(prefsPath, 'utf8')), { selectedProjectRoot: validRoot });

  // inspect-project-docx accepts filenames starting with '..' inside selectedProjectRoot,
  // while still rejecting parent traversal ('..' and '../outside.docx').
  const inspected = await inspectHandler({}, '..draft.docx');
  assert.equal(inspected.fileName, '..draft.docx');
  await assert.rejects(() => inspectHandler({}, '..'), /Invalid project-relative Word document/);
  await assert.rejects(() => inspectHandler({}, '../outside.docx'), /Invalid project-relative Word document/);
});

test('compile-manuscript desktop save boundary enforces full authorised publisher roster, revision, hash and disk integrity before writing', async (t) => {
  const crypto = require('node:crypto');
  const JSZip = require('jszip');
  const harness = loadMainHarness(t);
  const chooseProject = harness.ipcHandlers.get('choose-project-file');
  const compileHandler = harness.ipcHandlers.get('compile-manuscript');
  const sender = { id: 'win-1' };
  const event = { sender };

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-pub-boundary-'));
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }));

  const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
  const docx1Bytes = Buffer.from('PK\x03\x04CH01-approved-bytes');
  const docx2Bytes = Buffer.from('PK\x03\x04CH02-approved-bytes');
  const docx1Rel = 'sources/CH01_approved.docx';
  const docx2Rel = 'sources/CH02_approved.docx';
  fs.mkdirSync(path.join(workDir, 'sources'), { recursive: true });
  fs.writeFileSync(path.join(workDir, docx1Rel), docx1Bytes);
  fs.writeFileSync(path.join(workDir, docx2Rel), docx2Bytes);

  const projectPath = path.join(workDir, 'book.betp.json');
  const makeProjectJson = (revision, chapters) => JSON.stringify({
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: revision,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'Editor',
    project: {
      name: 'Boundary Book',
      generationId: 'boundary-gen',
      startedAt: '2026-01-01T00:00:00.000Z',
      startedBy: 'Editor',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    chapters,
    activity: [],
  }, null, 2);

  const baseChapters = [
    {
      id: 'CH00', title: 'Introduction', contributorName: 'Editors',
      editorialWorkScope: 'introduction', editorialWorkStatus: 'not-started',
    },
    {
      id: 'CH01', title: 'Chapter One', contributorName: 'Author One',
      editorialWorkScope: 'contributor', editorialWorkStatus: 'settled',
      manuscriptReadiness: 'ready',
      manuscriptReadyFile: docx1Rel, manuscriptReadyFileSha256: sha256(docx1Bytes),
    },
    {
      // Legacy settled contributor with blank manuscriptReadiness MUST be in authorised roster!
      id: 'CH02', title: 'Chapter Two', contributorName: 'Author Two',
      editorialWorkScope: 'contributor', editorialWorkStatus: 'settled',
      manuscriptReadyFile: docx2Rel, manuscriptReadyFileSha256: sha256(docx2Bytes),
    },
    {
      id: 'CH03', title: 'Open Chapter', contributorName: 'Author Three',
      editorialWorkScope: 'contributor', editorialWorkStatus: 'open',
      manuscriptReadiness: 'not-ready',
    },
  ];

  const initialContents = makeProjectJson(12, baseChapters);
  fs.writeFileSync(projectPath, initialContents, 'utf8');
  const initialHash = sha256(Buffer.from(initialContents, 'utf8'));

  harness.setOpenDialogResult({ canceled: false, filePaths: [projectPath] });
  const opened = await chooseProject(event);
  assert.equal(opened.cancelled, false);
  const projectContext = {
    fileToken: opened.fileToken,
    storageMode: 'local',
    expectedProjectRevision: 12,
    expectedProjectHash: initialHash,
  };

  const outZip = path.join(workDir, 'out', 'publisher-handoff.zip');
  fs.mkdirSync(path.dirname(outZip), { recursive: true });
  harness.setSaveDialogResult({ canceled: false, filePath: outZip });

  const ch01Req = {
    id: 'CH01', title: 'Chapter One',
    source: { stage: 'publisher-ready-file', sourceFileName: 'CH01_approved.docx', sourceRelativePath: docx1Rel, sourceSha256: sha256(docx1Bytes) },
  };
  const ch02Req = {
    id: 'CH02', title: 'Chapter Two',
    source: { stage: 'publisher-ready-file', sourceFileName: 'CH02_approved.docx', sourceRelativePath: docx2Rel, sourceSha256: sha256(docx2Bytes) },
  };

  // 1. Omission rejected (renderer sends only CH01, dropping CH02)
  harness.resetSaveDialogCalls();
  await assert.rejects(
    () => compileHandler(event, { mode: 'publisher', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, projectContext, chapters: [ch01Req] }),
    /CH02/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);
  assert.equal(fs.existsSync(outZip), false);

  // 2. Extra chapter rejected (CH03 is open / not in authorised roster)
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, projectContext,
      chapters: [ch01Req, ch02Req, { id: 'CH03', title: 'Open Chapter', source: ch01Req.source }],
    }),
    /CH03/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);

  // 3. Duplicate IDs rejected (including case-insensitive collision)
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, projectContext,
      chapters: [ch01Req, { ...ch01Req, id: 'ch01' }, ch02Req],
    }),
    /duplicate.*CH01|CH01.*duplicate/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);

  // 4. Stale revision rejected
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true,
      projectContext: { ...projectContext, expectedProjectRevision: 11 },
      chapters: [ch01Req, ch02Req],
    }),
    /revision|stale/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);

  // 5. Changed file on disk rejected EVEN IF an old copy exists in stage-document-index.json
  const backupCopy = path.join(workDir, 'backup-copy-ch02.docx');
  fs.writeFileSync(backupCopy, docx2Bytes);
  fs.writeFileSync(
    path.join(harness.userDataDir, 'stage-document-index.json'),
    JSON.stringify({ version: 1, entries: { [sha256(docx2Bytes)]: backupCopy } }),
    'utf8',
  );
  fs.writeFileSync(path.join(workDir, docx2Rel), Buffer.from('PK\x03\x04CH02-TAMPERED'));
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, projectContext,
      chapters: [ch01Req, ch02Req],
    }),
    /CH02/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);
  assert.equal(fs.existsSync(outZip), false);

  // Restore exact approved bytes for CH02 -> positive full export succeeds!
  fs.writeFileSync(path.join(workDir, docx2Rel), docx2Bytes);
  const result = await compileHandler(event, {
    mode: 'publisher', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, projectContext,
    chapters: [ch01Req, ch02Req],
  });
  assert.equal(result.cancelled, false);
  assert.equal(result.includedChapters, 2);
  assert.equal(fs.existsSync(outZip), true);

  const zip = await JSZip.loadAsync(fs.readFileSync(outZip));
  const entryNames = Object.keys(zip.files).filter(name => name.endsWith('.docx'));
  assert.deepEqual(entryNames, ['CH01/CH01_approved.docx', 'CH02/CH02_approved.docx']);
  assert.equal(sha256(await zip.file('CH01/CH01_approved.docx').async('nodebuffer')), sha256(docx1Bytes));
  assert.equal(sha256(await zip.file('CH02/CH02_approved.docx').async('nodebuffer')), sha256(docx2Bytes));
  const metadata = JSON.parse(await zip.file('manuscript-metadata.json').async('string'));
  assert.deepEqual(metadata.chapters.map(c => [c.sequence, c.id, c.sha256]), [
    [1, 'CH01', sha256(docx1Bytes)],
    [2, 'CH02', sha256(docx2Bytes)],
  ]);

  // 6. Token swap / inactive project token rejected
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true,
      projectContext: { ...projectContext, fileToken: '00000000-0000-0000-0000-000000000000' },
      chapters: [ch01Req, ch02Req],
    }),
    /currently opened saved project/i,
  );

  // 7. Missing approved file reference in saved project rejected before Save As
  const pendingChapters = baseChapters.map(ch => ch.id === 'CH02'
    ? { ...ch, manuscriptReadyFile: undefined, manuscriptReadyFileSha256: undefined }
    : ch);
  const pendingContents = makeProjectJson(13, pendingChapters);
  const pendingPath = path.join(workDir, 'book-pending.betp.json');
  fs.writeFileSync(pendingPath, pendingContents, 'utf8');
  harness.setOpenDialogResult({ canceled: false, filePaths: [pendingPath] });
  const pendingOpened = await chooseProject(event);
  harness.resetSaveDialogCalls();
  const pendingOut = path.join(workDir, 'out', 'pending.zip');
  harness.setSaveDialogResult({ canceled: false, filePath: pendingOut });
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true,
      projectContext: { fileToken: pendingOpened.fileToken, storageMode: 'local', expectedProjectRevision: 13, expectedProjectHash: sha256(Buffer.from(pendingContents, 'utf8')) },
      chapters: [ch01Req],
    }),
    /CH02.*missing approved file reference/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);
  assert.equal(fs.existsSync(pendingOut), false);

  // 8. Intentional partial export in production-stage mode works, and rejects publisher-ready-file stage
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'stages', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true,
      chapters: [ch01Req],
    }),
    /production-stage mode/i,
  );
  const partialZip = path.join(workDir, 'out', 'stages-partial.zip');
  harness.setSaveDialogResult({ canceled: false, filePath: partialZip });
  const partialResult = await compileHandler(event, {
    mode: 'stages', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true,
    chapters: [{
      id: 'CH01', title: 'Chapter One',
      source: { stage: 'revision', roundNumber: 1, effectiveOn: '2026-01-01', sourceFileName: 'CH01_approved.docx', sourceSha256: sha256(docx1Bytes) },
    }],
  });
  // Remember CH01 in index so stages mode resolves it
  assert.equal(partialResult.unavailableSource?.chapterId, 'CH01');
  fs.writeFileSync(
    path.join(harness.userDataDir, 'stage-document-index.json'),
    JSON.stringify({ version: 1, entries: { [sha256(docx1Bytes)]: path.join(workDir, docx1Rel) } }),
    'utf8',
  );
  const partialOk = await compileHandler(event, {
    mode: 'stages', format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true,
    chapters: [{
      id: 'CH01', title: 'Chapter One',
      source: { stage: 'revision', roundNumber: 1, effectiveOn: '2026-01-01', sourceFileName: 'CH01_approved.docx', sourceSha256: sha256(docx1Bytes) },
    }],
  });
  assert.equal(partialOk.cancelled, false);
  assert.equal(partialOk.includedChapters, 1);
  assert.equal(fs.existsSync(partialZip), true);
});

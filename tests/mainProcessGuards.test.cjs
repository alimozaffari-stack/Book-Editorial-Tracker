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
  const openPathCalls = [];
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
      openPath(file) {
        openPathCalls.push(file);
        return Promise.resolve('');
      },
    },
    dialog: {
      async showOpenDialog(options) {
        return typeof dialogOpenResult === 'function' ? dialogOpenResult(options) : dialogOpenResult;
      },
      async showSaveDialog() {
        saveDialogCalls += 1;
        return typeof dialogSaveResult === 'function' ? dialogSaveResult() : dialogSaveResult;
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
    openPathCalls,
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

test('proposal and contract records open only saved HTTPS links or documents inside the active project', async (t) => {
  const harness = loadMainHarness(t);
  const projectDir = path.join(harness.userDataDir, 'synthetic-book');
  const otherDir = path.join(harness.userDataDir, 'outside-book');
  fs.mkdirSync(projectDir);
  fs.mkdirSync(otherDir);
  const filename = path.join(projectDir, 'signed contract.pdf');
  const outsideFile = path.join(otherDir, 'outside.pdf');
  const projectFile = path.join(projectDir, 'book.betp');
  fs.writeFileSync(filename, 'Synthetic contract');
  fs.writeFileSync(outsideFile, 'Synthetic outside file');
  const recordLinks = [
    { id: 'proposal', kind: 'proposal', label: 'Proposal', reference: 'https://publisher.example.org/restricted/proposal' },
    { id: 'contract', kind: 'contract', label: 'Signed contract', reference: 'signed contract.pdf' },
    { id: 'external', kind: 'amendment', label: 'Escaped file', reference: 'escape/outside.pdf' },
  ];
  fs.writeFileSync(projectFile, JSON.stringify({ format: 'book-editorial-tracker-project', version: 1, projectRevision: 1,
    project: { generationId: 'record-test', recordLinks }, chapters: [], activity: [] }));
  const activeEvent = { sender: {} };
  harness.setOpenDialogResult({ canceled: false, filePaths: [projectFile] });
  const opened = await harness.ipcHandlers.get('choose-project-file')(activeEvent);
  const context = { fileToken: opened.fileToken, generationId: 'record-test' };
  const pick = harness.ipcHandlers.get('pick-project-record-file');
  const open = harness.ipcHandlers.get('open-project-record');
  const contract = { ...context, recordId: 'contract', reference: 'signed contract.pdf' };

  harness.setOpenDialogResult({ canceled: true, filePaths: [] });
  assert.deepEqual(await pick(activeEvent, context), {});
  harness.setOpenDialogResult({ canceled: false, filePaths: [filename] });
  assert.deepEqual(await pick(activeEvent, context), { reference: 'signed contract.pdf' });
  harness.setOpenDialogResult({ canceled: false, filePaths: [outsideFile] });
  const attached = await pick(activeEvent, context);
  const second = await pick(activeEvent, context);
  assert.equal(attached.reference, '01 Editorial/Contract and proposal/' + path.basename(outsideFile));
  assert.notEqual(second.reference, attached.reference);
  assert.deepEqual(fs.readFileSync(path.join(projectDir, attached.reference)), fs.readFileSync(outsideFile));
  assert.equal((await open({ sender: {} }, contract)).ok, false);
  assert.equal((await open(activeEvent, { ...contract, generationId: 'old-generation' })).ok, false);
  assert.equal((await open(activeEvent, { ...contract, reference: path.basename(outsideFile) })).ok, false);
  await t.test('a project-relative path cannot follow a link outside the project', async (nested) => {
    try { fs.symlinkSync(otherDir, path.join(projectDir, 'escape'), 'junction'); }
    catch (error) {
      if (error.code !== 'EPERM') throw error;
      return nested.skip('The host sandbox cannot create a directory link.');
    }
    assert.equal((await open(activeEvent, { ...context, recordId: 'external', reference: 'escape/outside.pdf' })).ok, false);
  });
  assert.deepEqual(await open(activeEvent, contract), { ok: true });
  assert.deepEqual(await open(activeEvent, { ...context, recordId: 'proposal', reference: recordLinks[0].reference }), { ok: true });
  harness.ipcHandlers.get('close-project-record-context')(activeEvent, context.fileToken);
  assert.equal((await open(activeEvent, contract)).ok, false);
  assert.deepEqual(harness.openPathCalls, [fs.realpathSync(filename)]);
  assert.deepEqual(harness.openExternalCalls, [recordLinks[0].reference]);
  assert.equal(fs.readFileSync(filename, 'utf8'), 'Synthetic contract');
});

test('neither variant registers unused Firebase profile handlers', t => {
  const h = loadMainHarness(t);
  for (const action of ['save','load','clear']) assert.equal(h.ipcHandlers.has(action + '-firebase-profile'), false);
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
  assert.deepEqual(harness.openExternalCalls, []);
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

  assert.equal(emitNavigate('https://user:password@example.com/'), true);
  assert.equal(emitNavigate('https://example.com/docs'), true);
  assert.deepEqual(harness.openExternalCalls, ['https://localhost:43119/', 'https://example.com/docs']);
});

test('scan-project-folder only updates and persists selectedProjectRoot after scanning succeeds', async (t) => {
  const harness = loadMainHarness(t);
  const scanHandler = harness.ipcHandlers.get('scan-project-folder');
  const inspectHandler = harness.ipcHandlers.get('inspect-project-docx');
  const event = { sender: {} };
  const prefs = () => fs.readdirSync(harness.userDataDir).filter(name => /^project-folder-preferences-/.test(name));
  const file = path.join(harness.userDataDir, 'scan.betp.json');
  fs.writeFileSync(file, JSON.stringify({ format: 'book-editorial-tracker-project', version: 1, projectRevision: 1,
    project: { generationId: 'scan' }, chapters: [], activity: [] }));
  harness.setOpenDialogResult({ canceled: false, filePaths: [file] });
  await harness.ipcHandlers.get('choose-project-file')(event);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-scan-root-'));
  t.after(() => fs.rmSync(workDir, { recursive: true, force: true }));
  const notADir = path.join(workDir, 'not-a-folder.txt');
  fs.writeFileSync(notADir, 'plain file', 'utf8');

  // Initial failed scan must not persist preferences or assign selectedProjectRoot.
  harness.setOpenDialogResult({ canceled: false, filePaths: [notADir] });
  await assert.rejects(() => scanHandler(event), /regular project folder/i);
  assert.equal(prefs().length, 0);
  await assert.rejects(() => inspectHandler(event, 'CH01/Drafts/file.docx'), /Choose the project folder again/);

  // Valid scan succeeds and persists selectedProjectRoot.
  const validRoot = path.join(workDir, 'BookRoot');
  const chapterDir = path.join(validRoot, 'CH01', 'Initial');
  fs.mkdirSync(chapterDir, { recursive: true });
  fs.writeFileSync(path.join(validRoot, '..draft.docx'), 'docx-bytes', 'utf8');
  harness.setOpenDialogResult({ canceled: false, filePaths: [validRoot] });
  const scanResult = await scanHandler(event);
  assert.equal(prefs().length, 1);
  const prefsPath = path.join(harness.userDataDir, prefs()[0]);
  assert.equal(scanResult.displayLabel.endsWith('BookRoot'), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(prefsPath, 'utf8')), { selectedProjectRoot: validRoot });

  // A later failing scan must preserve the previously selected root and preferences file.
  harness.setOpenDialogResult({ canceled: false, filePaths: [notADir] });
  await assert.rejects(() => scanHandler(event), /regular project folder/i);
  assert.deepEqual(JSON.parse(fs.readFileSync(prefsPath, 'utf8')), { selectedProjectRoot: validRoot });

  // inspect-project-docx accepts filenames starting with '..' inside selectedProjectRoot,
  // while still rejecting parent traversal ('..' and '../outside.docx').
  const inspected = await inspectHandler(event, '..draft.docx');
  assert.equal(inspected.fileName, '..draft.docx');
  await assert.rejects(() => inspectHandler(event, '..'), /Invalid project-relative Word document/);
  await assert.rejects(() => inspectHandler(event, '../outside.docx'), /Invalid project-relative Word document/);
});

test('publisher export independently checks reopened chapters against saved sign-off history', () => {
  const { assertPublisherSignoffs } = require('../electron/publisher-compile-policy.cjs');
  const sha = 'a'.repeat(64);
  const a = { id:'A', title:'First', manuscriptReadyFile:'a.docx', manuscriptReadyFileSha256:sha };
  const b = { id:'B', title:'Second' };
  const rows = [{chapterId:'A',title:'First',file:'a.docx',sha256:sha}, {chapterId:'B',title:'Second',file:'',sha256:''}];
  const base = {round:1, recordedBy:'Tester',recordedAt:'2026-12-09T00:00:00Z',effectiveOn:'',note:'Round test'};
  const events = [{...base,kind:'first-submission',snapshot:rows}, {...base,kind:'feedback',chapterIds:['A']}, {...base,kind:'correction',chapterId:'A'}];
  assert.throws(()=>assertPublisherSignoffs([b],events), /fresh sign-off/);
  assert.throws(()=>assertPublisherSignoffs([a,b],events), /fresh sign-off/);
  events.push({...base,kind:'sign-off',chapterId:'A',snapshot:[rows[0]]});
  assert.doesNotThrow(()=>assertPublisherSignoffs([a,b],events));
  assert.throws(()=>assertPublisherSignoffs([{...a,title:'Changed title'},b],events), /fresh sign-off/);
  assert.throws(()=>assertPublisherSignoffs([{...a,manuscriptReadyFileSha256:'b'.repeat(64)},b],events), /fresh sign-off/);
  assert.throws(()=>assertPublisherSignoffs([a,b],[...events,{...base,kind:'correction',chapterId:'A'}]),/fresh sign-off/);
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
  const { buildDocx } = require('../electron/manuscript-compiler.cjs');
  const docx1Bytes = await buildDocx('Chapter One', [], {});
  const docx2Bytes = await buildDocx('Chapter Two', [], {});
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
      manuscriptReadiness: 'ready', publisherManuscriptAcceptance: 'accepted',
      manuscriptReadyFile: docx1Rel, manuscriptReadyFileSha256: sha256(docx1Bytes),
    },
    {
      id: 'CH02', title: 'Chapter Two', contributorName: 'Author Two',
      editorialWorkScope: 'contributor', editorialWorkStatus: 'settled',
      publisherManuscriptAcceptance: 'accepted',
      manuscriptReadyFile: docx2Rel, manuscriptReadyFileSha256: sha256(docx2Bytes),
    },
    {
      id: 'CH03', title: 'Legacy Ready Chapter', contributorName: 'Author Three',
      editorialWorkScope: 'contributor', editorialWorkStatus: 'settled',
      manuscriptReadiness: 'ready',
      manuscriptReadyFile: docx1Rel, manuscriptReadyFileSha256: sha256(docx1Bytes),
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

  const outZip = path.join(harness.userDataDir, 'out', 'publisher-handoff.zip');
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

  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', format: 'zip', projectName: 'Boundary Book', projectContext,
      chapters: [ch01Req, ch02Req],
    }),
    /Confirm that revisions are complete/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);
  assert.equal(fs.existsSync(outZip), false);

  // The final confirmation cannot establish acceptance for an older project.
  const legacyChapters = baseChapters.map(({ publisherManuscriptAcceptance: _removed, ...chapter }) => chapter);
  const legacyContents = makeProjectJson(11, legacyChapters);
  const legacyPath = path.join(workDir, 'legacy.betp.json');
  fs.writeFileSync(legacyPath, legacyContents, 'utf8');
  harness.setOpenDialogResult({ canceled: false, filePaths: [legacyPath] });
  const legacyOpened = await chooseProject(event);
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book',
      projectContext: { fileToken: legacyOpened.fileToken, storageMode: 'local', expectedProjectRevision: 11, expectedProjectHash: sha256(legacyContents) },
      chapters: [ch01Req, ch02Req],
    }),
    /no chapters explicitly accepted/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);
  assert.equal(fs.existsSync(outZip), false);
  harness.setOpenDialogResult({ canceled: false, filePaths: [projectPath] });
  await chooseProject(event);

  // 1. Omission rejected (renderer sends only CH01, dropping CH02)
  harness.resetSaveDialogCalls();
  await assert.rejects(
    () => compileHandler(event, { mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, projectContext, chapters: [ch01Req] }),
    /CH02/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);
  assert.equal(fs.existsSync(outZip), false);

  // 2. Extra chapter rejected (CH03 has legacy readiness and an exact file)
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, projectContext,
      chapters: [ch01Req, ch02Req, { id: 'CH03', title: 'Legacy Ready Chapter', source: ch01Req.source }],
    }),
    /CH03/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);

  // 3. Duplicate IDs rejected (including case-insensitive collision)
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, projectContext,
      chapters: [ch01Req, { ...ch01Req, id: 'ch01' }, ch02Req],
    }),
    /duplicate.*CH01|CH01.*duplicate/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);

  // 4. Stale revision rejected
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true,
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
      mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, projectContext,
      chapters: [ch01Req, ch02Req],
    }),
    /CH02/i,
  );
  assert.equal(harness.getSaveDialogCalls(), 0);
  assert.equal(fs.existsSync(outZip), false);

  // Restore exact approved bytes for CH02 -> positive full export succeeds!
  fs.writeFileSync(path.join(workDir, docx2Rel), docx2Bytes);
  const result = await compileHandler(event, {
    mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true, includeContents: true, projectContext,
    chapters: [{ ...ch01Req, contributorName: 'Unverified override' }, ch02Req],
  });
  assert.equal(result.cancelled, false);
  assert.equal(result.includedChapters, 2);
  assert.equal(fs.existsSync(outZip), true);

  const zip = await JSZip.loadAsync(fs.readFileSync(outZip));
  const contents = await zip.file('table-of-contents.md').async('string');
  assert.match(contents, /CH01: .*Author One[\s\S]*CH02: .*Author Two/);
  assert.doesNotMatch(contents, /CH03|Unverified override/);
  const entryNames = Object.keys(zip.files).filter(name => name.endsWith('.docx'));
  assert.deepEqual(entryNames, ['CH01/CH01_approved.docx', 'CH02/CH02_approved.docx']);
  assert.equal(sha256(await zip.file('CH01/CH01_approved.docx').async('nodebuffer')), sha256(docx1Bytes));
  assert.equal(sha256(await zip.file('CH02/CH02_approved.docx').async('nodebuffer')), sha256(docx2Bytes));
  const metadata = JSON.parse(await zip.file('manuscript-metadata.json').async('string'));
  assert.deepEqual(metadata.chapters.map(c => [c.sequence, c.id, c.sha256]), [
    [1, 'CH01', sha256(docx1Bytes)],
    [2, 'CH02', sha256(docx2Bytes)],
  ]);

  const orderedRequest = {
    mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book',
    includeContents: true, includeMetadata: true, projectContext, chapters: [ch01Req, ch02Req],
  };
  const originalBook = fs.readFileSync(projectPath);
  for (const format of ['md', 'zip', 'docx']) {
    const target = path.join(harness.userDataDir, 'out', 'stale.' + format);
    for (const changeBook of [true, false]) {
      harness.setSaveDialogResult(() => {
        if (changeBook) {
          const revoked = JSON.parse(originalBook);
          delete revoked.chapters[0].publisherManuscriptAcceptance;
          fs.writeFileSync(projectPath, JSON.stringify(revoked));
        } else fs.writeFileSync(path.join(workDir, docx1Rel), docx2Bytes);
        return { canceled:false, filePath:target };
      });
      await assert.rejects(() => compileHandler(event, { ...orderedRequest, format }), changeBook ? /stale project/i : /CH01: source changed/i);
      assert.equal(fs.existsSync(target), false);
      fs.writeFileSync(projectPath, originalBook);
      fs.writeFileSync(path.join(workDir, docx1Rel), docx1Bytes);
    }
  }
  const external = path.join(harness.userDataDir, 'out', 'external.docx');
  fs.writeFileSync(external, docx1Bytes);
  harness.setOpenDialogResult({ canceled:false, filePaths:[external] });
  await harness.ipcHandlers.get('select-docx')(event);
  harness.setSaveDialogResult({ canceled:false, filePath:external });
  await assert.rejects(() => compileHandler(event, { ...orderedRequest, format:'docx' }), /source document/i);
  await assert.rejects(() => compileHandler(event, { mode:'stages', format:'docx', projectContext,
    chapters:[{id:'CH01',title:'Draft',source:{stage:'working-draft-file',sourceSha256:sha256(docx1Bytes)}}] }), /source document/i);
  assert.deepEqual(fs.readFileSync(external), docx1Bytes);
  const alias = path.join(harness.userDataDir, 'out', 'alias.docx');
  fs.linkSync(external, alias);
  harness.setSaveDialogResult({ canceled:false, filePath:alias });
  await assert.rejects(() => compileHandler(event, { ...orderedRequest, format:'docx' }), /source document|outside the selected project folder/i);
  assert.deepEqual(fs.readFileSync(external), docx1Bytes);
  harness.setSaveDialogResult({ canceled:false, filePath:outZip });
  harness.resetSaveDialogCalls();
  for (const chapterOrder of [['CH01'], ['CH02', 'CH02'], ['CH03', 'CH02']]) {
    await assert.rejects(() => compileHandler(event, { ...orderedRequest, chapterOrder }), /each included chapter exactly once/);
  }
  assert.equal(harness.getSaveDialogCalls(), 0);
  await compileHandler(event, { ...orderedRequest, chapterOrder: ['CH02','CH01'] });
  const reversed = await JSZip.loadAsync(fs.readFileSync(outZip));
  assert.match(await reversed.file('table-of-contents.md').async('string'), /CH02: .*Author Two[\s\S]*CH01: .*Author One/);
  assert.deepEqual(JSON.parse(await reversed.file('manuscript-metadata.json').async('string')).chapters.map(c=>c.id), ['CH02','CH01']);

  // 6. Token swap / inactive project token rejected
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true,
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
  const pendingOut = path.join(harness.userDataDir, 'out', 'pending.zip');
  harness.setSaveDialogResult({ canceled: false, filePath: pendingOut });
  await assert.rejects(
    () => compileHandler(event, {
      mode: 'publisher', publisherHandoffConfirmed: true, format: 'zip', projectName: 'Boundary Book', includeAbstracts: false, includeMetadata: true,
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
  const partialZip = path.join(harness.userDataDir, 'out', 'stages-partial.zip');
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
  harness.setOpenDialogResult({ canceled: false, filePaths: [path.join(workDir, docx1Rel)] });
  await harness.ipcHandlers.get('select-docx')(event);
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

  // CH02 is absent from the document index. A draft can resolve its fingerprinted
  // stage source relative to the open project in both preflight and export.
  const relativeDraft = {
    mode: 'stages', format: 'zip', projectName: 'Boundary Book',
    projectContext: {
      fileToken: pendingOpened.fileToken, storageMode: 'local', expectedProjectRevision: 13,
      expectedProjectHash: sha256(Buffer.from(pendingContents)),
    },
    chapters: [{
      id: 'CH02', title: 'Chapter Two',
      source: { stage: 'abstract', sourceFileName: 'CH02_approved.docx', sourceRelativePath: docx2Rel, sourceSha256: sha256(docx2Bytes) },
    }],
  };
  const preflight = await harness.ipcHandlers.get('check-compiler-sources')(event, relativeDraft);
  assert.equal(preflight.unavailableSource, undefined);
  const relativeZip = path.join(harness.userDataDir, 'out', 'relative-draft.zip');
  harness.setSaveDialogResult({ canceled: false, filePath: relativeZip });
  assert.equal((await compileHandler(event, relativeDraft)).includedChapters, 1);
  assert.equal(fs.existsSync(relativeZip), true);
  const staleDraft = path.join(harness.userDataDir,'out','stale-working.md');
  harness.setSaveDialogResult(() => {
    fs.writeFileSync(pendingPath,makeProjectJson(14,pendingChapters));
    return {canceled:false,filePath:staleDraft};
  });
  await assert.rejects(() => compileHandler(event,{...relativeDraft,format:'md'}),/stale project/i);
  assert.equal(fs.existsSync(staleDraft),false);
  fs.writeFileSync(pendingPath,pendingContents);
  harness.setSaveDialogResult(() => {
    fs.writeFileSync(path.join(workDir,docx2Rel),docx1Bytes);
    return {canceled:false,filePath:staleDraft};
  });
  await assert.rejects(() => compileHandler(event,{...relativeDraft,format:'md'}),/CH02: source changed/);
  assert.equal(fs.existsSync(staleDraft),false);
  fs.writeFileSync(path.join(workDir,docx2Rel),docx2Bytes);

  // A file chosen just for this draft can be indexed and exported without a stage
  // record or any project edit. It needs an exact fingerprint and draft mode.
  const chosenPath = path.join(workDir, 'chosen-for-draft.docx');
  const chosenBytes = Buffer.from('PK\x03\x04Chosen only for the working draft');
  fs.writeFileSync(chosenPath, chosenBytes);
  harness.setOpenDialogResult({ canceled: false, filePaths: [chosenPath] });
  const selected = await harness.ipcHandlers.get('select-docx')(event);
  const chosenDraft = {
    ...relativeDraft,
    includeMetadata: true,
    chapters: [{ id: 'CH03', title: 'Legacy Ready Chapter',
      source: { stage: 'working-draft-file', sourceFileName: selected.fileName, sourceSha256: selected.sha256 } }],
  };
  const chooserPreflight = harness.ipcHandlers.get('check-compiler-sources');
  assert.equal((await chooserPreflight(event, chosenDraft)).unavailableSource, undefined);
  const chosenZip = path.join(harness.userDataDir, 'out', 'chosen-draft.zip');
  harness.setSaveDialogResult({ canceled: false, filePath: chosenZip });
  await assert.rejects(() => compileHandler(event, { ...chosenDraft, mode: undefined }), /working draft mode/i);
  assert.equal(fs.existsSync(chosenZip), false);
  assert.equal((await compileHandler(event, chosenDraft)).includedChapters, 1);
  const chosenArchive = await JSZip.loadAsync(fs.readFileSync(chosenZip));
  assert.equal(sha256(await chosenArchive.file('CH03/chosen-for-draft.docx').async('nodebuffer')), sha256(chosenBytes));
  assert.equal(fs.readFileSync(pendingPath, 'utf8'), pendingContents);

  const confirmedProject = JSON.parse(makeProjectJson(14, baseChapters));
  confirmedProject.project.publisherEvents = [{kind:'first-submission',historical:true,chapterIds:['CH02'],
    round:1,recordedAt:'2026-01-02T00:00:00.000Z',recordedBy:'Editor',effectiveOn:'',note:'Verified received roster.',
    snapshot:[{chapterId:'CH02',title:baseChapters[2].title,file:docx2Rel,sha256:sha256(docx2Bytes)}]}];
  const confirmedFile = path.join(workDir, 'confirmed-historical-roster.betp.json');
  const confirmedContents = JSON.stringify(confirmedProject);
  fs.writeFileSync(confirmedFile, confirmedContents);
  harness.setOpenDialogResult({canceled:false,filePaths:[confirmedFile]});
  const confirmedOpened = await chooseProject(event);
  const confirmedOutput = path.join(harness.userDataDir, 'out', 'confirmed-historical-roster.zip');
  harness.resetSaveDialogCalls();
  harness.setSaveDialogResult({canceled:false,filePath:confirmedOutput});
  const confirmedRequest = {...orderedRequest,projectContext:{fileToken:confirmedOpened.fileToken,storageMode:'local',
    expectedProjectRevision:14,expectedProjectHash:sha256(confirmedContents)}};
  await assert.rejects(()=>compileHandler(event,confirmedRequest), /CH01.*extra chapter not in authorised publisher roster/i);
  assert.equal(harness.getSaveDialogCalls(),0);
  assert.equal((await compileHandler(event,{...confirmedRequest,chapters:[ch02Req]})).includedChapters,1);
  const confirmedZip = await JSZip.loadAsync(fs.readFileSync(confirmedOutput));
  assert.deepEqual(Object.keys(confirmedZip.files).filter(name=>name.endsWith('.docx')),['CH02/CH02_approved.docx']);
  assert.equal(fs.readFileSync(confirmedFile,'utf8'),confirmedContents);

  confirmedProject.chapters[2].publisherManuscriptAcceptance = undefined;
  const unacceptedFile = path.join(workDir, 'unaccepted-historical-roster.betp.json');
  const unacceptedContents = JSON.stringify(confirmedProject);
  fs.writeFileSync(unacceptedFile,unacceptedContents);
  harness.setOpenDialogResult({canceled:false,filePaths:[unacceptedFile]});
  const unacceptedOpened = await chooseProject(event);
  harness.resetSaveDialogCalls();
  await assert.rejects(()=>compileHandler(event,{...confirmedRequest,chapters:[ch02Req],projectContext:{...confirmedRequest.projectContext,
    fileToken:unacceptedOpened.fileToken,expectedProjectHash:sha256(unacceptedContents)}}),/accepted chapters differ/i);
  assert.equal(harness.getSaveDialogCalls(),0);
});

test('incoming folder tokens are window and book scoped and refuse swapped sources', async t => {
  const h=loadMainHarness(t), event={sender:{}};
  const run=(name,...args)=>h.ipcHandlers.get(name)(event,...args);
  const choose=async (file,command)=>{
    h.setOpenDialogResult({canceled:false,filePaths:[file]});
    return run(command);
  };
  const book=async id=>{
    const file=path.join(h.userDataDir,id+'.betp.json');
    fs.writeFileSync(file,JSON.stringify({format:'book-editorial-tracker-project',version:1,projectRevision:0,project:{generationId:id},activity:[],chapters:[]}));
    await choose(file,'choose-project-file');
  };
  const dir=path.join(h.userDataDir,'incoming');
  fs.mkdirSync(dir);
  const file=path.join(dir,'CH01 Title initial.docx');
  fs.writeFileSync(file,'first');
  fs.writeFileSync(path.join(dir,'~$temp.docx'),'lock');
  await book('one');
  h.setOpenDialogResult(options => {
    assert.equal(options.defaultPath, h.userDataDir);
    assert.deepEqual(options.properties, ['openDirectory']);
    return { canceled: false, filePaths: [dir] };
  });
  const {folder, files: rows}=await run('choose-intake-folder');
  assert.equal(folder,dir);
  assert.equal(rows.length,1);
  const token=rows[0].token;
  assert.ok(!JSON.stringify(rows).includes(dir));
  const read=()=>run('read-intake-docx',token);
  const first=await read();
  const expected={hash:first.sha256,name:first.fileName,size:first.sizeBytes};
  assert.equal(await run('read-intake-docx',token,{...expected,name:'renamed.docx'}),false);
  assert.equal(await run('read-intake-docx',token,{...expected,size:42}),false);
  assert.equal(await run('read-intake-docx',token,expected),true);
  assert.equal(await run('link-intake-documents',[token]),false);
  assert.ok(!fs.readdirSync(h.userDataDir).some(n=>n.startsWith('stage-document-index')));
  assert.throws(()=>run('read-intake-docx',file));
  assert.throws(()=>h.ipcHandlers.get('read-intake-docx')({sender:{}},token));
  const saved=path.join(h.userDataDir,'one.betp.json');
  const contents=JSON.parse(fs.readFileSync(saved,'utf8'));
  contents.chapters=[{id:'CH01',title:'Title',submissions:[{state:'active',sourceFileName:first.fileName,sourceSha256:first.sha256}]}];
  fs.writeFileSync(saved,JSON.stringify(contents));
  assert.equal(run('link-intake-documents',[token]),true);
  const index=path.join(h.userDataDir,fs.readdirSync(h.userDataDir).find(n=>n.startsWith('stage-document-index')));
  assert.equal(JSON.parse(fs.readFileSync(index,'utf8')).entries[first.sha256],fs.realpathSync(file));
  const again=(await choose(dir,'choose-intake-folder')).files[0].token;
  assert.equal(run('read-intake-docx',again,expected),true);
  fs.writeFileSync(index,'broken');
  assert.throws(()=>run('link-intake-documents',[again]));
  assert.equal(fs.readFileSync(index,'utf8'),'broken');
  fs.writeFileSync(file,'swapped');
  assert.throws(()=>run('read-intake-docx',again),/changed/);
  await book('two');
  assert.throws(()=>run('read-intake-docx',again),/book|folder/i);
});

test('managed scans and source associations stay with the saved book across A to B to A', async t => {
  const h = loadMainHarness(t);
  const event = { sender: {} };
  const run = (name, ...args) => h.ipcHandlers.get(name)(event, ...args);
  const choose = (file, name) => {
    h.setOpenDialogResult({ canceled: false, filePaths: [file] });
    return run(name);
  };
  const relative = 'CH01/01 Submissions/same.docx';
  const books = ['A','B'].map(name => {
    const dir = path.join(h.userDataDir, name);
    const root = path.join(h.userDataDir, 'sources-' + name);
    const chapters = path.join(root, '02 Chapters');
    const source = path.join(chapters, relative);
    const file = path.join(dir, 'book.betp.json');
    fs.mkdirSync(dir);
    fs.mkdirSync(path.dirname(source), { recursive: true });
    fs.writeFileSync(source, 'identical');
    fs.writeFileSync(file, JSON.stringify({ format: 'book-editorial-tracker-project', version: 1, projectRevision: 0,
      project: { generationId:'copied' }, activity: [], chapters: [] }));
    for (const folder of ['01 Editorial/Templates', '03 Manuscript/02 Compiled drafts']) {
      fs.mkdirSync(path.join(root, folder), { recursive: true });
      fs.writeFileSync(path.join(root, folder, 'excluded.docx'), 'excluded');
    }
    return { dir, file, root, chapters, source };
  });
  const [a, b] = books;
  fs.writeFileSync(path.join(h.userDataDir, 'project-folder-preferences.json'), JSON.stringify({ selectedProjectRoot:a.root }));
  await choose(a.file, 'choose-project-file');
  assert.equal(await run('resume-project-folder'), null);
  const fromBook = await choose(a.root, 'scan-project-folder');
  const fromChapters = await choose(a.chapters, 'scan-project-folder');
  assert.deepEqual(fromBook.chapterFolders, fromChapters.chapterFolders);
  assert.deepEqual(fromBook.chapterFolders.map(x => x.name), ['CH01']);
  assert.equal(fromBook.chapterFolders[0].stageFolders[0].files[0].relativePath, relative);
  const first = await run('inspect-project-docx', relative);
  await choose(b.file, 'choose-project-file');
  assert.equal(await run('resume-project-folder'), null);
  await assert.rejects(run('inspect-project-docx', relative), /Choose the project folder/);
  const request = { action: 'reveal', sourceSha256: first.sha256, sourceRelativePath: relative };
  assert.equal((await run('open-stage-source', request)).ok, false);
  const check = () => run('check-compiler-sources', { format: 'zip', mode: 'stages',
    chapters: [{ id: 'CH01', title: 'One', source: { stage: 'abstract', sourceSha256: first.sha256, sourceRelativePath: relative } }] });
  assert.equal((await check()).unavailableSources.length, 1);
  await choose(b.root, 'scan-project-folder');
  assert.equal((await check()).unavailableSources.length, 0);
  const alias = path.join(b.chapters, 'alias');
  fs.symlinkSync(a.chapters, alias, 'junction');
  await assert.rejects(run('inspect-project-docx', 'alias/' + relative), /Invalid project-relative/);
  assert.equal((await run('resume-project-folder')).chapterFolders.length, 1);
  const protectedZip = path.join(b.dir, 'inside.zip');
  h.setSaveDialogResult({ canceled: false, filePath: protectedZip });
  await assert.rejects(run('compile-manuscript', { format: 'zip', mode: 'stages',
    chapters: [{ id: 'CH01', title: 'One', source: { stage: 'abstract', sourceSha256: first.sha256, sourceRelativePath: relative } }] }), /outside/);
  assert.equal(fs.existsSync(protectedZip), false);
  fs.writeFileSync(b.source, 'different');
  assert.equal((await check()).unavailableSources.length, 1);
  assert.notEqual((await run('inspect-project-docx', relative)).sha256, first.sha256);
  const report = dir => {
    h.setSaveDialogResult({ canceled:false, filePath:path.join(dir, 'report.csv') });
    return run('save-local-export', { filename:'report.csv', contents:'synthetic' });
  };
  for (const dir of [b.dir, b.root, b.chapters]) {
    await assert.rejects(report(dir), /outside/);
    assert.equal(fs.existsSync(path.join(dir, 'report.csv')), false);
  }
  const exported = await report(h.userDataDir);
  assert.equal(exported.cancelled, false);
  const reveal = h.ipcHandlers.get('open-folder-for-file');
  assert.equal((await reveal(event, exported.filePath)).ok, true);
  assert.equal((await reveal({ sender: {} }, exported.filePath)).ok, false);
  assert.equal((await reveal(event, a.source)).ok, false);
  await choose(a.file, 'choose-project-file');
  assert.equal((await reveal(event, exported.filePath)).ok, false);
  assert.deepEqual((await run('resume-project-folder')).chapterFolders, fromChapters.chapterFolders);
  assert.equal((await run('inspect-project-docx', relative)).sha256, first.sha256);
  assert.equal((await check()).unavailableSources.length, 0);
  fs.renameSync(a.source, a.source + '.moved');
  assert.equal((await check()).unavailableSources.length, 1);
  await choose(b.file, 'choose-project-file');
  assert.equal((await run('inspect-project-docx', relative)).fileName, 'same.docx');
});

test('publisher routes inspect verified Word bytes before showing Save As and preserve originals', async t => {
  const { buildDocx } = require('../electron/manuscript-compiler.cjs');
  const JSZip = require('jszip');
  const sha = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  const h = loadMainHarness(t);
  const event = { sender: {} };
  const clean = await buildDocx('Chapter One', [], {});
  const edited = await JSZip.loadAsync(clean);
  edited.file('word/header1.xml', '<x:hdr xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><x:ins/></x:hdr>');
  const dirty = await edited.generateAsync({ type: 'nodebuffer' });
  for (const [key, bytes] of [['edited',dirty], ['invalid',Buffer.from('PK-invalid')], ['clean',clean]]) {
    const root = path.join(h.userDataDir, key);
    fs.mkdirSync(root);
    const file = path.join(root, 'source.docx');
    fs.writeFileSync(file, bytes);
    const project = path.join(root, 'book.betp.json');
    const chapter = { id: 'CH01', title: 'One', editorialWorkScope: 'contributor', editorialWorkStatus: 'settled',
      publisherManuscriptAcceptance: 'accepted', manuscriptReadyFile: 'source.docx', manuscriptReadyFileSha256: sha(bytes) };
    const contents = JSON.stringify({ format:'book-editorial-tracker-project', version:1, projectRevision:1,
      project:{ name:'Book', generationId:key }, chapters:[chapter], activity:[] });
    fs.writeFileSync(project, contents);
    h.setOpenDialogResult({ canceled: false, filePaths: [project] });
    const opened = await h.ipcHandlers.get('choose-project-file')(event);
    const compile = (format, template, extra={}) => h.ipcHandlers.get('compile-manuscript')(event, {
      mode:'publisher', format, publisherHandoffConfirmed:true, template, projectName:'Book',
      ...extra,
      projectContext: { fileToken:opened.fileToken, storageMode:'local', expectedProjectRevision:1, expectedProjectHash:sha(contents) },
      chapters:[{ id:'CH01', title:'One', source:{ stage:'publisher-ready-file', sourceRelativePath:'source.docx', sourceSha256:sha(bytes) } }],
    });
    if(key==='clean'){
      const tpl=await JSZip.loadAsync(clean);
      const prefix='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const ids=['BerghahnBody','Barghahn-longquotes',...['ChapterTitle','AuthorNames','Heading1','Heading2','Heading3',
        'Captions','Bibliography','endnotes','ToC','Chapterabstract'].map(s=>'Berghahn-'+s)];
      tpl.file('word/styles.xml','<w:styles xmlns:w="'+prefix+'">'+ids.map(id=>'<w:style w:type="paragraph" w:styleId="'+id+'"/>').join('')+'</w:styles>');
      tpl.file('word/document.xml','<w:document xmlns:w="'+prefix+'"><w:body>'+
        '<w:p><w:pPr><w:sectPr/></w:pPr></w:p>'.repeat(2)+'<w:sectPr/></w:body></w:document>');
      const template={fileName:'book.dotx',bytes:await tpl.generateAsync({type:'nodebuffer'})};
      const calls=h.getSaveDialogCalls();
      const review={profile:'volume',publisherHandoffConfirmed:false,reviewOnly:true};
      const result=await compile('docx',template,review);
      assert.equal(result.report[0].chapter,'CH01');
      await assert.rejects(compile('docx',template,{...review,reviewOnly:false}),/Confirm/);
      await assert.rejects(compile('docx',template,{...review,reviewOnly:'true'}),/Confirm/);
      await assert.rejects(compile('docx',template,{...review,profile:'chapter'}),/Working draft/);
      assert.equal(h.getSaveDialogCalls(),calls);
    }
    for (const format of ['zip','md','docx']) {
      const target = path.join(h.userDataDir, key + '.' + format);
      h.setSaveDialogResult({ canceled:false, filePath:target });
      const calls = h.getSaveDialogCalls();
      if (key === 'clean') {
        if (format === 'docx') {
          await assert.rejects(compile(format, { fileName:'style.dotx', bytes:dirty }), /template.*revision/i);
          assert.equal(h.getSaveDialogCalls(), calls);
        }
        assert.equal((await compile(format)).includedChapters, 1);
        assert.ok(fs.statSync(target).size > 0);
      } else {
        await assert.rejects(compile(format), key === 'edited' ? /CH01.*revision/i : /CH01.*inspect/i);
        assert.equal(h.getSaveDialogCalls(), calls);
        assert.equal(fs.existsSync(target), false);
      }
      assert.deepEqual(fs.readFileSync(file), bytes);
    }
  }
});

test('observing a shared owner does not grant its write, heartbeat or release rights to another window', async t => {
  const h = loadMainHarness(t);
  const file = path.join(h.userDataDir, 'book.betp.json');
  const contents = JSON.stringify({format:'book-editorial-tracker-project',version:1,projectRevision:0,project:{generationId:'one'},chapters:[],activity:[]});
  fs.writeFileSync(file, contents);
  const a = {sender:{}}, b = {sender:{}};
  h.setOpenDialogResult({canceled:false, filePaths:[file]});
  const run = (name,...args) => h.ipcHandlers.get(name)(...args);
  const {fileToken} = await run('choose-shared-project-file',a);
  await run('open-recent-project',b,fileToken,'shared');
  const owner = 'reader-visible';
  assert.equal((await run('acquire-shared-project-lock',a,fileToken,'A',owner)).ok,true);
  for (const action of ['verify','heartbeat','release']) {
    assert.equal((await run(action+'-shared-project-lock',b,fileToken,owner)).ok,false);
  }
  assert.equal((await run('save-shared-project-file',b,{fileToken,instanceId:owner,contents})).code,'lock-lost');
  assert.equal((await run('release-shared-project-lock',a,fileToken,owner)).ok,true);
  assert.equal(fs.readFileSync(file,'utf8'),contents);
});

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
        return { canceled: true };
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

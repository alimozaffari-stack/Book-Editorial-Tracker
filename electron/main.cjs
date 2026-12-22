const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { inspectWordPackage, previewWordTemplate } = require('./ooxml-combine.cjs');
const { startLocalAppServer } = require('./local-server.cjs');
const { isPathInsideResolvedRoot } = require('./project-path-policy.cjs');
const {
  isSha256,
  hasLink,
  resolveProjectStageFile,
  resolveFromBook,
  validateStageSourceRequest,
  verifyLocatedStageFile,
} = require('./stage-source-policy.cjs');
const { copyChapterMaterial, resolveChapterMaterial, EXTENSIONS: CHAPTER_MATERIAL_EXTENSIONS } = require('./chapter-material-files.cjs');
const { createProjectFilePolicy, readValidatedProjectFile, assertWritableLocation } = require('./project-file-policy.cjs');
const { PROJECT_RECORD_EXTENSIONS } = require('./project-record-links.mjs');
const { referenceForPickedRecord, resolveSavedRecordTarget } = require('./project-record-files.mjs');
const { createProjectSetupPolicy } = require('./project-setup-policy.cjs');
const { createSharedProjectLockPolicy } = require('./shared-project-lock.cjs');
const {
  buildDocx,
  buildSourceArchive,
  extractDocxText,
  markdownForSections,
} = require('./manuscript-compiler.cjs');
const {
  findDuplicateIds,
  inCompileOrder,
  resolveSavedProjectContext,
  validatePublisherCompileRequest,
} = require('./publisher-compile-policy.cjs');

function projectFilePolicy() {
  return createProjectFilePolicy({
    userDataPath: app.getPath('userData'),
    dialog,
  });
}

function sharedProjectLockPolicy() {
  const filePolicy = projectFilePolicy();
  return createSharedProjectLockPolicy({
    resolveFilePath: (fileToken) => filePolicy.resolveSharedTokenPath(fileToken),
  });
}

const activeProjectBySender = new WeakMap();
function rememberActiveProject(event, fileToken, storageMode) {
  if (event?.sender && typeof fileToken === 'string' && fileToken) {
    activeProjectBySender.set(event.sender, { fileToken, storageMode });
  }
}

ipcMain.handle('list-recent-projects', () => projectFilePolicy().listRecentProjects());
ipcMain.handle('open-recent-project', (event, token, mode) => {
  const result = projectFilePolicy().openRecentProject(token, mode);
  if (result && !result.cancelled && result.fileToken) rememberActiveProject(event, result.fileToken, mode);
  return result;
});
ipcMain.handle('choose-project-file', async (event) => {
  const result = await projectFilePolicy().chooseProjectFile();
  if (result && !result.cancelled && result.fileToken) rememberActiveProject(event, result.fileToken, 'local');
  return result;
});
ipcMain.handle('choose-shared-project-file', async (event) => {
  const result = await projectFilePolicy().chooseSharedProjectFile();
  if (result && !result.cancelled && result.fileToken) rememberActiveProject(event, result.fileToken, 'shared');
  return result;
});
ipcMain.handle('read-current-project', (event, fileToken, instanceId) => {
  const active = activeProjectBySender.get(event.sender);
  if (!active || active.fileToken !== fileToken) throw new Error('The active project changed.');
  if (active.storageMode === 'shared') {
    if (!ownsLock(event, fileToken, instanceId)) throw new Error(deniedLock.message);
    const ownership = sharedProjectLockPolicy().verifySharedProjectLock(fileToken, instanceId);
    if (!ownership.ok) throw new Error(ownership.message);
  }
  const file = active.storageMode === 'shared' ? projectFilePolicy().resolveSharedTokenPath(fileToken)
    : projectFilePolicy().resolveTokenPath(fileToken);
  return readValidatedProjectFile(file).contents;
});
ipcMain.handle('copy-saved-project', (event, fileToken, expectedHash, instanceId) => {
  const active = activeProjectBySender.get(event.sender);
  if (!active || active.fileToken !== fileToken) throw new Error('Reopen the active project before copying.');
  return projectFilePolicy().copySavedProject(fileToken, active.storageMode, expectedHash, drive => {
    if (activeProjectBySender.get(event.sender) !== active) throw new Error('The active project changed.');
    if (active.storageMode === 'shared' && !drive) {
      if (!ownsLock(event, fileToken, instanceId)) throw new Error(deniedLock.message);
      const ownership = sharedProjectLockPolicy().verifySharedProjectLock(fileToken, instanceId);
      if (!ownership.ok) throw new Error(ownership.message);
    }
  });
});
ipcMain.handle('preserve-prior-project', (event, fileToken, expectedHash) => {
  const active = activeProjectBySender.get(event.sender);
  if (!active || active.fileToken !== fileToken) throw new Error('Reopen the active project before making a recovery copy.');
  return projectFilePolicy().preservePriorProject(fileToken, active.storageMode, expectedHash);
});
ipcMain.handle('save-project-file', async (event, payload) => {
  const active = activeProjectBySender.get(event.sender);
  if (active?.storageMode !== 'local' || active.fileToken !== payload?.fileToken) {
    return { ok: false, code: 'stale-disk', message: 'Reopen the active local project before saving.' };
  }
  return projectFilePolicy().saveProjectFile(payload.fileToken, payload.expectedHash, payload.contents);
});
ipcMain.handle('save-project-file-as', async (event, contents) => {
  const result = await projectFilePolicy().saveProjectFileAs(contents);
  if (result && !result.cancelled && result.fileToken) rememberActiveProject(event, result.fileToken, 'local');
  return result;
});
let localProjectSetupPolicy;
function projectSetupPolicy() {
  localProjectSetupPolicy ??= createProjectSetupPolicy({ dialog, filePolicy: projectFilePolicy() });
  return localProjectSetupPolicy;
}
ipcMain.handle('plan-local-project-setup', () => projectSetupPolicy().planLocalProjectSetup());
ipcMain.handle('create-project-templates-from-plan', (_event, token) => projectSetupPolicy().createTemplatesFromPlan(token));
ipcMain.handle('create-local-project-from-plan', (event, planToken, contents) => {
  const result = projectSetupPolicy().createLocalProjectFromPlan(planToken, contents);
  if (result?.fileToken) rememberActiveProject(event, result.fileToken, 'local');
  return result;
});
ipcMain.handle('ensure-local-chapter-folders', (_event, fileToken, chapters) => projectSetupPolicy().ensureLocalChapterFolders(fileToken, chapters));
ipcMain.handle('save-shared-project-file-as', async (event, contents) => {
  const result = await projectFilePolicy().saveSharedProjectFileAs(contents);
  if (result && !result.cancelled && result.fileToken) rememberActiveProject(event, result.fileToken, 'shared');
  return result;
});
const acquiredSharedLocks = new Map();
const deniedLock = { ok: false, code: 'lock-lost', message: 'This window does not own the shared project lock.' };
function ownsLock(event, fileToken, instanceId) {
  return !!event.sender && acquiredSharedLocks.get(fileToken + ':' + instanceId)?.sender === event.sender;
}

ipcMain.handle('acquire-shared-project-lock', async (event, fileToken, editorLabel, instanceId) => {
  const active = activeProjectBySender.get(event.sender);
  if (active?.storageMode !== 'shared' || active.fileToken !== fileToken) return deniedLock;
  const result = await sharedProjectLockPolicy().acquireSharedProjectLock(fileToken, editorLabel, instanceId);
  if (result.ok) acquiredSharedLocks.set(fileToken + ':' + instanceId, { fileToken, instanceId, sender: event.sender });
  return result;
});
ipcMain.handle('heartbeat-shared-project-lock', async (event, fileToken, instanceId) =>
  ownsLock(event, fileToken, instanceId) ? sharedProjectLockPolicy().heartbeatSharedProjectLock(fileToken, instanceId) : deniedLock);
ipcMain.handle('verify-shared-project-lock', async (event, fileToken, instanceId) =>
  ownsLock(event, fileToken, instanceId) ? sharedProjectLockPolicy().verifySharedProjectLock(fileToken, instanceId) : deniedLock);
ipcMain.handle('release-shared-project-lock', async (event, fileToken, instanceId) => {
  if (!ownsLock(event, fileToken, instanceId)) return deniedLock;
  const result = await sharedProjectLockPolicy().releaseSharedProjectLock(fileToken, instanceId);
  if (result.ok) acquiredSharedLocks.delete(fileToken + ':' + instanceId);
  return result;
});
ipcMain.handle('read-shared-project-lock', async (_event, fileToken) => sharedProjectLockPolicy().readSharedProjectLock(fileToken));
ipcMain.handle('force-unlock-shared-project-lock', async (event, fileToken, instanceId, confirmationText, observed) => {
  const active = activeProjectBySender.get(event.sender);
  if (active?.storageMode !== 'shared' || active.fileToken !== fileToken || !observed || confirmationText !== 'FORCE UNLOCK') {
    return { ok: false, message: 'Inspect the active shared project and type FORCE UNLOCK.' };
  }
  assertWritableLocation(projectFilePolicy().resolveSharedTokenPath(fileToken));
  const answer = await dialog.showMessageBox({
    type: 'warning', buttons: ['Stay read-only', 'All editors confirmed closure'], defaultId: 0, cancelId: 0,
    message: 'Have you contacted every editor and confirmed this book is closed everywhere?',
    detail: 'A delayed heartbeat may mean a sleeping or disconnected computer. Wait for synchronisation and preserve a copy before recovery. The old lock will be kept beside the book.',
  });
  if (answer.response !== 1 || activeProjectBySender.get(event.sender) !== active) {
    return { ok: false, message: 'Recovery cancelled or the active book changed.' };
  }
  return sharedProjectLockPolicy().forceUnlockSharedProjectLock(fileToken, instanceId, confirmationText, observed, true);
});
ipcMain.handle('save-shared-project-file', async (event, payload) =>
  !ownsLock(event, payload?.fileToken, payload?.instanceId) || activeProjectBySender.get(event.sender)?.fileToken !== payload?.fileToken
    ? deniedLock
    : sharedProjectLockPolicy().saveSharedProjectFile(
      payload.fileToken, payload.instanceId, payload.expectedHash, payload.expectedProjectRevision, payload.contents,
    ));

function chapterMaterialProjectFile(request) {
  const { fileToken, mode } = request ?? {};
  if (mode === 'local') return projectFilePolicy().resolveTokenPath(fileToken);
  if (mode === 'shared') return projectFilePolicy().resolveSharedTokenPath(fileToken);
  throw new Error('Open a local or shared tracker project first.');
}

async function requireMaterialUploadAccess(event, request) {
  if (request.mode === 'shared') {
    if (!ownsLock(event, request.fileToken, request.instanceId)) throw new Error(deniedLock.message);
    const lock = await sharedProjectLockPolicy().verifySharedProjectLock(request.fileToken, request.instanceId);
    if (!lock.ok) throw new Error('Acquire shared editing access before uploading a file.');
  }
}

ipcMain.handle('upload-chapter-material', async (event, request) => {
  const projectFile = chapterMaterialProjectFile(request);
  await requireMaterialUploadAccess(event, request);
  const options = { title: 'Upload a copy to chapter materials', properties: ['openFile'],
    filters: [{ name: 'Images, PDFs, Word documents and tables', extensions: CHAPTER_MATERIAL_EXTENSIONS }] };
  const parent = BrowserWindow.fromWebContents(event.sender);
  const selected = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options));
  if (selected.canceled || !selected.filePaths?.[0]) return {};
  await requireMaterialUploadAccess(event, request);
  if (chapterMaterialProjectFile(request) !== projectFile) throw new Error('The project location changed.');
  return { reference: copyChapterMaterial(projectFile, selected.filePaths[0]) };
});

ipcMain.handle('reveal-chapter-material', (_event, request) => {
  shell.showItemInFolder(resolveChapterMaterial(chapterMaterialProjectFile(request), request.reference));
});

function projectRecordContext(event, request) {
  const active = event?.sender && activeProjectBySender.get(event.sender);
  if (!active || active.fileToken !== request?.fileToken) throw new Error('Open the project that owns this record first.');
  const policy = projectFilePolicy();
  const file = active.storageMode === 'shared' ? policy.resolveSharedTokenPath(active.fileToken) : policy.resolveTokenPath(active.fileToken);
  const savedProject = readValidatedProjectFile(file).parsed;
  if (savedProject.project.generationId !== request.generationId) throw new Error('The project has changed. Reopen it and try again.');
  return { projectDir: path.dirname(file), savedProject };
}

ipcMain.handle('close-project-record-context', (event, fileToken) => {
  if (event?.sender && activeProjectBySender.get(event.sender)?.fileToken === fileToken) activeProjectBySender.delete(event.sender);
});

ipcMain.handle('pick-project-record-file', async (event, request) => {
  const { projectDir } = projectRecordContext(event, request);
  const options = {
    title: 'Attach a proposal or contract document',
    properties: ['openFile'],
    defaultPath: projectDir,
    filters: [{ name: 'Project records', extensions: PROJECT_RECORD_EXTENSIONS }],
  };
  const parent = BrowserWindow.fromWebContents(event.sender);
  const selected = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options));
  if (selected.canceled || !selected.filePaths?.[0]) return {};
  projectRecordContext(event, request);
  return { reference: referenceForPickedRecord(projectDir, selected.filePaths[0]) };
});

ipcMain.handle('open-project-record', async (event, request) => {
  try {
    const { projectDir, savedProject } = projectRecordContext(event, request);
    const target = resolveSavedRecordTarget(savedProject, projectDir, request);
    if (target.url) await shell.openExternal(target.url);
    else if (await shell.openPath(target.file)) throw new Error('The linked file could not be opened.');
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error && !error.code ? error.message : 'The linked record is unavailable on this computer.';
    return { ok: false, message };
  }
});

const productName = 'Book Editorial Tracker';
const isPortableBuild = /[\\/]portable-exe[\\/]?/i.test(process.execPath);
const shouldSkipSingleInstance =
  process.argv.includes('--disable-single-instance')
  || process.env.BET_DISABLE_SINGLE_INSTANCE === '1';
const portableUserDataDir = path.join(path.dirname(process.execPath), 'user-data');

if (isPortableBuild) {
  app.setPath('userData', portableUserDataDir);
}

app.setName(productName);
const appearancePreferencePath = () => path.join(app.getPath('userData'), 'appearance.txt');
const spacingPath = () => path.join(app.getPath('userData'), 'spacing.txt');
ipcMain.handle('get-spacing', () => {
  try {
    return fs.readFileSync(spacingPath(), 'utf8') === 'compact' ? 'compact' : 'relaxed';
  } catch { return 'relaxed'; }
});
ipcMain.handle('set-spacing', (_event, value) => {
  if (value !== 'compact' && value !== 'relaxed') throw new Error('Unknown spacing.');
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(spacingPath(), value, 'utf8');
});

ipcMain.handle('get-appearance', () => {
  try {
    return fs.readFileSync(appearancePreferencePath(), 'utf8') === 'classic' ? 'classic' : 'warm';
  } catch {
    return 'warm';
  }
});

ipcMain.handle('set-appearance', (_event, appearance) => {
  if (appearance !== 'warm' && appearance !== 'classic') throw new Error('Unknown appearance.');
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(appearancePreferencePath(), appearance, 'utf8');
});

if (process.platform === 'win32') {
  app.disableHardwareAcceleration();
}
let localAppServer;

ipcMain.handle('save-local-export', async (event, payload) => {
  const scope = sourceScope(event);
  const filename = typeof payload?.filename === 'string' ? payload.filename : '';
  const contents = typeof payload?.contents === 'string' ? payload.contents : '';
  if (!/^[a-z0-9][a-z0-9._-]*\.(json|csv|md|doc)$/i.test(filename)) {
    throw new Error('Invalid export filename.');
  }
  if (Buffer.byteLength(contents, 'utf8') > 25 * 1024 * 1024) {
    throw new Error('The local export is too large to save.');
  }
  const result = await dialog.showSaveDialog({
    title: 'Save Book Editorial Tracker export',
    defaultPath: path.join(app.getPath('documents'), filename),
    filters: filename.endsWith('.json')
      ? [{ name: 'JSON backup', extensions: ['json'] }]
      : filename.endsWith('.md')
        ? [{ name: 'Markdown report', extensions: ['md'] }]
        : filename.endsWith('.doc')
          ? [{ name: 'Word-compatible document', extensions: ['doc'] }]
          : [{ name: 'CSV spreadsheet', extensions: ['csv'] }],
  });
  if (result.canceled || !result.filePath) return { cancelled: true };
  guardExport(event, scope, result.filePath);
  fs.writeFileSync(result.filePath, contents, 'utf8');
  rememberExport(scope, result.filePath);
  log(`local_export_saved file=${result.filePath} bytes=${Buffer.byteLength(contents, 'utf8')}`);
  return { cancelled: false, filePath: result.filePath };
});

function rememberExport(scope, filePath) {
  const exports = scope.active.exports ??= new Map();
  exports.set(filePath, fs.realpathSync(filePath));
  if (exports.size > 100) exports.delete(exports.keys().next().value);
}

ipcMain.handle('open-folder-for-file', async (event, filePath) => {
  const saved = activeProjectBySender.get(event.sender)?.exports?.get(filePath);
  if (!saved) return { ok: false, error: 'Choose a file exported from the active book.' };
  try {
    if (hasLink(filePath) || !fs.lstatSync(filePath).isFile() || fs.realpathSync(filePath) !== saved) {
      return { ok: false, error: 'The export moved or changed.' };
    }
    shell.showItemInFolder(saved);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Could not open folder.' };
  }
});

// A picker grants access only to the listed documents in this book and window.
// Never expose the directory path or accept paths supplied by the renderer.
const intakeBySender = new WeakMap();
function intakeStat(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || hasLink(file) || stat.size > 25 * 1024 * 1024 || stat.size === 0)
    throw Error('Choose a regular Word file of up to 25 MiB without links.');
  return stat;
}

ipcMain.handle('choose-intake-folder', async event => {
  const scope = sourceScope(event);
  const result = await dialog.showOpenDialog({
    title: 'Choose incoming manuscripts',
    defaultPath: scope.projectDir,
    properties: ['openDirectory'],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  requireSameBook(event, scope);
  const root = result.filePaths[0];
  if (hasLink(root)) throw Error('Choose a folder without links or junctions.');
  const files = new Map();
  const rows = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!/\.docx$/i.test(entry.name) || /^(~\$|\.)/.test(entry.name)) continue;
    if (rows.length >= 50) throw Error('Choose a folder with at most 50 Word documents.');
    const file = path.join(root, entry.name);
    const token = randomUUID();
    try {
      const stat = intakeStat(file);
      files.set(token, { file, stat });
      rows.push({ token, name: entry.name, size: stat.size });
    } catch {
      rows.push({ token, name: entry.name, size: 0 });
    }
  }
  intakeBySender.set(event.sender, { scope, files });
  return { folder: root, files: rows };
});

ipcMain.handle('read-intake-docx', (event, token, expectedHash) => {
  const batch = intakeBySender.get(event.sender);
  const item = batch?.files.get(token);
  if (!item) throw Error('Choose the incoming folder again.');
  requireSameBook(event, batch.scope);
  const { file, stat } = item;
  const current = intakeStat(file);
  if (stat.size !== current.size || stat.mtimeMs !== current.mtimeMs || stat.ino !== current.ino)
    throw Error('Document changed. Refresh the intake.');
  const bytes = fs.readFileSync(file);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (expectedHash !== undefined) {
    if (sha256 !== expectedHash?.hash || path.basename(file) !== expectedHash.name || stat.size !== expectedHash.size) return false;
    item.verified = sha256;
    return true;
  }

  return { fileName: path.basename(file), sizeBytes: stat.size, sha256, filesystemCreatedAt: stat.birthtime.toISOString(),
    filesystemModifiedAt: stat.mtime.toISOString(), bytes: new Uint8Array(bytes) };
});

// Only index sources that actually made it into this book's saved history.
ipcMain.handle('link-intake-documents', (event, tokens) => {
  const batch = intakeBySender.get(event.sender);
  if (!batch || !Array.isArray(tokens) || !tokens.length || tokens.length > 50) return false;
  requireSameBook(event, batch.scope);
  const { active, indexPath } = batch.scope;
  const policy = projectFilePolicy();
  const project = active.storageMode === 'shared' ? policy.resolveSharedTokenPath(active.fileToken) : policy.resolveTokenPath(active.fileToken);
  const chapters = readValidatedProjectFile(project).parsed.chapters;
  const index = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : {version:1, entries:{}};
  if (index?.version !== 1 || !index.entries || typeof index.entries !== 'object' || Array.isArray(index.entries)
      || !Object.entries(index.entries).every(([hash, file]) => /^[a-f0-9]{64}$/i.test(hash) && typeof file === 'string' && path.isAbsolute(file))) return false;
  for (const token of tokens) {
    const item = batch.files.get(token);
    if (!item?.verified || !chapters.some(c => c.submissions?.some(r => r.state === 'active' &&
        r.sourceSha256 === item.verified && r.sourceFileName === path.basename(item.file)))) return false;
    const current = intakeStat(item.file);
    if (current.size !== item.stat.size || current.mtimeMs !== item.stat.mtimeMs || current.ino !== item.stat.ino) return false;
    const real = fs.realpathSync(item.file);
    if (index.entries[item.verified] && index.entries[item.verified] !== real) return false;
    index.entries[item.verified] = real;
  }
  if (Object.keys(index.entries).length > 500) return false;
  const temporary = indexPath + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(index), {flag:'wx', encoding:'utf8'});
  try {
    fs.renameSync(temporary, indexPath);
  } catch (error) {
    fs.rmSync(temporary, {force:true});
    throw error;
  }
  intakeBySender.delete(event.sender);
  return true;
});

ipcMain.handle('select-docx', async event => {
  const scope = sourceScope(event);
  const result = await dialog.showOpenDialog({
    title: 'Choose Word document',
    defaultPath: scope.projectDir,
    properties: ['openFile'],
    filters: [{ name: 'Word documents', extensions: ['docx'] }],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const selectedPath = result.filePaths[0];
  if (path.extname(selectedPath).toLowerCase() !== '.docx') throw new Error('Choose a .docx Word document.');
  requireSameBook(event, scope);
  const stat = fs.lstatSync(selectedPath);
  if (!stat.isFile() || hasLink(selectedPath)) throw new Error('Choose a regular Word document without links or junctions.');
  const maxSize = 25 * 1024 * 1024;
  if (stat.size > maxSize) throw new Error('The selected Word document is larger than 25 MiB.');
  const bytes = fs.readFileSync(selectedPath);
  const sha256 = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  requireSameBook(event, scope);
  rememberStageDocument(scope.indexPath, sha256, selectedPath);
  return { fileName: path.basename(selectedPath), sizeBytes: stat.size, sha256, filesystemCreatedAt: stat.birthtime?.toISOString(), filesystemModifiedAt: stat.mtime.toISOString(), bytes: new Uint8Array(bytes) };
});

// Device preferences and source lookups belong to a single saved project.
// Unbound older preferences stay on disk until the user selects a folder again.
function sourceScope(event) {
  const active = activeProjectBySender.get(event?.sender);
  if (!active) throw new Error('Open a saved book before choosing source files.');
  const policy = projectFilePolicy();
  const file = active.storageMode === 'shared' ? policy.resolveSharedTokenPath(active.fileToken) : policy.resolveTokenPath(active.fileToken);
  const generation = readValidatedProjectFile(file).parsed.project.generationId;
  const key = createHash('sha256').update(JSON.stringify([fs.realpathSync(file), generation])).digest('hex');
  const deviceFile = name => path.join(app.getPath('userData'), name + '-' + key + '.json');
  const preferences = deviceFile('project-folder-preferences');
  const indexPath = deviceFile('stage-document-index');
  let root;
  if (fs.existsSync(preferences)) {
    const saved = JSON.parse(fs.readFileSync(preferences, 'utf8'));
    if (!path.isAbsolute(saved.selectedProjectRoot)) throw new Error('Choose the project folder again.');
    root = saved.selectedProjectRoot;
  }
  return { active, key, preferences, indexPath, root, projectDir: path.dirname(file) };
}

function requireSameBook(event, scope) {
  const current = sourceScope(event);
  if (scope.active !== current.active || current.key !== scope.key || current.root !== scope.root) {
    throw new Error('The active book or source folder changed. Try again.');
  }
}

function chapterDirectory(root) {
  if (!root) return undefined;
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory() || hasLink(root)) throw new Error('Choose a regular project folder, not a link or junction.');
  if (path.basename(root).toLowerCase() === '02 chapters') return root;
  const chapters = path.join(root, '02 Chapters');
  if (!fs.existsSync(chapters)) return root;
  const entry = fs.lstatSync(chapters);
  if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('Choose a regular chapter directory.');
  return chapters;
}

function guardExport(event, scope, destination, legacyRoot, inputs = []) {
  requireSameBook(event, scope);
  assertWritableLocation(destination);
  if ([scope.projectDir, scope.root, legacyRoot].some(root => root && isPathInsideResolvedRoot(root, destination))) {
    throw new Error('Choose a Save As destination outside the selected project folder.');
  }
  if (hasLink(path.dirname(destination))) throw new Error('Choose a destination without links or junctions.');
  const stat = fs.lstatSync(destination, { throwIfNoEntry: false });
  if (!stat) return;
  const target = fs.realpathSync(destination).toLowerCase();
  const protectedPaths = [...inputs, ...Object.values(loadStageDocumentIndex(scope.indexPath).entries)];
  if (!stat.isFile() || stat.nlink !== 1 || protectedPaths.some(file =>
    typeof file === 'string' && fs.existsSync(file) && fs.realpathSync(file).toLowerCase() === target)) {
    throw new Error('Choose a separate destination. A source document or linked file cannot be overwritten.');
  }
}

function loadStageDocumentIndex(indexPath) {
  try {
    if (!fs.existsSync(indexPath)) {
      return { version: 1, entries: {} };
    }
    const content = fs.readFileSync(indexPath, 'utf8');
    const index = JSON.parse(content);
    if (index.version !== 1 || !index.entries) {
      return { version: 1, entries: {} };
    }
    return index;
  } catch (error) {
    return { version: 1, entries: {} };
  }
}

function saveStageDocumentIndex(indexPath, index) {
  const entries = Object.keys(index.entries);
  if (entries.length > 500) {
    for (const key of entries.slice(0, entries.length - 500)) {
      delete index.entries[key];
    }
  }
  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  fs.writeFileSync(indexPath, JSON.stringify(index), 'utf8');
}

function rememberStageDocument(indexPath, sha256, filePath) {
  const index = loadStageDocumentIndex(indexPath);
  index.entries[String(sha256).toLowerCase()] = fs.realpathSync(filePath);
  saveStageDocumentIndex(indexPath, index);
}

function scanSelectedProjectRoot(selected) {
  if (!selected) return null;
  const root = chapterDirectory(selected);
  const ignored = new Set(['node_modules', '.git', 'tracker chapter materials', 'reports', 'audit-reports', 'scan-reports', 'verification', 'dist', 'out', 'book editorial tracker', 'editorial review tracker', 'book-editorial-tracker', 'editorial-review-tracker']);
  const safeDirectories = folder => fs.readdirSync(folder, { withFileTypes: true }).filter(entry => {
    if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith('.') || ignored.has(entry.name.toLowerCase())) return false;
    try { return fs.lstatSync(path.join(folder, entry.name)).isDirectory() && !fs.lstatSync(path.join(folder, entry.name)).isSymbolicLink(); } catch { return false; }
  });
  const chapterFolders = safeDirectories(root).map(chapter => ({
    name: chapter.name,
    stageFolders: safeDirectories(path.join(root, chapter.name)).map(stage => {
      const stagePath = path.join(root, chapter.name, stage.name);
      const files = fs.readdirSync(stagePath, { withFileTypes: true }).flatMap(entry => {
        if (!entry.isFile() || entry.isSymbolicLink() || entry.name.startsWith('.') || ['desktop.ini', 'thumbs.db'].includes(entry.name.toLowerCase())) return [];
        const full = path.join(stagePath, entry.name); const stat = fs.lstatSync(full);
        if (!stat.isFile() || stat.isSymbolicLink()) return [];
        return [{ relativePath: `${chapter.name}/${stage.name}/${entry.name}`, extension: path.extname(entry.name).toLowerCase(), sizeBytes: stat.size, filesystemModifiedAt: stat.mtime.toISOString() }];
      });
      return { name: stage.name, files };
    }),
  }));
  const parts = root.split(path.sep).filter(Boolean); const displayLabel = parts.slice(-2).join(' / ') || path.basename(root);
  return { displayLabel, chapterFolders };
}

ipcMain.handle('scan-project-folder', async event => {
  const scope = sourceScope(event);
  const result = await dialog.showOpenDialog({ title: 'Choose project folder', properties: ['openDirectory'] });
  if (result.canceled || !result.filePaths[0]) return null;
  requireSameBook(event, scope);
  const candidateRoot = result.filePaths[0];
  const scan = scanSelectedProjectRoot(candidateRoot);
  requireSameBook(event, scope);
  fs.writeFileSync(scope.preferences, JSON.stringify({ selectedProjectRoot: candidateRoot }), 'utf8');
  return scan;
});

ipcMain.handle('resume-project-folder', async event => scanSelectedProjectRoot(sourceScope(event).root));

ipcMain.handle('inspect-project-docx', async (event, relativePath) => {
  const scope = sourceScope(event);
  if (!scope.root) throw new Error('Choose the project folder again.');
  const candidate = resolveProjectStageFile(relativePath, chapterDirectory(scope.root));
  if (!candidate.ok) throw new Error('Invalid project-relative Word document. ' + candidate.message);
  const resolved = candidate.filePath;
  const stat = fs.lstatSync(resolved);
  const bytes = fs.readFileSync(resolved);
  const sha256 = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  rememberStageDocument(scope.indexPath, sha256, resolved);
  return { fileName: path.basename(resolved), sizeBytes: stat.size, sha256, filesystemCreatedAt: stat.birthtime?.toISOString(), filesystemModifiedAt: stat.mtime.toISOString(), bytes: new Uint8Array(bytes) };
});

ipcMain.handle('forget-project-folder', async event => {
  try { fs.unlinkSync(sourceScope(event).preferences); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
});

ipcMain.handle('open-stage-source', async (event, request) => {
  try {
    const validation = validateStageSourceRequest(request);
    if (!validation.ok) return validation;
    const scope = sourceScope(event);
    const result = await resolveFromBook({
      sourceRelativePath: request.sourceRelativePath, sourceSha256: request.sourceSha256,
      roots: [scope.projectDir, chapterDirectory(scope.root)], indexPath: scope.indexPath,
      failOnRelativeHashMismatch: true,
    });
    requireSameBook(event, scope);
    if (result.ok) {
      if (request.action === 'open') {
        const error = await shell.openPath(result.filePath);
        if (error) return { ok: false, message: 'The document could not be opened. Check that it is available on this computer.' };
        return { ok: true, message: 'Document opened successfully' };
      }
      shell.showItemInFolder(result.filePath);
      return { ok: true, message: 'Document revealed in folder' };
    }
    return {
      ok: false,
      message: result.message
    };
  } catch (error) {
    return {
      ok: false,
      message: 'An unexpected error occurred while opening the document'
    };
  }
});

const compilerFormats = {
  md: { extension: 'md', name: 'Markdown document' },
  docx: { extension: 'docx', name: 'Word document' },
  zip: { extension: 'zip', name: 'ZIP archive' },
};
const compilerStages = new Set(['abstract', 'initial-manuscript', 'feedback-sent', 'revision', 'final-manuscript', 'publisher-submission', 'typeset-submission', 'publisher-ready-file', 'working-draft-file']);
const legacyCompilerFolders = new WeakMap();

function compilerText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function compilerFileName(projectName, extension) {
  const stem = compilerText(projectName, 100).replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'compiled-manuscript';
  return `${stem}.${extension}`;
}

ipcMain.handle('locate-compiler-source', async (event, { sourceRelativePath, sourceSha256 } = {}) => {
  const parent = BrowserWindow.fromWebContents(event.sender);
  const scope = sourceScope(event);
  const choose = options => parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options);
  if (isSha256(sourceSha256)) {
    const result = await choose({
      title: 'Locate source Word document',
      properties: ['openFile'],
      filters: [{ name: 'Word documents', extensions: ['docx'] }],
    });
    if (result.canceled || !result.filePaths[0]) return { status: 'cancelled' };
    requireSameBook(event, scope);
    const verified = await verifyLocatedStageFile(result.filePaths[0], sourceSha256);
    if (!verified.ok) return { status: 'error', message: verified.message };
    requireSameBook(event, scope);
    rememberStageDocument(scope.indexPath, sourceSha256, verified.filePath);
    return { status: 'located' };
  }
  if (typeof sourceRelativePath !== 'string' || !sourceRelativePath) {
    return { status: 'error', message: 'Open the chapter and attach its source Word document again.' };
  }
  const result = await choose({ title: 'Choose the folder containing the chapter sources', properties: ['openDirectory'] });
  if (result.canceled || !result.filePaths[0]) return { status: 'cancelled' };
  const root = result.filePaths[0];
  const resolved = resolveProjectStageFile(sourceRelativePath, root);
  if (!resolved.ok) return { status: 'error', message: 'That folder does not contain the recorded source. Choose the folder that contains the chapter subfolders.' };
  const legacyFolderToken = randomUUID();
  requireSameBook(event, scope);
  legacyCompilerFolders.set(event.sender, { active: scope.active, token: legacyFolderToken, root });
  return { status: 'located', legacyFolderToken };
});

ipcMain.handle('check-compiler-sources', (event, request) => processManuscript(event, request, true));
ipcMain.handle('preview-word-template', (_event, bytes) => previewWordTemplate(bytes));
ipcMain.handle('compile-manuscript', (event, request) => processManuscript(event, request, false));

async function chapterMarkdown(id, bytes) {
  try {
    return await extractDocxText(bytes);
  } catch (error) {
    throw new Error(`${id}: ${error.message || 'Cannot inspect Word content for Markdown.'}`);
  }
}

function verifyExportInputs(inputs) {
  for (const {id, filePath, bytes} of inputs) {
    let unchanged;
    try {
      const stat = fs.lstatSync(filePath);
      unchanged = stat.isFile() && !hasLink(filePath) && stat.size === bytes.length
        && fs.readFileSync(filePath).equals(bytes);
    } catch {
      throw new Error(`${id}: source could not be read after Save As. Locate the document and try again.`);
    }
    if (!unchanged) throw new Error(`${id}: source changed during Save As. Review the document and try again.`);
  }
}

async function processManuscript(event, request, checkOnly) {
  try {
    const format = compilerFormats[request?.format];
    const chapters = Array.isArray(request?.chapters) ? request.chapters : null;
    if (!format || !chapters || chapters.length > 1000) {
      throw new Error('The manuscript compiler request is invalid.');
    }
    if (request.mode !== undefined && request.mode !== 'publisher' && request.mode !== 'stages') {
      throw new Error('The manuscript compiler mode is invalid.');
    }
    const hasPublisherStage = chapters.some(chapter => chapter?.source?.stage === 'publisher-ready-file');
    const isPublisherMode = request.mode === 'publisher' || hasPublisherStage;
    const reviewOnly = request.reviewOnly === true;
    if (reviewOnly && !request.profile) throw new Error('Choose a template layout to review.');
    if (isPublisherMode && request.profile === 'chapter') throw new Error('Use Working draft to prepare one chapter.');
    if (request.mode === 'stages' && hasPublisherStage) {
      throw new Error('Publisher-ready files cannot be exported through production-stage mode.');
    }
    if (isPublisherMode && !checkOnly && !reviewOnly && request.publisherHandoffConfirmed !== true) {
      throw new Error('Confirm that revisions are complete and the selected chapters are approved for publisher handoff.');
    }
    if (!isPublisherMode && chapters.length === 0) {
      throw new Error('The manuscript compiler request is invalid.');
    }
    const options = { includeAbstracts: request.includeAbstracts === true, includeMetadata: request.includeMetadata === true,
      publisher: isPublisherMode, includeContents: (isPublisherMode || request.format === 'docx') && request.includeContents === true,
      wordBylines: request.format === 'docx', wordLayout: request.format === 'docx' && ['chapter','grouped'].includes(request.wordLayout) ? request.wordLayout : 'standard',
      biographyHeading: compilerText(request.biographyHeading, 100) || 'Contributor biographies' };
    if (request.template !== undefined) {
      const name = request.template?.fileName;
      const data = request.template?.bytes;
      if (request.format !== 'docx' || typeof name !== 'string'
        || !/^[^\\/]{1,255}\.(docx|dotx)$/i.test(name)
        || !(data instanceof Uint8Array) || data.byteLength < 100 || data.byteLength > 25 * 1024 * 1024) {
        throw new Error('Choose a .docx or .dotx template smaller than 25 MiB. Macro-enabled templates are excluded.');
      }
      options.templateBytes = Buffer.from(data);
      if (!checkOnly) {
        try { await inspectWordPackage(options.templateBytes, { template: true }); }
        catch (error) { throw new Error('Word template: ' + error.message); }
      }
    }
    if (request.profile !== undefined) {
      if (!options.templateBytes || !['chapter','volume'].includes(request.profile))
        throw new Error('Choose a matching Word template first.');
      options.profile = request.profile;
    }
    let combinedSourceBytes = options.templateBytes?.byteLength || 0;
    const scope = sourceScope(event);
    const selectedProjectRoot = chapterDirectory(scope.root);
    const legacyFolder = legacyCompilerFolders.get(event.sender);
    const legacyRoot = legacyFolder?.active === scope.active && legacyFolder.token === request.legacyFolderToken ? legacyFolder.root : undefined;
    const sections = [];
    const unavailableSources = [];
    const sources = [];
    const inputs = [];

    if (isPublisherMode && !checkOnly) {
      const activeProject = event?.sender ? activeProjectBySender.get(event.sender) : undefined;
      const validated = await validatePublisherCompileRequest({
        request,
        projectFilePolicy: projectFilePolicy(),
        activeProject,
        resolveSourceFile: resolveFromBook,
        selectedProjectRoot,
        indexPath: scope.indexPath,
      });
      for (const savedChapter of inCompileOrder(validated.authorisedRoster, request.chapterOrder)) {
        const reqChapter = chapters.find(ch => String(ch?.id ?? '').trim().toLowerCase() === String(savedChapter.id).trim().toLowerCase());
        const verified = validated.verifiedFilesById.get(String(savedChapter.id).trim());
        if (!reqChapter || !verified) {
          throw new Error(`Publisher export blocked before writing: ${savedChapter.id}: verified file missing.`);
        }
        const bytes = verified.bytes;
        if (request.format === 'docx' && (combinedSourceBytes += bytes.length) > 256 * 1024 * 1024) {
          throw new Error('The combined Word sources exceed the 256 MiB safety limit.');
        }
        const section = {
          id: compilerText(savedChapter.id, 100),
          title: compilerText(savedChapter.title, 500),
          contributorName: compilerText(savedChapter.contributorName, 300),
          contributorEmail: options.includeMetadata ? compilerText(reqChapter.contributorEmail ?? savedChapter.contributorEmail, 320) : '',
          institutionalAffiliation: options.wordLayout !== 'standard' ? compilerText(savedChapter.institutionalAffiliation, 500) : options.includeMetadata ? compilerText(reqChapter.institutionalAffiliation ?? savedChapter.institutionalAffiliation, 500) : '',
          bioText: reqChapter.includeBio === true ? compilerText(savedChapter.bioText, 100000) : '',
          abstractText: options.includeAbstracts ? compilerText(reqChapter.abstractText ?? savedChapter.abstractText, 100000) : '',
          stage: 'publisher-ready-file',
          roundNumber: undefined,
          stageLabel: 'Publisher ready file',
          effectiveOn: '',
          paragraphs: request.format === 'md' ? await chapterMarkdown(savedChapter.id, bytes) : [],
          sourceBytes: request.format === 'docx' ? bytes : undefined,
        };
        sections.push(section);
        sources.push({ section, sourceFileName: verified.sourceFileName, bytes });
      }
      const projectName = compilerText(request.projectName, 500) || compilerText(validated.savedProject.project?.name, 500) || 'Compiled manuscript';
      const output = request.format === 'md'
        ? Buffer.from(markdownForSections(projectName, sections, options), 'utf8')
        : request.format === 'docx'
          ? await buildDocx(projectName, sections, options)
          : await buildSourceArchive(projectName, sources, options);
      if (reviewOnly) return {cancelled:false, includedChapters:sections.length, report:options.report};
      const result = await dialog.showSaveDialog({
        title: 'Save compiled manuscript',
        defaultPath: path.join(app.getPath('documents'), compilerFileName(projectName, format.extension)),
        filters: [{ name: format.name, extensions: [format.extension] }],
      });
      if (result.canceled || !result.filePath) return { cancelled: true, includedChapters: sections.length };
      // Save As can remain open while another editor changes the book or a source.
      const verifiedInputs = Array.from(validated.verifiedFilesById, ([id, input]) => ({id, ...input}));
      guardExport(event, scope, result.filePath, legacyRoot, verifiedInputs.map(input => input.filePath));
      verifyExportInputs(verifiedInputs);
      resolveSavedProjectContext({ projectContext: request.projectContext, projectFilePolicy: projectFilePolicy(), activeProject });
      fs.writeFileSync(result.filePath, output);
      rememberExport(scope, result.filePath);
      return { cancelled: false, filePath: result.filePath, includedChapters: sections.length, ...(options.report ? {report:options.report} : {}) };
    }

    if (!isPublisherMode) {
      const duplicateIds = findDuplicateIds(chapters);
      if (duplicateIds.length > 0) {
        throw new Error(`Duplicate chapter IDs are not allowed: ${duplicateIds.join(', ')}.`);
      }
    }

    let savedProjectDirectory;
    if (request.projectContext) {
      const activeProject = event?.sender ? activeProjectBySender.get(event.sender) : undefined;
      const resolvedProject = resolveSavedProjectContext({
        projectContext: request.projectContext,
        projectFilePolicy: projectFilePolicy(),
        activeProject,
      });
      savedProjectDirectory = resolvedProject.projectDir;
    }

    for (const chapter of inCompileOrder(chapters, request.chapterOrder)) {
      const source = chapter?.source;
      if (source?.stage === 'publisher-ready-file' && !isSha256(source.sourceSha256)) throw new Error('Publisher compilation requires the approved document fingerprint.');
      if (source?.stage === 'working-draft-file' && (request.mode !== 'stages' || !isSha256(source.sourceSha256))) {
        throw new Error('A separately chosen working draft file requires its document fingerprint and working draft mode.');
      }
      if (!compilerText(chapter?.id, 100) || !compilerText(chapter?.title, 500) || !compilerStages.has(source?.stage)) {
        throw new Error('A chapter in the manuscript compiler request is invalid.');
      }
      const resolved = await resolveFromBook({
        sourceRelativePath: source.sourceRelativePath, sourceSha256: source.sourceSha256,
        roots: [savedProjectDirectory || scope.projectDir, selectedProjectRoot, legacyRoot],
        indexPath: scope.indexPath, failOnRelativeHashMismatch: isPublisherMode,
      });
      requireSameBook(event, scope);
      if (!resolved.ok) {
        if (checkOnly) {
          unavailableSources.push({ chapterId: compilerText(chapter.id, 100), source });
          continue;
        }
        return {
          cancelled: false,
          includedChapters: 0,
          unavailableSource: { chapterId: compilerText(chapter.id, 100), source },
        };
      }
      if (checkOnly) continue;
      const bytes = fs.readFileSync(resolved.filePath);
      inputs.push({id:chapter.id, filePath:resolved.filePath, bytes});
      if (isSha256(source.sourceSha256) && createHash('sha256').update(bytes).digest('hex') !== source.sourceSha256.toLowerCase()) {
        return { cancelled: false, includedChapters: 0, unavailableSource: { chapterId: chapter.id, source } };
      }
      if (request.format === 'docx' && (combinedSourceBytes += bytes.length) > 256 * 1024 * 1024) {
        throw new Error('The combined Word sources exceed the 256 MiB safety limit.');
      }
      const section = {
        id: compilerText(chapter.id, 100),
        title: compilerText(chapter.title, 500),
        contributorName: compilerText(chapter.contributorName, 300),
        contributorEmail: compilerText(chapter.contributorEmail, 320),
        institutionalAffiliation: compilerText(chapter.institutionalAffiliation, 500),
        bioText: chapter.includeBio === true ? compilerText(chapter.bioText, 100000) : '',
        abstractText: compilerText(chapter.abstractText, 100000),
        stage: source.stage,
        roundNumber: Number.isInteger(source.roundNumber) ? source.roundNumber : undefined,
        stageLabel: source.stage === 'revision'
          ? `Revision ${String(source.roundNumber ?? 1).padStart(2, '0')}`
          : source.stage.replace(/-/g, ' ').replace(/^./, character => character.toUpperCase()),
        effectiveOn: compilerText(source.effectiveOn, 10),
        paragraphs: request.format === 'md' ? await chapterMarkdown(chapter.id, bytes) : [],
        sourceBytes: request.format === 'docx' ? bytes : undefined,
      };
      sections.push(section);
      sources.push({ section, sourceFileName: source.sourceFileName || path.basename(resolved.filePath), bytes });
    }
    if (checkOnly) return {
      cancelled: false, includedChapters: chapters.length - unavailableSources.length,
      unavailableSource: unavailableSources[0], unavailableSources,
    };
    const projectName = compilerText(request.projectName, 500) || 'Compiled manuscript';
    const output = request.format === 'md'
      ? Buffer.from(markdownForSections(projectName, sections, options), 'utf8')
      : request.format === 'docx'
        ? await buildDocx(projectName, sections, options)
        : await buildSourceArchive(projectName, sources, options);
    if (reviewOnly) return {cancelled:false, includedChapters:sections.length, report:options.report};
    const result = await dialog.showSaveDialog({
      title: 'Save compiled manuscript',
      defaultPath: path.join(app.getPath('documents'), compilerFileName(projectName, format.extension)),
      filters: [{ name: format.name, extensions: [format.extension] }],
    });
    if (result.canceled || !result.filePath) return { cancelled: true, includedChapters: sections.length };
    guardExport(event, scope, result.filePath, legacyRoot, inputs.map(input => input.filePath));
    verifyExportInputs(inputs);
    if (request.projectContext) {
      resolveSavedProjectContext({projectContext:request.projectContext, projectFilePolicy:projectFilePolicy(), activeProject:scope.active});
    }
    fs.writeFileSync(result.filePath, output);
    rememberExport(scope, result.filePath);
    return { cancelled: false, filePath: result.filePath, includedChapters: sections.length, ...(options.report ? {report:options.report} : {}) };
  } catch (error) {
    console.error('Manuscript compilation failed:', error?.message || error);
    throw new Error(error instanceof Error ? error.message : 'The manuscript could not be compiled.');
  }
}

  const squirrelEvent = process.argv.find(argument => [
    '--squirrel-install', '--squirrel-updated', '--squirrel-uninstall', '--squirrel-obsolete',
  ].includes(argument));

  function handleSquirrelEvent() {
  if (!squirrelEvent) return false;
  const updateExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
  const currentExe = path.basename(process.execPath);
  const shortcutCommand = squirrelEvent === '--squirrel-uninstall' ? '--removeShortcut' : '--createShortcut';

  if (squirrelEvent === '--squirrel-install' || squirrelEvent === '--squirrel-updated') {
    const legacyExe = 'Editorial Review Tracker.exe';
    if (currentExe !== legacyExe && fs.existsSync(updateExe)) {
      spawn(updateExe, ['--removeShortcut', legacyExe], { detached: true }).unref();
    }
  }

  if (squirrelEvent !== '--squirrel-obsolete' && fs.existsSync(updateExe)) {
    spawn(updateExe, [shortcutCommand, currentExe], { detached: true }).unref();
  }

  setTimeout(() => app.quit(), 1000);
  return true;
}

  function log(message) {
  const logPath = path.join(app.getPath('userData'), 'editorial-review-tracker.log');
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`, 'utf8');
}

function openWebLink(value) {
  if (!localAppServer || typeof value !== 'string' || !/^https?:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.origin === new URL(localAppServer.url).origin) return;
    void shell.openExternal(url.href).catch(() => log('external_link_failed'));
  } catch { /* Invalid destinations remain blocked. */ }
}

  async function createWindow() {
  const inputPath = path.join(__dirname, '..', 'dist', 'index.html');
  if (!fs.existsSync(inputPath)) {
    log(`startup_failed missing_input=${inputPath}`);
    throw new Error(`Built application not found: ${inputPath}`);
  }
    const window = new BrowserWindow({
    title: productName,
    icon: path.join(__dirname, '..', 'assets', 'editorial-review-tracker.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#f9fafb',
      symbolColor: '#0f172a',
      height: 32,
    },
    width: 1280,
    height: 850,
    minWidth: 960,
    minHeight: 640,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
    window.webContents.setWindowOpenHandler(({ url }) => {
    openWebLink(url);
    return { action: 'deny' };
  });
    window.webContents.on('did-finish-load', () => {
    log(`renderer_load_finished origin=${localAppServer?.url || 'unavailable'}`);
  });
    window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    log(`renderer_load_failed code=${errorCode} description=${errorDescription} url=${validatedURL}`);
  });
    window.webContents.on('render-process-gone', (_event, details) => {
    log(`renderer_process_gone reason=${details.reason} exitCode=${details.exitCode}`);
  });
    window.webContents.on('preload-error', (_event, preloadPath, error) => {
    log(`preload_error path=${preloadPath} error=${error instanceof Error ? error.message : String(error)}`);
  });
    window.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (typeof message !== 'string' || !message.startsWith('renderer_startup_error ')) return;
    log(`renderer_startup_error level=${level} line=${line} source=${sourceId} message=${message.slice('renderer_startup_error '.length)}`);
  });
    window.webContents.on('will-navigate', (event, url) => {
    let isSameOrigin = false;
    if (localAppServer?.url) {
      try {
        isSameOrigin = new URL(url).origin === new URL(localAppServer.url).origin;
      } catch {
        isSameOrigin = false;
      }
    }
    if (!isSameOrigin) {
      event.preventDefault();
      openWebLink(url);
    }
  });
    if (!localAppServer) {
      // Local/shared data uses files; an assigned loopback port permits isolated instances.
      localAppServer = await startLocalAppServer(inputPath, log, 0);
    }
    await window.loadURL(localAppServer.url);
  log(`startup_complete input=${inputPath} origin=${localAppServer.url} windows=1 failures=0`);
}

if (!handleSquirrelEvent()) {
  const launch = () => {
    Menu.setApplicationMenu(null);
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  };

  if (!shouldSkipSingleInstance) {
    const gotLock = app.requestSingleInstanceLock();
    if (!gotLock) {
      app.quit();
      return;
    }
    app.on('second-instance', () => {
      // Focus the existing window if a second instance is launched.
      const windows = BrowserWindow.getAllWindows();
      if (windows.length > 0) {
        windows[0].focus();
      }
    });
  }

  app.whenReady().then(() => {
    launch();
  }).catch(error => {
    log(`startup_failed error=${error instanceof Error ? error.message : String(error)}`);
    app.quit();
  });
}

app.on('will-quit', () => {
  if (localAppServer) localAppServer.server.close();
});

let releasingLocksOnQuit = false;
app.on('will-quit', event => {
  if (releasingLocksOnQuit || acquiredSharedLocks.size === 0) return;
  event.preventDefault();
  releasingLocksOnQuit = true;
  // The policy verifies ownership before removing any lock, including one stolen
  // or reacquired by another process since this instance opened the file.
  void Promise.allSettled([...acquiredSharedLocks.values()].map(({ fileToken, instanceId }) =>
    sharedProjectLockPolicy().releaseSharedProjectLock(fileToken, instanceId),
  // Defer until Electron has unwound the cancelled will-quit event. Calling
  // quit from a promise microtask here can leave the process in quitting state.
  )).finally(() => setImmediate(() => app.quit()));
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

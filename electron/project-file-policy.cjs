const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { validateCorrespondenceDrafts } = require('./correspondence-drafts.mjs');
const { validateProduction } = require('./volume-production.mjs');
const { validatePublisherEvents } = require('./publisher-review-history.mjs');
const { validateProjectRecordLinks } = require('./project-record-links.mjs');
const { clearEditorialDeletionReceipts, prepareEditorialSave } = require('./editorial-save-transition.cjs');

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_TOKENS = 50;
const TOKEN_FILE = 'project-file-tokens.json';
const FORMAT = 'book-editorial-tracker-project';
const LOCAL_MODE = 'local';
const SHARED_MODE = 'shared';

function hashProjectFileContents(contents) {
  return crypto.createHash('sha256').update(contents, 'utf8').digest('hex');
}

const driveReadOnly = 'Google Drive projects are read-only. Two computers can both appear to own the same book. Save a separate local copy to edit.';
function isGoogleDrivePath(filePath) {
  const matches = value => /(?:^|[\\/])(?:google drive|my drive|shared drives|team drives|\.shortcut-targets-by-id|\.file-revisions-by-id)[ .]*(?:[\\/]|$)/i.test(value);
  const detected = value => matches(value) || (process.platform === 'win32'
    && fs.existsSync(path.join(path.parse(value).root, '.shortcut-targets-by-id')));
  if (detected(filePath)) return true;
  // Resolve junctions and short names even when the destination is new.
  let current = path.resolve(filePath);
  while (!fs.lstatSync(current, { throwIfNoEntry: false })) {
    const parent = path.dirname(current);
    if (parent === current) throw new Error('Cannot verify the project location.');
    current = parent;
  }
  // Locks and temporary files live beside the leaf, even if it links elsewhere.
  return detected(fs.realpathSync.native(path.dirname(current))) || detected(fs.realpathSync.native(current));
}

function assertWritableLocation(filePath) {
  if (isGoogleDrivePath(filePath)) throw new Error(driveReadOnly);
}

function validateProjectFileContents(contents) {
  if (typeof contents !== 'string') throw new Error('Project file contents must be text.');
  if (Buffer.byteLength(contents, 'utf8') > MAX_BYTES) throw new Error('The project file is larger than 25 MiB.');
  let parsed;
  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new Error('The project file is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid project file.');
  if (parsed.format === 'editorial-review-tracker-backup') {
    throw new Error('This is a JSON backup. Use Restore from JSON backup on the Book projects screen. To select a destination, choose a .betp.json project file.');
  }
  if (parsed.format !== FORMAT || parsed.version !== 1) throw new Error('Invalid project file format.');
  if (!Number.isInteger(parsed.projectRevision) || parsed.projectRevision < 0) throw new Error('Invalid project file revision.');
  if (!parsed.project || !Array.isArray(parsed.chapters) || !Array.isArray(parsed.activity)) throw new Error('Invalid project file data.');
  if (parsed.project.production !== undefined) validateProduction(parsed.project.production);
  if (parsed.project.publisherEvents !== undefined) validatePublisherEvents(parsed.project.publisherEvents);
  if (parsed.project.correspondenceDrafts !== undefined) validateCorrespondenceDrafts(parsed.project.correspondenceDrafts, parsed.chapters);
  if (parsed.project.recordLinks !== undefined) validateProjectRecordLinks(parsed.project.recordLinks);
}

function parseProjectFileContents(contents) {
  validateProjectFileContents(contents);
  return JSON.parse(contents);
}

function readValidatedProjectFile(filePath) {
  const contents = fs.readFileSync(filePath, 'utf8');
  return { contents, parsed: parseProjectFileContents(contents) };
}

function publishNewProjectFile(temporaryPath, filePath) {
  try {
    try {
      fs.linkSync(temporaryPath, filePath);
    } catch (error) {
      // Some shared-folder providers do not support hard links. Keep exclusive creation there too.
      if (!['EACCES', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'EXDEV'].includes(error.code)) throw error;
      fs.copyFileSync(temporaryPath, filePath, fs.constants.COPYFILE_EXCL);
      const copy = fs.openSync(filePath, 'r+');
      try {
        fs.fsyncSync(copy);
      } finally {
        fs.closeSync(copy);
      }
    }
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('A file already exists there. Choose a new name for the project copy.');
    throw error;
  }
}

function writeProjectFileAtomically(filePath, contents, { createNew = false, beforeReplace } = {}) {
  assertWritableLocation(filePath);
  const maxAttempts = 5;
  let temporaryPath;
  let fd;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    temporaryPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.tmp-${crypto.randomUUID()}`);
    try {
      fd = fs.openSync(temporaryPath, 'wx');
      break;
    } catch (error) {
      if (error.code === 'EEXIST' && attempt < maxAttempts - 1) {
        // On EEXIST, retry with a new random temp filename up to the existing bounded attempt limit.
        // Never unlink, overwrite, rename, or otherwise modify the colliding temp file.
        continue;
      }
      // If all attempts collide, throw a safe error and leave all pre-existing files untouched.
      if (error.code === 'EEXIST') {
        throw new Error('Failed to create temporary file due to repeated collisions. Please try again.');
      }
      throw error;
    }
  }
  try {
    fs.writeFileSync(fd, contents, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    beforeReplace?.(temporaryPath);
    assertWritableLocation(filePath);
    if (createNew) publishNewProjectFile(temporaryPath, filePath);
    else fs.renameSync(temporaryPath, filePath);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    try {
      if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    } catch {
      // Best effort cleanup of the sibling temporary file.
    }
  }
}

// All cooperating writers share this short synchronous critical section.
// Do not expire a guard automatically. It may belong to another process.
function withProjectOperation(filePath, action) {
  if (isGoogleDrivePath(filePath)) return { ok: false, code: 'drive-read-only', message: driveReadOnly };
  const guard = filePath + '.lock.operation';
  try {
    fs.mkdirSync(guard);
  } catch (error) {
    if (error.code === 'ENOENT') return { ok: false, code: 'missing-file', message: 'The project folder is missing.' };
    return { ok: false, code: 'lock-busy', message: 'Project operation unavailable. Check for an active editor or interrupted operation.' };
  }
  try {
    return action();
  } finally {
    try { fs.rmdirSync(guard); } catch { /* Further mutations will be refused. */ }
  }
}

function checkLocalAccess(filePath) {
  try { fs.lstatSync(filePath + '.lock'); }
  catch (error) { if (error.code === 'ENOENT') return { ok: true }; }
  return { ok: false, code: 'lock-busy', message: 'A shared lock is present or unreadable. Open this book in shared mode.' };
}

// Both storage modes revalidate the exact original bytes just before replacement.
function saveValidatedProject({ filePath, owner, expectedHash, expectedRevision, contents, checkOwner }) {
  const next = parseProjectFileContents(contents);
  const fail = (code, message) => ({ ok: false, code, message });
  if (typeof expectedHash !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedHash)) {
    return fail('invalid', 'Invalid project file hash.');
  }
  function inspect() {
    const ownership = checkOwner?.();
    if (ownership && !ownership.ok) return ownership;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      if (hashProjectFileContents(raw) !== expectedHash) {
        return fail('stale-disk', 'The project file changed on disk. Save As conflict copy to keep your changes.');
      }
      const current = parseProjectFileContents(raw);
      if (expectedRevision !== undefined && current.projectRevision !== expectedRevision) {
        return fail('stale-disk', 'The shared project revision changed on disk. Save As conflict copy to keep your changes.');
      }
      return { ok: true, current };
    } catch (error) {
      return error.code === 'ENOENT'
        ? fail('missing-file', 'The project file is missing. Save As to keep your changes.')
        : fail('unknown', 'Could not verify the saved project. No replacement was attempted.');
    }
  }
  const prior = inspect();
  if (!prior.ok) return prior;
  let commitEditorialSave;
  try {
    commitEditorialSave = prepareEditorialSave(prior.current, next, filePath, owner, expectedHash);
  } catch (error) {
    return fail('editorial-policy', error.message);
  }
  const hash = hashProjectFileContents(contents);
  try {
    writeProjectFileAtomically(filePath, contents, { beforeReplace() {
      const checked = inspect();
      if (!checked.ok) throw checked;
    } });
  } catch (error) {
    if (error.ok === false) return error;
    const checked = inspect();
    if (!checked.ok) return checked;
    if (['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) {
      return fail('transient-io', 'The file could not be replaced (' + error.code + '). The saved project is unchanged.');
    }
    return fail('unknown', 'The write failed. Your attempted edit is retained for recovery.');
  }
  commitEditorialSave(hash);
  return { ok: true, hash, message: 'Project file saved.' };
}

function createProjectFilePolicy(options) {
  const userDataPath = options.userDataPath;
  const dialog = options.dialog || {};
  const tokenPath = path.join(userDataPath, TOKEN_FILE);

  function loadTokens() {
    try {
      const parsed = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveTokens(tokens) {
    fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
    fs.writeFileSync(tokenPath, JSON.stringify(tokens), 'utf8');
  }

  function normalizeTokenEntry(entry) {
    if (typeof entry === 'string') {
      return { filePath: entry, mode: LOCAL_MODE };
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    if (typeof entry.filePath !== 'string') return null;
    if (entry.mode !== LOCAL_MODE && entry.mode !== SHARED_MODE) return null;
    return entry;
  }

  function rememberFile(filePath, mode = LOCAL_MODE) {
    if (!path.isAbsolute(filePath)) throw new Error('Project file paths must be absolute in the main process.');
    if (mode === LOCAL_MODE && isGoogleDrivePath(filePath)) throw new Error('Choose a local project file outside Google Drive.');
    const normalizedPath = path.normalize(filePath);
    const tokens = loadTokens();
    let token;
    for (const [existingToken, raw] of Object.entries(tokens)) {
      const entry = normalizeTokenEntry(raw);
      if (entry && entry.mode === mode && path.normalize(entry.filePath) === normalizedPath) {
        token = existingToken;
        delete tokens[existingToken];
      }
    }
    if (!token) token = crypto.randomUUID();
    tokens[token] = { filePath, mode };
    const keys = Object.keys(tokens);
    if (keys.length > MAX_TOKENS) {
      for (const staleKey of keys.slice(0, keys.length - MAX_TOKENS)) {
        delete tokens[staleKey];
      }
    }
    saveTokens(tokens);
    return token;
  }

  function resolveToken(fileToken, mode = LOCAL_MODE) {
    if (typeof fileToken !== 'string' || !/^[0-9a-f-]{36}$/i.test(fileToken)) throw new Error('Invalid project file token.');
    const entry = normalizeTokenEntry(loadTokens()[fileToken]);
    if (!entry || !path.isAbsolute(entry.filePath)) throw new Error('Project file token was not found.');
    if (entry.mode !== mode) {
      if (entry.mode === SHARED_MODE) throw new Error('A shared-folder token cannot be used by local project-file operations.');
      throw new Error('A local project-file token cannot be used by shared-folder operations.');
    }
    if (mode === LOCAL_MODE && isGoogleDrivePath(entry.filePath)) throw new Error('Choose a local project file outside Google Drive.');
    return entry.filePath;
  }

  function resolveTokenPath(fileToken) {
    return resolveToken(fileToken, LOCAL_MODE);
  }

  function resolveSharedTokenPath(fileToken) {
    return resolveToken(fileToken, SHARED_MODE);
  }

  async function chooseProjectFile() {
    if (!dialog.showOpenDialog) throw new Error('Project file dialog is unavailable.');
    const result = await dialog.showOpenDialog({
      title: 'Open Book Editorial Tracker project file',
      properties: ['openFile'],
      filters: [{ name: 'Book Editorial Tracker project', extensions: ['json', 'betp'] }],
    });
    if (result.canceled || !result.filePaths?.[0]) return { cancelled: true };
    const filePath = result.filePaths[0];
    const contents = fs.readFileSync(filePath, 'utf8');
    validateProjectFileContents(contents);
    clearEditorialDeletionReceipts(filePath);
    return { cancelled: false, contents, fileToken: rememberFile(filePath, LOCAL_MODE) };
  }

  async function chooseSharedProjectFile() {
    if (!dialog.showOpenDialog) throw new Error('Project file dialog is unavailable.');
    const result = await dialog.showOpenDialog({
      title: 'Open shared Book Editorial Tracker project file',
      properties: ['openFile'],
      filters: [{ name: 'Book Editorial Tracker project', extensions: ['json', 'betp'] }],
    });
    if (result.canceled || !result.filePaths?.[0]) return { cancelled: true };
    const filePath = result.filePaths[0];
    const contents = fs.readFileSync(filePath, 'utf8');
    validateProjectFileContents(contents);
    return { cancelled: false, contents, fileToken: rememberFile(filePath, SHARED_MODE) };
  }

  async function copySavedProject(fileToken, mode, expectedHash, verifyContext) {
    const source = resolveToken(fileToken, mode);
    const drive = mode === SHARED_MODE && isGoogleDrivePath(source);
    const check = () => {
      if (drive !== (mode === SHARED_MODE && isGoogleDrivePath(source))) throw new Error('The project location changed.');
      verifyContext(drive);
      if (resolveToken(fileToken, mode) !== source) throw new Error('The active project changed.');
      if (mode === LOCAL_MODE) {
        const access = checkLocalAccess(source);
        if (!access.ok) throw new Error(access.message);
      }
      const bytes = fs.readFileSync(source);
      if (hashProjectFileContents(bytes) !== expectedHash) throw new Error('The saved project changed. Reopen it before copying.');
      validateProjectFileContents(bytes.toString('utf8'));
      return bytes;
    };
    check();
    const result = await dialog.showSaveDialog({
      title: 'Save verified project copy', defaultPath: 'saved-project-copy.betp.json',
      filters: [{ name: 'Book Editorial Tracker project', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return false;
    const target = result.filePath;
    if (!/\.betp\.json$/i.test(target) || isGoogleDrivePath(target)) {
      throw new Error('Choose a new local .betp.json file outside Google Drive.');
    }
    const copy = () => {
      const bytes = check();
      writeProjectFileAtomically(target, bytes, { createNew:true, beforeReplace(temp) {
        if (!fs.readFileSync(temp).equals(bytes)) throw new Error('Could not verify the temporary project copy.');
        check();
      } });
      try {
        if (!fs.readFileSync(target).equals(bytes)) throw new Error('Destination bytes differ.');
        check();
      } catch (error) {
        throw new Error('A file was created but final verification failed. Do not rely on it. ' + error.message);
      }
      return {ok:true};
    };
    // A Drive snapshot never claims ownership or creates a guard beside the source.
    const outcome = drive ? copy() : withProjectOperation(source, copy);
    if (!outcome.ok) throw new Error(outcome.message);
    return true;
  }

  async function preservePriorProject(fileToken, mode, expectedHash) {
    const filePath = resolveToken(fileToken, mode);
    const result = await dialog.showSaveDialog({
      title: 'Save a v0.6.2 recovery copy before changing this project',
      defaultPath: 'before-update.betp.json',
      filters: [{ name: 'Book Editorial Tracker project', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return false;
    const { contents } = readValidatedProjectFile(filePath);
    if (hashProjectFileContents(contents) !== expectedHash) throw new Error('Project changed before backup. Reopen it before continuing.');
    writeProjectFileAtomically(result.filePath, contents, { createNew: true });
    if (fs.readFileSync(result.filePath, 'utf8') !== contents) throw new Error('Could not verify the recovery copy.');
    return true;
  }

  async function saveProjectFile(fileToken, expectedHash, contents) {
    const filePath = resolveToken(fileToken, LOCAL_MODE);
    return withProjectOperation(filePath, () => saveValidatedProject({
      filePath, owner: fileToken, expectedHash, contents, checkOwner: () => checkLocalAccess(filePath),
    }));
  }

  async function saveProjectFileAs(contents) {
    validateProjectFileContents(contents);
    if (!dialog.showSaveDialog) throw new Error('Project file dialog is unavailable.');
    const result = await dialog.showSaveDialog({
      title: 'Save Book Editorial Tracker project file',
      defaultPath: 'book-editorial-tracker-project.betp.json',
      filters: [{ name: 'Book Editorial Tracker project', extensions: ['json', 'betp'] }],
    });
    if (result.canceled || !result.filePath) return { cancelled: true };
    if (isGoogleDrivePath(result.filePath)) throw new Error('Choose a local project file outside Google Drive.');
    writeProjectFileAtomically(result.filePath, contents, { createNew: true });
    clearEditorialDeletionReceipts(result.filePath);
    return { cancelled: false, fileToken: rememberFile(result.filePath, LOCAL_MODE), hash: hashProjectFileContents(contents) };
  }

  async function saveSharedProjectFileAs(contents) {
    validateProjectFileContents(contents);
    if (!dialog.showSaveDialog) throw new Error('Project file dialog is unavailable.');
    const result = await dialog.showSaveDialog({
      title: 'Save shared Book Editorial Tracker project file',
      defaultPath: 'book-editorial-tracker-project.betp.json',
      filters: [{ name: 'Book Editorial Tracker project', extensions: ['json', 'betp'] }],
    });
    if (result.canceled || !result.filePath) return { cancelled: true };
    writeProjectFileAtomically(result.filePath, contents, { createNew: true });
    clearEditorialDeletionReceipts(result.filePath);
    return { cancelled: false, fileToken: rememberFile(result.filePath, SHARED_MODE), hash: hashProjectFileContents(contents) };
  }

  return {
    listRecentProjects() {
      const recent = [];
      const directories = new Map();
      const seen = new Set();
      for (const [token, raw] of Object.entries(loadTokens()).reverse()) {
        const entry = normalizeTokenEntry(raw);
        if (!entry || !path.isAbsolute(entry.filePath)) continue;
        const key = entry.mode + ':' + path.normalize(entry.filePath);
        if (seen.has(key)) continue;
        seen.add(key);
        directories.set(token, path.dirname(entry.filePath).split(path.sep));
        recent.push({ token, name: path.basename(entry.filePath), mode: entry.mode });
        if (recent.length === 5) break;
      }
      return recent.map(item => {
        const duplicates = recent.filter(other => other.mode === item.mode && other.name.toLowerCase() === item.name.toLowerCase());
        if (duplicates.length < 2) return item;
        const folders = duplicates.map(other => directories.get(other.token));
        const index = duplicates.indexOf(item);
        let depth = 1;
        while (folders.some((parts, i) => i !== index && parts.slice(-depth).join(path.sep) === folders[index].slice(-depth).join(path.sep)) && depth < folders[index].length) depth++;
        return { ...item, folder: folders[index].slice(-depth).join(path.sep) };
      });
    },
    openRecentProject(token, mode) {
      if (mode !== LOCAL_MODE && mode !== SHARED_MODE) throw new Error('Choose a local or shared project.');
      const filePath = resolveToken(token, mode);
      if (!fs.existsSync(filePath)) throw new Error('This project moved or is unavailable. Open its current location using the file picker.');
      const { contents } = readValidatedProjectFile(filePath);
      if (mode === LOCAL_MODE) clearEditorialDeletionReceipts(filePath);
      return { cancelled: false, contents, fileToken: rememberFile(filePath, mode) };
    },
    assertLocalProjectPath(filePath) {
      if (!path.isAbsolute(filePath) || isGoogleDrivePath(filePath)) {
        throw new Error('Choose a local project folder outside Google Drive.');
      }
    },
    rememberLocalProjectFile: (filePath) => rememberFile(filePath, LOCAL_MODE),
    chooseProjectFile,
    chooseSharedProjectFile,
    preservePriorProject,
    copySavedProject,
    saveProjectFile,
    saveProjectFileAs,
    saveSharedProjectFileAs,
    rememberProjectFileForTest: (filePath) => rememberFile(filePath, LOCAL_MODE),
    rememberSharedProjectFileForTest: (filePath) => rememberFile(filePath, SHARED_MODE),
    resolveTokenPath,
    resolveSharedTokenPath,
  };
}

module.exports = {
  isGoogleDrivePath,
  assertWritableLocation,
  withProjectOperation,
  saveValidatedProject,
  createProjectFilePolicy,
  hashProjectFileContents,
  parseProjectFileContents,
  readValidatedProjectFile,
  validateProjectFileContents,
  writeProjectFileAtomically,
};

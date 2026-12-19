const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { hashProjectFileContents, parseProjectFileContents, readValidatedProjectFile } = require('./project-file-policy.cjs');

const PROJECT_FILE = 'book-editorial-tracker-project.betp.json';
const ARCHIVE = '00 Existing files';
const EDITORIAL = '01 Editorial';
const TEMPLATES = 'Templates';
const CHAPTER_ROOT = '02 Chapters';
const CHAPTER_FOLDERS = ['01 Submissions', '02 Working drafts', '03 Feedback sent', '04 Figures and rights', '05 Approved'];
const PROJECT_FOLDERS = [
  EDITORIAL,
  ...['Brief', 'Contract and proposal', 'Contents and schedule', 'Correspondence', TEMPLATES].map(name => `${EDITORIAL}/${name}`),
  CHAPTER_ROOT,
  '03 Manuscript',
  ...[
    '01 Front and back matter', '02 Compiled drafts', '03 First submission', '04 Publisher feedback',
    '05 Responses to reviews', '06 Revised submissions', '07 Accepted manuscript', '08 Copyedits',
    '09 Typeset proofs', '10 Proof corrections',
  ].map(name => `03 Manuscript/${name}`),
  '04 Reports',
  '05 Backups',
];

function currentEntry(filePath, io) {
  try {
    return io.lstatSync(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function identity(stat) {
  return [stat.dev, stat.ino, stat.mode, stat.birthtimeMs];
}

function fingerprint(stat) {
  return JSON.stringify([...identity(stat), stat.size, stat.mtimeMs, stat.ctimeMs]);
}

function snapshot(rootPath, io) {
  const root = io.lstatSync(rootPath);
  if (!root.isDirectory() || root.isSymbolicLink()) throw new Error('Choose an ordinary book folder.');
  const entries = io.readdirSync(rootPath).sort().map(name => {
    const stat = io.lstatSync(path.join(rootPath, name));
    return { name, fingerprint: fingerprint(stat) };
  });
  return { root: JSON.stringify(identity(root)), entries };
}

function moveWithoutReplacement(from, to, stat, io) {
  if (currentEntry(to, io)) throw new Error(`An item already exists at ${to}.`);
  if (stat.isDirectory()) {
    // Windows will reject a replacement directory even if it appeared after the check.
    io.renameSync(from, to);
    return;
  }
  if (!stat.isFile()) throw new Error(`Move this special item manually first: ${from}`);
  // renameSync can overwrite an unexpected file. A same-volume hard link creates
  // the destination exclusively and keeps the original bytes, metadata and streams.
  try {
    io.linkSync(from, to);
  } catch (error) {
    if (error && (error.code === 'EPERM' || error.code === 'ENOTSUP' || error.code === 'EXDEV')) {
      throw new Error(`This drive or filesystem does not support safe atomic moves (for example FAT, exFAT, or a network share). Choose a local NTFS folder or move existing files manually first (${error.code}).`);
    }
    throw error;
  }
  try {
    const movedIdentity = JSON.stringify(identity(stat));
    if ([from, to].some(item => JSON.stringify(identity(io.lstatSync(item))) !== movedIdentity)) {
      throw new Error(`The source changed while moving ${from}.`);
    }
    io.unlinkSync(from);
  } catch (error) {
    throw new Error(`Could not finish moving ${from}. Check the source and ${to}. ${error.message}`);
  }
}

function safeTitle(title) {
  const cleaned = [...title.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim()]
    .slice(0, 60).join('').replace(/[. ]+$/, '');
  return cleaned || 'Untitled';
}

function chapterFolderPrefix(id) {
  if (/^[a-z0-9_-]{1,40}$/i.test(id)) return id;
  const readable = id.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 36) || 'Chapter';
  return `${readable}_${hashProjectFileContents(id).slice(0, 10)}`;
}

function createProjectSetupPolicy({ dialog, filePolicy, io = fs }) {
  let pending;
  let pendingTemplates;
  async function planLocalProjectSetup() {
    pending = undefined;
    pendingTemplates = undefined;
    const selected = await dialog.showOpenDialog({ title: 'Choose project folder', properties: ['openDirectory', 'createDirectory'] });
    if (selected.canceled || !selected.filePaths?.[0]) return { cancelled: true };
    const rootPath = path.resolve(selected.filePaths[0]);
    if (path.parse(rootPath).root === rootPath) throw new Error('Choose a book folder inside the drive.');
    const filePath = path.join(rootPath, PROJECT_FILE);
    filePolicy.assertLocalProjectPath(filePath);
    const before = snapshot(rootPath, io);
    const existing = before.entries.filter(({ name }) => {
      if (/\.betp(?:\.json)?$/i.test(name)) return true;
      if (!/\.json$/i.test(name)) return false;
      const candidate = path.join(rootPath, name);
      const stat = io.lstatSync(candidate);
      if (!stat.isFile() || stat.size > 25 * 1024 * 1024) return false;
      try {
        readValidatedProjectFile(candidate);
        return true;
      } catch (error) {
        if (error.code) throw error;
        return false;
      }
    });
    if (existing.length) {
      const result = { cancelled: false, rootPath, folders: [], moves: [], existingProject: existing.map(({ name }) => name).join(', ') };
      if (existing.length === 1) {
        const existingPath = path.join(rootPath, existing[0].name);
        const stat = io.lstatSync(existingPath);
        if (stat.isFile() && stat.size <= 25 * 1024 * 1024) {
          try {
            readValidatedProjectFile(existingPath);
            result.existingProjectToken = filePolicy.rememberLocalProjectFile(existingPath);
          } catch {
            // Offer the regular file picker for a candidate that could not be validated.
          }
          if (result.existingProjectToken) {
            const editorialPath = path.join(rootPath, EDITORIAL);
            const editorialStat = currentEntry(editorialPath, io);
            if (!editorialStat?.isDirectory() || editorialStat.isSymbolicLink()) {
              result.templatesMessage = 'Templates can be added here when 01 Editorial is an ordinary folder.';
            } else {
              const templatesPath = path.join(editorialPath, TEMPLATES);
              const templatesStat = currentEntry(templatesPath, io);
              if (templatesStat) {
                result.templatesMessage = templatesStat.isDirectory() && !templatesStat.isSymbolicLink()
                  ? '01 Editorial/Templates already exists.'
                  : 'An item blocks 01 Editorial/Templates.';
              } else {
                const token = crypto.randomUUID();
                pendingTemplates = {
                  token, rootPath, rootIdentity: before.root, existingPath, fileFingerprint: fingerprint(stat),
                  editorialPath, editorialIdentity: JSON.stringify(identity(editorialStat)), templatesPath,
                };
                result.templatesPreview = { token, path: templatesPath };
              }
            }
          }
        }
      }
      return result;
    }
    if (before.entries.some(({ name }) => name.toLowerCase() === ARCHIVE.toLowerCase())) {
      throw new Error(`The selected folder already contains "${ARCHIVE}". Choose another folder or rename that item first.`);
    }
    const planToken = crypto.randomUUID();
    const moves = before.entries.map(({ name }) => ({ from: name, to: path.join(ARCHIVE, name) }));
    const folders = moves.length ? [ARCHIVE, ...PROJECT_FOLDERS] : [...PROJECT_FOLDERS];
    pending = { planToken, rootPath, filePath, before, moves, folders };
    return { cancelled: false, planToken, rootPath, folders, moves };
  }

  function createTemplatesFromPlan(token) {
    const plan = pendingTemplates;
    if (!plan || plan.token !== token) throw new Error('Choose the project folder again to review Templates.');
    filePolicy.assertLocalProjectPath(plan.templatesPath);
    pendingTemplates = undefined;
    const root = currentEntry(plan.rootPath, io);
    if (!root?.isDirectory() || root.isSymbolicLink() || JSON.stringify(identity(root)) !== plan.rootIdentity) {
      throw new Error('The project folder changed. Choose it again to review Templates.');
    }
    const editorial = currentEntry(plan.editorialPath, io);
    const projectFile = currentEntry(plan.existingPath, io);
    if (!editorial?.isDirectory() || editorial.isSymbolicLink()
      || JSON.stringify(identity(editorial)) !== plan.editorialIdentity
      || !projectFile?.isFile() || fingerprint(projectFile) !== plan.fileFingerprint
      || currentEntry(plan.templatesPath, io)) {
      throw new Error('The reviewed project or Templates path changed. Choose the project folder again.');
    }
    io.mkdirSync(plan.templatesPath);
  }

  function createLocalProjectFromPlan(planToken, contents) {
    const plan = pending;
    if (!plan || plan.planToken !== planToken) throw new Error('Choose the project folder again to review the current contents.');
    const parsed = parseProjectFileContents(contents);
    if (parsed.managedFolderLayout !== true || parsed.projectRevision !== 1 || parsed.chapters.length
      || parsed.activity.length !== 1 || parsed.activity[0]?.action !== 'project-started') {
      throw new Error('Folder setup needs a new, empty project.');
    }
    pending = undefined;
    const { rootPath, filePath, before, folders, moves } = plan;
    filePolicy.assertLocalProjectPath(filePath);
    if (JSON.stringify(snapshot(rootPath, io)) !== JSON.stringify(before)) {
      throw new Error('The selected folder changed. Choose it again to review the updated contents.');
    }
    const undo = [];
    const makeFolder = relative => {
      const fullPath = path.join(rootPath, relative);
      io.mkdirSync(fullPath);
      undo.push({ path: fullPath, run: () => io.rmdirSync(fullPath) });
    };
    try {
      if (moves.length) makeFolder(ARCHIVE);
      for (const [index, move] of moves.entries()) {
        const from = path.join(rootPath, move.from);
        const to = path.join(rootPath, move.to);
        const stat = io.lstatSync(from);
        if (fingerprint(stat) !== before.entries[index].fingerprint) {
          throw new Error(`The selected folder changed at ${from}. Choose it again to review the updated contents.`);
        }
        moveWithoutReplacement(from, to, stat, io);
        undo.push({ path: to, run: () => {
          const moved = io.lstatSync(to);
          if (JSON.stringify(identity(moved)) !== JSON.stringify(identity(stat))) throw new Error('Moved item was replaced.');
          moveWithoutReplacement(to, from, moved, io);
        } });
      }
      for (const relative of folders) {
        if (relative !== ARCHIVE) makeFolder(relative);
      }
      const fd = io.openSync(filePath, 'wx');
      try {
        const createdIdentity = JSON.stringify(identity(io.fstatSync(fd)));
        undo.push({ path: filePath, run: () => {
          const current = currentEntry(filePath, io);
          if (current && JSON.stringify(identity(current)) !== createdIdentity) throw new Error('Project path changed.');
          if (current) io.unlinkSync(filePath);
        } });
        io.writeFileSync(fd, contents, 'utf8');
        io.fsyncSync(fd);
      } finally {
        io.closeSync(fd);
      }
      return { fileToken: filePolicy.rememberLocalProjectFile(filePath), hash: hashProjectFileContents(contents) };
    } catch (error) {
      const remaining = [];
      for (const action of undo.reverse()) {
        try {
          action.run();
        } catch {
          remaining.push(action.path);
        }
      }
      const status = remaining.length ? `Check these paths: ${remaining.join('; ')}` : 'Setup changes were reversed.';
      throw new Error(`Could not create the project. ${error.message} ${status}`);
    }
  }

  function ensureLocalChapterFolders(fileToken, chapters) {
    const filePath = filePolicy.resolveTokenPath(fileToken);
    if (!io.lstatSync(filePath).isFile() || !io.lstatSync(path.dirname(filePath)).isDirectory()) {
      throw new Error('The project file and book folder must be ordinary local items.');
    }
    const { parsed } = readValidatedProjectFile(filePath);
    if (parsed.managedFolderLayout !== true) return;
    if (path.basename(filePath).toLowerCase() !== PROJECT_FILE) {
      throw new Error('Open the project’s original Tracker file to create chapter folders.');
    }
    if (!Array.isArray(chapters)) throw new Error('Invalid chapter list.');
    const rootPath = path.join(path.dirname(filePath), CHAPTER_ROOT);
    if (!currentEntry(rootPath, io)?.isDirectory()) throw new Error(`The chapter folder is missing or blocked at ${rootPath}.`);
    function ensureDirectory(fullPath) {
      try {
        io.mkdirSync(fullPath);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const stat = io.lstatSync(fullPath);
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`A folder is blocked at ${fullPath}.`);
      }
    }
    const chaptersById = new Map();
    const prefixIds = new Map();
    for (const chapter of parsed.chapters) {
      if (typeof chapter?.id !== 'string') continue;
      chaptersById.set(chapter.id, chapter);
      const prefixKey = chapterFolderPrefix(chapter.id).toLowerCase();
      let ids = prefixIds.get(prefixKey);
      if (!ids) {
        ids = new Set();
        prefixIds.set(prefixKey, ids);
      }
      ids.add(chapter.id);
    }
    const existingFolders = io.readdirSync(rootPath);
    for (const entry of chapters) {
      if (typeof entry?.id !== 'string' || !entry.id.trim() || entry.id.length >= 100 || /[\/\\]/.test(entry.id)) {
        throw new Error('The chapter ID cannot be used as part of a Windows folder name.');
      }
      const chapter = chaptersById.get(entry.id);
      if (!chapter || typeof chapter.title !== 'string') throw new Error(`Chapter "${entry.id}" is not saved in this project.`);
      const folderPrefix = chapterFolderPrefix(entry.id);
      if ((prefixIds.get(folderPrefix.toLowerCase())?.size ?? 0) > 1) {
        throw new Error(`Chapter folder names collide for chapter "${entry.id}".`);
      }
      const prefix = `${folderPrefix} - `;
      const matches = existingFolders.filter(name => name.toLowerCase().startsWith(prefix.toLowerCase()));
      if (matches.length > 1) throw new Error(`More than one folder matches chapter "${entry.id}".`);
      const folderName = matches[0] ?? `${prefix}${safeTitle(chapter.title)}`;
      const chapterPath = path.join(rootPath, folderName);
      ensureDirectory(chapterPath);
      if (!matches[0]) existingFolders.push(folderName);
      for (const name of CHAPTER_FOLDERS) ensureDirectory(path.join(chapterPath, name));
    }
  }

  return { planLocalProjectSetup, createLocalProjectFromPlan, createTemplatesFromPlan, ensureLocalChapterFolders };
}

module.exports = { createProjectSetupPolicy };

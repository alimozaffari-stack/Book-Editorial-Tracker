const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { assertWritableLocation } = require('./project-file-policy.cjs');

const DIRECTORY = 'Tracker chapter materials';
const MAX_BYTES = 100 * 1024 * 1024;
const EXTENSIONS = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'webp', 'gif', 'svg', 'eps', 'pdf', 'docx', 'xlsx', 'csv', 'tsv', 'ods'];

function materialDirectory(projectFile, create) {
  const projectPath = fs.realpathSync(projectFile);
  if (!fs.statSync(projectPath).isFile()) throw new Error('Open a valid tracker project first.');
  const dir = path.join(path.dirname(projectPath), DIRECTORY);
  if (create) {
    assertWritableLocation(projectFile);
    assertWritableLocation(dir);
    try { fs.mkdirSync(dir); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const info = fs.lstatSync(dir);
  if (!info.isDirectory() || info.isSymbolicLink() || fs.realpathSync(dir) !== dir) {
    throw new Error('The chapter materials folder must be a real folder beside the project file.');
  }
  return dir;
}

function copyChapterMaterial(projectFile, selectedFile) {
  const source = fs.realpathSync(selectedFile);
  const ext = path.extname(selectedFile).slice(1).toLowerCase();
  if (!EXTENSIONS.includes(ext) || path.extname(source).slice(1).toLowerCase() !== ext) {
    throw new Error('Choose a supported image, PDF, Word document or table file.');
  }
  const sourceInfo = fs.statSync(source);
  if (!sourceInfo.isFile() || sourceInfo.size === 0 || sourceInfo.size > MAX_BYTES) {
    throw new Error('Choose a non-empty file no larger than 100 MB.');
  }
  const stem = path.basename(selectedFile, path.extname(selectedFile)).replace(/[^a-z0-9 _.-]/gi, '_').trim().slice(0, 90) || 'item';
  const filename = `${randomUUID()}-${stem}.${ext}`;
  const destination = path.join(materialDirectory(projectFile, true), filename);
  fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  return `${DIRECTORY}/${filename}`;
}

function resolveChapterMaterial(projectFile, reference) {
  if (typeof reference !== 'string' || !reference.startsWith(`${DIRECTORY}/`)) throw new Error('Only files uploaded to this tracker can be shown here.');
  const filename = reference.slice(DIRECTORY.length + 1);
  if (!/^[0-9a-f-]{36}-[a-z0-9 _.-]{1,90}\.[a-z0-9]+$/i.test(filename) || !EXTENSIONS.includes(path.extname(filename).slice(1).toLowerCase())) {
    throw new Error('Invalid chapter material reference.');
  }
  const file = path.join(materialDirectory(projectFile, false), filename);
  if (!fs.lstatSync(file).isFile() || fs.realpathSync(file) !== file) throw new Error('The uploaded file is unavailable.');
  return file;
}

module.exports = { copyChapterMaterial, resolveChapterMaterial, EXTENSIONS };

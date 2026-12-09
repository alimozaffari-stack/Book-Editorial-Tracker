import fs from 'node:fs';
import path from 'node:path';
import { projectRecordReferenceKind, validateProjectRecordLinks } from './project-record-links.mjs';

function isInside(root, file) {
  const relative = path.relative(root, file);
  return relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export function resolveProjectRecordFile(projectDir, reference) {
  if (projectRecordReferenceKind(reference) !== 'file') throw new Error('This record has an invalid project file reference.');
  const root = fs.realpathSync(projectDir);
  const candidate = path.resolve(root, reference);
  if (!isInside(root, candidate)) throw new Error('Choose a file inside the project folder.');
  const file = fs.realpathSync(candidate);
  const stat = fs.lstatSync(candidate);
  if (!isInside(root, file) || !stat.isFile() || stat.isSymbolicLink() || projectRecordReferenceKind(path.relative(root, file).split(path.sep).join('/')) !== 'file') {
    throw new Error('Choose a supported regular file inside the project folder.');
  }
  return file;
}

export function referenceForPickedRecord(projectDir, pickedFile) {
  if (!path.isAbsolute(pickedFile)) throw new Error('Choose a document using the file picker.');
  if (!isInside(projectDir, pickedFile)) {
    const name = path.basename(pickedFile);
    if (projectRecordReferenceKind(name) !== 'file' || !fs.lstatSync(pickedFile).isFile()) {
      throw new Error('Choose a PDF, DOCX, TXT, EML or MSG document.');
    }
    const root = fs.realpathSync(projectDir);
    let directory = root;
    for (const part of ['01 Editorial', 'Contract and proposal']) {
      directory = path.join(directory, part);
      try { fs.mkdirSync(directory); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      if (!fs.lstatSync(directory).isDirectory() || fs.realpathSync(directory) !== directory) {
        throw new Error('The project attachment folder must be an ordinary directory.');
      }
    }
    const { name: stem, ext } = path.parse(name);
    for (let number = 1; ; number++) {
      const filename = number === 1 ? name : `${stem} (${number})${ext}`;
      const destination = path.join(directory, filename);
      try { fs.copyFileSync(pickedFile, destination, fs.constants.COPYFILE_EXCL); }
      catch (error) { if (error.code === 'EEXIST') continue; throw error; }
      return path.relative(root, destination).split(path.sep).join('/');
    }
  }
  const reference = path.relative(projectDir, pickedFile).split(path.sep).join('/');
  resolveProjectRecordFile(projectDir, reference);
  return reference;
}

export function resolveSavedRecordTarget(savedProject, projectDir, { recordId, reference }) {
  const record = validateProjectRecordLinks(savedProject.project.recordLinks ?? []).find(entry => entry.id === recordId);
  if (!record || record.reference !== reference) throw new Error('This record has changed. Reopen the project and try again.');
  if (projectRecordReferenceKind(record.reference) === 'https') return { url: new URL(record.reference).href };
  return { file: resolveProjectRecordFile(projectDir, record.reference) };
}

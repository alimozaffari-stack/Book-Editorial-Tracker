const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { copyChapterMaterial, resolveChapterMaterial } = require('../electron/chapter-material-files.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-material-files-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'book.json');
  const source = path.join(root, 'chapter image.jpg');
  fs.writeFileSync(project, 'synthetic project');
  fs.writeFileSync(source, 'image bytes');
  return { root, project, source };
}
test('upload puts a separate exact copy beside the project; does not overwrite originals, other files or the manuscript', t => {
  const { root, project, source } = fixture(t);
  const first = copyChapterMaterial(project, source);
  const second = copyChapterMaterial(project, source);
  assert.notEqual(first, second);
  assert.match(first, /^Tracker chapter materials\//);
  assert.equal(resolveChapterMaterial(project, first), path.join(fs.realpathSync(root), ...first.split('/')));
  assert.deepEqual(fs.readFileSync(resolveChapterMaterial(project, first)), fs.readFileSync(source));
  assert.equal(fs.readFileSync(project, 'utf8'), 'synthetic project');
  assert.equal(fs.readFileSync(source, 'utf8'), 'image bytes');
});
test('upload rejects unsupported/empty files and reveal accepts only files in the managed folder', t => {
  const { root, project, source } = fixture(t);
  const unsupported = path.join(root, 'unsupported.exe');
  fs.writeFileSync(unsupported, 'synthetic bytes');
  assert.throws(() => copyChapterMaterial(project, unsupported), /supported/);
  assert.throws(() => resolveChapterMaterial(project, 'Tracker chapter materials/../book.json'), /Invalid/);
  fs.writeFileSync(source, '');
  assert.throws(() => copyChapterMaterial(project, source), /non-empty/);
  assert.equal(fs.existsSync(path.join(root, 'Tracker chapter materials')), false);
});
test('upload refuses a junction or symlink used as the managed folder', t => {
  const { root, project, source } = fixture(t);
  const other = path.join(root, 'unrelated');
  fs.mkdirSync(other);
  try {
    fs.symlinkSync(other, path.join(root, 'Tracker chapter materials'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES') return t.skip('Host does not permit synthetic junctions');
    throw error;
  }
  assert.throws(() => copyChapterMaterial(project, source), /real folder/);
  assert.deepEqual(fs.readdirSync(other), []);
});

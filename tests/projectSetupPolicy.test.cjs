const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createProjectSetupPolicy } = require('../electron/project-setup-policy.cjs');
const { createProjectFilePolicy, hashProjectFileContents } = require('../electron/project-file-policy.cjs');

const filename = 'book-editorial-tracker-project.betp.json';
function contents(extra = {}) {
  return JSON.stringify({
    format: 'book-editorial-tracker-project', version: 1, managedFolderLayout: true,
    projectRevision: 1, project: { name: 'Example Book' }, chapters: [],
    activity: [{ action: 'project-started' }], ...extra,
  });
}

function fixture(t, io) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-folder-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const rootPath = path.join(base, 'Example Book');
  fs.mkdirSync(rootPath);
  const filePolicy = createProjectFilePolicy({ userDataPath: path.join(base, 'profile') });
  let cancelled = false;
  const policy = createProjectSetupPolicy({
    filePolicy, io, dialog: { showOpenDialog: async options => {
      assert.ok(options.properties.includes('openDirectory'));
      return { canceled: cancelled, filePaths: [rootPath] };
    } },
  });
  return { rootPath, filePolicy, policy, cancel: () => { cancelled = true; } };
}

test('a populated book previews its moves without writing, then creates a reopenable project', async t => {
  const { rootPath, filePolicy, policy } = fixture(t);
  fs.mkdirSync(path.join(rootPath, 'Earlier work'));
  fs.writeFileSync(path.join(rootPath, 'Earlier work', 'notes.txt'), 'notes');
  fs.writeFileSync(path.join(rootPath, 'letter.txt'), 'letter');
  const plan = await policy.planLocalProjectSetup();
  assert.deepEqual(fs.readdirSync(rootPath).sort(), ['Earlier work', 'letter.txt']);
  assert.ok(plan.folders.includes('01 Editorial/Templates'));
  assert.deepEqual(plan.moves, ['Earlier work', 'letter.txt'].map(from => ({ from, to: path.join('00 Existing files', from) })));
  const result = policy.createLocalProjectFromPlan(plan.planToken, contents());
  assert.equal(result.hash, hashProjectFileContents(contents()));
  assert.equal(filePolicy.openRecentProject(result.fileToken, 'local').contents, contents());
  assert.ok(fs.statSync(path.join(rootPath, '01 Editorial', 'Contract and proposal')).isDirectory());
  assert.ok(fs.statSync(path.join(rootPath, '01 Editorial', 'Templates')).isDirectory());
  assert.ok(fs.statSync(path.join(rootPath, '03 Manuscript', '10 Proof corrections')).isDirectory());
  assert.deepEqual(fs.readdirSync(path.join(rootPath, '02 Chapters')), []);
  assert.equal(fs.readFileSync(path.join(rootPath, '00 Existing files', 'Earlier work', 'notes.txt'), 'utf8'), 'notes');
  assert.equal(fs.readFileSync(path.join(rootPath, '00 Existing files', 'letter.txt'), 'utf8'), 'letter');
  assert.throws(() => policy.createLocalProjectFromPlan(plan.planToken, contents()), /Choose the project folder again/);
});

test('cancellation expires a previous plan and leaves the book untouched', async t => {
  const { rootPath, policy, cancel } = fixture(t);
  const plan = await policy.planLocalProjectSetup();
  cancel();
  assert.deepEqual(await policy.planLocalProjectSetup(), { cancelled: true });
  assert.throws(() => policy.createLocalProjectFromPlan(plan.planToken, contents()), /Choose the project folder again/);
  assert.deepEqual(fs.readdirSync(rootPath), []);
});

test('an existing Tracker file offers the regular open flow and cannot be moved', async t => {
  const { rootPath, filePolicy, policy } = fixture(t);
  fs.writeFileSync(path.join(rootPath, 'old-book.json'), contents());
  const plan = await policy.planLocalProjectSetup();
  assert.equal(plan.existingProject, 'old-book.json');
  assert.equal(plan.templatesPreview, undefined);
  assert.match(plan.templatesMessage, /when 01 Editorial is an ordinary folder/);
  assert.equal(filePolicy.openRecentProject(plan.existingProjectToken, 'local').contents, contents());
  assert.throws(() => policy.createLocalProjectFromPlan(plan.planToken, contents()), /Choose the project folder again/);
  assert.deepEqual(fs.readdirSync(rootPath), ['old-book.json']);
});

test('an older book can explicitly add only the reviewed Templates directory', async t => {
  const { rootPath, filePolicy, policy } = fixture(t);
  const editorialPath = path.join(rootPath, '01 Editorial');
  const templatesPath = path.join(editorialPath, 'Templates');
  fs.mkdirSync(editorialPath);
  fs.writeFileSync(path.join(editorialPath, 'existing.txt'), 'keep this');
  const original = contents({ managedFolderLayout: undefined });
  fs.writeFileSync(path.join(rootPath, filename), original);

  const plan = await policy.planLocalProjectSetup();
  assert.equal(plan.templatesPreview.path, templatesPath);
  assert.equal(filePolicy.openRecentProject(plan.existingProjectToken, 'local').contents, original);
  assert.deepEqual(fs.readdirSync(editorialPath), ['existing.txt']);
  policy.createTemplatesFromPlan(plan.templatesPreview.token);

  assert.deepEqual(fs.readdirSync(rootPath).sort(), ['01 Editorial', filename]);
  assert.ok(fs.statSync(templatesPath).isDirectory());
  assert.equal(fs.readFileSync(path.join(rootPath, filename), 'utf8'), original);
  assert.equal(fs.readFileSync(path.join(editorialPath, 'existing.txt'), 'utf8'), 'keep this');
  assert.throws(() => policy.createTemplatesFromPlan(plan.templatesPreview.token), /Choose the project folder again/);
  const next = await policy.planLocalProjectSetup();
  assert.equal(next.templatesPreview, undefined);
  assert.match(next.templatesMessage, /already exists/);
});

test('a new item at the reviewed Templates path survives confirmation', async t => {
  const { rootPath, policy } = fixture(t);
  const editorialPath = path.join(rootPath, '01 Editorial');
  fs.mkdirSync(editorialPath);
  fs.writeFileSync(path.join(rootPath, filename), contents());
  const plan = await policy.planLocalProjectSetup();
  fs.writeFileSync(plan.templatesPreview.path, 'keep this');
  assert.throws(() => policy.createTemplatesFromPlan(plan.templatesPreview.token), /path changed/);
  assert.equal(fs.readFileSync(plan.templatesPreview.path, 'utf8'), 'keep this');
});

test('new contents after preview abort all setup operations', async t => {
  const { rootPath, policy } = fixture(t);
  fs.writeFileSync(path.join(rootPath, 'original.txt'), 'original');
  const plan = await policy.planLocalProjectSetup();
  fs.writeFileSync(path.join(rootPath, 'new.txt'), 'new');
  assert.throws(() => policy.createLocalProjectFromPlan(plan.planToken, contents()), /selected folder changed/);
  assert.deepEqual(fs.readdirSync(rootPath).sort(), ['new.txt', 'original.txt']);
});

test('a late setup error rolls back both files and nested directory moves', async t => {
  const io = { ...fs, mkdirSync(target, options) {
    if (path.basename(target) === '04 Reports') throw new Error('Simulated write denial');
    return fs.mkdirSync(target, options);
  } };
  const { rootPath, policy } = fixture(t, io);
  fs.writeFileSync(path.join(rootPath, 'note.txt'), 'original');
  fs.mkdirSync(path.join(rootPath, 'Old drafts'));
  fs.writeFileSync(path.join(rootPath, 'Old drafts', 'comment.txt'), 'draft');
  const plan = await policy.planLocalProjectSetup();
  assert.throws(() => policy.createLocalProjectFromPlan(plan.planToken, contents()), /Simulated write denial.*Setup changes were reversed/);
  assert.deepEqual(fs.readdirSync(rootPath).sort(), ['Old drafts', 'note.txt']);
  assert.equal(fs.readFileSync(path.join(rootPath, 'Old drafts', 'comment.txt'), 'utf8'), 'draft');
  assert.equal(fs.readFileSync(path.join(rootPath, 'note.txt'), 'utf8'), 'original');
});

test('a file appearing during the move cannot be overwritten', async t => {
  const io = { ...fs, linkSync(from, to) {
    fs.writeFileSync(to, 'other writer', { flag: 'wx' });
    fs.linkSync(from, to);
  } };
  const { rootPath, policy } = fixture(t, io);
  fs.writeFileSync(path.join(rootPath, 'letter.txt'), 'original');
  const plan = await policy.planLocalProjectSetup();
  assert.throws(() => policy.createLocalProjectFromPlan(plan.planToken, contents()), /EEXIST.*Check these paths/);
  assert.equal(fs.readFileSync(path.join(rootPath, 'letter.txt'), 'utf8'), 'original');
  assert.equal(fs.readFileSync(path.join(rootPath, '00 Existing files', 'letter.txt'), 'utf8'), 'other writer');
});

test('a new file at the original location survives a failed rollback', async t => {
  let rootPath;
  const io = { ...fs, mkdirSync(target, options) {
    if (path.basename(target) === '04 Reports') {
      fs.writeFileSync(path.join(rootPath, 'letter.txt'), 'new copy', { flag: 'wx' });
      throw new Error('Simulated write denial');
    }
    return fs.mkdirSync(target, options);
  } };
  const context = fixture(t, io);
  rootPath = context.rootPath;
  fs.writeFileSync(path.join(rootPath, 'letter.txt'), 'original');
  const plan = await context.policy.planLocalProjectSetup();
  assert.throws(() => context.policy.createLocalProjectFromPlan(plan.planToken, contents()), /Check these paths/);
  assert.equal(fs.readFileSync(path.join(rootPath, 'letter.txt'), 'utf8'), 'new copy');
  assert.equal(fs.readFileSync(path.join(rootPath, '00 Existing files', 'letter.txt'), 'utf8'), 'original');
});

test('chapter folder retries, title edits, and repeat import reuse a single Windows-safe folder', async t => {
  let blocked = true;
  const io = { ...fs, mkdirSync(target, options) {
    if (blocked && path.basename(target) === '03 Feedback sent') throw new Error('Simulated chapter write denial');
    return fs.mkdirSync(target, options);
  } };
  const { rootPath, policy } = fixture(t, io);
  const plan = await policy.planLocalProjectSetup();
  const { fileToken } = policy.createLocalProjectFromPlan(plan.planToken, contents());
  const chapters = [{ id: 'CH00', title: 'Introduction: Overview?' }];
  fs.writeFileSync(path.join(rootPath, filename), contents({ chapters }));
  assert.throws(() => policy.ensureLocalChapterFolders(fileToken, chapters), /Simulated chapter write denial/);
  blocked = false;
  policy.ensureLocalChapterFolders(fileToken, chapters);
  chapters[0].title = 'New title';
  fs.writeFileSync(path.join(rootPath, filename), contents({ chapters }));
  policy.ensureLocalChapterFolders(fileToken, chapters);
  assert.deepEqual(fs.readdirSync(path.join(rootPath, '02 Chapters')), ['CH00 - Introduction Overview']);
  assert.equal(fs.readdirSync(path.join(rootPath, '02 Chapters', 'CH00 - Introduction Overview')).length, 5);
  assert.throws(() => policy.ensureLocalChapterFolders(fileToken, [{ id: '../Escape' }]), /chapter ID/);
  assert.throws(() => policy.ensureLocalChapterFolders(fileToken, [{ id: 'CH01' }]), /not saved/);
});

test('older projects and detached Save As files cannot scaffold chapter folders', t => {
  const { rootPath, filePolicy, policy } = fixture(t);
  const oldFile = path.join(rootPath, filename);
  const detachedFile = path.join(rootPath, 'detached.betp.json');
  fs.writeFileSync(oldFile, contents({ managedFolderLayout: undefined }));
  fs.writeFileSync(detachedFile, contents());
  const chapters = [{ id: 'CH01', title: 'New chapter' }];
  policy.ensureLocalChapterFolders(filePolicy.rememberLocalProjectFile(oldFile), chapters);
  assert.throws(() => policy.ensureLocalChapterFolders(filePolicy.rememberLocalProjectFile(detachedFile), chapters), /original Tracker file/);
  assert.deepEqual(fs.readdirSync(rootPath).sort(), [filename, 'detached.betp.json']);
});

test('linkSync ENOTSUP, EXDEV, and EPERM errors throw a clear filesystem message and roll back', async t => {
  for (const code of ['ENOTSUP', 'EXDEV', 'EPERM']) {
    const io = { ...fs, linkSync() {
      const error = new Error(`Simulated ${code}`);
      error.code = code;
      throw error;
    } };
    const { rootPath, policy } = fixture(t, io);
    fs.writeFileSync(path.join(rootPath, 'manuscript.docx'), 'draft');
    const plan = await policy.planLocalProjectSetup();
    assert.throws(
      () => policy.createLocalProjectFromPlan(plan.planToken, contents()),
      new RegExp(`does not support safe atomic moves.*local NTFS folder or move existing files manually first.*${code}.*Setup changes were reversed`),
    );
    assert.deepEqual(fs.readdirSync(rootPath), ['manuscript.docx']);
  }
});

test('existing 00 Existing files folder is rejected during setup planning', async t => {
  const { rootPath, policy } = fixture(t);
  fs.mkdirSync(path.join(rootPath, '00 existing files'));
  await assert.rejects(() => policy.planLocalProjectSetup(), /already contains "00 Existing files"/);
  assert.deepEqual(fs.readdirSync(rootPath), ['00 existing files']);
});

test('drive root selection is rejected during setup planning', async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-root-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const driveRoot = path.parse(base).root;
  const filePolicy = createProjectFilePolicy({ userDataPath: path.join(base, 'profile') });
  const policy = createProjectSetupPolicy({
    filePolicy,
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [driveRoot] }) },
  });
  await assert.rejects(() => policy.planLocalProjectSetup(), /Choose a book folder inside the drive/);
});

test('invalid project contents preserve pending plan until valid contents are supplied', async t => {
  const { rootPath, policy } = fixture(t);
  const plan = await policy.planLocalProjectSetup();
  assert.throws(
    () => policy.createLocalProjectFromPlan(plan.planToken, contents({ chapters: [{ id: 'CH01', title: 'Premature' }] })),
    /new, empty project/,
  );
  const result = policy.createLocalProjectFromPlan(plan.planToken, contents());
  assert.equal(result.hash, hashProjectFileContents(contents()));
  assert.ok(fs.existsSync(path.join(rootPath, filename)));
});

test('managed setup and intake never route a transformed ID to its shorter neighbour', async t => {
  const {planProjectImport} = await import('../src/domain/projectImportPlan.ts');
  const {rootPath,policy} = fixture(t);
  const plan = await policy.planLocalProjectSetup();
  const chapters = ['CH01','CH01 extra'].map(id => ({id,title:'Title'}));
  const {fileToken} = policy.createLocalProjectFromPlan(plan.planToken, contents());
  fs.writeFileSync(path.join(rootPath,filename), contents({chapters}));
  policy.ensureLocalChapterFolders(fileToken, chapters);
  const names = fs.readdirSync(path.join(rootPath,'02 Chapters'));
  assert.equal(names.length,2);
  const rows = planProjectImport({displayLabel:'Book', chapterFolders:names.map(name=>({
    name,stageFolders:[{name:'Revision 01', files:[{relativePath:name+'/draft.docx',extension:'.docx'}]}],
  }))}, chapters).entries;
  assert.equal(rows.filter(row=>row.chapterId==='CH01').length,1);
  const transformed = rows.find(row=>row.file.relativePath.includes('CH01_extra_'));
  assert.equal(transformed.chapterId,undefined);
  assert.equal(transformed.selected,false);
  assert.match(transformed.message,/manual verification/);
});

test('ensureLocalChapterFolders reads chapter root directory once across multiple chapters', async t => {
  let chapterRootReads = 0;
  const io = { ...fs, readdirSync(target, options) {
    if (path.basename(target) === '02 Chapters') chapterRootReads++;
    return fs.readdirSync(target, options);
  } };
  const { rootPath, policy } = fixture(t, io);
  const plan = await policy.planLocalProjectSetup();
  const { fileToken } = policy.createLocalProjectFromPlan(plan.planToken, contents());
  const chapters = [
    { id: 'CH01', title: 'First Chapter' },
    { id: 'CH02', title: 'Second Chapter' },
    { id: 'CH03', title: 'Third Chapter' },
  ];
  fs.writeFileSync(path.join(rootPath, filename), contents({ chapters }));
  policy.ensureLocalChapterFolders(fileToken, chapters);
  assert.equal(chapterRootReads, 1);
  assert.deepEqual(fs.readdirSync(path.join(rootPath, '02 Chapters')).sort(), [
    'CH01 - First Chapter',
    'CH02 - Second Chapter',
    'CH03 - Third Chapter',
  ]);
});

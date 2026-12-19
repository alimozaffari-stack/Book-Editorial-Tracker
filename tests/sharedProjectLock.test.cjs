const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  createProjectFilePolicy,
  hashProjectFileContents,
} = require('../electron/project-file-policy.cjs');
const {
  createSharedProjectLockPolicy,
} = require('../electron/shared-project-lock.cjs');

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-shared-lock-'));
  const lower = root.toLowerCase();
  assert.equal(lower.includes('google drive'), false);
  assert.equal(lower.includes('my drive'), false);
  return root;
}

function prepareSharedPolicy(root) {
  const filePolicy = createProjectFilePolicy({ userDataPath: root });
  const lockPolicy = createSharedProjectLockPolicy({
    resolveFilePath: (token) => filePolicy.resolveSharedTokenPath(token),
  });
  return { filePolicy, lockPolicy };
}

function createProjectFile(filePath, name) {
  const contents = JSON.stringify({
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'tester',
    project: { name, generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'tester', updatedAt: '2026-01-01T00:00:00.000Z' },
    chapters: [],
    activity: [],
  });
  fs.writeFileSync(filePath, contents, 'utf8');
}

test('an unreadable lock or a replacement owner prevents the final shared write', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'book.betp.json');
  createProjectFile(file, 'Book');
  const original = fs.readFileSync(file, 'utf8');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(file);
  await lockPolicy.acquireSharedProjectLock(token, 'Editor', 'one');
  const save = () => lockPolicy.saveSharedProjectFile(token, 'one', hashProjectFileContents(original), 1,
    validReplacementContents('Attempt'));
  const sync = fs.fsyncSync;
  try {
    fs.fsyncSync = fd => {
      sync(fd);
      const lock = JSON.parse(fs.readFileSync(file + '.lock', 'utf8'));
      fs.writeFileSync(file + '.lock', JSON.stringify({ ...lock, instanceId: 'two' }));
    };
    assert.equal((await save()).code, 'lock-lost');
  } finally { fs.fsyncSync = sync; }
  fs.writeFileSync(file + '.lock', '');
  assert.equal((await save()).code, 'lock-corrupt');
  assert.equal(fs.readFileSync(file, 'utf8'), original);
});

test('Drive snapshot never creates a guard or changes an existing lock, including through a junction', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, 'My Drive');
  fs.mkdirSync(folder);
  const file = path.join(folder, 'shared.betp.json');
  createProjectFile(file, 'Drive');
  const seed = fs.readFileSync(file);
  const alias = path.join(root, 'alias');
  fs.symlinkSync(folder, alias, 'junction');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(file);
  const other = filePolicy.rememberSharedProjectFileForTest(path.join(alias, path.basename(file)));
  const mkdir = t.mock.method(fs, 'mkdirSync');
  assert.equal((await lockPolicy.acquireSharedProjectLock(token, 'First', 'one')).code, 'drive-read-only');
  assert.equal((await lockPolicy.acquireSharedProjectLock(other, 'Second', 'two')).code, 'drive-read-only');
  fs.writeFileSync(file + '.lock', 'successor', {flag:'wx'});
  for (const method of ['heartbeatSharedProjectLock','releaseSharedProjectLock','forceUnlockSharedProjectLock','saveSharedProjectFile']) {
    assert.equal((await lockPolicy[method](token, 'one')).code, 'drive-read-only');
  }
  assert.equal(mkdir.mock.callCount(), 0);
  assert.deepEqual(fs.readFileSync(file), seed);
  assert.equal(fs.readFileSync(file + '.lock','utf8'), 'successor');
});

test('Drive copy checks the current snapshot, refuses Drive targets and never guards the source', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, 'Shared drives');
  fs.mkdirSync(folder);
  const file = path.join(folder,'source.betp.json');
  createProjectFile(file,'Snapshot');
  const seed = fs.readFileSync(file);
  const hash = hashProjectFileContents(seed);
  let target = path.join(folder,'copy.betp.json');
  const policy = createProjectFilePolicy({userDataPath:root, dialog:{showSaveDialog:async()=>({filePath:target})}});
  const token = policy.rememberSharedProjectFileForTest(file);
  const copy = () => policy.copySavedProject(token,'shared',hash,drive=>assert.equal(drive,true));
  await assert.rejects(copy,/outside Google Drive/);
  await assert.rejects(policy.saveSharedProjectFileAs(seed.toString()),/read-only/);
  target = path.join(root,'local.betp.json');
  const mkdir = t.mock.method(fs,'mkdirSync');
  assert.equal(await copy(),true);
  assert.equal(mkdir.mock.callCount(),0);
  assert.deepEqual(fs.readFileSync(target),seed);
  await assert.rejects(copy,/already exists/);
  target = path.join(root,'another.betp.json');
  fs.appendFileSync(file,' ');
  await assert.rejects(copy,/changed/);
  assert.equal(fs.existsSync(target),false);
  assert.deepEqual(fs.readdirSync(folder),['source.betp.json']);
});

test('shared lock acquisition is exclusive and provides existing lock details', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);

  const first = await lockPolicy.acquireSharedProjectLock(token, 'First editor', 'instance-first');
  assert.equal(first.ok, true);
  assert.equal(first.lock?.instanceId, 'instance-first');

  const second = await lockPolicy.acquireSharedProjectLock(token, 'Second editor', 'instance-second');
  assert.equal(second.ok, false);
  assert.equal(second.lock?.instanceId, 'instance-first');
  assert.equal(second.lock?.editorLabel, 'First editor');
});

test('shared lock policy reports readable lock details for read-only fallback', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);

  const first = await lockPolicy.acquireSharedProjectLock(token, 'First editor', 'instance-first');
  assert.equal(first.ok, true);

  const read = await lockPolicy.readSharedProjectLock(token);
  assert.equal(read.ok, true);
  assert.equal(read.lock?.editorLabel, 'First editor');
  assert.equal(read.lock?.instanceId, 'instance-first');
});

test('shared lock heartbeat updates heartbeatAt on the existing lock', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const filePolicy = createProjectFilePolicy({ userDataPath: root });
  const times = ['2026-01-01T00:00:00.000Z', '2026-01-01T00:00:10.000Z'];
  const lockPolicy = createSharedProjectLockPolicy({
    resolveFilePath: (token) => filePolicy.resolveSharedTokenPath(token),
    now: () => times.shift(),
  });
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);

  const first = await lockPolicy.acquireSharedProjectLock(token, 'Editor', 'instance-first');
  assert.equal(first.ok, true);
  assert.equal(typeof first.lock?.acquiredAt, 'string');

  const heartbeat = await lockPolicy.heartbeatSharedProjectLock(token, 'instance-first');
  assert.equal(heartbeat.ok, true);
  assert.equal(heartbeat.lock?.heartbeatAt, '2026-01-01T00:00:10.000Z');
});

test('only owning instance can release a shared lock', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);

  const first = await lockPolicy.acquireSharedProjectLock(token, 'Owner', 'instance-owner');
  assert.equal(first.ok, true);

  const rejected = await lockPolicy.releaseSharedProjectLock(token, 'someone-else');
  assert.equal(rejected.ok, false);
  const read = await lockPolicy.readSharedProjectLock(token);
  assert.equal(read.ok, true);

  const released = await lockPolicy.releaseSharedProjectLock(token, 'instance-owner');
  assert.equal(released.ok, true);
  const gone = await lockPolicy.readSharedProjectLock(token);
  assert.equal(gone.ok, true);
  assert.equal(gone.lock, null);
});

test('stale lock inspection reads details and does not remove the lock automatically', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const filePolicy = createProjectFilePolicy({ userDataPath: root });
  const lockPolicy = createSharedProjectLockPolicy({
    resolveFilePath: (token) => filePolicy.resolveSharedTokenPath(token),
  });
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);

  const staleLock = {
    format: 'book-editorial-tracker-lock',
    version: 1,
    instanceId: 'stale-instance',
    editorLabel: 'Stale editor',
    acquiredAt: '2026-01-01T00:00:00.000Z',
    heartbeatAt: '2026-01-01T00:00:00.000Z',
  };
  fs.writeFileSync(`${projectPath}.lock`, JSON.stringify(staleLock), 'utf8');

  const read = await lockPolicy.readSharedProjectLock(token);
  assert.equal(read.ok, true);
  assert.equal(read.lock?.instanceId, 'stale-instance');

  const second = await lockPolicy.acquireSharedProjectLock(token, 'Later', 'another-instance');
  assert.equal(second.ok, false);

  const existsAfter = await lockPolicy.readSharedProjectLock(token);
  assert.equal(existsAfter.ok, true);
  assert.equal(existsAfter.lock?.instanceId, 'stale-instance');
});

test('a fresh owner cannot be forced out even with the exact phrase', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);

  const first = await lockPolicy.acquireSharedProjectLock(token, 'Owner', 'instance-owner');
  assert.equal(first.ok, true);

  const rejected = await lockPolicy.forceUnlockSharedProjectLock(token, 'instance-other', 'FORCE');
  assert.equal(rejected.ok, false);

  const forced = await lockPolicy.forceUnlockSharedProjectLock(token, 'instance-other', 'FORCE UNLOCK');
  assert.equal(forced.ok, false);
  const after = await lockPolicy.readSharedProjectLock(token);
  assert.equal(after.ok, true);
  assert.equal(after.lock.instanceId, 'instance-owner');
});

test('two synthetic shared clients can rotate from first editor to second editor', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);

  const first = await lockPolicy.acquireSharedProjectLock(token, 'First editor', 'editor-one');
  assert.equal(first.ok, true);
  const secondAttempt = await lockPolicy.acquireSharedProjectLock(token, 'Second editor', 'editor-two');
  assert.equal(secondAttempt.ok, false);
  assert.equal(secondAttempt.lock?.editorLabel, 'First editor');

  const released = await lockPolicy.releaseSharedProjectLock(token, 'editor-one');
  assert.equal(released.ok, true);

  const second = await lockPolicy.acquireSharedProjectLock(token, 'Second editor', 'editor-two');
  assert.equal(second.ok, true);
  assert.equal(second.lock?.instanceId, 'editor-two');
});

test('shared save rejects a non-owner instance without changing canonical content', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);
  const original = fs.readFileSync(projectPath, 'utf8');
  const originalHash = hashProjectFileContents(original);

  const first = await lockPolicy.acquireSharedProjectLock(token, 'Owner', 'instance-owner');
  assert.equal(first.ok, true);

  const result = await lockPolicy.saveSharedProjectFile(token, 'instance-other', originalHash, 1, validReplacementContents('Changed project'));
  assert.equal(result.ok, false);
  assert.match(result.message, /owns the shared lock/i);
  assert.equal(fs.readFileSync(projectPath, 'utf8'), original);
});

test('shared save rejects a stale hash without changing canonical content', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);
  const original = fs.readFileSync(projectPath, 'utf8');

  const first = await lockPolicy.acquireSharedProjectLock(token, 'Owner', 'instance-owner');
  assert.equal(first.ok, true);

  const result = await lockPolicy.saveSharedProjectFile(token, 'instance-owner', '0'.repeat(64), 1, validReplacementContents('Changed project'));
  assert.equal(result.ok, false);
  assert.match(result.message, /changed on disk/i);
  assert.equal(fs.readFileSync(projectPath, 'utf8'), original);
});

test('shared save rejects a stale project revision without changing canonical content', async () => {
  const root = tempRoot();
  const projectPath = path.join(root, 'shared-project.betp.json');
  createProjectFile(projectPath, 'Project');
  const { filePolicy, lockPolicy } = prepareSharedPolicy(root);
  const token = filePolicy.rememberSharedProjectFileForTest(projectPath);
  const original = fs.readFileSync(projectPath, 'utf8');
  const originalHash = hashProjectFileContents(original);

  const first = await lockPolicy.acquireSharedProjectLock(token, 'Owner', 'instance-owner');
  assert.equal(first.ok, true);

  const result = await lockPolicy.saveSharedProjectFile(token, 'instance-owner', originalHash, 0, validReplacementContents('Changed project'));
  assert.equal(result.ok, false);
  assert.match(result.message, /project revision/i);
  assert.equal(fs.readFileSync(projectPath, 'utf8'), original);
});

function validReplacementContents(name) {
  return JSON.stringify({
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 2,
    savedAt: '2026-01-01T00:01:00.000Z',
    savedBy: 'tester',
    project: { name, generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'tester', updatedAt: '2026-01-01T00:01:00.000Z' },
    chapters: [],
    activity: [],
  });
}

test('new labels stop at 80 and historical locks through 120 remain occupied', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'book.betp.json');
  const policy = createSharedProjectLockPolicy({ resolveFilePath: () => file });
  for (const length of [81, 120, 121]) {
    assert.equal((await policy.acquireSharedProjectLock('t', 'a'.repeat(length), 'one')).ok, false);
    assert.equal(fs.existsSync(file + '.lock'), false);
  }
  const first = await policy.acquireSharedProjectLock('t', 'a'.repeat(80), 'one');
  assert.equal(first.ok, true);
  for (const length of [80, 81, 120, 121]) {
    fs.writeFileSync(file + '.lock', JSON.stringify({ ...first.lock, editorLabel: 'a'.repeat(length) }));
    assert.equal((await policy.readSharedProjectLock('t')).ok, length <= 120);
    assert.equal((await policy.acquireSharedProjectLock('t', 'B', 'two')).ok, false);
  }
});

test('heartbeat interruption and Windows replacement refusal preserve prior bytes or successor', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'book.betp.json');
  const policy = createSharedProjectLockPolicy({ resolveFilePath: () => file });
  const first = await policy.acquireSharedProjectLock('t', 'Owner', 'one');
  for (const name of ['fsyncSync', 'renameSync']) {
    const bytes = fs.readFileSync(file + '.lock');
    const original = fs[name];
    try {
      fs[name] = () => { throw Object.assign(new Error('interrupted'), { code: 'EPERM' }); };
      assert.equal((await policy.heartbeatSharedProjectLock('t', 'one')).ok, false);
    } finally { fs[name] = original; }
    assert.deepEqual(fs.readFileSync(file + '.lock'), bytes);
    assert.equal((await policy.releaseSharedProjectLock('t', 'one')).ok, true);
    assert.equal((await policy.acquireSharedProjectLock('t', 'Owner', 'one')).ok, true);
  }
  const original = fs.fsyncSync;
  try {
    fs.fsyncSync = fd => {
      original(fd);
      fs.writeFileSync(file + '.lock', JSON.stringify({ ...first.lock, instanceId: 'two' }));
    };
    assert.equal((await policy.heartbeatSharedProjectLock('t', 'one')).ok, false);
  } finally { fs.fsyncSync = original; }
  assert.equal((await policy.releaseSharedProjectLock('t', 'one')).ok, false);
  assert.equal(policy.verifySharedProjectLock('t', 'two').ok, true);
});

test('recovery requires an unchanged stale observation, confirmation and preserved evidence', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'book.betp.json');
  let clock = Date.now();
  const policy = createSharedProjectLockPolicy({ resolveFilePath: () => file, now: () => new Date(clock).toISOString() });
  const first = await policy.acquireSharedProjectLock('t', 'Editor', 'one');
  const recover = (confirmed = true) => policy.forceUnlockSharedProjectLock('t', 'two', 'FORCE UNLOCK', first.lock, confirmed);
  assert.equal((await recover()).ok, false);
  clock += 600000;
  assert.equal((await recover(false)).ok, false);
  for (const invalid of ['', '{', JSON.stringify({ ...first.lock, instanceId: 'other' })]) {
    fs.writeFileSync(file + '.lock', invalid);
    assert.equal((await recover()).ok, false);
    assert.equal(fs.readFileSync(file + '.lock', 'utf8'), invalid);
  }
  fs.writeFileSync(file + '.lock', JSON.stringify(first.lock));
  assert.equal((await recover()).ok, true);
  assert.equal(fs.existsSync(file + '.lock'), false);
  const evidence = fs.readdirSync(root).filter(x => x.includes('.abandoned-'));
  assert.equal(evidence.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, evidence[0]), 'utf8')), first.lock);
});

test('two policies refuse overlapping release, heartbeat and acquire operations, including an orphaned guard', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'book.betp.json');
  const policies = [1, 2].map(() => createSharedProjectLockPolicy({ resolveFilePath: () => file }));
  const [one, two] = policies;
  const acquired = await Promise.all(policies.map((policy, i) => policy.acquireSharedProjectLock('t', 'Editor', String(i))));
  assert.deepEqual(acquired.map(result => result.ok), [true, false]);
  fs.mkdirSync(file + '.lock.operation');
  assert.equal((await one.releaseSharedProjectLock('t', '0')).ok, false);
  assert.equal((await one.heartbeatSharedProjectLock('t', '0')).ok, false);
  assert.equal((await two.acquireSharedProjectLock('t', 'Other', '1')).ok, false);
  assert.equal(one.verifySharedProjectLock('t', '0').ok, true);
  assert.equal(fs.statSync(file + '.lock.operation').isDirectory(), true);
});

test('a local token for the same file cannot bypass a shared owner or an interrupted guard', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  const file = path.join(root, 'mixed.betp.json');
  createProjectFile(file,'Unchanged');
  const prior = fs.readFileSync(file,'utf8');
  const {filePolicy,lockPolicy} = prepareSharedPolicy(root);
  const local = filePolicy.rememberProjectFileForTest(file);
  const shared = filePolicy.rememberSharedProjectFileForTest(file);
  const save = () => filePolicy.saveProjectFile(local,hashProjectFileContents(prior),validReplacementContents('Changed'));
  assert.equal((await lockPolicy.acquireSharedProjectLock(shared,'Editor','owner')).ok,true);
  assert.equal((await save()).ok,false);
  assert.equal((await lockPolicy.releaseSharedProjectLock(shared,'owner')).ok,true);
  fs.mkdirSync(file+'.lock.operation');
  assert.equal((await save()).ok,false);
  assert.equal(fs.readFileSync(file,'utf8'),prior);
});

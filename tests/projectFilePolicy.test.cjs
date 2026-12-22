const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  createProjectFilePolicy,
  hashProjectFileContents,
  validateProjectFileContents,
  writeProjectFileAtomically,
} = require('../electron/project-file-policy.cjs');

test('compatibility recovery copy is exact, exclusive and tied to the reviewed local or shared bytes', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'book.betp.json');
  const contents = validContents() + '\n';
  fs.writeFileSync(file, contents);
  for (const mode of ['local', 'shared']) {
    const filePath = path.join(root, mode + '.betp.json');
    let canceled = true;
    const policy = createProjectFilePolicy({ userDataPath: root, dialog: { showSaveDialog: async () => ({ canceled, filePath }) } });
    const token = mode === 'local' ? policy.rememberProjectFileForTest(file) : policy.rememberSharedProjectFileForTest(file);
    const copy = () => policy.preservePriorProject(token, mode, hashProjectFileContents(contents));
    assert.equal(await copy(), false);
    canceled = false;
    await assert.rejects(policy.preservePriorProject(token, mode, '0'.repeat(64)), /changed before backup/);
    assert.equal(fs.existsSync(filePath), false);
    assert.equal(await copy(), true);
    assert.equal(fs.readFileSync(filePath, 'utf8'), contents);
    await assert.rejects(copy(), /already exists/);
    assert.equal(fs.readFileSync(file, 'utf8'), contents);
  }
});

test('saved project fallback checks source and ownership through publication and never overwrites', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, {recursive:true,force:true}));
  const source = path.join(root,'source.betp.json');
  let filePath = path.join(root,'copy.betp.json');
  const raw = validContents() + '  \r\n';
  fs.writeFileSync(source,raw);
  let canceled = true, owned = true;
  const policy = createProjectFilePolicy({userDataPath:root,dialog:{showSaveDialog:async()=>({canceled,filePath})}});
  const token = policy.rememberSharedProjectFileForTest(source);
  const copy = (verify = () => { if (!owned) throw Error('Lost ownership'); }) =>
    policy.copySavedProject(token,'shared',hashProjectFileContents(raw),verify);
  assert.equal(await copy(),false);
  canceled = false;
  owned = false;
  await assert.rejects(copy(),/Lost ownership/);
  owned = true;
  let checks = 0;
  await assert.rejects(copy(()=>{ if (++checks === 2) throw Error('Lost ownership'); }),/Lost ownership/);
  assert.equal(fs.existsSync(filePath),false);
  fs.appendFileSync(source,' ');
  await assert.rejects(copy(),/changed/i);
  fs.writeFileSync(source,raw);
  const write = fs.writeFileSync;
  try {
    fs.writeFileSync = () => { throw Error('Disk full'); };
    await assert.rejects(copy(),/Disk full/);
  } finally { fs.writeFileSync = write; }
  assert.equal(fs.existsSync(filePath),false);
  assert.equal(await copy(),true);
  assert.deepEqual(fs.readFileSync(filePath),Buffer.from(raw));
  await assert.rejects(copy(),/already exists/);
  filePath = path.join(root,'late-loss.betp.json');
  checks = 0;
  await assert.rejects(copy(()=>{ if (++checks === 4) throw Error('Lost ownership'); }),/final verification failed.*Lost ownership/);
  assert.deepEqual(fs.readFileSync(filePath),Buffer.from(raw));
  assert.equal(fs.readFileSync(source,'utf8'),raw);
});

test('desktop file policy rejects malformed and orphaned drafts before writing', () => {
  const file = JSON.parse(validContents());
  const draft = {id:'d1',chapterId:'CH01',templateLabel:'Revision request',subject:'Hello',
    body:'Please revise.',updatedAt:file.project.updatedAt,updatedBy:'Editor'};
  file.project.correspondenceDrafts = [draft];
  const check = () => validateProjectFileContents(JSON.stringify(file));
  assert.throws(check,/email draft/);
  file.chapters.push({id:'CH01'});
  assert.doesNotThrow(check);
  draft.body = 'x'.repeat(32001);
  assert.throws(check,/email draft/);
});

test('opening a backup as a destination points to recovery', () => {
  assert.throws(() => validateProjectFileContents(JSON.stringify({
    format: 'editorial-review-tracker-backup', version: 2,
  })), /Restore from JSON backup.*\.betp\.json/);
});

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-project-file-'));
  assert.equal(root.toLowerCase().includes('google drive'), false);
  assert.equal(root.toLowerCase().includes('my drive'), false);
  return root;
}

function validContents(name = 'Local') {
  return JSON.stringify({
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'tester',
    project: { name, generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'tester', updatedAt: '2026-01-01T00:00:00.000Z' },
    chapters: [],
    activity: [],
  });
}

test('volume approval uses the current submission, selected production roster and latest approved proofs', () => {
  const { productionDecision, productionStatus } = require('../electron/volume-production.mjs');
  const t='2026-12-09T00:00:00Z', ids=['A','B'];
  const rows=['A','B','C'].map(id=>({id,title:id,publisherManuscriptAcceptance:'accepted'}));
  assert.throws(()=>productionDecision({},rows,'clear',ids,'Editor',t),/Record first submission/i);
  const publisherEvents=[{kind:'first-submission',round:1,recordedAt:t,recordedBy:'Editor',effectiveOn:'',note:'',
    snapshot:ids.map(chapterId=>({chapterId,title:chapterId,file:'',sha256:''}))}];
  const submitted={publisherEvents};
  const formerlyUnlinked={...submitted,production:{clearedAt:t,clearedBy:'Past editor',chapterIds:ids,submissionRound:1,publisherEventCount:1}};
  assert.equal(productionStatus(formerlyUnlinked,rows).action,'reconcile');
  assert.throws(()=>productionDecision(submitted,rows,'clear',['C'],'Editor',t),/submission/i);
  const production=productionDecision(submitted,rows,'clear',ids,'Editor',t);
  assert.deepEqual(production.chapterIds,ids);
  const cleared={...submitted,production};
  assert.equal(production.submissionRecordedAt,t);
  assert.throws(()=>productionDecision(cleared,rows,'approve',ids,'Editor',t),/approval/);
  const reviewed=rows.map(c=>({...c,proofCycles:[{id:'p',round:1,reviews:[
    {id:'e',role:'editor',reviewer:'Editor',status:'approved'},
    {id:'a',role:'author',reviewer:'Contributor',status:'not-applicable'},
  ],corrections:[],finalApproval:{approvedBy:'Editor'}}]}));
  assert.throws(()=>productionDecision(cleared,reviewed,'approve',['A'],'Editor',t),/roster/);
  assert.match(productionStatus(cleared,rows.slice(1)).message,/A/);
  const approved=productionDecision(cleared,reviewed,'approve',ids,'Editor',t);
  assert.equal(approved.approvedBy,'Editor');
  assert.equal(productionStatus({...submitted,production:approved},reviewed).approved,true);
  const revised=[{...reviewed[0],proofCycles:[...reviewed[0].proofCycles,{id:'p2',round:2,reviews:[],corrections:[]}]},reviewed[1]];
  assert.equal(productionStatus({...submitted,production:approved},revised).approved,false);
});

test('a superseded proof remains historical when its chapter leaves and rejoins the production roster', () => {
  const { assertChapterProofAvailable, productionDecision } = require('../electron/volume-production.mjs');
  const year='2026-12-09T00:00:00Z', ids=['A','B'];
  const rows=ids.map(id=>({id,title:id,publisherManuscriptAcceptance:'accepted',
    proofCycles:[{id:`old-${id}`,round:1,reviews:[],corrections:[]}]}));
  const eventInfo={round:1,recordedAt:year,recordedBy:'Editor',effectiveOn:'',note:'Publisher feedback confirmed.'};
  const publisherEvents=[{...eventInfo,kind:'first-submission',snapshot:ids.map(chapterId=>({chapterId,title:chapterId,file:'',sha256:''}))}];
  const project={publisherEvents,production:{clearedAt:year,clearedBy:'Prior editor',chapterIds:ids}};
  const confirm=chapterIds=>productionDecision(project,rows,'reconcile',chapterIds,'Editor',year,{note:'Confirmed with the publisher.'});
  const feedback=()=>publisherEvents.push({...eventInfo,kind:'feedback',chapterIds:[]});
  project.production=confirm(ids);
  assert.throws(()=>assertChapterProofAvailable(project,rows,'B','review'),/revised typeset proof/i);
  feedback();
  project.production=confirm(['A']);
  assert.throws(()=>assertChapterProofAvailable(project,rows,'B','review'),/production proof set/i);
  feedback();
  project.production=confirm(ids);
  assert.throws(()=>assertChapterProofAvailable(project,rows,'B','review'),/revised typeset proof/i);
  assert.doesNotThrow(()=>assertChapterProofAvailable(project,rows,'B','typeset-proof-received'));
});

test('desktop rejects a resubmission without any earlier submission and accepts legacy files', () => {
  const doc = JSON.parse(validContents());
  assert.doesNotThrow(()=>validateProjectFileContents(JSON.stringify(doc)));
  doc.project.publisherEvents = [{kind:'resubmission',round:36,effectiveOn:'',note:'',recordedBy:'Editor',recordedAt:'2026-01-01T00:00:00Z',snapshot:[]}];
  assert.throws(()=>validateProjectFileContents(JSON.stringify(doc)), /round|submission/i);
});

test('project-file policy returns opaque tokens only when choosing a file', async () => {
  const root = tempRoot();
  const filePath = path.join(root, 'project.betp.json');
  fs.writeFileSync(filePath, validContents(), 'utf8');
  const policy = createProjectFilePolicy({
    userDataPath: root,
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [filePath] }) },
  });

  const result = await policy.chooseProjectFile();
  assert.equal(result.cancelled, false);
  assert.equal(typeof result.fileToken, 'string');
  assert.equal(result.fileToken.includes(root), false);
  assert.equal(result.contents.includes(filePath), false);
});

test('recent projects survive restart, deduplicate, retain mode and handle a moved file', async () => {
  const root = tempRoot();
  const file = path.join(root, 'book.betp');
  fs.writeFileSync(file, validContents('Recent'));
  const policy = createProjectFilePolicy({ userDataPath: root });
  policy.rememberProjectFileForTest(file);
  const shared = policy.rememberSharedProjectFileForTest(file);
  const local = policy.rememberProjectFileForTest(file);
  const reopened = createProjectFilePolicy({ userDataPath: root });
  assert.deepEqual(reopened.listRecentProjects(), [
    { token: local, name: 'book.betp', mode: 'local' }, { token: shared, name: 'book.betp', mode: 'shared' },
  ]);
  assert.throws(() => reopened.openRecentProject(shared, 'local'), /shared-folder token/);
  assert.equal(reopened.openRecentProject(shared, 'shared').contents, validContents('Recent'));
  assert.equal(reopened.listRecentProjects()[0].mode, 'shared');
  fs.renameSync(file, path.join(root, 'moved.betp'));
  assert.throws(() => reopened.openRecentProject(local, 'local'), /current location/);
});

test('missing original and a change during temporary file sync cannot be overwritten', async t => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'book.betp.json');
  const policy = createProjectFilePolicy({ userDataPath: root });
  const token = policy.rememberProjectFileForTest(file);
  const save = () => policy.saveProjectFile(token, hashProjectFileContents(validContents()), validContents('Attempt'));
  assert.equal((await save()).code, 'missing-file');
  fs.writeFileSync(file, validContents());
  const sync = fs.fsyncSync;
  try {
    fs.fsyncSync = fd => { sync(fd); fs.writeFileSync(file, validContents('Other')); };
    assert.equal((await save()).code, 'stale-disk');
  } finally { fs.fsyncSync = sync; }
  assert.equal(fs.readFileSync(file, 'utf8'), validContents('Other'));
});

test('project-file policy writes through a sibling temporary file and replaces atomically', async () => {
  const root = tempRoot();
  const filePath = path.join(root, 'project.betp.json');
  fs.writeFileSync(filePath, validContents('Before'), 'utf8');
  const policy = createProjectFilePolicy({ userDataPath: root });
  const fileToken = policy.rememberProjectFileForTest(filePath);
  const expectedHash = hashProjectFileContents(fs.readFileSync(filePath, 'utf8'));

  const result = await policy.saveProjectFile(fileToken, expectedHash, validContents('After'));
  assert.equal(result.ok, true);
  assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).project.name, 'After');
  assert.equal(fs.readdirSync(root).some(name => name.includes('.tmp-')), false);
});

test('project-file policy rejects a stale canonical hash without changing the file', async () => {
  const root = tempRoot();
  const filePath = path.join(root, 'project.betp.json');
  fs.writeFileSync(filePath, validContents('Original'), 'utf8');
  const policy = createProjectFilePolicy({ userDataPath: root });
  const fileToken = policy.rememberProjectFileForTest(filePath);

  const result = await policy.saveProjectFile(fileToken, '0'.repeat(64), validContents('Replacement'));
  assert.equal(result.ok, false);
  assert.match(result.message, /changed on disk/);
  assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).project.name, 'Original');
});

test('project-file policy save-as conflict copy keeps the original file and returns a new token', async () => {
  const root = tempRoot();
  const originalPath = path.join(root, 'project.betp.json');
  fs.writeFileSync(originalPath, validContents('Original'), 'utf8');
  const copyPath = path.join(root, 'project-copy.betp.json');
  const policy = createProjectFilePolicy({
    userDataPath: root,
    dialog: {
      showOpenDialog: async () => ({ canceled: false, filePaths: [originalPath] }),
      showSaveDialog: async () => ({ canceled: false, filePath: copyPath }),
    },
  });

  const opened = await policy.chooseProjectFile();
  assert.equal(opened.cancelled, false);
  const staleContents = validContents('Replacement');
  const staleSave = await policy.saveProjectFile(opened.fileToken, '0'.repeat(64), staleContents);
  assert.equal(staleSave.ok, false);
  const saved = await policy.saveProjectFileAs(staleContents);
  assert.equal(saved.cancelled, false);
  assert.equal(saved.fileToken !== opened.fileToken, true);
  assert.equal(fs.readFileSync(originalPath, 'utf8').includes('Replacement'), false);
  assert.equal(fs.readFileSync(copyPath, 'utf8').includes('Replacement'), true);
  assert.equal(opened.fileToken.includes(root), false);
});

test('ordinary local project-file mode rejects Google Drive-like paths', () => {
  const root = tempRoot();
  const localDriveLikePath = path.join(root, 'Google Drive', 'project.betp.json');
  const policy = createProjectFilePolicy({ userDataPath: root });

  assert.throws(() => {
    policy.rememberProjectFileForTest(localDriveLikePath);
  }, /outside Google Drive/);
});

test('shared project-file routing permits the same Google Drive-like path class with opaque shared tokens only', () => {
  const root = tempRoot();
  const sharedDriveLikePath = path.join(root, 'Google Drive', 'shared-project.betp.json');
  const policy = createProjectFilePolicy({ userDataPath: root });

  const sharedToken = policy.rememberSharedProjectFileForTest(sharedDriveLikePath);

  assert.equal(typeof sharedToken, 'string');
  assert.equal(sharedToken.includes(root), false);
  assert.equal(policy.resolveSharedTokenPath(sharedToken), sharedDriveLikePath);
  assert.throws(() => {
    policy.resolveTokenPath(sharedToken);
  }, /shared-folder token/);
});

test('generic local save rejects a shared-folder token', async () => {
  const root = tempRoot();
  const sharedDriveLikePath = path.join(root, 'Google Drive', 'shared-project.betp.json');
  const policy = createProjectFilePolicy({ userDataPath: root });
  const sharedToken = policy.rememberSharedProjectFileForTest(sharedDriveLikePath);

  await assert.rejects(async () => {
    await policy.saveProjectFile(sharedToken, '0'.repeat(64), validContents('Replacement'));
  }, /shared-folder token/);
});

test('writeProjectFileAtomically uses exclusive creation and retries on EEXIST', () => {
  const root = tempRoot();
  const filePath = path.join(root, 'project.betp.json');
  const uuids = ['clash-uuid', 'next-uuid'];
  let uuidIndex = 0;
  const originalRandomUUID = crypto.randomUUID;
  crypto.randomUUID = () => uuids[uuidIndex++];

  try {
    const firstTempPath = path.join(root, `.${path.basename(filePath)}.tmp-${uuids[0]}`);
    const staleContents = 'stale';
    fs.writeFileSync(firstTempPath, staleContents, 'utf8');

    // Test that save succeeds using a different filename
    writeProjectFileAtomically(filePath, validContents('Retried'));

    // Verify the final canonical project file is valid
    assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).project.name, 'Retried');

    // Verify the pre-existing collision file remains unchanged
    assert.equal(fs.readFileSync(firstTempPath, 'utf8'), staleContents);
  } finally {
    crypto.randomUUID = originalRandomUUID;
  }
});

test('writeProjectFileAtomically throws error when all attempts collide', () => {
  const root = tempRoot();
  const filePath = path.join(root, 'project.betp.json');
  const uuids = ['clash-uuid-1', 'clash-uuid-2', 'clash-uuid-3', 'clash-uuid-4', 'clash-uuid-5'];
  let uuidIndex = 0;
  const originalRandomUUID = crypto.randomUUID;
  crypto.randomUUID = () => uuids[uuidIndex++];

  try {
    // Create temp files for all attempts
    for (const uuid of uuids) {
      const tempPath = path.join(root, `.${path.basename(filePath)}.tmp-${uuid}`);
      fs.writeFileSync(tempPath, 'stale', 'utf8');
    }

    // Should throw error when all attempts collide
    assert.throws(() => {
      writeProjectFileAtomically(filePath, validContents('Should not be written'));
    }, /Failed to create temporary file due to repeated collisions/);

    // Verify all pre-existing files remain untouched
    for (const uuid of uuids) {
      const tempPath = path.join(root, `.${path.basename(filePath)}.tmp-${uuid}`);
      assert.equal(fs.readFileSync(tempPath, 'utf8'), 'stale');
    }

    // Verify canonical file doesn't exist
    assert.equal(fs.existsSync(filePath), false);
  } finally {
    crypto.randomUUID = originalRandomUUID;
  }
});

test('remembering the same path and mode reuses its token and refreshes recents order without growing tokens', () => {
  const root = tempRoot();
  const fileA = path.join(root, 'book-a.betp.json');
  const fileB = path.join(root, 'book-b.betp.json');
  const unnormalizedA = path.join(root, 'sub', '..', 'book-a.betp.json');
  fs.writeFileSync(fileA, validContents('A'), 'utf8');
  fs.writeFileSync(fileB, validContents('B'), 'utf8');

  const policy = createProjectFilePolicy({ userDataPath: root });
  const tokenA1 = policy.rememberProjectFileForTest(fileA);
  const tokenB = policy.rememberProjectFileForTest(fileB);
  const tokenA2 = policy.rememberProjectFileForTest(unnormalizedA);
  const sharedA = policy.rememberSharedProjectFileForTest(fileA);

  assert.equal(tokenA2, tokenA1);
  assert.notEqual(sharedA, tokenA1);

  const stored = JSON.parse(fs.readFileSync(path.join(root, 'project-file-tokens.json'), 'utf8'));
  assert.deepEqual(Object.keys(stored), [tokenB, tokenA1, sharedA]);
  assert.deepEqual(policy.listRecentProjects().map((item) => ({ token: item.token, mode: item.mode })), [
    { token: sharedA, mode: 'shared' },
    { token: tokenA1, mode: 'local' },
    { token: tokenB, mode: 'local' },
  ]);
});

test('project-file-tokens.json is capped at 50 entries and evicts the oldest tokens', () => {
  const root = tempRoot();
  const policy = createProjectFilePolicy({ userDataPath: root });
  const tokens = [];

  for (let i = 0; i < 60; i++) {
    const filePath = path.join(root, `book-${i}.betp.json`);
    tokens.push({ i, filePath, token: policy.rememberProjectFileForTest(filePath) });
  }

  const stored = JSON.parse(fs.readFileSync(path.join(root, 'project-file-tokens.json'), 'utf8'));
  assert.equal(Object.keys(stored).length, 50);

  for (const evicted of tokens.slice(0, 10)) {
    assert.throws(() => policy.resolveTokenPath(evicted.token), /not found/);
  }
  for (const kept of tokens.slice(10)) {
    assert.equal(policy.resolveTokenPath(kept.token), kept.filePath);
  }

  // Refreshing the oldest retained entry moves it to the end so it survives a subsequent eviction.
  const refreshed = tokens[10];
  assert.equal(policy.rememberProjectFileForTest(refreshed.filePath), refreshed.token);
  const newestFile = path.join(root, 'book-60.betp.json');
  const newestToken = policy.rememberProjectFileForTest(newestFile);

  assert.equal(policy.resolveTokenPath(refreshed.token), refreshed.filePath);
  assert.equal(policy.resolveTokenPath(newestToken), newestFile);
  assert.throws(() => policy.resolveTokenPath(tokens[11].token), /not found/);
});

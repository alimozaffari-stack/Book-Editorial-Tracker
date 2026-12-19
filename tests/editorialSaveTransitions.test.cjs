const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createProjectFilePolicy, hashProjectFileContents } = require('../electron/project-file-policy.cjs');
const { createSharedProjectLockPolicy } = require('../electron/shared-project-lock.cjs');
const { productionDecision, productionStatus, preserveProductionConflict } = require('../electron/volume-production.mjs');

const now = '2026-12-09T00:00:00.000Z';
const actor = 'Editor';
const chapterId = 'CH03';
const chapter = { id: chapterId, title: 'Selected chapter', publisherManuscriptAcceptance: 'accepted' };
const firstSubmission = {
  kind: 'first-submission', round: 1, recordedAt: now, recordedBy: actor, effectiveOn: '', note: '',
  snapshot: [{ chapterId, title: chapter.title, file: '', sha256: '' }],
};
const legacyClearance = { chapterIds: [chapterId], clearedAt: now, clearedBy: actor };
const newProof = { id: 'proof-one', round: 1, reviews: [], corrections: [] };
const editorReview = { id: 'review-one', role: 'editor', reviewer: actor, status: 'approved' };
const authorReview = { id: 'review-two', role: 'author', reviewer: 'Contributor', status: 'not-applicable' };

function fixture(project = {}, chapters = [chapter]) {
  return { format: 'book-editorial-tracker-project', version: 1, projectRevision: 1,
    savedAt: now, savedBy: actor, project: { name: 'Book', generationId: 'test-generation',
      startedAt: now, updatedAt: now, startedBy: actor, ...project }, chapters, activity: [] };
}

async function open(t, mode, initial) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-editorial-save-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const filePath = path.join(root, 'original.betp.json');
  const copyPath = path.join(root, 'copy.betp.json');
  let copyDestination = copyPath;
  let current = JSON.stringify(initial);
  fs.writeFileSync(filePath, current, { flag: 'wx' });
  const policy = createProjectFilePolicy({
    userDataPath: root,
    dialog: { showOpenDialog: async () => ({ filePaths: [filePath] }),
      showSaveDialog: async () => ({ filePath: copyDestination }) },
  });
  const shared = mode === 'shared';
  const opened = await (shared ? policy.chooseSharedProjectFile() : policy.chooseProjectFile());
  assert.equal(opened.contents, current);
  const token = opened.fileToken;
  const lock = createSharedProjectLockPolicy({ resolveFilePath: policy.resolveSharedTokenPath });
  if (shared) assert.equal((await lock.acquireSharedProjectLock(token, actor, 'test-instance')).ok, true);
  async function persist(contents, hash, priorRevision) {
    const result = shared
      ? await lock.saveSharedProjectFile(token, 'test-instance', hash, priorRevision, contents)
      : await policy.saveProjectFile(token, hash, contents);
    if (result.ok) current = contents;
    assert.equal(fs.readFileSync(filePath, 'utf8'), current);
    return result;
  }
  async function save(update, action, details = {}) {
    const next = JSON.parse(current);
    const priorRevision = next.projectRevision;
    update(next);
    next.projectRevision += 1;
    next.activity.unshift({ id: String(next.projectRevision), actorEmail: actor, action, summary: action, clientAt: now, ...details });
    return persist(JSON.stringify(next), hashProjectFileContents(current), priorRevision);
  }
  function backend() {
    const { LocalFileTrackerBackend } = require('../src/storage/LocalFileTrackerBackend.ts');
    const { SharedFolderTrackerBackend } = require('../src/storage/SharedFolderTrackerBackend.ts');
    const contents = fs.readFileSync(filePath, 'utf8');
    const base = { contents, initialHash: hashProjectFileContents(contents), fileToken: token, editorLabel: actor };
    if (!shared) return new LocalFileTrackerBackend({ ...base,
      fileApi: { saveProjectFile: (_token, hash, next) => persist(next, hash) } });
    return new SharedFolderTrackerBackend({ ...base, canEdit: true, instanceId: 'test-instance',
      fileApi: { verifySharedOwnership: lock.verifySharedProjectLock, saveSharedProjectFileAs: policy.saveSharedProjectFileAs,
        saveSharedProjectFile: (_token, _instanceId, hash, revision, next) => persist(next, hash, revision) } });
  }
  return { save, backend, contents: () => JSON.parse(current), async copy() {
    await (shared ? policy.saveSharedProjectFileAs(current) : policy.saveProjectFileAs(current));
    assert.equal(fs.readFileSync(copyPath, 'utf8'), current);
  }, async attemptOverwrite() {
    copyDestination = filePath;
    const next = JSON.stringify(fixture({ name: 'Unrelated recovery copy' }));
    await assert.rejects(shared ? policy.saveSharedProjectFileAs(next) : policy.saveProjectFileAs(next), /choose a new name/i);
    assert.equal(fs.readFileSync(filePath, 'utf8'), current);
  } };
}

for (const mode of ['local', 'shared']) {
  test(mode + ' distinguishes policy rejection from a temporary write failure', async t => {
    const file = await open(t, mode, fixture());
    const denied = await file.save(next => { next.project.production = legacyClearance; }, 'production-clear');
    assert.equal(denied.code, 'editorial-policy');
    const rename = fs.renameSync;
    for (const code of ['EBUSY', 'EPERM']) {
      try {
        fs.renameSync = () => { throw Object.assign(new Error('busy'), { code }); };
        const refused = await file.save(next => { next.project.name = 'Try'; }, 'project-updated');
        assert.equal(refused.code, 'transient-io');
      } finally { fs.renameSync = rename; }
      assert.equal(file.contents().project.name, 'Book');
    }
    assert.equal((await file.save(next => { next.project.name = 'Saved'; }, 'project-updated')).ok, true);
  });
  test(`${mode} saves reject a clearance or proof with no recorded submission, and preserve a legacy copy`, async t => {
    const file = await open(t, mode, fixture());
    assert.equal((await file.save(next => { next.project.production = legacyClearance; }, 'production-clear')).ok, false);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles = [newProof]; }, 'typeset-proof-received')).ok, false);
    const legacy = await open(t, mode, fixture({ production: legacyClearance }, [{ ...chapter,
      proofCycles: [{ ...newProof, finalApproval: { approvedBy: actor } }] }]));
    await legacy.copy();
    assert.equal((await legacy.save(next => { next.project.name = 'Renamed'; }, 'project-updated')).ok, true);
  });

  test(`${mode} Save As preserves an existing selected destination`, async t => {
    const file = await open(t, mode, fixture());
    await file.attemptOverwrite();
  });

  test(`${mode} Save As uses exclusive creation when the folder does not support hard links`, async t => {
    const file = await open(t, mode, fixture());
    t.mock.method(fs, 'linkSync', () => { throw Object.assign(new Error('Hard links are unsupported'), { code: 'ENOTSUP' }); });
    await file.copy();
    await file.attemptOverwrite();
  });

  test(`${mode} saves check the roster, recorded proof sequence, and conflict markers`, async t => {
    const file = await open(t, mode, fixture({ publisherEvents: [firstSubmission] }, [chapter, { ...chapter, id: 'CH00' }]));
    const currentClearance = productionDecision(file.contents().project, file.contents().chapters, 'clear', [chapterId], actor, now);
    assert.equal((await file.save(next => { next.project.production = { ...currentClearance, chapterIds: ['CH00'] }; },
      'production-clear', { chapterIds: ['CH00'] })).ok, false);
    assert.equal((await file.save(next => { next.project.production = currentClearance; }, 'production-clear', { chapterIds: [chapterId] })).ok, true);
    assert.equal((await file.save(next => { next.chapters.unshift({ ...next.chapters[0],
      proofCycles: [{ ...newProof, reviews: [editorReview, authorReview], finalApproval: { approvedBy: actor } }] }); },
    'chapter-updated', { chapterId })).ok, false);
    assert.equal((await file.save(next => { next.chapters[1].proofCycles = [newProof]; }, 'typeset-proof-received', { chapterId: 'CH00' })).ok, false);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles = [newProof]; }, 'typeset-proof-received', { chapterId })).ok, true);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles[0].finalApproval = { approvedBy: actor }; },
      'final-proof-approved', { chapterId })).ok, false);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles[0].reviews = [editorReview, authorReview];
      next.chapters[0].proofCycles[0].finalApproval = { approvedBy: actor }; }, 'final-proof-approved', { chapterId })).ok, false);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles[0].reviews.push({ ...editorReview, status: 'corrections-requested' }); },
      'proof-review-recorded', { chapterId })).ok, true);
    const revisedProof = { ...newProof, id: 'proof-two', round: 2, reviews: [], corrections: [] };
    assert.equal((await file.save(next => { next.chapters[0].proofCycles.push(revisedProof); }, 'typeset-proof-received', { chapterId })).ok, false);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles[0].corrections.push({ id: 'correction-one' }); },
      'proof-corrections-returned', { chapterId })).ok, true);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles.push({ ...revisedProof, reviews: [editorReview] }); },
      'typeset-proof-received', { chapterId })).ok, false);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles.push(revisedProof); }, 'typeset-proof-received', { chapterId })).ok, true);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles[0].reviews = [editorReview]; },
      'proof-review-recorded', { chapterId })).ok, false);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles[1].reviews.push(editorReview); },
      'proof-review-recorded', { chapterId })).ok, true);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles[1].reviews.push(authorReview); },
      'chapter-updated', { chapterId })).ok, false);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles[1].reviews.push(authorReview); },
      'proof-review-recorded', { chapterId })).ok, true);
    assert.equal((await file.save(next => { next.project.production.approvedAt = now; next.project.production.approvedBy = actor; },
      'production-approve', { chapterIds: [chapterId] })).ok, false);
    assert.equal((await file.save(next => { next.chapters[0].proofCycles[1].finalApproval = { approvedBy: actor }; },
      'final-proof-approved', { chapterId })).ok, true);
    assert.equal((await file.save(next => { next.project.production = productionDecision(next.project, next.chapters,
      'approve', [chapterId], actor, now); }, 'production-approve', { chapterIds: [chapterId] })).ok, true);
    assert.equal((await file.save(next => { next.project.publisherEvents.push({ kind: 'feedback', round: 1,
      recordedAt: now, recordedBy: actor, effectiveOn: '', note: 'Please update the introduction.', chapterIds: [] }); }, 'publisher-feedback')).ok, true);
    assert.equal(productionStatus(file.contents().project, file.contents().chapters).approved, false);
    assert.equal((await file.save(next => { next.chapters[0].title = 'Changed title';
      next.project.production = preserveProductionConflict(next.project, next.chapters); }, 'chapter-updated', { chapterId })).ok, true);
    assert.deepEqual(file.contents().project.production.changedChapterIds, [chapterId]);
  });

  test(`${mode} recording a missing submission permits explicit reconciliation of a legacy clearance`, async t => {
    const previouslyApproved = { ...legacyClearance, approvedAt: now, approvedBy: actor };
    const legacyProof = { ...newProof, reviews: [{ ...editorReview, status: 'corrections-requested' }] };
    const file = await open(t, mode, fixture({ production: previouslyApproved }, [{ ...chapter, proofCycles: [legacyProof] }]));
    assert.equal((await file.save(next => { next.project.publisherEvents = [firstSubmission]; }, 'publisher-first-submission')).ok, true);
    assert.equal(productionStatus(file.contents().project, file.contents().chapters).current, false);
    assert.equal((await file.save(next => {
      next.project.production = productionDecision(next.project, next.chapters, 'reconcile', [chapterId], actor, now,
        { note: 'Confirmed earlier submission and production roster.' });
    }, 'production-reconcile', { chapterIds: [chapterId] })).ok, true);
    assert.deepEqual(file.contents().project.production.history, [previouslyApproved]);
    assert.equal(productionStatus(file.contents().project, file.contents().chapters).approved, false);
    const tracker = file.backend();
    assert.equal((await tracker.recordTypesetProof(chapterId, {}, 0, actor)).kind, 'ok');
    assert.deepEqual(file.contents().chapters[0].proofCycles[0], legacyProof);
    assert.deepEqual(file.contents().chapters[0].proofCycles[1].reviews, []);
    await file.copy();
  });

  test(`${mode} Undo restores only the proof evidence from a successful deletion`, async t => {
    const original = { ...chapter, proofCycles: [newProof] };
    const file = await open(t, mode, fixture({}, [original]));
    const before = file.contents().chapters[0];
    assert.equal((await file.save(next => { next.chapters = []; }, 'chapter-deleted', { chapterIds: [chapterId] })).ok, true);
    assert.equal((await file.save(next => { next.chapters.push({ ...before,
      proofCycles: [{ ...newProof, finalApproval: { approvedBy: actor } }] }); },
    'chapter-restored', { chapterIds: [chapterId] })).ok, false);
    assert.equal((await file.save(next => { next.chapters.push(before); }, 'chapter-restored', { chapterIds: [chapterId] })).ok, true);
    assert.deepEqual(file.contents().chapters[0].proofCycles, [newProof]);
  });

  test(`${mode} tracker commands save and reopen against the desktop guard`, async t => {
    const file = await open(t, mode, fixture({}, [chapter, { ...chapter, id: 'CH00' }]));
    const tracker = file.backend();
    await tracker.recordPublisherEvent({ kind: 'first-submission', chapterIds: [chapterId], effectiveOn: '', note: '' }, 1, actor);
    await tracker.recordProductionDecision('clear', [chapterId], 2, actor);
    await tracker.recordTypesetProof(chapterId, {}, 0, actor);
    const latest = () => file.contents().chapters[0].proofCycles.at(-1);
    const proofId = latest().id;
    await tracker.recordProofReview(chapterId, proofId, { role: 'editor', reviewer: actor, status: 'approved' }, 1, actor);
    await tracker.recordProofReview(chapterId, proofId, { role: 'author', reviewer: 'Contributor', status: 'not-applicable' }, 2, actor);
    await tracker.approveFinalProof(chapterId, proofId, { approvedBy: actor }, 3, actor);
    await tracker.recordProductionDecision('approve', [chapterId], 7, actor);

    const reopened = file.backend();
    let snapshot;
    reopened.subscribe(value => { snapshot = value; }, assert.fail);
    assert.deepEqual(snapshot.project.production.chapterIds, [chapterId]);
    assert.equal(snapshot.chapters[0].proofCycles.at(-1).id, proofId);
    assert.equal(productionStatus(snapshot.project, snapshot.chapters).approved, true);
    await reopened.recordPublisherEvent({ kind: 'feedback', chapterIds: [chapterId], effectiveOn: '', note: 'Add a reference.' }, 8, actor);
    assert.equal(productionStatus(snapshot.project, snapshot.chapters).approved, false);
    assert.equal(snapshot.chapters[0].proofCycles.at(-1).id, proofId);
    assert.deepEqual(snapshot.project.production.changedChapterIds, [chapterId]);
  });
}

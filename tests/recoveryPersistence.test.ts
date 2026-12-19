import { openUnderSharedLock } from '../src/storage/sharedProjectLockState';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocalFileTrackerBackend } from '../src/storage/LocalFileTrackerBackend';
import { SharedFolderTrackerBackend } from '../src/storage/SharedFolderTrackerBackend';
import { serializePortableProjectFile, parsePortableProjectFile, PortableProjectFile } from '../src/storage/projectFileFormat';
import { saveDetachedCopy, type SaveResult } from '../src/storage/saveRecovery';
import { hashPortableProjectContents } from '../src/storage/projectFileFormat';
import { TrackerBackend, TrackerSnapshot } from '../src/storage/TrackerBackend';
import { Chapter } from '../src/types';
import { buildProjectBackup } from '../src/utils/backupExport';
import { restoreBackup } from '../src/storage/restoreBackup';
import { activityEventsToCsv, filterActivityEvents } from '../src/domain/activityView';

function fixture(shared: boolean, beforeSave: () => Promise<void> = async () => {}, verifyScannedFile: () => Promise<boolean> = async () => true, eventCount = 0) {
  const initial: PortableProjectFile = {
    format: 'book-editorial-tracker-project', version: 1, projectRevision: 0,
    savedAt: '2026-01-01T00:00:00.000Z', savedBy: 'test',
    project: { name: 'Original', generationId: 'g1', startedAt: '2026-01-01T00:00:00.000Z', startedBy: 'test', updatedAt: '2026-01-01T00:00:00.000Z' },
    chapters: [], activity: Array.from({ length: eventCount }, (_, i) => ({
      id: 'historical-' + i, summary: 'فصل ' + i, actorEmail: 'test', action: 'chapter-updated',
    })),
  };
  let disk = serializePortableProjectFile(initial);
  let hash = 'initial';
  let reject = false;
  let writes = 0;
  const copies: string[] = [];
  let allowCopy = true;
  const preservePriorProject = async (_token: string, expected: string) => {
    assert.equal(expected, hash);
    if (!allowCopy) return false;
    copies.push(disk);
    return true;
  };
  const save = async (_token: string, expected: string, contents: string) => {
    await beforeSave();
    await new Promise(resolve => setTimeout(resolve, 5));
    if (reject || expected !== hash) return { ok: false, message: 'Project file changed on disk.' };
    disk = contents; hash = `saved-${++writes}`;
    return { ok: true, hash, message: 'Saved' };
  };
  type Writer = (contents: string, commit: () => Promise<SaveResult>) => Promise<SaveResult>;
  const hooks = { write: ((_contents, commit) => commit()) as Writer, retry: () => false };
  const request = (token: string, expected: string, contents: string) =>
    hooks.write(contents, () => save(token, expected, contents));
  const api = { preservePriorProject, verifyScannedFile, readCurrentProject: async () => disk, confirmRetry: () => hooks.retry() };
  const backend: TrackerBackend = shared
    ? new SharedFolderTrackerBackend({ fileToken: 'synthetic', contents: disk, initialHash: hash, editorLabel: 'test', instanceId: 'instance', canEdit: true,
      fileApi: { ...api, verifySharedOwnership: async () => ({ ok: true }), saveSharedProjectFile: (token, _instance, expected, _revision, contents) => request(token, expected, contents), saveSharedProjectFileAs: async () => ({ cancelled: true }) } })
    : new LocalFileTrackerBackend({ fileToken: 'synthetic', contents: disk, initialHash: hash, editorLabel: 'test', fileApi: { ...api, saveProjectFile: request } });
  let snapshot: TrackerSnapshot;
  backend.subscribe(value => { snapshot = value; }, error => { throw new Error(error); });
  return { backend, hooks, copies, cancelCopy: () => { allowCopy = false; },
    snapshot: () => snapshot!, disk: () => parsePortableProjectFile(disk), writes: () => writes, reject: () => { reject = true; } };
}

const chapter = (id: string): Chapter => ({
  id, contributorId: '', contributorName: 'Contributor', contributorEmail: '', title: id, folderUrl: '', leadEditor: '',
  initialAbstractSubmitted: 'No', updatedAbstractSubmitted: 'No', initialChapterSubmission: 'No', initialChapterDate: '', submittedWordCount: '0',
  followUpForInitialSubmission: 'No', followUpDate: '', feedbackSent: 'No', dateFeedbackSent: '', feedbackLink: '', revision01Submitted: 'No', dateRevision01Submitted: '',
  followUpContacted: 'No', dateFollowUpContacted: '', decisionToProceed: 'No', reasonIfNo: '', imageListSubmitted: 'No', imagesMeetQc: 'No', indexingTermsSubmitted: 'No',
});

for (const shared of [false, true]) {
  const mode = shared ? 'shared' : 'local';
  test(mode + ': real appends beyond 5000 preserve history in order across reopen, activity CSV and restore', async () => {
    for (const count of [4999, 5999]) {
      const f = fixture(shared, undefined, undefined, count);
      const history = f.disk().activity;
      await f.backend.saveChapter(chapter('A'), 0, 'test');
      if (count === 4999) {
        assert.equal(f.disk().activity.length, 5000);
        assert.equal(f.copies.length, 0);
        await f.backend.saveChapter(chapter('B'), 0, 'test');
        assert.equal(parsePortableProjectFile(f.copies[0]).activity.length, 5000);
      }
      const saved = f.disk();
      assert.equal(saved.projectRevision, f.writes());
      assert.equal(saved.activity.length, count + f.writes());
      assert.deepEqual(saved.activity.slice(f.writes()), history);
      assert.equal(new Set(saved.activity.map(event => event.id)).size, saved.activity.length);
      const visible = filterActivityEvents(saved.activity, { action: '', chapter: '', person: '' });
      assert.equal(activityEventsToCsv(visible).split('\r\n').length, saved.activity.length + 1);
      const backup = buildProjectBackup({ project: saved.project, chapters: saved.chapters.map(c => ({ ...c })),
        users: [], auditEvents: saved.activity.map(e => ({ ...e })), exportedAt: saved.savedAt, exportedBy: saved.savedBy });
      assert.deepEqual(restoreBackup(JSON.stringify(backup)).activity, saved.activity);
      f.reject();
      await assert.rejects(f.backend.saveChapter(chapter('C'), 0, 'test'), /changed on disk/);
      assert.deepEqual(parsePortableProjectFile(f.backend.recoveryContents()).activity.slice(1), saved.activity);
      assert.deepEqual(f.disk(), saved);
    }
  });
  test(mode + ': rejected editorial decisions remain correctable without a conflict copy', async () => {
    const f = fixture(shared);
    const save = f.hooks.write;
    f.hooks.write = async () => ({ ok: false, code: 'editorial-policy', message: 'Review the submission first.' });
    await assert.rejects(f.backend.saveChapter(chapter('A'), 0, 'test'), /Review the submission first/);
    assert.equal(f.backend.hasPendingRecovery(), false);
    assert.equal(f.writes(), 0);
    f.hooks.write = save;
    await f.backend.saveChapter(chapter('A'), 0, 'test');
    assert.equal(f.writes(), 1);
  });
  test(mode + ': retry writes the same candidate once and cannot overwrite a later edit', async () => {
    for (const concurrent of [false, true]) {
      const f = fixture(shared);
      const attempts: string[] = [];
      f.hooks.write = async (contents, commit) => {
        attempts.push(contents);
        if (attempts.length === 1) return { ok: false, code: 'transient-io', message: 'Busy.' };
        return commit();
      };
      f.hooks.retry = () => { if (concurrent) f.reject(); return true; };
      const result = f.backend.saveChapter(chapter('A'), 0, 'test');
      if (concurrent) {
        await assert.rejects(result, /changed on disk/);
        assert.equal(f.writes(), 0);
        assert.equal(f.backend.recoveryContents(), attempts[0]);
      } else {
        await result;
        assert.equal(f.disk().activity.length, 1);
        assert.equal(f.writes(), 1);
      }
      assert.equal(attempts.length, 2);
      assert.equal(attempts[0], attempts[1]);
    }
  });
  test(mode + ': lost save reply is reconciled against exact disk bytes without a second write', async () => {
    const f = fixture(shared);
    f.hooks.write = async (_contents, commit) => { await commit(); throw new Error('Disconnected'); };
    await f.backend.saveChapter(chapter('A'), 0, 'test');
    assert.equal(f.backend.hasPendingRecovery(), false);
    assert.equal(f.snapshot().revision, 1);
    assert.equal(f.disk().activity.length, 1);
    assert.equal(f.writes(), 1);
  });
  test(mode + ': unresolved saves survive copy cancellation and a failed copy check', async () => {
    const f = fixture(shared);
    f.hooks.write = async () => { throw new Error('Unavailable'); };
    await assert.rejects(f.backend.saveChapter(chapter('A'), 0, 'test'), /outcome unconfirmed.*Unavailable/);
    const pending = f.backend.recoveryContents();
    await saveDetachedCopy(f.backend, async () => ({ cancelled: true }));
    await assert.rejects(saveDetachedCopy(f.backend, async () => ({ cancelled: false, fileToken: 'copy', hash: 'wrong' })), /verified/);
    assert.equal(f.backend.recoveryContents(), pending);
    await assert.rejects(f.backend.close(), /conflict copy/);
    const saved = await saveDetachedCopy(f.backend, async contents =>
      ({ cancelled: false, fileToken: 'copy', hash: await hashPortableProjectContents(contents) }));
    assert.equal(saved?.contents, pending);
    assert.equal(f.backend.hasPendingRecovery(), false);
    assert.equal(f.writes(), 0);
  });
  test(mode + ': a nested edit on a rejected snapshot cannot mutate saved data', async () => {
    const f = fixture(shared);
    await f.backend.saveChapter({ ...chapter('A'), requirementChecks: { figures: 'required' } }, 0, 'test');
    const edited = f.snapshot().chapters[0];
    edited.requirementChecks!.figures = 'complete';
    f.reject();
    await assert.rejects(f.backend.saveChapter(edited, 1, 'test'), /changed on disk/);
    f.backend.subscribe(s => assert.equal(s.chapters[0].requirementChecks!.figures, 'required'), assert.fail);
    assert.equal(f.disk().chapters[0].requirementChecks!.figures, 'required');
  });
  test(mode + ': cancelling the compatibility copy leaves disk unchanged and edits available', async () => {
    const f = fixture(shared);
    f.cancelCopy();
    const original = f.disk();
    await assert.rejects(f.backend.saveChapter({ ...chapter('A'), abstractText: '/section' }, 0, 'test'), /recovery copy/);
    assert.deepEqual(f.disk(), original);
    assert.equal(f.backend.hasPendingRecovery(), false);
    await f.backend.saveChapter(chapter('A'), 0, 'test');
    assert.equal(f.writes(), 1);
  });
  test(mode + ': literal prose survives an edit, reopen and a separate v2 restore', async () => {
    const f = fixture(shared);
    const text = '/section ../example \\alpha C:\\Users\\editor\\notes';
    await f.backend.createInitialProject(text, 'test');
    await f.backend.saveChapter({ ...chapter('A'), title: text, abstractText: text, bioText: text,
      editorialActionNote: text, editorialWorkStatus: 'open', editorialNextAction: 'initial-manuscript' }, 0, 'test');
    const saved = f.disk();
    assert.equal(f.copies.length, 1);
    assert.equal(parsePortableProjectFile(f.copies[0]).project.name, 'Original');
    assert.equal(saved.activity[1].summary, 'Project started: ' + text);
    const backup = buildProjectBackup({ project: saved.project, chapters: saved.chapters.map(c => ({ ...c })),
      users: [], auditEvents: saved.activity.map(e => ({ ...e })), exportedAt: saved.savedAt, exportedBy: saved.savedBy });
    const restored = restoreBackup(JSON.stringify(backup));
    assert.equal(restored.projectRevision, 0);
    assert.equal(restored.project.name, text);
    for (const key of ['title', 'abstractText', 'bioText', 'editorialActionNote'] as const) {
      assert.equal(restored.chapters[0][key], text);
    }
    assert.deepEqual(restored.activity, saved.activity);
    assert.deepEqual(f.disk(), saved);
  });
  test(`${mode}: changed scanned bytes are rejected and matching bytes save`, async () => {
    let matches = false;
    const f = fixture(shared, async () => {}, async () => matches);
    await f.backend.createChapters([chapter('A')], 'test', 'manual');
    const record = { id: 'initial', stage: 'initial-manuscript' as const, effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00.000Z', recordedBy: 'test', state: 'active' as const, wordCount: 0, sourceRelativePath: 'a.docx', sourceSha256: 'a'.repeat(64) };
    const plan = { entries: [{ chapterId: 'A', selected: true, inspected: true, reviewed: true, record, file: { relativePath: 'a.docx', extension: '.docx', sizeBytes: 1, filesystemModifiedAt: '2026-01-01T00:00:00.000Z' }, disposition: 'Ready' as const, message: '' }], expectedRevisions: { A: 1 } };
    const before = JSON.stringify(f.disk());
    await assert.rejects(f.backend.applyProjectImport({ ...plan, entries: [{ ...plan.entries[0], reviewed: false }] }, 'test'), /Review and select/);
    assert.equal(JSON.stringify(f.disk()), before);
    await assert.rejects(f.backend.applyProjectImport(plan, 'test'), /changed or could not be verified/);
    assert.equal(JSON.stringify(f.disk()), before);
    matches = true;
    await f.backend.applyProjectImport(plan, 'test');
    assert.equal(f.disk().chapters[0].initialChapterSubmission, 'Yes');
  });
  test(`${mode}: scanned dispatch is rejected while a manual event remains available`, async () => {
    const f = fixture(shared);
    await f.backend.createChapters([chapter('A')], 'test', 'manual');
    const record = { id: 'event', stage: 'feedback-sent' as const, roundNumber: 0, effectiveOn: '2026-01-01', recordedAt: '2026-01-01T00:00:00.000Z', recordedBy: 'test', state: 'active' as const, wordCount: 0 };
    const plan = { entries: [{ chapterId: 'A', selected: true, inspected: true, record, file: { relativePath: 'a.docx', extension: '.docx', sizeBytes: 1, filesystemModifiedAt: '2026-01-01T00:00:00.000Z' }, disposition: 'Ready' as const, message: '' }], expectedRevisions: { A: 1 } };
    const before = JSON.stringify(f.disk());
    await assert.rejects(f.backend.applyProjectImport(plan, 'test'), /cannot establish a dispatch/);
    assert.equal(JSON.stringify(f.disk()), before);
    const result = await f.backend.appendStageRecord('A', record, 1, 'test');
    assert.equal(result.kind, 'ok');
    assert.equal(f.disk().chapters[0].feedbackSent, 'Yes');
  });
  test(`${mode}: subsequent mutation cannot replace the first failed recovery candidate`, async () => {
    const f = fixture(shared);
    f.reject();
    await assert.rejects(f.backend.createChapters([chapter('A')], 'test', 'manual'), /changed on disk/);
    const firstCandidate = f.backend.recoveryContents();
    await assert.rejects(f.backend.createChapters([chapter('B')], 'test', 'manual'), /conflict copy/);
    assert.equal(f.backend.recoveryContents(), firstCandidate);
    assert.deepEqual(parsePortableProjectFile(firstCandidate).chapters.map(c => c.id), ['A']);
    assert.deepEqual(f.disk().chapters, []);
    assert.equal(f.writes(), 0);
  });
  test(`${mode}: close waits for the in-flight write to finish successfully`, async () => {
    let releaseWrite!: () => void;
    let signalStarted!: () => void;
    const started = new Promise<void>(resolve => { signalStarted = resolve; });
    const release = new Promise<void>(resolve => { releaseWrite = resolve; });
    const f = fixture(shared, async () => { signalStarted(); await release; });
    const mutation = f.backend.createChapters([chapter('A')], 'test', 'manual');
    await started;
    let closed = false;
    const closing = f.backend.close().then(() => { closed = true; });
    await Promise.resolve();
    assert.equal(closed, false);
    assert.equal(f.writes(), 0);
    releaseWrite();
    await Promise.all([mutation, closing]);
    assert.equal(closed, true);
    assert.equal(f.writes(), 1);
    assert.deepEqual(f.disk().chapters.map(c => c.id), ['A']);
  });
  test(`${mode}: close preserves failed work until the conflict copy is explicitly saved`, async () => {
    const f = fixture(shared);
    f.reject();
    await assert.rejects(f.backend.createChapters([chapter('A')], 'test', 'manual'), /changed on disk/);
    assert.equal(f.backend.hasPendingRecovery(), true);
    const savedCopy = f.backend.recoveryContents();
    await assert.rejects(f.backend.close(), /conflict copy/);
    assert.equal(f.backend.recoveryContents(), savedCopy);
    // The caller supplies true only after persisting this copy via Save As.
    assert.deepEqual(parsePortableProjectFile(savedCopy).chapters.map(c => c.id), ['A']);
    await f.backend.close(true);
    assert.equal(f.backend.hasPendingRecovery(), false);
    assert.equal(f.writes(), 0, 'Closing must not overwrite the original file');
  });
  test(`${mode}: simultaneous initialization creates exactly one project`, async () => {
    const f = fixture(shared);
    const results = await Promise.allSettled([
      f.backend.createInitialProject('First', 'test'),
      f.backend.createInitialProject('Second', 'test'),
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    if (results[1].status === 'rejected') assert.match(String(results[1].reason), /already named/);
    assert.equal(f.writes(), 1);
    assert.equal(f.disk().project.name, 'First');
    assert.equal(f.disk().projectRevision, 1);
    assert.equal(f.disk().activity.filter(event => event.action === 'project-started').length, 1);
  });
  test(`${mode}: overlapping saves retain both chapters and monotonically advance revision`, async () => {
    const f = fixture(shared);
    await Promise.all([f.backend.createChapters([chapter('A')], 'test', 'manual'), f.backend.createChapters([chapter('B')], 'test', 'manual')]);
    assert.deepEqual(f.disk().chapters.map(c => c.id), ['A', 'B']);
    assert.equal(f.disk().projectRevision, 2);
    assert.equal(f.snapshot().revision, 2);
  });
  test(`${mode}: rejected save preserves disk and retains attempted content for conflict copy`, async () => {
    const f = fixture(shared);
    await f.backend.createChapters([chapter('A')], 'test', 'manual');
    f.reject();
    await assert.rejects(f.backend.saveChapter({ ...f.snapshot().chapters[0], title: 'Unsaved work' }, 1, 'test'), /changed on disk/);
    assert.equal(f.disk().chapters[0].title, 'A');
    assert.equal(f.snapshot().chapters[0].title, 'A');
    assert.equal(parsePortableProjectFile(f.backend.recoveryContents()).chapters[0].title, 'Unsaved work');
  });
  test(`${mode}: stale reset is rejected; reviewed revision starts a new empty generation`, async () => {
    const f = fixture(shared);
    await f.backend.createChapters([chapter('A')], 'test', 'manual');
    await assert.rejects(f.backend.startNewProject({ name: 'New', expectedRevision: 0 }, 'test'), /Nothing was deleted/);
    assert.equal(f.disk().chapters.length, 1);
    const project = await f.backend.startNewProject({ name: 'New', expectedRevision: 1 }, 'test');
    assert.equal(project.name, 'New');
    assert.notEqual(project.generationId, 'g1');
    assert.equal(f.disk().chapters.length, 0);
    assert.equal(f.disk().projectRevision, 2);
  });
  test(`${mode}: conflicting chapter revision does not write the file`, async () => {
    const f = fixture(shared);
    await f.backend.createChapters([chapter('A')], 'test', 'manual');
    const result = await f.backend.saveChapter({ ...f.snapshot().chapters[0], title: 'Stale' }, 0, 'test');
    assert.equal(result.kind, 'conflict');
    assert.equal(f.writes(), 1);
    assert.equal(f.disk().chapters[0].title, 'A');
  });
}

test('shared opening uses the revision saved between selection and acquisition, including after takeover', async () => {
  const prior = fixture(true);
  const picked = serializePortableProjectFile(prior.disk());
  await prior.backend.saveChapter(chapter('concurrent'), 0, 'editor');
  let latest = serializePortableProjectFile(prior.disk());
  assert.notEqual(latest, picked);
  let releases = 0;
  let owned = true;
  const api = {
    readCurrentProject: async () => latest, verifySharedProjectLock: async () => ({ ok: owned }),
    releaseSharedProjectLock: async () => { if (owned) releases++; return { ok: owned }; },
  };
  await openUnderSharedLock(api, 't', 'two', async (contents, initialHash) => {
    const options = { contents, initialHash, fileToken: 't', canEdit: true, instanceId: 'two',
      fileApi: { verifySharedOwnership: api.verifySharedProjectLock, saveSharedProjectFileAs: async () => ({ cancelled: true }),
        saveSharedProjectFile: async (_token: string, _owner: string, hash: string, revision: number, next: string) => {
          assert.equal(hash, await hashPortableProjectContents(latest));
          assert.equal(revision, 1);
          assert.deepEqual(parsePortableProjectFile(next).chapters.map(c => c.id).sort(), ['concurrent', 'mine']);
          return { ok: true, hash: 'saved', message: 'Saved' };
        } } };
    for (const n of [81, 120, 121]) assert.throws(() => new SharedFolderTrackerBackend({ ...options, editorLabel: 'e'.repeat(n) }));
    const backend = new SharedFolderTrackerBackend({ ...options, editorLabel: 'e'.repeat(80) });
    await backend.saveChapter(chapter('mine'), 0, 'editor');
  });
  assert.equal(releases, 0);
  owned = false;
  let opened = false;
  const attempt = () => openUnderSharedLock(api, 't', 'two', async () => { opened = true; });
  await assert.rejects(attempt(), /ownership changed/);
  assert.equal(releases, 0);
  owned = true;
  latest = '{';
  await assert.rejects(attempt(), /valid JSON/);
  assert.equal(opened, false);
  assert.equal(releases, 1);
});

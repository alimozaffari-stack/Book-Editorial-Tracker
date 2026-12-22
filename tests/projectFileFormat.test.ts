import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chapter, ProjectState } from '../src/types';
import { ActivityViewEvent } from '../src/domain/activityView';
import { compareCopies, readCopy, recordChanges } from '../src/domain/compareCopies';
import {
  PortableProjectFile,
  assertPortableProjectRevision,
  preparePortableProjectOpen,
  parsePortableProjectFile,
  serializePortableProjectFile,
  validatePortableProjectFile,
  hashPortableProjectContents,
} from '../src/storage/projectFileFormat';

const project: ProjectState = {
  name: 'Local Book',
  generationId: 'local-generation',
  startedAt: '2026-01-01T00:00:00.000Z',
  startedBy: 'local-editor',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function chapter(id = 'CH-01'): Chapter {
  return {
    id,
    contributorId: 'A',
    contributorName: 'Author',
    contributorEmail: 'a@example.com',
    title: `Chapter ${id}`,
    folderUrl: '',
    leadEditor: '',
    initialAbstractSubmitted: 'No',
    updatedAbstractSubmitted: 'No',
    initialChapterSubmission: 'No',
    initialChapterDate: '',
    submittedWordCount: '0',
    followUpForInitialSubmission: 'No',
    followUpDate: '',
    feedbackSent: 'No',
    dateFeedbackSent: '',
    feedbackLink: '',
    revision01Submitted: 'No',
    dateRevision01Submitted: '',
    followUpContacted: 'No',
    dateFollowUpContacted: '',
    decisionToProceed: 'No',
    reasonIfNo: '',
    imageListSubmitted: 'No',
    imagesMeetQc: 'No',
    indexingTermsSubmitted: 'No',
    dataRevision: 1,
  };
}

function portable(overrides: Partial<PortableProjectFile> = {}): PortableProjectFile {
  return {
    format: 'book-editorial-tracker-project',
    version: 1,
    projectRevision: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    savedBy: 'local-editor',
    project,
    chapters: [chapter()],
    activity: [{ id: 'a1', actorEmail: 'local-editor', action: 'chapter-created', summary: 'Created CH-01', clientAt: '2026-01-01T00:00:00.000Z' }],
    ...overrides,
  };
}

test('v0.9.0 projects omit empty drafts and validate each saved draft against the roster', () => {
  const draft = {id:'d1',chapterId:'CH-01',templateLabel:'Initial submission',subject:'Hello',
    body:'First line\nSecond line',updatedAt:project.updatedAt,updatedBy:'Editor'};
  const legacy = portable();
  const candidate = (rows: unknown) => ({...legacy,project:{...project,correspondenceDrafts:rows}});
  const read = (rows: unknown) => parsePortableProjectFile(JSON.stringify(candidate(rows)));
  assert.equal(serializePortableProjectFile(read([])),serializePortableProjectFile(legacy));
  for (const rows of [null,{},Array(51).fill(draft),[draft,draft],[draft,{...draft,id:'d2'}],
    ...[{chapterId:'missing'},{body:' '},{body:'x'.repeat(32001)},{subject:'x'.repeat(501)},
      {subject:'a\nb'},{updatedAt:'2026-02-30T00:00:00Z'},{updatedBy:''},{id:'../bad'},
      {templateLabel:''},{dispatch:true}].map(change=>[{...draft,...change}])])
    assert.throws(()=>read(rows),/email draft/i);
  const saved = read([draft]);
  assert.deepEqual(saved.project.correspondenceDrafts,[draft]);
  const changed = read([{...draft,body:'Revised'}]);
  for (const [a,b] of [[legacy,saved],[saved,changed],[changed,legacy]]) {
    const diff = compareCopies(a,b).groups.find(g=>g.title==='Project records')!.differences[0];
    assert.equal(diff.field,'correspondenceDrafts');
    const rows = recordChanges(diff)!;
    assert.match(rows[0].title,/CH-01 · Draft · Not sent/);
    if (a===saved) assert.deepEqual(rows[0].differences,[{field:'body',left:draft.body,right:'Revised'}]);
  }
});

test('comparison matches IDs, separates revision metadata, detects reordered and one-sided chapters', () => {
  const a = portable({chapters:[chapter('A'),chapter('B'),chapter('C')]});
  const b = portable({projectRevision:2, savedBy:'Other', chapters:[chapter('C'),{...chapter('A'),title:'Revised'},chapter('D')]});
  const before = JSON.stringify([a,b]);
  const result = compareCopies(a,b);
  assert.deepEqual([result.onlyA,result.onlyB,result.changed],[1,1,1]);
  assert.ok(result.groups.some(g=>g.title==='Chapter order'));
  assert.deepEqual(result.groups.find(g=>g.title.startsWith('A ·'))?.differences,
    [{field:'title',left:'Chapter A',right:'Revised'}]);
  assert.equal(JSON.stringify([a,b]),before);
  assert.deepEqual(compareCopies(a,a).groups,[]);
  assert.throws(()=>compareCopies(a,portable({chapters:[chapter('C'),chapter('C')]})),/duplicate/);
  assert.throws(()=>compareCopies(a,portable({project:{...project,generationId:'other'}})),/generations/);
});

test('same-revision divergence includes rights, proofs, publisher decisions and activity', () => {
  const a = portable(), b = portable();
  b.chapters[0].materials = [{id:'plate',kind:'figure',label:'Plate',reference:'',credit:'',caption:'',
    permissionStatus:'pending',permissionNotes:'',permissionReference:''}];
  b.chapters[0].proofCycles = [{id:'proof',round:1,reviews:[],corrections:[]}];
  b.chapters[0].publisherManuscriptAcceptance = 'accepted';
  b.project = {...project,recordLinks:[{id:'letter',label:'Letter',kind:'correspondence',reference:'mail.eml'}]};
  b.activity[0].summary = 'Another action';
  const fields = compareCopies(a,b).groups.flatMap(g=>g.differences.map(d=>d.field));
  for (const name of ['materials','proofCycles','publisherManuscriptAcceptance','recordLinks']) assert.ok(fields.includes(name));
  assert.ok(fields.some(name=>name.startsWith('Records from position 1')));
});

test('insertion positions distinguish middle from end and remain directional', () => {
  const a = chapter('A'), b = chapter('B'), x = chapter('X');
  const base = portable({chapters:[a,b]});
  const middle = portable({chapters:[a,x,b]});
  assert.match(compareCopies(base,middle).groups[0].title,/Only in B · Position 2/);
  assert.match(compareCopies(portable({chapters:[a,b,x]}),base).groups[0].title,/Only in A · Position 3/);
  assert.equal(recordChanges({field:'submissions',left:[a,b],right:[a,x,b]})?.[0].differences[0].field,'Only in B · Position 2');
  assert.equal(recordChanges({field:'materials',left:undefined,right:[x]})?.[0].differences[0].field,'Only in B · Position 1');
  assert.equal(recordChanges({field:'recordLinks',left:[x],right:undefined})?.[0].differences[0].field,'Only in A · Position 1');
  assert.equal(recordChanges({field:'materials',left:undefined,right:[]}),undefined);
});

test('nested comparison isolates a changed permission and an inserted figure by ID', () => {
  const plate = {id:'p',label:'Plate 1',permissionStatus:'pending'};
  const cover = {id:'c',label:'Cover'};
  const changes = recordChanges({field:'materials',left:[plate,cover],
    right:[{id:'new',label:'Map'},{...plate,permissionStatus:'granted'},cover]});
  assert.deepEqual(changes?.map(g=>g.title),['Plate 1 · p','Map · new']);
  assert.deepEqual(changes?.[0].differences,[{field:'permissionStatus',left:'pending',right:'granted'}]);
  assert.equal(recordChanges({field:'materials',left:[plate,plate],right:[plate]}),undefined);
  assert.equal(recordChanges({field:'materials',left:[plate,cover],right:[cover,plate]})?.[0].title,'Record order');
});

test('comparison checks original bytes, rejects non-projects, malformed encoding and oversized files', async () => {
  const raw = JSON.stringify(portable());
  const a = await readCopy(new File([raw],'A.betp.json'));
  const b = await readCopy(new File([' '+raw],'B.betp.json'));
  assert.notEqual(a.hash,b.hash);
  assert.deepEqual(compareCopies(a.file,b.file).groups,[]);
  await assert.rejects(readCopy(new File([raw],'backup.json')),/betp/);
  await assert.rejects(readCopy(new File(['{}'],'bad.betp.json')),/format/);
  await assert.rejects(readCopy(new File([new Uint8Array([255])],'bad.betp.json')),/encoded|encoding/i);
  await assert.rejects(readCopy({name:'huge.betp.json',size:26214401} as File),/25 MiB/);
});

test('confirmed messages require a unique live chapter and explicit validated dispatch details', () => {
  const link = {id:'link',kind:'sent' as const,label:'A message',reference:'letter.eml'};
  const dispatch = {chapterId:'CH-01',sentOn:'2026-01-02',confirmed:true,archived:false};
  const read = (entry:unknown,chapters=[chapter()])=>parsePortableProjectFile(JSON.stringify({
    ...portable(),chapters,project:{...project,recordLinks:[entry]}}));
  assert.throws(()=>read(link),/confirmed correspondence/);
  assert.throws(()=>read({...link,dispatch:{...dispatch,confirmed:false}}),/confirmed correspondence/);
  assert.throws(()=>read({...link,dispatch:{...dispatch,sentOn:'2026-02-30'}}),/confirmed correspondence/);
  assert.throws(()=>read({...link,dispatch},[]),/one chapter/);
  assert.throws(()=>read({...link,dispatch},[chapter(),chapter()]),/one chapter/);
  assert.throws(()=>read({...link,kind:'correspondence',dispatch}),/Unexpected dispatch/);
  assert.deepEqual(read({...link,dispatch}).project.recordLinks?.[0].dispatch,dispatch);
});

test('portable project file validates and round-trips', () => {
  const contents = serializePortableProjectFile(portable());
  const parsed = parsePortableProjectFile(contents);
  assert.equal(parsed.format, 'book-editorial-tracker-project');
  assert.equal(parsed.version, 1);
  assert.equal(parsed.project.name, 'Local Book');
  assert.equal(parsed.chapters[0].id, 'CH-01');
});

test('portable project file rejects unknown versions', () => {
  assert.throws(() => validatePortableProjectFile({ ...portable(), version: 2 }), /Unsupported project file version/);
});

test('managed folder layout is an optional project-file opt-in', () => {
  assert.equal(parsePortableProjectFile(serializePortableProjectFile(portable())).managedFolderLayout, undefined);
  assert.equal(parsePortableProjectFile(serializePortableProjectFile(portable({ managedFolderLayout: true }))).managedFolderLayout, true);
  assert.throws(() => validatePortableProjectFile({ ...portable(), managedFolderLayout: 'true' }), /Invalid project folder layout flag/);
});

test('only typed prose fields can carry literal paths or markup', () => {
  const text = '/section ../example \\alpha C:\\Users\\editor\\notes';
  const fields = { title: text, abstractText: text, bioText: text, reasonIfNo: text };
  const file = portable({ chapters: [{ ...chapter(), ...fields }] });
  assert.equal(parsePortableProjectFile(serializePortableProjectFile(file)).chapters[0].abstractText, text);
  for (const extra of [{ abstractText: { title: text } }, { metadata: { title: text } }, { unexpected: text }]) {
    assert.throws(() => validatePortableProjectFile({ ...file, chapters: [{ ...chapter(), ...extra }] }));
  }
  assert.throws(() => validatePortableProjectFile({ ...file, activity: [{ ...file.activity[0], link: text }] }));
});

test('chapter, stage, material and project references remain protected independently of prose', () => {
  function validate(reference: string) {
    const stage = { id: 'r1', stage: 'abstract', effectiveOn: '2026-01-02', recordedAt: project.startedAt,
      recordedBy: 'editor', state: 'active', sourceRelativePath: reference };
    const material = { id: 'm1', kind: 'figure', label: 'Plate', caption: '\\alpha', credit: 'A',
      permissionStatus: 'pending', permissionReference: '', permissionNotes: '', reference };
    const link = { id: 'p1', kind: 'proposal', label: 'Proposal', reference };
    return [
      ...[{ folderUrl: reference }, { feedbackLink: reference }, { submissions: [stage] },
        { manuscriptReadyFile: reference, manuscriptReadyFileSha256: 'a'.repeat(64) }, { materials: [material] }]
        .map(fields => () => validatePortableProjectFile({ ...portable(), chapters: [{ ...chapter(), ...fields }] })),
      () => validatePortableProjectFile({ ...portable(), project: { ...project, recordLinks: [link] } }),
    ];
  }
  for (const check of validate('sources/ok.docx')) assert.doesNotThrow(check);
  for (const path of ['../bad.docx', '..\\bad.docx', 'C:\\bad.docx', '/bad.docx', 'file:///bad.docx', 'ftp://host/bad.docx']) {
    for (const check of validate(path)) assert.throws(check, undefined, path);
  }
});

test('portable project file rejects unsafe stage paths', () => {
  const unsafe = chapter();
  unsafe.submissions = [{
    id: 'record-1',
    stage: 'abstract',
    sourceRelativePath: 'C:/Users/alice/source.docx',
    effectiveOn: '2026-01-01',
    recordedAt: '2026-01-01T00:00:00.000Z',
    recordedBy: 'local-editor',
    state: 'active',
  }];
  assert.throws(() => validatePortableProjectFile(portable({ chapters: [unsafe] })), /unsafe reference/);
});

test('portable project file enforces all stated count limits', () => {
  assert.throws(() => validatePortableProjectFile(portable({ chapters: Array.from({ length: 51 }, (_, index) => chapter(`CH-${index}`)) })), /at most 50 chapters/);
  const tooManyStageRecords = chapter();
  tooManyStageRecords.submissions = Array.from({ length: 101 }, (_, index) => ({
    id: `record-${index}`,
    stage: 'abstract',
    effectiveOn: '2026-01-01',
    recordedAt: '2026-01-01T00:00:00.000Z',
    recordedBy: 'local-editor',
    state: 'active',
  }));
  assert.throws(() => validatePortableProjectFile(portable({ chapters: [tooManyStageRecords] })), /at most 100 stage records/);
  const activity = Array.from({ length: 5001 }, (_, index): ActivityViewEvent => ({
    id: `a-${index}`,
    actorEmail: 'local-editor',
    action: 'chapter-updated',
    summary: `Updated ${index}`,
    clientAt: '2026-01-01T00:00:00.000Z',
  }));
  assert.deepEqual(parsePortableProjectFile(serializePortableProjectFile(portable({ activity }))).activity, activity);
});

test('the 25 MiB boundary counts UTF-8 bytes, including multibyte summaries', () => {
  const file = portable({ chapters: [] });
  file.activity[0].summary = '編集';
  const limit = 25 * 1024 * 1024;
  const original = serializePortableProjectFile(file);
  file.activity[0].summary += 'x'.repeat(limit - Buffer.byteLength(original) - 1);
  assert.equal(Buffer.byteLength(serializePortableProjectFile(file)), limit - 1);
  file.activity[0].summary += 'y';
  const exact = serializePortableProjectFile(file);
  assert.equal(Buffer.byteLength(exact), limit);
  assert.equal(parsePortableProjectFile(exact).activity[0].summary, file.activity[0].summary);
  assert.throws(() => parsePortableProjectFile(exact + ' '), /25 MiB/);
  file.activity[0].summary += 'z';
  assert.throws(() => serializePortableProjectFile(file), /25 MiB/);
});

test('portable project file enforces the serialized size limit', () => {
  const largeTitle = 'x'.repeat(26 * 1024 * 1024);
  assert.throws(() => serializePortableProjectFile(portable({ chapters: [{ ...chapter(), title: largeTitle }] })), /larger than 25 MiB/);
});

test('portable project file rejects stale project revisions', () => {
  assert.throws(() => assertPortableProjectRevision(portable({ projectRevision: 2 }), 1), /changed since it was opened/);
});

test('portable project file opening preserves the exact original-byte hash for valid formatting variants', async () => {
  const file = portable();
  const minified = JSON.stringify(file);
  const spaced = `${JSON.stringify(file, null, 4)}\n`;

  const openedMinified = await preparePortableProjectOpen(minified);
  const openedSpaced = await preparePortableProjectOpen(spaced);

  assert.deepEqual(openedMinified.file, openedSpaced.file);
  assert.equal(openedMinified.originalHash, await hashPortableProjectContents(minified));
  assert.equal(openedSpaced.originalHash, await hashPortableProjectContents(spaced));
  assert.notEqual(openedMinified.originalHash, openedSpaced.originalHash);
});

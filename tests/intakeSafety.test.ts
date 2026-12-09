import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChapterImportPlan, selectedNewChapters } from '../src/domain/chapterImportPlan';
import { createChapter, parseChapterCsv } from '../src/utils/chapterImport';
import { parsePortableProjectFile, serializePortableProjectFile } from '../src/storage/projectFileFormat';

test('rejects unsupported history columns, malformed status and dates', () => {
  for (const csv of [
    'chapter_id,title,contributor_name,feedback_sent\nCH01,One,A,Yes',
    'chapter_id,title,contributor_name,initial_chapter_submission\nCH01,One,A,maybe',
    'chapter_id,title,contributor_name,initial_chapter_submission,initial_chapter_date\nCH01,One,A,No,2026-02-04',
    'chapter_id,title,contributor_name,initial_chapter_submission,initial_chapter_date\nCH01,One,A,Yes,2026-02-30',
  ]) assert.equal(buildChapterImportPlan(csv, []).entries[0].disposition, 'invalid');
});
test('chapter-only CSV refuses publisher acceptance, submission and proof columns', () => {
  for (const [column,value] of [['publisher_manuscript_acceptance','accepted'],['publisher_submission','Yes'],['proof_cycles','[]']]) {
    const csv = `chapter_id,title,contributor_name,${column}\nCH03,Shared chapter,Author,${value}`;
    assert.deepEqual(selectedNewChapters(buildChapterImportPlan(csv,[])),[]);
    assert.match(parseChapterCsv(csv).errors[0], /Unsupported or duplicate columns/);
  }
});

test('flags a reused chapter ID belonging to another contributor', () => {
  const existing = [createChapter({ id: 'CH10', title: 'Current', contributorName: 'Current Author' })];
  const plan = buildChapterImportPlan('chapter_id,title,contributor_name\nCH10,Old,Former Author', existing);
  assert.equal(plan.entries[0].disposition, 'ambiguous');
});

test('chapter list preserves unknown production declarations through review, save, reopen and repeat', () => {
  const csv = 'chapter_id,title,contributor_name\nCH01,One,Example A\nCH02,Two,Example B';
  const existing = createChapter({
    id: 'CH01', title: 'One', contributorName: 'Example A',
    imageListSubmitted: 'No', indexingTermsSubmitted: 'Yes',
  });
  const selected = selectedNewChapters(buildChapterImportPlan(csv, [existing]));
  assert.deepEqual(selected.map(chapter => chapter.id), ['CH02']);
  assert.deepEqual(parseChapterCsv(csv).chapters[1], selected[0]);
  const timestamp = '2026-01-01T00:00:00.000Z';
  const file = serializePortableProjectFile({
    format: 'book-editorial-tracker-project', version: 1,
    projectRevision: 2, savedAt: timestamp, savedBy: 'Editor',
    project: { name: 'Example', generationId: 'example-book', startedAt: timestamp, startedBy: 'Editor', updatedAt: timestamp },
    chapters: [existing, ...selected], activity: [],
  });
  const reopened = parsePortableProjectFile(file);
  assert.deepEqual(reopened.chapters.map(chapter => [chapter.imageListSubmitted, chapter.indexingTermsSubmitted]), [
    ['No', 'Yes'], ['', ''],
  ]);
  const repeated = buildChapterImportPlan(csv, reopened.chapters);
  assert.deepEqual(repeated.entries.map(entry => entry.disposition), ['already-present', 'already-present']);
  assert.deepEqual(selectedNewChapters(repeated), []);
  assert.equal(serializePortableProjectFile(reopened), file);
});

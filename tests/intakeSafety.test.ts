import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChapterImportPlan } from '../src/domain/chapterImportPlan';
import { createChapter } from '../src/utils/chapterImport';

test('rejects unsupported history columns, malformed status and dates', () => {
  for (const csv of [
    'chapter_id,title,contributor_name,feedback_sent\nCH01,One,A,Yes',
    'chapter_id,title,contributor_name,initial_chapter_submission\nCH01,One,A,maybe',
    'chapter_id,title,contributor_name,initial_chapter_submission,initial_chapter_date\nCH01,One,A,No,2026-02-04',
    'chapter_id,title,contributor_name,initial_chapter_submission,initial_chapter_date\nCH01,One,A,Yes,2026-02-30',
  ]) assert.equal(buildChapterImportPlan(csv, []).entries[0].disposition, 'invalid');
});
test('flags a reused chapter ID belonging to another contributor', () => {
  const existing = [createChapter({ id: 'CH10', title: 'Current', contributorName: 'Current Author' })];
  const plan = buildChapterImportPlan('chapter_id,title,contributor_name\nCH10,Old,Former Author', existing);
  assert.equal(plan.entries[0].disposition, 'ambiguous');
});

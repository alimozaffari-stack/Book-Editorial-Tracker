import { planProjectImport, updateProjectEntryProposal } from '../src/domain/projectImportPlan';
import type { Chapter } from '../src/types';
import assert from 'node:assert/strict';
import test from 'node:test';
import { chapterIdFromFolder, proposalFromStageFolder } from '../src/domain/projectFolderScan';

test('sorting prefixes do not determine revision rounds or establish dispatch', () => {
  assert.deepEqual(proposalFromStageFolder('02_REVISION01 SUBMISSION'), { stage: 'revision', roundNumber: 1 });
  assert.deepEqual(proposalFromStageFolder('02_REVISION SUBMISSION'), { stage: 'revision', roundNumber: undefined });
  assert.equal(proposalFromStageFolder('01_00_1ST MANUSCRIPT FEEDBACK'), undefined);
  assert.equal(proposalFromStageFolder('04_FIRST PUBLISHER SUBMISSION'), undefined);
});
test('maps chapter folders but flags composite roots', () => { assert.equal(chapterIdFromFolder('C01 Author'), 'CH01'); assert.equal(chapterIdFromFolder('CH00_C01-03'), undefined); });
test('recognises known and misspelled stage folders', () => { assert.deepEqual(proposalFromStageFolder('00_ABSTRACT'), { stage: 'abstract' }); assert.equal(proposalFromStageFolder('01_00_1ST MANUSCRIPT FEEDBACK'), undefined); assert.deepEqual(proposalFromStageFolder('06_FINAL MANUSCRUPT SUBMISSION'), { stage: 'final-manuscript' }); });

test('managed folders require positive stage decisions and never propose rights or working drafts', () => {
  const names = ['01 Submissions', '02 Working drafts', '03 Feedback sent', '04 Figures and rights', '05 Approved'];
  const folder = { name: 'Intro - Welcome', stageFolders: names.map(name => ({ name, files: [{
    extension: '.docx', relativePath: 'Intro - Welcome/' + name + '/candidate.docx', sizeBytes: 1, filesystemModifiedAt: '2026-12-19',
  }] })) };
  const plan = planProjectImport({ displayLabel: 'Book', chapterFolders: [folder] }, [{ id: 'Intro' } as Chapter]);
  assert.deepEqual(plan.entries.map(e => e.disposition), ['Needs review','Unsupported','Needs review','Unsupported','Needs review']);
  for (const e of plan.entries) {
    assert.equal(e.chapterId, 'Intro');
    assert.equal(e.selected, false);
    assert.equal(e.proposal, undefined);
    if (e.disposition === 'Unsupported') assert.deepEqual(updateProjectEntryProposal(plan, e.file.relativePath, {stage:'abstract'}), plan);
  }
  assert.match(plan.entries[2].message, /dispatch/);
  assert.match(plan.entries[4].message, /acceptance/);
});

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

import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReceipt, requiredChecks, requiredSets } from '../scripts/release-gate.mjs';

const expected = { commit: 'fictional-commit', asarSha256: 'a'.repeat(64), exeSha256: 'b'.repeat(64), baselineSha256: 'c'.repeat(64), correctedSha256: 'd'.repeat(64), expectedIds: Object.fromEntries(requiredSets.map(key => [key, ['F01', 'F02']])) };
function receipt() {
  return {
    schema: 1, commit: expected.commit, asarSha256: expected.asarSha256, exeSha256: expected.exeSha256, baselineSha256: expected.baselineSha256, correctedSha256: expected.correctedSha256,
    checks: Object.fromEntries(requiredChecks.map(key => [key, true])),
    actualIds: Object.fromEntries(requiredSets.map(key => [key, ['F02', 'F01']])),
  };
}
test('release receipt binds checks, exact ID sets and artifact hashes', () => {
  assert.doesNotThrow(() => validateReceipt(receipt(), expected));
  assert.throws(() => validateReceipt(undefined, expected));
  assert.throws(() => validateReceipt({ ...receipt(), commit: 'older' }, expected));
  assert.throws(() => validateReceipt({ ...receipt(), asarSha256: 'c'.repeat(64) }, expected));
  const failed = receipt(); failed.checks.changedFile = false;
  assert.throws(() => validateReceipt(failed, expected));
  const missing = receipt(); delete missing.checks.reopen;
  assert.throws(() => validateReceipt(missing, expected));
  const mismatch = receipt(); mismatch.actualIds.correctedDashboardOpen = ['F01'];
  assert.throws(() => validateReceipt(mismatch, expected));
  const duplicate = receipt(); duplicate.actualIds.correctedDashboardOpen = ['F01', 'F01'];
  assert.throws(() => validateReceipt(duplicate, expected));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReceipt, requiredChecks, requiredSets } from '../scripts/release-gate.mjs';

const hash = (ch) => ch.repeat(64);
const legacyChecks = [
  'baseline', 'corrected', 'intake', 'changedFile', 'manualHistory',
  'compilerVerified', 'compilerMismatch', 'csvPositive', 'csvFiltered',
  'csvEmpty', 'reopen', 'idempotence', 'originalUnchanged',
];

const expected = {
  commit: 'fictional-commit',
  asarSha256: hash('a'),
  exeSha256: hash('b'),
  baselineSha256: hash('c'),
  correctedSha256: hash('d'),
  expectedIds: Object.fromEntries(requiredSets.map(key => [key, ['F01', 'F02']])),
  publisherExport: {
    scope: 'software-fixture',
    snapshotSha256: hash('e'),
    orderedIds: ['F01', 'F02'],
    fileSha256ById: { F01: hash('1'), F02: hash('2') },
    negativeRejectedIds: {
      partial: ['F02'],
      changedFile: ['F01'],
    },
  },
  intakeComparison: {
    csv: {
      inputSha256: hash('3'),
      expectedIds: ['F01', 'F02'],
    },
    folder: {
      inputManifestSha256: hash('4'),
      expectedIds: ['F01', 'F02'],
    },
  },
};

function receipt() {
  return {
    schema: 2,
    commit: expected.commit,
    asarSha256: expected.asarSha256,
    exeSha256: expected.exeSha256,
    baselineSha256: expected.baselineSha256,
    correctedSha256: expected.correctedSha256,
    checks: Object.fromEntries(requiredChecks.map(key => [key, true])),
    actualIds: Object.fromEntries(requiredSets.map(key => [key, ['F02', 'F01']])),
    publisherExport: {
      scope: 'software-fixture',
      snapshotSha256: expected.publisherExport.snapshotSha256,
      packagedExeSha256: expected.exeSha256,
      packagedAsarSha256: expected.asarSha256,
      archiveSha256: hash('5'),
      reopenedArchiveSha256: hash('6'),
      orderedIds: ['F01', 'F02'],
      reopenedOrderedIds: ['F01', 'F02'],
      entries: [
        { id: 'F01', entryPath: 'F01/one.docx', expectedSha256: hash('1'), actualSha256: hash('1'), reopenedActualSha256: hash('1'), bytes: 1024 },
        { id: 'F02', entryPath: 'F02/two.docx', expectedSha256: hash('2'), actualSha256: hash('2'), reopenedActualSha256: hash('2'), bytes: 2048 },
      ],
      negativeRejection: {
        partial: { rejected: true, partialOutputWritten: false, rejectedIds: ['F02'] },
        changedFile: { rejected: true, partialOutputWritten: false, rejectedIds: ['F01'] },
      },
      inspectedAt: '2026-12-07T00:00:00.000Z',
    },
    intakeComparison: {
      csv: {
        inputSha256: expected.intakeComparison.csv.inputSha256,
        savedProjectSha256: hash('7'),
        reopenedProjectSha256: hash('7'),
        savedIds: ['F01', 'F02'],
        reopenedIds: ['F02', 'F01'],
        duplicateOnRepeat: false,
      },
      folder: {
        inputManifestSha256: expected.intakeComparison.folder.inputManifestSha256,
        savedProjectSha256: hash('8'),
        reopenedProjectSha256: hash('8'),
        savedIds: ['F01', 'F02'],
        reopenedIds: ['F01', 'F02'],
        duplicateOnRepeat: false,
        dispatchNotInferred: true,
      },
    },
  };
}

test('receipt that would have passed the old v0.5.6 gate without publisher ZIP or intake comparison now fails closed', () => {
  const legacyPassingReceipt = {
    schema: 1,
    commit: expected.commit,
    asarSha256: expected.asarSha256,
    exeSha256: expected.exeSha256,
    baselineSha256: expected.baselineSha256,
    correctedSha256: expected.correctedSha256,
    checks: Object.fromEntries(legacyChecks.map(key => [key, true])),
    actualIds: Object.fromEntries(requiredSets.map(key => [key, ['F02', 'F01']])),
  };
  assert.throws(() => validateReceipt(legacyPassingReceipt, expected));
  // Even if someone merely bumps schema to 2 without supplying publisherExport & intakeComparison, it must still fail.
  assert.throws(() => validateReceipt({ ...legacyPassingReceipt, schema: 2 }, expected));
});

test('release receipt binds checks, exact ID sets, ordered publisher ZIP hashes, intake comparison and artifact hashes', () => {
  assert.doesNotThrow(() => validateReceipt(receipt(), expected));
  assert.throws(() => validateReceipt(undefined, expected));
  assert.throws(() => validateReceipt({ ...receipt(), commit: 'older' }, expected));
  assert.throws(() => validateReceipt({ ...receipt(), asarSha256: hash('c') }, expected));

  const failed = receipt(); failed.checks.changedFile = false;
  assert.throws(() => validateReceipt(failed, expected));
  const missing = receipt(); delete missing.checks.reopen;
  assert.throws(() => validateReceipt(missing, expected));
  const mismatch = receipt(); mismatch.actualIds.correctedDashboardOpen = ['F01'];
  assert.throws(() => validateReceipt(mismatch, expected));
  const duplicate = receipt(); duplicate.actualIds.correctedDashboardOpen = ['F01', 'F01'];
  assert.throws(() => validateReceipt(duplicate, expected));

  // Publisher ZIP order is order-sensitive (swapping F01/F02 must fail!)
  const outOfOrder = receipt();
  outOfOrder.publisherExport.orderedIds = ['F02', 'F01'];
  assert.throws(() => validateReceipt(outOfOrder, expected));

  // Per-file SHA-256 mismatch or reopened mismatch must fail
  const badEntrySha = receipt();
  badEntrySha.publisherExport.entries[0].actualSha256 = hash('9');
  assert.throws(() => validateReceipt(badEntrySha, expected));
  const badReopenSha = receipt();
  badReopenSha.publisherExport.entries[1].reopenedActualSha256 = hash('9');
  assert.throws(() => validateReceipt(badReopenSha, expected));

  // Stale packagedExeSha256 binding on publisherExport must fail
  const staleExe = receipt();
  staleExe.publisherExport.packagedExeSha256 = hash('f');
  assert.throws(() => validateReceipt(staleExe, expected));

  // Negative partial or changed-file rejection writing partial output must fail
  const wrotePartial = receipt();
  wrotePartial.publisherExport.negativeRejection.partial.partialOutputWritten = true;
  assert.throws(() => validateReceipt(wrotePartial, expected));
  const missedChanged = receipt();
  missedChanged.publisherExport.negativeRejection.changedFile.rejected = false;
  assert.throws(() => validateReceipt(missedChanged, expected));

  // Saved vs reopened intake comparison mismatch or duplicate-on-repeat must fail
  const csvReopenDrift = receipt();
  csvReopenDrift.intakeComparison.csv.reopenedProjectSha256 = hash('f');
  assert.throws(() => validateReceipt(csvReopenDrift, expected));
  const folderDup = receipt();
  folderDup.intakeComparison.folder.duplicateOnRepeat = true;
  assert.throws(() => validateReceipt(folderDup, expected));
  const folderDispatch = receipt();
  folderDispatch.intakeComparison.folder.dispatchNotInferred = false;
  assert.throws(() => validateReceipt(folderDispatch, expected));

  // Stale expectations lacking publisherExport or intakeComparison must fail closed
  assert.throws(() => validateReceipt(receipt(), { ...expected, publisherExport: undefined }));
  assert.throws(() => validateReceipt(receipt(), { ...expected, intakeComparison: undefined }));
});

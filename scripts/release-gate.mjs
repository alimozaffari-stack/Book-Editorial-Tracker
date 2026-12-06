import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export const RECEIPT_SCHEMA_VERSION = 2;

export const requiredChecks = [
  'baseline', 'corrected', 'intake', 'changedFile', 'manualHistory',
  'compilerVerified', 'compilerMismatch', 'csvPositive', 'csvFiltered',
  'csvEmpty', 'reopen', 'idempotence', 'originalUnchanged',
  'legacyCsvIntake', 'folderIntake',
  'publisherZipExport', 'publisherZipReopen',
  'publisherPartialRejected', 'publisherChangedFileRejected',
];

export const requiredSets = [
  'baselineDashboardEligible', 'baselineDashboardOpen', 'baselineChapters',
  'baselineTasksUnclassified', 'baselineTasksIntroduction', 'baselineCompiler',
  'correctedDashboardEligible', 'correctedDashboardOpen', 'correctedChapters',
  'correctedTasksUpdates', 'correctedTasksFeedback', 'correctedTasksIntroduction',
  'correctedCompiler', 'references', 'pending', 'feedbackSent', 'revisions', 'submissions',
];

const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
const sameHash = (a, b) => validHash(a) && validHash(b) && a.toLowerCase() === b.toLowerCase();
const validIsoUtc = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(value) && !Number.isNaN(Date.parse(value));
const validIdList = list => Array.isArray(list)
  && list.length > 0
  && list.every(x => typeof x === 'string' && x.trim().length > 0)
  && new Set(list).size === list.length;

const equalSet = (a, b) => Array.isArray(a) && Array.isArray(b)
  && a.every(x => typeof x === 'string' && x.length > 0)
  && b.every(x => typeof x === 'string' && x.length > 0)
  && new Set(a).size === a.length && new Set(b).size === b.length
  && a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

const equalOrdered = (a, b) => validIdList(a) && validIdList(b)
  && a.length === b.length && a.every((x, i) => x === b[i]);

function validatePublisherExportEvidence(actual, expectedPub, expectedExeSha256, expectedAsarSha256) {
  if (!expectedPub || typeof expectedPub !== 'object') {
    throw new Error('Acceptance expectations are missing publisherExport requirements.');
  }
  if (!actual || typeof actual !== 'object') {
    throw new Error('Acceptance receipt is missing independently inspected publisher ZIP evidence.');
  }
  if (!['software-fixture', 'real-book'].includes(expectedPub.scope) || actual.scope !== expectedPub.scope) {
    throw new Error('Publisher export evidence scope is missing or mismatched.');
  }
  if (!sameHash(actual.snapshotSha256, expectedPub.snapshotSha256)) {
    throw new Error('Publisher export input snapshot SHA-256 is missing or mismatched.');
  }
  if (!sameHash(actual.packagedExeSha256, expectedExeSha256) || !sameHash(actual.packagedAsarSha256, expectedAsarSha256)) {
    throw new Error('Publisher export evidence is not bound to the tested packaged binary hashes.');
  }
  if (!validHash(actual.archiveSha256) || !validHash(actual.reopenedArchiveSha256)) {
    throw new Error('Publisher export archive SHA-256 hashes (initial and reopened) are required.');
  }
  if (!validIsoUtc(actual.inspectedAt)) {
    throw new Error('Publisher export evidence must record a valid UTC inspectedAt timestamp.');
  }
  if (!equalOrdered(actual.orderedIds, expectedPub.orderedIds)) {
    throw new Error('Publisher export orderedIds do not match expected chapter order.');
  }
  if (!equalOrdered(actual.reopenedOrderedIds, expectedPub.orderedIds)) {
    throw new Error('Reopened publisher export orderedIds do not match expected chapter order.');
  }
  if (!Array.isArray(actual.entries) || actual.entries.length !== expectedPub.orderedIds.length) {
    throw new Error('Publisher export per-file inspection entries are missing or incomplete.');
  }
  const seenPaths = new Set();
  const expectedHashes = expectedPub.fileSha256ById;
  if (!expectedHashes || typeof expectedHashes !== 'object') {
    throw new Error('Acceptance expectations are missing publisherExport.fileSha256ById.');
  }
  for (let i = 0; i < expectedPub.orderedIds.length; i++) {
    const expectedId = expectedPub.orderedIds[i];
    const entry = actual.entries[i];
    const expectedSha = expectedHashes[expectedId];
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Publisher export entry at index ${i} is invalid.`);
    }
    if (entry.id !== expectedId) {
      throw new Error(`Publisher export entry order mismatch at index ${i}: expected ${expectedId}, got ${entry.id}.`);
    }
    if (typeof entry.entryPath !== 'string' || !/\.docx$/i.test(entry.entryPath) || seenPaths.has(entry.entryPath.toLowerCase())) {
      throw new Error(`Publisher export entry path is invalid or duplicated for ${expectedId}.`);
    }
    seenPaths.add(entry.entryPath.toLowerCase());
    if (!Number.isInteger(entry.bytes) || entry.bytes <= 0) {
      throw new Error(`Publisher export byte count is invalid for ${expectedId}.`);
    }
    if (!sameHash(entry.expectedSha256, expectedSha)
      || !sameHash(entry.actualSha256, expectedSha)
      || !sameHash(entry.reopenedActualSha256, expectedSha)) {
      throw new Error(`Publisher export SHA-256 verification failed for ${expectedId}.`);
    }
  }
  const neg = actual.negativeRejection;
  const expectedNeg = expectedPub.negativeRejectedIds;
  if (!neg || typeof neg !== 'object' || !expectedNeg || typeof expectedNeg !== 'object') {
    throw new Error('Publisher export negative rejection evidence (partial and changedFile) is required.');
  }
  for (const kind of ['partial', 'changedFile']) {
    const check = neg[kind];
    const expectedIds = expectedNeg[kind];
    if (!check || typeof check !== 'object'
      || check.rejected !== true
      || check.partialOutputWritten !== false
      || !validIdList(expectedIds)
      || !equalSet(check.rejectedIds, expectedIds)) {
      throw new Error(`Publisher export negative rejection failed or incomplete for ${kind}.`);
    }
  }
}

function validateIntakeComparisonEvidence(actual, expectedIntake) {
  if (!expectedIntake || typeof expectedIntake !== 'object') {
    throw new Error('Acceptance expectations are missing intakeComparison requirements.');
  }
  if (!actual || typeof actual !== 'object') {
    throw new Error('Acceptance receipt is missing saved-and-reopened intakeComparison evidence.');
  }

  const csv = actual.csv;
  const expCsv = expectedIntake.csv;
  if (!csv || typeof csv !== 'object' || !expCsv || typeof expCsv !== 'object'
    || !sameHash(csv.inputSha256, expCsv.inputSha256)
    || !sameHash(csv.savedProjectSha256, csv.reopenedProjectSha256)
    || !validIdList(expCsv.expectedIds)
    || !equalSet(csv.savedIds, expCsv.expectedIds)
    || !equalSet(csv.reopenedIds, expCsv.expectedIds)
    || csv.duplicateOnRepeat !== false) {
    throw new Error('Legacy CSV saved-and-reopened intake comparison evidence is missing, stale, or mismatched.');
  }

  const folder = actual.folder;
  const expFolder = expectedIntake.folder;
  if (!folder || typeof folder !== 'object' || !expFolder || typeof expFolder !== 'object'
    || !sameHash(folder.inputManifestSha256, expFolder.inputManifestSha256)
    || !sameHash(folder.savedProjectSha256, folder.reopenedProjectSha256)
    || !validIdList(expFolder.expectedIds)
    || !equalSet(folder.savedIds, expFolder.expectedIds)
    || !equalSet(folder.reopenedIds, expFolder.expectedIds)
    || folder.duplicateOnRepeat !== false
    || folder.dispatchNotInferred !== true) {
    throw new Error('Folder saved-and-reopened intake comparison evidence is missing, stale, or mismatched.');
  }
}

export function validateReceipt(receipt, expected) {
  if (!expected || typeof expected !== 'object' || typeof expected.commit !== 'string' || !expected.commit.trim()) {
    throw new Error('Acceptance expectations are missing or invalid.');
  }
  if (!receipt || receipt.schema !== RECEIPT_SCHEMA_VERSION || receipt.commit !== expected.commit
    || !sameHash(receipt.asarSha256, expected.asarSha256) || !sameHash(receipt.exeSha256, expected.exeSha256)
    || !sameHash(receipt.baselineSha256, expected.baselineSha256) || !sameHash(receipt.correctedSha256, expected.correctedSha256)) {
    throw new Error('Acceptance receipt does not match schema v2, this commit, project copies and packaged binary.');
  }
  if (!receipt.checks || requiredChecks.some(key => receipt.checks[key] !== true)) {
    throw new Error('Acceptance checks are missing or failed.');
  }
  for (const key of requiredSets) {
    if (!equalSet(expected.expectedIds?.[key], receipt.actualIds?.[key])) {
      throw new Error('Acceptance chapter IDs are missing or mismatched: ' + key);
    }
  }
  validatePublisherExportEvidence(receipt.publisherExport, expected.publisherExport, expected.exeSha256, expected.asarSha256);
  validateIntakeComparisonEvidence(receipt.intakeComparison, expected.intakeComparison);
}

export function enforceReleaseGate(packageDirectory) {
  const receiptPath = process.env.BET_ACCEPTANCE_RECEIPT;
  if (!receiptPath) throw new Error('Set BET_ACCEPTANCE_RECEIPT to a private acceptance receipt before making a release.');
  const expectationsPath = process.env.BET_ACCEPTANCE_EXPECTATIONS;
  if (!expectationsPath) throw new Error('Set BET_ACCEPTANCE_EXPECTATIONS to the independently reviewed private expected IDs and project hashes.');
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' }).trim();
  if (dirty) throw new Error('Release source must be committed and clean.');
  execFileSync(
    process.execPath,
    [
      '--test',
      'tests/releaseGate.test.mjs',
      'tests/projectOverview.test.tsx',
      'tests/manuscriptCompiler.test.ts',
      'tests/mainProcessGuards.test.cjs',
      'tests/projectFolderScan.test.ts',
      'tests/recoveryPersistence.test.ts',
    ],
    { stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: '--import=tsx' } },
  );
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  const expectations = JSON.parse(fs.readFileSync(expectationsPath, 'utf8'));
  validateReceipt(receipt, {
    ...expectations,
    commit,
    asarSha256: digest(path.join(packageDirectory, 'resources', 'app.asar')),
    exeSha256: digest(path.join(packageDirectory, 'Book Editorial Tracker.exe')),
  });
}

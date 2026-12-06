import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export const requiredChecks = [
  'baseline', 'corrected', 'intake', 'changedFile', 'manualHistory',
  'compilerVerified', 'compilerMismatch', 'csvPositive', 'csvFiltered',
  'csvEmpty', 'reopen', 'idempotence', 'originalUnchanged',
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
const equalSet = (a, b) => Array.isArray(a) && Array.isArray(b)
  && a.every(x => typeof x === 'string' && x.length > 0)
  && b.every(x => typeof x === 'string' && x.length > 0)
  && new Set(a).size === a.length && new Set(b).size === b.length
  && a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

export function validateReceipt(receipt, expected) {
  if (!receipt || receipt.schema !== 1 || receipt.commit !== expected.commit
    || receipt.asarSha256 !== expected.asarSha256 || receipt.exeSha256 !== expected.exeSha256
    || !validHash(receipt.asarSha256) || !validHash(receipt.exeSha256)
    || !validHash(receipt.baselineSha256) || !validHash(receipt.correctedSha256)
    || receipt.baselineSha256 !== expected.baselineSha256 || receipt.correctedSha256 !== expected.correctedSha256) throw new Error('Acceptance receipt does not match this commit, project copies and packaged binary.');
  if (!receipt.checks || requiredChecks.some(key => receipt.checks[key] !== true)) throw new Error('Acceptance checks are missing or failed.');
  for (const key of requiredSets) {
    if (!equalSet(expected.expectedIds?.[key], receipt.actualIds?.[key])) throw new Error('Acceptance chapter IDs are missing or mismatched: ' + key);
  }
}

export function enforceReleaseGate(packageDirectory) {
  const receiptPath = process.env.BET_ACCEPTANCE_RECEIPT;
  if (!receiptPath) throw new Error('Set BET_ACCEPTANCE_RECEIPT to a private acceptance receipt before making a release.');
  const expectationsPath = process.env.BET_ACCEPTANCE_EXPECTATIONS;
  if (!expectationsPath) throw new Error('Set BET_ACCEPTANCE_EXPECTATIONS to the independently reviewed private expected IDs and project hashes.');
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' }).trim();
  if (dirty) throw new Error('Release source must be committed and clean.');
  execFileSync(process.execPath, ['--test', 'tests/releaseGate.test.mjs', 'tests/projectFolderScan.test.ts', 'tests/recoveryPersistence.test.ts'], { stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: '--import=tsx' } });
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  const expectations = JSON.parse(fs.readFileSync(expectationsPath, 'utf8'));
  validateReceipt(receipt, {
    ...expectations,
    commit,
    asarSha256: digest(path.join(packageDirectory, 'resources', 'app.asar')),
    exeSha256: digest(path.join(packageDirectory, 'Book Editorial Tracker.exe')),
  });
}

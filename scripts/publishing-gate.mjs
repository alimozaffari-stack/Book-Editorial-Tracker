import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { validateReceipt } from './release-gate.mjs';

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => typeof a === 'string' && typeof b === 'string'
  && /^[a-f0-9]{64}$/i.test(a) && /^[a-f0-9]{64}$/i.test(b) && a.toLowerCase() === b.toLowerCase();
const time = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) ? Date.parse(value) : NaN;

export function validatePublishingEvidence({ acceptance, expectations, verification, installation, commit, setupSha256, exeSha256, asarSha256, acceptanceSha256, chromiumNoticesSha256 }) {
  validateReceipt(acceptance, { ...expectations, commit, exeSha256, asarSha256 });
  if (!verification || verification.passed !== true || verification.sourceCommit !== commit
    || !same(verification.installerSha256, setupSha256) || !same(verification.exeSha256, exeSha256)
    || !same(verification.chromiumNoticesSha256, chromiumNoticesSha256)
    || !same(verification.asarSha256, asarSha256) || !Array.isArray(verification.differences)
    || verification.differences.length !== 0 || !Number.isInteger(verification.runtimeFilesChecked)
    || verification.runtimeFilesChecked < 1 || !Number.isFinite(time(verification.verifiedAt))) {
    throw new Error('Installer verification is missing, failed, stale or mismatched.');
  }
  const verifiedAt = time(verification.verifiedAt);
  const installedAt = time(installation?.installedAt);
  const launchedAt = time(installation?.launchedAt);
  if (!installation || installation.schema !== 1 || installation.sourceCommit !== commit
    || installation.installPassed !== true || installation.launchPassed !== true
    || !same(installation.setupSha256, setupSha256)
    || !same(installation.installedExeSha256, exeSha256) || !same(installation.installedAsarSha256, asarSha256)
    || !same(installation.installedChromiumNoticesSha256, chromiumNoticesSha256)
    || !same(installation.acceptanceReceiptSha256, acceptanceSha256)
    || !Number.isFinite(installedAt) || !Number.isFinite(launchedAt)
    || verifiedAt > installedAt || installedAt > launchedAt || launchedAt > Date.now()) {
    throw new Error('Installer install and launch receipt is missing, failed, stale or mismatched.');
  }
}

export function enforcePublishingGate({ setupPath, packageDir, acceptancePath, expectationsPath, verificationPath, installationPath, commit }) {
  const acceptanceBytes = fs.readFileSync(acceptancePath);
  const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  validatePublishingEvidence({
    acceptance: JSON.parse(acceptanceBytes), expectations: readJson(expectationsPath),
    verification: readJson(verificationPath), installation: readJson(installationPath), commit,
    acceptanceSha256: hash(acceptanceBytes), setupSha256: hash(fs.readFileSync(setupPath)),
    exeSha256: hash(fs.readFileSync(`${packageDir}/Book Editorial Tracker.exe`)),
    asarSha256: hash(fs.readFileSync(`${packageDir}/resources/app.asar`)),
    chromiumNoticesSha256: hash(fs.readFileSync(`${packageDir}/LICENSES.chromium.html`)),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [setupPath, packageDir, acceptancePath, expectationsPath, verificationPath, installationPath, logPath] = process.argv.slice(2);
  if (process.argv.length !== 9 || ![setupPath, packageDir, acceptancePath, expectationsPath, verificationPath, installationPath, logPath].every(Boolean)) {
    console.error('Usage: node scripts/publishing-gate.mjs <Setup.exe> <packageDir> <acceptance.json> <expectations.json> <verification.json> <installation.json> <new-log-path>');
    process.exit(1);
  }
  let log;
  try {
    log = fs.openSync(logPath, 'wx');
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    if (execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' }).trim()) throw new Error('Release source must be committed and clean.');
    enforcePublishingGate({ setupPath, packageDir, acceptancePath, expectationsPath, verificationPath, installationPath, commit });
    fs.writeSync(log, `PASS: 1 installer matched, 0 failures\n`);
    console.log('PASS: 1 installer matched, 0 failures');
  } catch (error) {
    if (log !== undefined) fs.writeSync(log, `FAIL: 0 installers matched, 1 failure: ${error.message}\n`);
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
  } finally { if (log !== undefined) fs.closeSync(log); }
}

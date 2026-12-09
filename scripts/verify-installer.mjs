import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import JSZip from 'jszip';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function walkFiles(root, rel = '', out = []) {
  for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const next = rel ? path.join(rel, entry.name) : entry.name;
    if (entry.isDirectory()) walkFiles(root, next, out);
    else if (entry.isFile()) out.push(next.replaceAll('\\', '/'));
    else throw new Error(`Unexpected non-file entry in packaged runtime: ${next}`);
  }
  return out;
}

export async function verifyInstallerAgainstRuntime({ packageDir, installerDir, version }) {
  const nupkgName = `book_editorial_tracker-${version}-full.nupkg`;
  const setupName = `Book Editorial Tracker-${version} Setup.exe`;
  const nupkgPath = path.join(installerDir, nupkgName);
  const setupPath = path.join(installerDir, setupName);
  if (!fs.existsSync(nupkgPath)) throw new Error(`Missing Squirrel package: ${nupkgPath}`);
  if (!fs.existsSync(setupPath)) throw new Error(`Missing Squirrel Setup.exe: ${setupPath}`);

  const archive = await JSZip.loadAsync(fs.readFileSync(nupkgPath));
  const files = walkFiles(packageDir);
  const notices = fs.readFileSync(path.join(packageDir, 'LICENSES.chromium.html'));
  if (!notices.length) throw new Error('Packaged Chromium notices are empty.');
  const differences = [];
  const omittedBySquirrel = [];
  for (const file of files) {
    const entry = archive.file(`lib/net45/${file}`);
    if (!entry) {
      if (file === 'version') omittedBySquirrel.push(file);
      else differences.push(`Missing in nupkg: ${file}`);
      continue;
    }
    const entrySha = sha256(await entry.async('nodebuffer'));
    const diskSha = sha256(fs.readFileSync(path.join(packageDir, file)));
    if (entrySha !== diskSha) differences.push(`Hash mismatch in nupkg: ${file}`);
  }
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const receipt = {
    verifiedAt: new Date().toISOString(),
    sourceCommit: commit,
    version,
    exeSha256: sha256(fs.readFileSync(path.join(packageDir, 'Book Editorial Tracker.exe'))),
    asarSha256: sha256(fs.readFileSync(path.join(packageDir, 'resources', 'app.asar'))),
    installerPath: setupPath,
    installerSha256: sha256(fs.readFileSync(setupPath)),
    nupkgPath,
    nupkgSha256: sha256(fs.readFileSync(nupkgPath)),
    runtimeFilesChecked: files.length,
    chromiumNoticesSha256: sha256(notices),
    omittedBySquirrel,
    differences,
    passed: differences.length === 0,
  };
  if (differences.length > 0) {
    throw new Error(`Installer verification failed (${differences.length} differences): ${differences.join('; ')}`);
  }
  return receipt;
}

if (import.meta.url === `file:///${process.argv[1].replaceAll('\\', '/')}`) {
  const [packageDir, installerDir, version, outputReceiptPath] = process.argv.slice(2);
  if (!packageDir || !installerDir || !version) {
    console.error('Usage: node scripts/verify-installer.mjs <packageDir> <installerDir> <version> [outputReceiptPath]');
    process.exit(1);
  }
  const receipt = await verifyInstallerAgainstRuntime({ packageDir, installerDir, version });
  if (outputReceiptPath) {
    fs.writeFileSync(outputReceiptPath, JSON.stringify(receipt, null, 2));
  }
  console.log(JSON.stringify(receipt, null, 2));
}

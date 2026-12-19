import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { extractFile, listPackage } from '@electron/asar';

test('explicit public app.asar contains runtime files without private configuration or development residue', () => {
  assert.ok(process.env.BET_PUBLIC_ASAR_PATH, 'Set BET_PUBLIC_ASAR_PATH to the exact freshly packaged app.asar.');
  const asarPath = resolve(process.env.BET_PUBLIC_ASAR_PATH);
  assert.equal(existsSync(asarPath), true, 'Expected packaged public archive was not found.');

  const files = listPackage(asarPath);
  assert.equal(files.some(file => /^[\\/]scripts(?:[\\/]|$)/i.test(file) || /^[\\/]\.tmp_[^\\/]+$/i.test(file) || /^[\\/]\.env\.example$/i.test(file)), false, 'Package contains a development helper or temporary file.');
  const hasConfig = files.some(f => f.includes('firebase-applet-config.json'));
  assert.equal(hasConfig, false, 'Public app.asar still contains firebase-applet-config.json as a packaged file.');
  const hasResidue = files.some(file => /(^|[\\/])(?:\.git|\.github|\.codex|\.codex-remote-attachments|\.kilo|user-data|tests|src)(?:[\\/]|$)/i.test(file)
    && !/^[\\/]node_modules[\\/]/i.test(file));
  assert.equal(hasResidue, false, 'Package contains development or user-data residue.');
  assert.equal(files.some(file => /(?:project-file-tokens\.json|\.betp\.json|\.env(?:\.local)?)$/i.test(file)), false);
  const manifest = JSON.parse(extractFile(asarPath, 'package.json').toString('utf8'));
  const expectedManifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.version, expectedManifest.version, 'Package version must match the checked source');
  assert.ok(files.some(file => file.replaceAll('\\', '/') === '/dist/index.html'));
  assert.ok(files.some(file => file.replaceAll('\\', '/') === '/electron/main.cjs'));
  assert.ok(files.some(file => file.replaceAll('\\', '/') === '/node_modules/jszip/package.json'), 'JSZip runtime dependency is required');
  assert.ok(files.some(file => file.replaceAll('\\', '/') === '/node_modules/@xmldom/xmldom/package.json'), 'Word inspection requires the XML parser');
  for (const runtimeFile of ['dist/index.html', 'electron/main.cjs']) {
    const contents = extractFile(asarPath, runtimeFile).toString('utf8');
    assert.equal(/AIza[0-9A-Za-z_-]{35}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(contents), false, 'Runtime contains a restricted credential pattern.');
  }
});

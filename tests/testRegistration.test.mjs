import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = 'tests/publicPackageArchive.test.mjs';

function checkRegistration(files, scripts) {
  const tests = files.filter(file => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file));
  assert.ok(tests.includes(archive), 'Missing archive test on disk');
  assert.equal(scripts['test:package'], 'node --test ' + archive, 'Only the exact archive test belongs in test:package');
  const args = scripts.test.trim().split(/\s+/);
  assert.deepEqual(args.splice(0, 4), ['node', '--import', 'tsx', '--test']);
  const expected = new Set(tests.filter(file => file !== archive));
  const seen = new Set();
  for (const file of args) {
    assert.ok(expected.has(file), 'Unexpected or stale npm test entry: ' + file);
    assert.ok(!seen.has(file), 'Duplicate npm test entry: ' + file);
    seen.add(file);
  }
  const missing = [...expected].filter(file => !seen.has(file));
  assert.equal(missing.length, 0, 'Missing from npm test: ' + missing.join(', '));
}

test('npm test covers every source test exactly once and keeps the archive gate separate', () => {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const files = readdirSync(join(root, 'tests'), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
  checkRegistration(files, scripts);
});

test('nested tests are mandatory, helpers are excluded and the two suites cannot overlap', () => {
  const nested = 'tests/nested/example.test.tsx';
  const files = [archive, 'tests/example.test.cjs', nested, 'tests/nested/helper.ts'];
  const scripts = { test: 'node --import tsx --test tests/example.test.cjs', 'test:package': 'node --test ' + archive };
  const check = (...extra) => checkRegistration(files, { ...scripts, test: [scripts.test, ...extra].join(' ') });
  assert.throws(() => check(), /Missing from npm test: tests\/nested\/example/);
  check(nested);
  assert.throws(() => check(nested, nested), /Duplicate npm test entry/);
  assert.throws(() => check(nested, 'tests/removed.test.ts'), /stale npm test entry/);
  assert.throws(() => check(nested, archive), /Unexpected/);
  assert.throws(() => checkRegistration(files, { ...scripts, 'test:package': 'node --test ' + nested }), /exact archive test/);
});

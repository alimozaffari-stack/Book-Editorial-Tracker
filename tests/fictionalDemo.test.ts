import assert from 'node:assert/strict';
import test from 'node:test';
import { initialData } from '../src/data/initialData';
test('demo chapters are fictional examples with reserved email addresses', () => {
  assert.equal(initialData.length, 3);
  assert.deepEqual(initialData.map(c => c.contributorName), ['Alex Example', 'Morgan Example', 'Taylor Example']);
  assert.ok(initialData.every(c => c.contributorEmail.endsWith('@example.com')));
  assert.ok(initialData.every(c => !c.folderUrl && !c.feedbackLink));
});

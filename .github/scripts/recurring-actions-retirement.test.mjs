import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const manifest = JSON.parse(readFileSync(root + '.github/recurring-actions-retirement.json', 'utf8'));

test('retired recurring workflows cannot be dispatched or scheduled', () => {
  assert.ok(manifest.deleted_workflows.length > 0);
  for (const path of manifest.deleted_workflows) {
    assert.equal(existsSync(root + path), false, path);
  }
  for (const path of manifest.retained_mixed_workflows) {
    assert.equal(existsSync(root + path), true, path);
  }
});

test('retirement records the approved validation mode without claiming all natural cadences ran', () => {
  assert.match(manifest.restore_from_commit, /^[a-f0-9]{40}$/);
  assert.equal(manifest.status, 'validated_for_retirement');
  assert.equal(manifest.owner, 'property-web');
  assert.equal(manifest.validation_mode, 'isolated-calendar-and-production-samples');
  assert.ok(manifest.merge_requirements.some(rule => rule.includes('not a claim')));
  assert.match(manifest.validation_reference, /retirement-validation-2026-10-19/);
  assert.ok(manifest.rollback.some(rule => rule.includes('ownership variable alone')));
});

test('web ownership checks stay in existing CI without retired metadata callers', () => {
  assert.equal(existsSync(root + '.github/workflows/add-to-project.yml'), false);
  assert.equal(existsSync(root + '.github/workflows/validate-issue-ownership.yml'), false);
  assert.match(
    readFileSync(root + '.github/workflows/ci.yml', 'utf8'),
    /name: Keep retired issue workflows absent/,
  );
});

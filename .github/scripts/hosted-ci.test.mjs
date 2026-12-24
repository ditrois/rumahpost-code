import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const ci = readFileSync(new URL('.github/workflows/ci.yml', root), 'utf8');

test('public CI stays on four hosted read-only jobs with pinned actions', () => {
  assert.equal((ci.match(/runs-on: ubuntu-latest/g) ?? []).length, 4);
  assert.match(ci, /permissions:\n  contents: read/);
  assert.doesNotMatch(ci, /self-hosted|ditrois-ci-ovh|ubuntu-slim|secrets\.|pull_request_target|issues: write/);
  for (const line of ci.split('\n').filter(line => /uses:/.test(line))) {
    assert.match(line, /@[a-f0-9]{40}\s*$/);
  }
  assert.equal((ci.match(/persist-credentials: false/g) ?? []).length, 3);
});

test('lint, types, full audit, database integrations, browsers and final gate remain required', () => {
  for (const command of ['npm ci', 'npm audit', 'npx prisma generate',
    'npx prisma migrate deploy', 'npm run lint', 'npm run typecheck',
    'npm run test', 'npm run test:e2e', 'npx playwright install --with-deps chromium']) {
    assert.ok(ci.includes(`run: ${command}\n`), command);
  }
  assert.equal((ci.match(/image: postgres:16-alpine/g) ?? []).length, 2);
  assert.match(ci, /needs: \[changes, lint-typecheck-test, e2e\]/);
  assert.match(ci, /node --test .github\/scripts\/hosted-ci.test.mjs .github\/scripts\/recurring-actions-retirement.test.mjs/);
  assert.doesNotMatch(ci, /continue-on-error|--legacy-peer-deps|--force|--omit=|--audit-level|SUBSCRIPTION_ENFORCEMENT: off/);
});

test('publication cannot silently modify production build lifecycle or existing cron', () => {
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  assert.equal(pkg.scripts.prebuild, 'prisma migrate deploy');
  assert.equal(pkg.scripts.build, 'next build');
  const vercel = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8'));
  assert.deepEqual(vercel.crons, [
    {path: '/api/cron/subscriptions', schedule: '0 18 * * *'},
    {path: '/api/jobs/process', schedule: '30 18 * * *'},
    {path: '/api/cron/generate-slots', schedule: '0 * * * *'},
    {path: '/api/jobs/slots', schedule: '*/5 * * * *'},
  ]);
  assert.doesNotMatch(ci, /railway|vercel deploy|wrangler|ssh |git push/);
});

test('Node-only workbook imports stay external with the native renderer dependencies', () => {
  const config = readFileSync(new URL('next.config.ts', root), 'utf8');
  assert.match(config, /serverExternalPackages: \["ffmpeg-static", "ffprobe-static", "@napi-rs\/canvas", "exceljs"\]/);
});


test('repository documentation links public code and the private issue tracker without copying private content', () => {
  const readme = readFileSync(new URL('README.md', root), 'utf8');
  assert.match(readme, /\[Public application source and code PRs\]\(https:\/\/github\.com\/ditrois\/rumahpost-code\)/);
  assert.match(readme, /\[Private issue tracker and internal documents\]\(https:\/\/github\.com\/ditrois\/rumahpost\)/);
  assert.match(readme, /without a submodule or automatic code mirror/);
  assert.match(readme, /do not copy them into public PRs or CI artifacts/);
});

test('documentation cleanup cannot be mistaken for production cutover approval', () => {
  const readme = readFileSync(new URL('README.md', root), 'utf8');
  assert.match(readme, /This public repository is NOT connected to production\./);
  assert.match(readme, /Do not merge\nthe private cleanup until the old provider source is confirmed detached/);
  assert.match(readme, /Both repository names remain unchanged\./);
});

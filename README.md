# RumahPost — public application code

Canonical public code and pull requests for the RumahPost property marketplace,
agent/admin dashboard, import/sync tools and scheduled social-content pipeline.
Next.js 16, React 19, Auth.js, Prisma 6 and PostgreSQL.

This repository has independent reviewed history. Private issues, internal
documents, screenshots and original commits remain in the private tracker.

## Repository responsibilities

- [Public application source and code PRs](https://github.com/ditrois/rumahpost-code).
- [Private issue tracker and internal documents](https://github.com/ditrois/rumahpost)
  (requires authorized private-repository access).

Keep internal documents, screenshots, operational records and credentials in the
private tracker; do not copy them into public PRs or CI artifacts. The README links
connect the repositories without a submodule or automatic code mirror.

The private cleanup is preparation only, not a production cutover. Do not merge
the private cleanup until the old provider source is confirmed detached and the
replacement deployment, backup/rollback and single scheduler/worker are verified.
Both repository names remain unchanged.

## Local setup

Use Node 24.15+ (24 LTS) and npm 12.2.3:

```sh
npm install --global npm@12.2.3
cp .env.example .env
docker compose up -d postgres
npm ci
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

Use only a disposable local database. Migrations, seed, tests and import/backfill
scripts write data; never give them production credentials. Default seed accounts
are synthetic local examples, not production credentials. Leave third-party
credentials blank or use the local mocks documented in the example/config.
Only explicitly pinned dependency install scripts are approved by `allowScripts`.

## Validation

```sh
npm run lint
npm run typecheck
npm run test
npm audit
node --test .github/scripts/hosted-ci.test.mjs .github/scripts/recurring-actions-retirement.test.mjs
npx playwright install chromium
CI=1 npm run test:e2e
```

Integration tests require PostgreSQL and real local FFmpeg/FFprobe binaries.
The browser suite builds the app and tests it using synthetic data, local Zernio
mocks and intercepted Cloudinary requests. Do not use real provider keys for tests.
CI uses standard GitHub-hosted Ubuntu, disposable PostgreSQL, SHA-pinned actions,
read-only permissions and no production secrets. All application/browser tests,
lint, type checking, full dependency audit and final gate are retained.

## Deployment boundary

This public repository is NOT connected to production. The existing deployment
connection/source remains unchanged in the private repository. Do not add an
automatic mirror, change a provider Git connection, run a production migration,
or activate the example cron configuration without separate explicit approval.
The original prebuild lifecycle and cron file are preserved, not executed here.
In particular, `npm run build` runs Prisma migrations before building: use only
the disposable local database when validating a build.

Public visibility does not grant a new license to brand, audio, image or other
assets. Existing ownership and third-party license restrictions remain in effect.
The bundled font license is retained under assets/fonts/LICENSE.

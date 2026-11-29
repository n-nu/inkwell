# Workshop 21: Continuous Deployment, Monitoring, and Performance Verification

## Overview

Workshop 21 requires continuous deployment to staging, a manually controlled
production promotion, hourly uptime monitoring, and staging-only load and
stress verification for the Inkwell application. This report records repository
implementation and the verification that could be completed safely with the
available GitHub and Render evidence.

## Implementation

- GitHub Actions builds and tests the application and publishes a SHA-tagged
  Docker image after successful pushes to `main`.
- The staging workflow runs after successful `CI` push runs, deploys the
  matching commit SHA, waits for `/api/health`, and runs smoke and informational
  k6 checks.
- The production workflow is manual and requires a full SHA that was successful
  in the staging workflow.
- Render Blueprint configuration declares separate staging and production web
  services and one `inkwell-db` PostgreSQL database.
- The uptime workflow checks staging once per hour and supports manual runs.
- k6 scripts implement staged read-only feed requests for load and stress
  testing.

## Verification

| Requirement | Status | Evidence |
|---|---|---|
| Render Blueprint | PARTIAL | `render.yaml` declares staging, production, and shared `inkwell-db`; live Blueprint application and service URLs were not fully independently verified. |
| Staging deployment | PASS | Deployment run `46304896174` passed for merge SHA `d358c8f98f4478ae244b4400c1beb826d7406a4b`, including readiness and smoke checks. |
| Production deployment configuration | PARTIAL | `cd-production.yml` is manual and validates a full SHA and successful staging run. `PRODUCTION_URL` is configured, but the production deploy hook secret is absent. |
| Automated staging CD | PASS | Merge commit `d358c8f` passed CI and automatically triggered successful staging run `46304896174`. |
| Manual production CD | CONFIGURED, NOT EXECUTED | The workflow and production URL are configured, but the production deploy hook is missing. No production promotion was authorized or executed. |
| Uptime monitoring | PASS | Manual run `46302399521` passed and returned `{"status":"ok","service":"inkwell-api"}`. The workflow is scheduled hourly and uses `STAGING_URL`. |
| k6 load test | PASS | Local test: 520 requests, p95 431.56 ms. Post-deploy workflow test: 560 requests, 18.012 req/s, average 91.47 ms, p95 267.29 ms, 0% HTTP failures. |
| k6 stress test | BLOCKED | The staging and production services share `inkwell-db`, and stress at 300 VUs could affect the shared environment. The read-only script was not executed. |
| Frontend deployment | PARTIAL | Frontend and direct staging API are available, but existing deployment testing found `/api/*` and SPA fallback routing defects. See `DEPLOYMENT-TEST-REPORT.md`. |

## GitHub and Render Configuration

The repository variables are configured:

- `STAGING_URL`: `https://inkwell-staging-evh1.onrender.com`
- `PRODUCTION_URL`: `https://inkwell-production-lsaq.onrender.com`

Both `staging` and `production` GitHub environments exist. The
`RENDER_DEPLOY_HOOK` environment secret is present in `staging`.

The following remain unavailable:

- `RENDER_DEPLOY_HOOK` in the `production` environment.
- Verification of live Render deploy-hook configuration.

No deploy-hook values were retrieved or printed.

## Problems Encountered

The earlier staging deployment run failed in configuration validation because
the staging environment configuration was initially incomplete. Both repository
variables now exist, the staging `RENDER_DEPLOY_HOOK` is present, and the
uptime workflow was manually rerun successfully. After merging PR `#7`, CI
passed and staging deployment run `46304896174` passed for merge SHA
`d358c8f98f4478ae244b4400c1beb826d7406a4b`.

The previous deployment test established live routing issues: browser requests
from the frontend to `/api/*` are redirected instead of rewritten, and direct
SPA routes are redirected to `index.html`. These issues are deployment
configuration problems outside the scope of the requested application
redesign.

The server dependency audit reports 18 moderate vulnerabilities in the Jest
dependency tree. These were not upgraded because they require a breaking Jest
change and are unrelated to the Workshop 21 infrastructure work.

## Remaining Limitations

- Production deployment was not executed without explicit authorization.
- Production promotion cannot complete until the production
  `RENDER_DEPLOY_HOOK` is added.
- The stress test was not executed because staging and production share
  `inkwell-db` and the 300-VU free-tier test could degrade shared resources.
- Frontend route rewrites require correction and verification in Render.
- Deployment revisions could not be mapped to the live frontend and API
  independently.

## Test Results

Actual commands and outcomes:

- `docker build -t inkwell-workshop21-check ./server` — passed.
- `npm.cmd test` from `server/` — 5 suites passed, 28 tests passed.
- `npx.cmd vitest run` from `client/` — 2 files passed, 2 tests passed.
- `npm.cmd run build` from `client/` — passed.
- Server `npm.cmd audit --audit-level=high` — failed with 18 moderate Jest
  dependency vulnerabilities.
- Client `npm.cmd audit --audit-level=high` — passed with 0 vulnerabilities.
- Live staging `GET /api/health` — 200, expected JSON.
- Live staging `GET /api/posts?page=1` — 200, empty posts array.
- Live production `GET /api/health` — 200, expected JSON.
- Live production `GET /api/posts?page=1` — 200, empty posts array.
- Local k6 load test against staging — passed with p95 431.56 ms.
- Automated k6 load test in staging deployment run `46304896174` — passed with
  560 requests, 18.012 req/s, average 91.47 ms, p95 267.29 ms, and 0% HTTP
  failures.

The latest successful CI run was
`46102054086` for SHA `5c115bb16d5c6d4bb9a49630d03642d7d0227546`; all CI jobs,
including Docker image publication, passed.

## Submission Evidence

- Staging deployment run: https://github.com/n-nu/inkwell/actions/runs/46102283502
- Successful CI run: https://github.com/n-nu/inkwell/actions/runs/46102054086
- Manual uptime run: https://github.com/n-nu/inkwell/actions/runs/46302399521
- Merged verification PR: https://github.com/n-nu/inkwell/pull/7
- Post-merge CI run: https://github.com/n-nu/inkwell/actions/runs/46304650276
- Successful staging deployment: https://github.com/n-nu/inkwell/actions/runs/46304896174
- Staging API: https://inkwell-staging-evh1.onrender.com
- Frontend: https://inkwell-client-lapp.onrender.com
- Existing deployment report: `DEPLOYMENT-TEST-REPORT.md`

Final git history:

```text
d358c8f Merge pull request #7 from n-nu/feature/workshop21-verification
2644430 docs: finalize Workshop 21 deployment verification
5c115bb Merge pull request #6 from n-nu/chore/cd-workflows
13fe67b fix(deps): override vulnerable Effect transitive dependency
168c76e chore(cd): remove trailing blank lines from Workshop 21 files
d638753 chore(cd): add staging and production deploy workflows, load tests and uptime check (Lecture 21)
78e20c3 chore(cd): add Render Blueprint for staging, production and database (Lecture 21)
```

The full final 15-commit log was collected from Git.

## Conclusion

**PARTIALLY COMPLETE**

The repository implementation, CI, uptime monitoring, staging and production
endpoint verification, load test, Docker build, and quality checks have
supporting evidence. The production deploy hook remains an external blocker,
and production promotion and the 300-VU stress test were safely not executed.

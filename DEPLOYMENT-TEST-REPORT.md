# Render deployment verification

## Environment

- Test date: 2026-11-29; final run started at 19:28:26 UTC.
- Frontend: https://inkwell-client-lapp.onrender.com
- Staging API: https://inkwell-staging-evh1.onrender.com
- Local repository commit inspected: `5c115bb16d5c6d4bb9a49630d03642d7d0227546`.
  The deployed frontend and API revisions were not independently identifiable;
  this is not a claim that they match the local commit. The Blueprint pins an
  image tag, but the live image was not verified.
- Chromium 156.0.8078.4; Playwright 1.64.1; Windows.
- No local server, database, API mocks, production endpoint, or authentication
  bypass was used.

## Safety and scope

The checked-in [Render Blueprint](./render.yaml) specifies the same
`inkwell-db` for staging and production. The live database configuration was
not independently verified. Therefore the account creation and publishing
journey was skipped; no test account or post was created or deleted. The
unauthenticated publishing checks sent an empty object, without an author,
title, or body, and cannot create a valid post under the inspected application
validation. No credentials or existing records were used.

The isolated deployment suite defaults to the two staging URLs above, accepts
`DEPLOYMENT_FRONTEND_URL` and `DEPLOYMENT_API_URL`, and rejects other origins.
It skips the authenticated journey unless `DEPLOYMENT_ALLOW_WRITES=confirmed`
is set. Set that flag **only after independently establishing isolation or
obtaining explicit authorization for shared-database writes**. The registration
route and labels in the gated journey are provisional: the inspected frontend
has no registration UI, so they must be reconciled with the actual UI before
that journey can be completed.

Run from the repository root with:

```powershell
npx.cmd playwright test --config playwright.deployment.config.js
```

The separate configuration does not start local servers. It uses one Chromium
worker, 90-second navigation/request allowances, at most two attempts for
transient direct GET failures, and screenshots and traces on failure. Automatic
test retries are disabled to avoid repeat writes. Local test discovery excludes
the deployment suite. Failure traces and screenshots are retained under
`test-results/deployment`; the HTML report is under
`playwright-report/deployment`. Those ignored artifacts can contain form input
and session data: restrict access and do not publish them without review.

## Results

Final command: `npx.cmd playwright test --config playwright.deployment.config.js`
— **failed**, 91.087 seconds. Of 17 discovered tests, 10 executed:
**3 passed, 7 failed, 7 skipped**. This includes separate checks for direct API
and frontend routing. There were no automatic test retries.

| Test | Status | Notes |
|---|---|---|
| Frontend availability | FAIL | Navigation and Feed heading appeared, but the feed request was redirected cross-origin and blocked by CORS; the feed showed an error. |
| API health | FAIL | Direct staging API returned 200 and the expected JSON. The frontend URL returned 301 to the staging origin, not a same-origin rewrite. Following the redirect yields the expected JSON but does not establish a working browser proxy. |
| Database connectivity | PASS | Direct `GET /api/posts?page=1` returned 200, valid expected JSON, and an empty `posts` array. This does not establish database isolation. |
| Registration | SKIP | Record creation blocked by shared-database risk. A separate read-only registration-interface prerequisite failed: no registration form was observed. |
| Login | SKIP | New-account login depends on the blocked registration. Invalid-credential UI behavior was exercised separately and failed. |
| Publishing | SKIP | Requires the blocked registration/login and authorization for writes. |
| Post persistence | SKIP | No test post was created. |
| Authentication persistence | SKIP | No test account/session was created. |
| Authorization | FAIL | Direct API rejected an unauthenticated empty publish request with 401 `UNAUTHENTICATED`; the frontend API URL returned 301 rather than forwarding the 401. This is a routing failure, not evidence that the staging API accepted an unauthorized write. |
| Error handling | FAIL | Invalid login showed a generic network error instead of the expected credential error; an unknown route showed no not-found message. Registration-field validation was skipped because no form was available; authenticated post-field validation was gated. |

### HTTP and browser evidence

- Direct `GET /api/health`: 200, `{"status":"ok","service":"inkwell-api"}`.
- Frontend `GET /api/health`: 301 to the staging API; a redirect-following
  client subsequently receives the expected 200 JSON. This is a redirect, not
  proof of a functioning same-origin rewrite.
- Direct `GET /api/posts?page=1`: 200,
  `{"posts":[],"hasMore":false,"page":1}`.
- Frontend `GET /api/posts?page=1`: 301 to the staging origin; Chromium reported
  `net::ERR_FAILED`, with a console error that the redirected response lacked
  `Access-Control-Allow-Origin`. Another console error reported the failed
  resource. The final availability test recorded no uncaught page errors.
- Direct `POST /api/posts` with empty JSON and no session: 401
  `UNAUTHENTICATED`. The corresponding frontend request returned 301 without
  following redirects.
- Direct frontend navigation to `/login` and `/write`: 301 to `/index.html`.
  Client-side navigation from the home page can display the login and editor.
- Invalid-login submission through client-side navigation showed
  `Something went wrong. Please try again.` rather than the credential error.
- The final run's machine-readable results and per-test traces are retained in
  the ignored Playwright output directories. An earlier run also reproduced
  the CORS failure; one intermediate run experienced a delayed feed request.

## Confirmed defects

### 1. API redirect breaks the browser feed and API integration

- **Severity:** High; deployment configuration.
- **Reproduce:** Open the frontend and wait for the feed; inspect the
  `/api/posts?page=1` network request. Alternatively request the frontend
  `/api/health` with redirects disabled.
- **Expected:** Same-origin `/api/*` requests are rewritten to staging and
  return the API response to the browser.
- **Actual:** The frontend returns 301 to the staging API. Chromium blocks the
  cross-origin feed request because the response lacks the CORS allow-origin
  header; the feed shows an error. POST to the frontend API also returns 301.
- **Evidence:** Availability, B2, and I2 failures; direct health and posts
  passed. See the HTTP and browser evidence above.
- **Likely cause:** The deployed API rule is acting as a redirect rather than
  the required rewrite. The Render dashboard configuration was not inspected.

### 2. Direct application routes lose their paths

- **Severity:** High; deployment configuration.
- **Reproduce:** Open or refresh `/login` or `/write` directly.
- **Expected:** The requested route remains in the URL and its page renders.
- **Actual:** HTTP 301 redirects to `/index.html`, leaving the app's main area
  blank. Navigation using the app's links works.
- **Evidence:** J0 failure and independent response headers for both routes.
- **Likely cause:** The static-site fallback is a redirect rather than a
  rewrite preserving the browser URL. The live rule itself was not inspected.

### 3. Registration interface is unavailable

- **Severity:** High for the requested new-user workflow; application/UI gap.
- **Reproduce:** Inspect the frontend navigation and navigate client-side to
  `/register`.
- **Expected:** A user can access and complete registration through the UI.
- **Actual:** No registration link or form was observed; the registration
  prerequisite failed. The inspected `App.jsx` defines only feed, login, and
  editor routes. The deployed revision is not independently known.
- **Evidence:** Registration prerequisite screenshot and trace. Account
  creation was not attempted.

### 4. Unknown routes provide no useful not-found response

- **Severity:** Low; deployment/application routing.
- **Reproduce:** Navigate directly to a nonexistent frontend path.
- **Expected:** HTTP 404 or a visible not-found message.
- **Actual:** The browser reaches `/index.html` and displays an empty main area,
  without a not-found message.
- **Evidence:** J3 failure screenshot and trace.
- **Likely cause:** The redirect described above, together with the inspected
  frontend's lack of a catch-all route; the live configuration was not
  independently inspected.

## Final assessment

**FAIL:** Confirmed deployment routing defects prevent the feed and direct
navigation from working correctly, and the required registration UI is absent.
The authenticated journey remains unverified because writes were not
authorized against a potentially shared database.

Recommended next steps:

1. Correct and verify the Render API and SPA rewrite rules, then rerun the
   read-only checks.
2. Provide the registration UI and reconcile the gated test with its real
   route and selectors.
3. Establish an isolated staging database or explicitly authorize test writes;
   then run the gated authenticated journey and inspect its retained artifacts
   privately.

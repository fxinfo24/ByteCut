# ByteCut Implementation Status

**Last updated:** 2026-12-11

## Project status

**Overall:** Core local-first project persistence, provider cost controls,
review gates, API pairing, and upload path protections are implemented and
covered by automated checks. The app builds, its automated tests pass, and
the current Docker container was recreated and is healthy. The live OpenRouter
catalog contains the requested free model; one short generation returned
content at provider-reported cost `$0`. The browser still requires local
pairing before it loads the model selector.

- Architecture: React/Vite + Express + SQLite for a single-user local app.
- Browser URL: `http://localhost:5173`; local API URL:
  `http://localhost:8795`.
- Docker Compose binds published ports to loopback and stores application
  data in the persistent `bytecut-data` volume.
- Local API calls require pairing with a private access token. This is a
  local single-user boundary, not hosted identity or multi-user authorization.
- SQLite persistence covers projects, deduplicated revisions, assets,
  comments, approvals, exports, sources, quality reports, pipeline runs,
  model usage, blind evaluations, and analytics snapshots.
- OpenRouter provider calls use retries/fallbacks, normalized usage, pricing
  preflight, retry budget reservation, and provider-reported cost checks.
  The local ignored `.env` contains the user-provided key and a `$0.00`
  per-generation ceiling; no credential value is recorded here.
- OAuth refresh tokens are persisted locally with owner-only permissions, but
  are not encrypted at rest.
- The requested `nvidia/nemotron-3-ultra-550b-a55b:free` model is preferred
  when it is returned by the live OpenRouter catalog. The current live catalog
  listed 14 free text models, including this model; a minimal generation
  succeeded with reported cost `$0`.
- PostgreSQL remains migration groundwork; the app runtime remains SQLite.
- External provider/OAuth workflows and the full depth of collaboration,
  profile, and timeline editing still need live or UI-level validation.
- A local `main` branch and `origin` remote are now initialized. GitHub reports
  the supplied repository is empty; the first commit/push is still pending
  staged-file review and confirmation that credentials/generated files are
  excluded.

## Scope and source of truth

[ByteCut Codebase Analysis](./ByteCut%20Codebase%20Analysis.md) is the
repository-specific architecture and gap analysis. It replaces the mistakenly
named ARTEX reference. Its baseline checklist is historical; this status
tracker records current implementation state.

No separate external `ARTEX Codebase Analysis.md` was available in the
repository. Historical analysis statements that described missing API
authentication or in-memory-only YouTube token storage are now outdated:
local API pairing and local refresh-token persistence have been added.
Neither constitutes production multi-user authentication or encrypted secret
storage.

The initial GitHub push intentionally excludes local
`docs/reference/Skills Auditor.md` because it is unrelated, and the local
`examples/nice-person-personality/` folder because it contains long source
transcripts and derived material whose redistribution rights are unverified.
The files remain on disk; the README uses a user-supplied source path instead.

## Task tracker

| ID | Task | Status | Files changed | Validation | Notes |
|---|---|---|---|---|---|
| AUTH-01 | Protect local API with browser pairing | Completed | `apps/web/lib/local-auth.js`, `apps/web/server.js`, `apps/web/src/App.tsx`, `apps/web/.env.example` | API integration and unit tests | Private on-disk token, 12-hour HttpOnly cookie, local Host/Origin checks |
| UPLOAD-01 | Confine and stream YouTube video uploads | Completed | `apps/web/lib/youtube-assets.js`, `apps/web/server.js`, `apps/web/src/App.tsx` | Upload/API and path confinement tests | Uploads reference managed asset IDs, not arbitrary local paths |
| QUALITY-01 | Link claims to evidence and keep audit conservative | Completed | `apps/web/lib/quality.js`, `apps/web/test/quality.test.js` | Focused quality tests | Only exact verified claim-linked sources suppress flags |
| PIPE-01 | Validate stages and require preceding approvals | Completed | `apps/web/lib/pipeline.js`, `apps/web/server.js`, `apps/web/test/pipeline.test.js` | Unit and API tests | Unknown or malformed stages fail; export requires current quality approval |
| PERSIST-01 | Deduplicate revisions and rehydrate project/export state | Completed | `apps/web/server.js`, `apps/web/src/App.tsx`, `apps/web/test/server-security.test.js` | SQLite API regression tests | Unchanged autosaves do not add duplicate revisions |
| MEDIA-01 | Route media requests by kind and validate options | Completed | `apps/web/lib/media.js`, `apps/web/server.js`, `apps/web/test/media.test.js` | Unit tests | No cross-kind fallback; client options cannot override validated prompt/kind |
| EXPORT-01 | Validate export records and approval prerequisites | Completed | `apps/web/server.js`, `apps/web/src/App.tsx`, `apps/web/test/server-security.test.js` | API integration tests | Server records browser artifact metadata; does not accept arbitrary output paths |
| PROVIDER-01 | Enforce provider cost ceiling and surface invalid/empty output | Completed | `apps/web/lib/provider.js`, `apps/web/server.js`, provider/security tests | Unit, integration, and live generation checks | `$0` ceiling verified; empty content now fails/retries/falls back instead of returning success |
| MODEL-01 | Prefer requested free model when catalog contains it | Partially completed | `apps/web/src/App.tsx` | Live free-model catalog; TypeScript/Vite build | Catalog has the model and UI selects it by default, but browser selection remains behind the pairing screen until the user pairs |
| SETUP-01 | Build local browser preview and secret configuration | Completed | `apps/web/Dockerfile`, `apps/web/compose.yml`, `apps/web/vite.config.ts`, `.dockerignore`, `.env.example` | Docker build/start; HTTP and token-path checks | Container healthy; browser returns 200; `/.bytecut/access-token` returns 403 |
| DOC-01 | Keep user guide, README, analysis, and status aligned | Completed | `UserGuide.md`, `README.md`, `ByteCut Codebase Analysis.md`, `STATUS.md`, `apps/web/src/App.tsx`, `apps/web/src/App.css` | Documentation cross-check; browser inspection | Unlock screen and docs explain how to retrieve the token locally; secret is not printed into app UI or chat |
| COLLAB-01 | Provide comments, approvals, profiles, and review data UI | Partially completed | `apps/web/src/App.tsx`, `apps/web/src/App.css`, `apps/web/server.js` | Build and API smoke tests | Local workflows exist; comprehensive collaboration and profile editing UX remain |
| TIMELINE-01 | Provide timeline and caption editing | Partially completed | `apps/web/src/App.tsx`, `apps/web/server.js` | Build/API checks | JSON-backed timeline/caption support exists; polished interactive editor remains |
| INTEGRATION-01 | Validate TTS, image/video, and YouTube integrations | Partially completed | `apps/web/server.js`, `apps/web/lib/integrations.js`, `apps/web/lib/media.js` | Unit tests and missing-config responses | Credentials and live provider/account validation remain |
| ANALYTICS-01 | Ingest real YouTube CTR/watch-time data | Partially completed | `apps/web/server.js`, analytics schema/UI | Schema/API checks | Snapshot data model exists; live OAuth-backed ingestion is unverified |
| PG-01 | Move hosted runtime and data from SQLite to PostgreSQL | Deferred | PostgreSQL schema/migration files | Migration-only validation previously recorded | Requires persistence abstraction, verified transfer, rollback, and backup plan |
| GIT-01 | Establish remote history, commit, and push to `main` | In progress | `.gitignore`, README/docs exclusions | Remote inspection and staged-file checks | Local `main`/`origin` initialized; remote empty; commit and push pending final review |

## Implementation plan and dependencies

The implementation was ordered around correctness and data safety:

1. Protect local APIs and prevent arbitrary file access before enabling upload.
2. Correct claim/evidence linkage and enforce structured stage validation.
3. Make project saves idempotent and require current review approval for export.
4. Route media safely and report provider pricing lookup failures explicitly.
5. Verify UI behavior, then synchronize docs and inspect GitHub history.

Hosted PostgreSQL migration is independent of the local hardening work, but
should follow a deliberate architecture/data-transfer plan rather than a
connection-string switch. External integration tests depend on user-owned
provider credentials and authorization.

## Detailed implementation log

### Local API pairing and origin/host checks

- **Problem:** Project and integration APIs could be called without a
  browser/session authorization boundary.
- **Change:** Added a persistent private pairing token, token comparison,
  session endpoints, an HttpOnly/SameSite=Lax cookie scoped to `/api`, and
  middleware enforcing the configured local browser origin and loopback host.
  The UI provides a pairing screen and sign-out control.
- **Storage:** The token is generated in `BYTECUT_DATA_DIR/access-token` with
  owner-only permissions unless an explicit environment token is configured.
  In Docker the directory is `/app/.bytecut`; natively it defaults to
  `apps/web/.bytecut`.
- **Compatibility:** Existing local API routes now require pairing; scripts
  calling protected APIs must first obtain a session cookie. The unauthenticated
  status endpoint exposes configuration state, not secret values.
- **Files:** `apps/web/lib/local-auth.js`, `apps/web/server.js`,
  `apps/web/src/App.tsx`, `apps/web/src/App.css`, `apps/web/.env.example`.
- **Validation:** Unit tests cover token persistence/mode, cookie flags,
  comparisons, host/origin rejection, and unauthenticated API rejection.

### Upload confinement and media routing

- **Problem:** YouTube upload accepted arbitrary server-side paths and media
  options could select an unintended provider or override validated data.
- **Change:** Uploads are streamed to ByteCut-managed assets, validated for
  real-path containment, supported media type, and configured size, then
  addressed by asset ID. Media selection is based on validated kind, with
  allowlisted options and no silent cross-provider fallback.
- **Files:** `apps/web/lib/youtube-assets.js`, `apps/web/lib/media.js`,
  `apps/web/server.js`, `apps/web/src/App.tsx`.
- **Validation:** Tests cover streaming into managed assets, traversal and
  symlink escape rejection, type restrictions, kind routing, and invalid
  options.

### Evidence-aware quality checks and stage gates

- **Problem:** Unrelated sources could suppress unsupported-claim flags, and
  malformed or unreviewed stages could progress toward export.
- **Change:** A claim is suppressed only by an exact verified source linked
  to that claim. Empty audits report insufficient content. Pipeline stages
  require their documented output contracts, reject unknown stages, and
  require approval of the previous required stage. Export checks the quality
  report and approval for the exact current revision.
- **Limitations:** Quality metrics and unsupported-claim checks are
  heuristics, not factual verification. Human source review remains required.
- **Files:** `apps/web/lib/quality.js`, `apps/web/lib/pipeline.js`,
  `apps/web/server.js`, corresponding tests.
- **Validation:** Unit tests cover unrelated/exact claim sources, empty
  content, malformed stage data, and unknown stages. API tests cover stage
  ordering and export approval.

### Persistence, revision history, and export records

- **Problem:** Identical autosaves could create duplicate revisions, and
  export history could be misrepresented as a server-stored artifact.
- **Change:** Project revision writes deduplicate identical content. Project
  details restore saved sections and history in the UI. Export recording
  validates project/revision/quality approval and rejects filesystem output
  paths; records explicitly state that the ZIP was created by the browser and
  is not stored by the server.
- **Files:** `apps/web/server.js`, `apps/web/src/App.tsx`,
  `apps/web/test/server-security.test.js`.
- **Validation:** API tests verify one revision for unchanged content,
  blocked pre-approval export, rejection of arbitrary paths, and
  `durableArtifactStored: false`.

### Provider cost and catalog failure handling

- **Problem:** Caller input could not be allowed to raise a cost limit, and
  model pricing must be known to enforce a hard request ceiling.
- **Change:** OpenRouter requests require `BYTECUT_MAX_COST_USD`; model
  pricing is preflighted and attempt budgets are reserved across retries and
  fallbacks. Provider-reported cost is validated. A failed model-catalog
  lookup now returns an explicit 502 rather than being hidden behind an empty
  catalog.
- **Local setting:** The ignored `.env` contains the user's key and a zero
  ceiling. Free-priced models may pass preflight, but provider-reported cost
  must also be exactly within the ceiling. This is a per-operation application
  guard, not a provider billing guarantee; no amount has been raised.
- **Files:** `apps/web/lib/provider.js`, `apps/web/server.js`,
  `apps/web/src/App.tsx`, provider/security tests.
- **Validation:** Unit tests cover paid/unpriced model blocking, request
  override resistance, retry reservations, and zero-cost success. The
  integration test verifies a pricing catalog failure is visible; a unit test
  verifies empty output triggers fallback. A live 8-token call returned empty
  text; after the fix, a 128-token call returned non-empty text at `$0`.

### Docker/browser setup and secret-file denial

- **Problem:** The workspace had no browser container despite the user
  expecting a URL, and the active environment template did not explain how
  to pair the local API.
- **Change:** Added a Node 24 development image and Compose service with
  loopback-published web/API ports and persistent project data. The Vite
  development server explicitly denies `.bytecut` paths, which hold the
  pairing token and local assets. The guide documents local pairing without
  exposing the token in chat.
- **Runtime verification:** The current container is recreated and healthy.
  `/api/status` reports the OpenRouter key configured; the live free catalog
  includes the requested model. The reported “API key not configured” screen
  was the older container/environment. API model loading occurs only after
  browser pairing.
- **Pairing UX:** The unlock card now explains how to retrieve the token from
  the Docker volume or native data directory. The token must remain local;
  enter it in the browser, never in chat.
- **Files:** `apps/web/Dockerfile`, `apps/web/compose.yml`,
  `apps/web/vite.config.ts`, `apps/web/.dockerignore`,
  `apps/web/.env.example`, `apps/web/src/App.tsx`,
  `apps/web/src/App.css`, `UserGuide.md`.
- **Validation:** Compose image build and production build pass; container
  recreation reached healthy status. The browser returned HTTP 200 and a
  request for `/.bytecut/access-token` returned HTTP 403.
  The current browser shows expandable Docker/native token retrieval
  instructions and labels pairing as a 12-hour session.

## Remaining work

| Work | Why it remains | Recommended next step | Risk/impact | Priority |
|---|---|---|---|---|
| Pair this browser and verify visible model selector | Model fetching is gated behind pairing; the shared browser has not been given the private token | Run the Docker command shown in the unlock screen locally, enter the token in the browser, then confirm the selector lists the requested model | Without pairing, protected API/model requests remain unavailable | P0 |
| Full collaboration and approval UX | Existing local forms/panels are basic; no multi-user identity | Define review scenarios and implement focused interaction tests/UI iterations | Review friction and no shared workspace | P1 |
| Channel profile editing UX | Current UI can create profiles but is not a complete editor | Add selection, edit, validation, and deletion only after UX requirements are settled | Profile changes may otherwise be awkward or destructive | P1 |
| Timeline/caption editor UX | Timeline is JSON-backed; not a polished visual editor | Specify track/caption operations and add round-trip/export tests | Editing complexity and loss of timed data | P1 |
| External TTS/media integrations | Adapters need provider-specific credentials and live contract checks | Validate one provider at a time with user-authorized credentials | Cost, rate limits, output compatibility | P1 |
| YouTube OAuth, upload, analytics | No Google authorization or live upload/analytics test has run | Configure redirect and scopes; test auth, refresh, a private/unlisted upload, and analytics with explicit user approval | Account actions and privacy implications | P1 |
| PostgreSQL hosted runtime and data transfer | App currently depends on synchronous SQLite APIs | Design an async repository abstraction; implement schema parity, dry-run transfer, verification, rollback, backup, then staged cutover | High data-loss/availability risk if rushed | P2 |
| Git remote synchronization | Directory has no `.git`; GitHub confirms the supplied remote is empty | Initialize local `main`, review staged files and ignored secrets, create the initial commit, then push without force | Must avoid accidentally tracking `.env` or personal workspace files | P0 |
| Analytics feedback/benchmarking | Local blind comparisons exist; CTR/retention require authorized published-video data | Implement official YouTube Analytics retrieval and explicit mapping/period handling | Misleading performance claims if metrics are fabricated | P2 |

## Validation log

| Command/check | Result | Evidence/notes |
|---|---|---|
| `docker compose build bytecut` (from `apps/web`) | Passed | Built the latest image after API catalog error handling and Vite deny configuration |
| `docker compose run --rm bytecut npm test` | Passed | 37 tests passed, 0 failed |
| `docker compose run --rm bytecut npm run lint` | Passed | 0 warnings, 0 errors |
| `docker compose run --rm bytecut npm run build` | Passed | `tsc -b` and Vite production build succeeded |
| `python3 -m unittest cli/tests/test_engine.py` | Passed | 5 tests passed |
| `python3 -m py_compile cli/engine.py` | Passed | Python syntax check |
| Existing targeted tests during implementation | Passed | Auth, upload, media, pipeline, quality, provider, and API route cases |
| Earlier Host-header integration test using `fetch` | Failed, test corrected | Node fetch did not send the overridden Host header; changed test to `node:http`; final suite passes |
| `docker compose up -d --force-recreate bytecut`; `docker compose ps` | Passed | Latest container is healthy with current image and `.env` |
| `GET /` and `GET /.bytecut/access-token` | Passed | Browser returned 200; private token path returned 403 |
| Authenticated `GET /api/models?free=true` | Passed | Returned 14 free text models, including the requested model |
| Authenticated `POST /api/generate` (requested free model, 128 max tokens, `$0` cap) | Passed | HTTP 200, non-empty response, provider-reported cost `$0`; response text was not logged |
| First live generation with only 8 max tokens | Returned empty text; corrected | Exposed success-shaped empty output; provider now validates content and retries/falls back |
| ElevenLabs, image/video, and Google OAuth calls | Not run | Provider credentials and user authorization/testing remain outstanding |
| GitHub remote inspection | Passed | GitHub MCP reports the repository is empty; `git ls-remote` returned no branch refs |
| `git check-ignore -v apps/web/.env apps/web/.bytecut/access-token` | Passed | Confirms local API key and access token paths are ignored |
| Initial full-content `git diff --cached --check` | Failed, scope reduced | Reported trailing whitespace in long-form local example scripts; those transcript-derived examples are now excluded from the public commit pending rights confirmation |
| Local Git initialization and push | Pending | New local `main` and `origin` exist; final staged-file review, commit, and initial push remain |

### Known pre-existing/environment failures

- Baseline Web dependencies were previously absent and required `npm ci`; the
  final Docker build/test commands now install/use the lockfile successfully.
- An initial integration test's attempt to override `Host` with Node `fetch`
  failed due to the client behavior, not an API regression. The test now uses
  `node:http` and passes.
- No failing tests remain in the latest recorded run.

## Risks and recommendations

- **Credential handling:** Keep `apps/web/.env`, `.bytecut/access-token`, and
  OAuth token files private. The access token and OAuth refresh token are
  filesystem-protected, not encrypted. Do not commit them or paste them into
  chat. The Vite path-denial rule should be checked against the running
  container before treating the token boundary as verified end-to-end.
- **OpenRouter spend:** A `$0` app ceiling plus provider cost reporting is
  conservative, but not a billing-side guarantee. Keep a zero or low
  OpenRouter key limit configured externally. Do not raise the app ceiling
  without explicit user direction.
- **Local scope:** Pairing mitigates unauthenticated browser/API calls; it
  does not defend against a compromised local account, malicious local
  process, or unsafe network exposure. Keep Compose ports loopback-only.
- **Fact quality:** The app flags patterns and links sources; it cannot prove
  a statement true. Keep human source verification and review checkpoints.
- **SQLite:** Appropriate for one person on one machine. Do not switch a
  hosted deployment to PostgreSQL until data transfer, rollback, backups,
  concurrency, and schema parity are tested.
- **External integrations:** Generic media adapters, TTS, OAuth, upload, and
  analytics have not been fully exercised with real provider accounts.
- **UI maturity:** Existing forms expose valuable records but do not yet
  amount to a polished collaboration, profile, or timeline editing product.
- **Git:** Do not initialize, force-push, or rewrite remote history until the
  actual GitHub refs and intended base are inspected.

## Review readiness

The current source changes are ready for a focused local code review: the
updated image builds, the 36-test web suite passes, lint and TypeScript/Vite
build pass, and the Python CLI suite passes. It is **not yet release-ready**:
the current container must be recreated and checked, external provider flows
remain untested, and remote Git history/publishing are unresolved.

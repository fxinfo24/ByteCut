# ByteCut Implementation Status

**Last updated:** 2026-12-14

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
- The initial commit `1ca92c2` was pushed to `origin/main`. The local worktree
  is expected to be clean after the documentation update commit; credentials,
  generated files, unrelated reference material, and unverified transcript
  examples were excluded.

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
| GIT-01 | Establish remote history, commit, and push to `main` | Completed | `.gitignore`, README/docs exclusions, all app/CLI/docs files | GitHub remote inspection; staged secret/path scans; commit and push | Initial commit `1ca92c2` pushed to `origin/main`; transcript/reference material excluded |

## Implementation plan and dependencies

The implementation was ordered around correctness and data safety:

1. Protect local APIs and prevent arbitrary file access before enabling upload.
2. Correct claim/evidence linkage and enforce structured stage validation.
3. Make project saves idempotent and require current review approval for export.
4. Route media safely and report provider pricing lookup failures explicitly.
5. Verify UI behavior, synchronize docs, and publish only reviewed project files.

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
| Final `git diff --cached --check` | Passed | No whitespace errors in files selected for the initial commit |
| Initial commit and push | Passed | `1ca92c2` pushed as `origin/main`; no force push; remote was empty before initialization |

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
- **Git:** The remote was confirmed empty and the initial commit was pushed
  without force. Continue with ordinary, reviewed commits; never rewrite
  history without explicit authorization.

## Review readiness

The source is ready for focused review: the current image builds, the 37-test
web suite passes, lint and TypeScript/Vite build pass, Python CLI tests pass,
the app is healthy locally, and the initial commit is on `origin/main`. It is
**not release-ready**: the browser model selector still requires local pairing
to verify interactively, and provider workflows, broader UI maturity, and
hosted PostgreSQL remain incomplete.


## 2026-12-13 remediation (F-01..F-29)

Source of truth: `ByteCut codebase analysis (claude).md` (476 lines, untracked — keep out of Git; it describes unfixed vulnerabilities). The template names `Nomi Codebase Analysis.md` / `ARTEX Codebase Analysis.md` do not exist in this repo; that mismatch is a naming discrepancy, not missing work. Pre-existing dirty state preserved: `M UserGuide.md` (+15 lines, untouched by this work) and the untracked analysis file. No commit was made.

Baseline before edits (fresh, this session): `npm test` pass, `npm run lint` 0/0, `npm run build` pass. After edits: `npm test` 40/40 pass, lint 0/0, build pass, `python3 cli/tests/test_engine.py` 5/5 OK, `py_compile` OK.

### Task tracker (F-01..F-29)

| ID | Task | Status | Files changed | Validation | Notes |
|---|---|---|---|---|---|
| F-01 | Audit spoken prose only | Completed | `lib/quality.js`, `server.js` (`revisionProse`), `src/App.tsx` | quality tests incl. heading/timestamp case; server-security export flow | Headings, timestamps, metadata, front matter stripped before claim extraction |
| F-02 | Vite serves `.env` | Completed | `vite.config.ts` | Live temp-copy check: `/.env`, `/.env?raw`, `/.ENV`, `/@fs/.../.env`, `/.bytecut/access-token` all 403; `/` 200; temp deleted | Restored Vite default deny list + `.bytecut`. Real `.env` never re-fetched. Rotate exposed keys (user action) |
| F-03 | Keep generated sections on input edit | Completed | `src/App.tsx` | Build + code (no browser drive) | Sections kept, stale banner shown; regenerate/save to clear |
| F-04 | Editable script sections | Completed | `src/App.tsx`, `App.css` | Build (no browser drive) | Per-section textareas; "Save edits as new revision" |
| F-05 | Gate audits stored revision | Completed | `server.js`, `src/App.tsx` | server-security tests (audit now ignores client `text`) | Breaking: client `text` ignored; API sends stage+revisionId only |
| F-06 | Unicode claims/slugs, danda split | Completed | `lib/quality.js`, `src/App.tsx`, `cli/engine.py` | quality tests (Bengali) | `normalizeClaim` uses `\p{L}\p{N}\p{M}`, NFKC; slugify Unicode; sentence split incl. `।` |
| F-07 | Autosave only after edit, serialized, project delete | Completed | `src/App.tsx`, `server.js` DELETE route | Build + server tests (no browser drive) | `userEdited` gate + in-flight ref; DELETE `/api/projects/:id` + Timeline-tab button |
| F-08 | Unwired server features | Partially completed | `src/App.tsx` (captions, profile assign) | Build | Captions download + profile-assign wired. Pipeline/media/timeline-update UIs remain partial; non-audit approvals still need pipeline runs (by design) |
| F-09 | Retry status-first/network errors | Completed | `lib/provider.js` | provider tests (40/40) | `text()` then parse; network `TypeError` retryable |
| F-10 | Validate before paid calls; daily cap | Partially completed | `server.js` (project/revision/pipeline checks before media/generate/TTS) | server tests | Daily spend cap NOT implemented — per-request ceiling remains; see Remaining |
| F-11 | Timeouts everywhere, clamp `timeoutMs` | Completed | `server.js` (`timedFetch`), `lib/provider.js`, TTS kill timer | tests pass | 30s outbound default; clamp to 2^31-1; local TTS SIGKILL at 120s, stderr bounded 8KB |
| F-12 | Stored YouTube token wins; show video ID | Completed | `server.js`, `src/App.tsx` | server tests (no live upload) | Stored refresh token preferred; video ID recorded in exports and shown. No idempotency key (Google has none client-side) — duplicate risk remains if user retries after unclear failure, mitigated by showing ID |
| F-13 | Local TTS literal slot + `--` | Completed | `server.js` | code + syntax check (no live TTS run) | Literal `split/join` substitution; slot required else `-- text`; orphan file removed on failure |
| F-14 | Log errors, generic 500 | Completed | `server.js` `errorResponse` | tests expect curated 502/503 messages preserved, 500 generic | Server errors logged redacted; status-500 body generic |
| F-15 | Postgres loopback + required password | Completed | `compose.yml`, `.env.example` | `docker compose config` NOT run (no password set) | `127.0.0.1` bind; `${BYTECUT_POSTGRES_PASSWORD:?}` required |
| F-16 | Migrations / schema parity / backup | Partially completed | `lib/database.js` (modes only) | database test | No versioned migration system added; SQLite `model_runs` still lacks PG cascade FK. Existing DBs unchanged. See Remaining |
| F-17 | Duplicate Closing, timestamps, front matter | Completed | `src/App.tsx`, `cli/engine.py` | CLI test + build | Extra Closing removed both; CLI/metadata timestamps share one scheme; front matter stripped in CLI `clean_sentences` and `stripProse` |
| F-18 | Accessibility: tabs, focus, sidebar, 401 | Partially completed | `src/App.tsx`, `App.css` | Build (no screen-reader/browser test) | `role=tablist/tab`, `aria-selected`, focus-visible outlines, sidebar visible ≤960px, file input focusable, 401 → re-pair prompt. Contrast ratios not measured |
| F-19 | Decode cookie symmetrically | Completed | `lib/local-auth.js` | local-auth tests | `decodeURIComponent` with fallback |
| F-20 | Random session IDs, logout revokes | Completed | `lib/local-auth.js`, `server.js` | local-auth + server tests | Breaking: users re-pair once after deploy; old master-token cookies no longer work |
| F-21 | 0700 dirs / 0600 files | Completed | `lib/database.js`; `chmod 600 apps/web/.env` run (verified 600) | stat check | DB file + data dir chmodded best-effort at startup |
| F-22 | Reference checks before writes | Completed | `server.js` (comments, timelines, captions, assets/TTS revision, profile preserve-or-validate) | server tests | Omitted `channelProfileId` no longer clears profile |
| F-23 | Non-root container, engines, proxy port | Completed | `Dockerfile`, `package.json`, `vite.config.ts` | Build; Docker not rebuilt here | `USER node`, `engines.node >=24`, `BYTECUT_API_PROXY_TARGET` env. Existing volume may need chown (README note) |
| F-24 | Doc/config drift | Completed | `README.md`, `.env.example` (removed unread `ELEVENLABS_VOICE_ID`), `lib/integrations.js` (`*_PROVIDER_API_URL`) | integrations test | README host aligned to `localhost` |
| F-25 | CLI brittleness | Partially completed | `cli/engine.py` | CLI tests 5/5 | Env base URL, raw response saved before parse, `--force` overwrite guard, `--api-key` removed. One-retry not implemented |
| F-26 | Unbounded growth | Partially completed | `server.js` (revision prune >100, catalog cache 5 min) | server tests | Pagination and ElevenLabs streaming deferred; see Remaining |
| F-27 | Proxy Host rewrite | Completed | `vite.config.ts` | Live Vite check (server up) | `changeOrigin: false` |
| F-28 | Dead code | Completed | `lib/quality.js` (`validateStage` removed + test), deleted `src/assets/hero.png`, `react.svg`, `vite.svg` | grep showed no refs; tests pass | Duplicated outline/slug logic across UI/CLI remains (not merged) |
| F-29 | Large upload timeout | Partially completed | `server.js` (`server.requestTimeout = 0`) | Not live-tested >5 min | Limit raised; live long-upload test deferred |

### Implementation notes (key decisions)

- F-01/F-05 combined: server derives prose from stored revision `sections[].body` (falls back to `script`/`text`/`body` strings), audits with `proseOnly: true`, ignores client-sent `text`. This is a documented breaking change for any caller sending `text`.
- F-20: sessions are random 32-byte base64url IDs in a server-side Map (12h TTL), issued on pairing, revoked on DELETE. Cookie no longer equals the master token. Sessions do not survive server restart (users re-pair) — acceptable for local single-user app, noted here honestly.
- F-14 compromise: curated non-500 messages (502/503/409 etc.) are still returned because tests and UI depend on them; only true 500s are generic. All ≥500 are logged redacted.
- F-09 compatibility: provider code accepts both real `Response.text()` and test doubles exposing only `json()`.

### Remaining work

| Item | Why | Next step | Priority |
|---|---|---|---|
| F-16 versioned migrations + backup/restore test; SQLite/PG FK parity (`model_runs`) | Schema change to existing DBs is risky without migration framework | Add `PRAGMA user_version` migration runner; test on copy of real DB | High |
| F-10 daily/aggregate spend cap across generate+TTS+media | Per-request ceiling only | Sum `model_runs` cost in last 24h; reject over `BYTECUT_DAILY_MAX_COST_USD` | High |
| F-26 list pagination; ElevenLabs audio streaming | Payloads grow with use | `?limit/offset` on list endpoints; stream `upstream.body` to file | Medium |
| F-25 CLI one retry on transient network/5xx | Network blip loses a paid attempt | Retry once with backoff before saving raw | Medium |
| F-08 pipeline-run + media-generate + timeline-update UIs | Server routes exist, UI partial | Wire forms or remove misleading controls | Medium |
| F-18 measured contrast + screen-reader pass | Not verified without browser AT | Audit with axe/Lighthouse; fix tokens | Low |
| F-29 live >5 min / large upload | Needs real 20GB-class file + YouTube | Timed private test upload | Low |
| Browser verification of F-03/F-04/F-07/F-12/F-18 | No browser driving in this environment | Manual pass: edit inputs (sections survive), edit section → new revision, reload (no new project), 401 re-pair | High |
| Rotate OpenRouter key exposed earlier via Vite `.env` leak (user action) | Key was returned HTTP 200 before fix | Revoke/rotate in provider dashboard | High |
| Docker rebuild smoke test (`USER node` + old volume chown) | Not run here | `docker compose up -d --build`, check `/api/status`, chown if needed | Medium |

### Validation log (2026-12-13)

- `cd apps/web && npm test` — 40 pass, 0 fail (was 37; +quality prose/Bengali, +session revoke tests).
- `cd apps/web && npm run lint` — 0 warnings, 0 errors.
- `cd apps/web && npm run build` — `tsc -b && vite build` pass.
- `python3 cli/tests/test_engine.py` — 5 OK. `python3 -m py_compile cli/engine.py` — OK.
- `stat apps/web/.env` → 600 after `chmod 600`.
- F-02 live check on temp copy with fake key: `/.env`, `/.env?raw`, `/.ENV`, `/@fs/.../.env`, `/.bytecut/access-token` → 403; `/` → 200. Temp copy deleted. Real `.env` never fetched over HTTP in this work.
- Not run: Docker build/compose up, browser UI drive, live provider/OAuth/YouTube upload, screen-reader pass. Items depending on those are marked Partially completed above, not Completed.

### Risks

- Sessions in-memory only: restart orphans pairings (re-pair required). Acceptable locally; would need a persistent session store for multi-process/hosted use.
- Catalog cache (5 min) can serve stale pricing briefly; budget preflight still fail-closed on missing pricing.
- `server.requestTimeout = 0` removes the Node default entirely for all routes, not only uploads — a hung non-upload request now relies on outbound timeouts. Revisit with per-route timeout if abuse becomes a concern (loopback-only app today).
- Keeping the analysis file untracked is required; `git add .` + push would publish vulnerability details.


## 2026-12-13 continuation (remaining items)

| ID | New status | Evidence |
|---|---|---|
| F-08 | Completed for the three named gaps | UI now wires pipeline stage runs (`POST /api/projects/:id/pipeline`), media generation (`POST /api/media/generate`), and timeline update (`PUT /api/timelines/:id` via click-to-edit + duration field). Build passes. No browser drive was possible here |
| F-10 | Completed | `BYTECUT_DAILY_MAX_COST_USD` optional rolling-24h cap sums successful `model_runs` cost; checked before generate, ElevenLabs TTS, local TTS, and media generate. Test: cap `0` returns 429 `Daily cost cap…`. Documented in `.env.example`. Not set in user's `.env`; blank means no daily cap |
| F-16 | Completed for migration + parity | SQLite v0→v1 migration (PRAGMA `user_version`) rebuilds `model_runs` with FKs to `projects` (cascade) and `pipeline_runs` (set null), nulling orphan references; PG schema updated to match. Test with pre-seeded orphan row passes. Backup method: stop the app, copy the `.bytecut` directory (`.sqlite` + `-wal` + `-shm` together); restore = copy back. No automated backup scheduler added |
| F-18 | Completed for measured contrast | WCAG ratio math: 7 failing pairs fixed (sidebar small, eyebrow, tabs, draft badge, review help, toggle hint, empty state). All re-measured ≥5.22:1 (target 4.5:1). Keyboard/semantics by code review only; no screen-reader or browser AT pass was done |
| F-25 | Completed | CLI retries the chat request once after 1s on HTTP 429/500/502/503/504 or network error. Test with mocked 503-then-success passes (6 CLI tests total) |
| F-26 | Completed | `GET /api/projects?limit=&offset=` (limit 1–200, default 50) returns `total`; pagination test passes. ElevenLabs audio now streams via `pipeline(Readable.fromWeb(...))` instead of buffering. No live ElevenLabs call was made (no key configured here) |
| F-29 | Completed for the local server path | Slow drip upload test: 10,500,000 bytes in 210 chunks over 346.7s (>5 min) → HTTP 201, size recorded. This proves the local upload path past the old 5-minute limit. A live YouTube upload was not done (no OAuth consent in this environment) |

### Docker rebuild smoke (2026-12-13)

- Volume `web_bytecut-data` was root-owned (uid 0). Ownership changed to `node:node` (uid 1000) with `chown -R` inside a one-off container. File contents were not changed.
- First rebuild failed: Vite runs as user `node` and could not write its temp config in `/app`. Fix: `Dockerfile` now chowns all of `/app` to `node` (was only `/app/.bytecut`). Rebuilt and recreated.
- Result: container `healthy`; `GET /api/status` 200 with `configured=true`; `GET /` on 5173 → 200; `GET /.bytecut/access-token` → 403.
- `GET /.env` on 5173 returns 200 but the body is the SPA start page (637 bytes, no secret text). The `.env` file is not in the image (`.dockerignore` excludes it, verified by listing `/app` in the image). On a native dev checkout where the file exists, the deny list returns 403 (verified earlier with a fake key).

### Validation log (continuation)

- `cd apps/web && npm test` — 43 pass, 0 fail (was 40; +migration, +pagination, +daily-cap tests).
- `npm run lint` — 0 warnings, 0 errors. `npm run build` — pass.
- `python3 cli/tests/test_engine.py` — 6 OK (+transient-retry test).
- Slow upload: 346.7s drip → 201, 10,500,000 bytes recorded.
- Docker: build + recreate + healthy; status/index/token checks as above.

### Still user-only

- Rotate any OpenRouter/other keys that were exposed before the F-02 fix.
- Re-pair browsers once (F-20 random sessions); server restarts also require re-pairing.
- Set `BYTECUT_DAILY_MAX_COST_USD` in `.env` if a daily cap is wanted (blank = off).
- Live YouTube upload and live ElevenLabs/media calls still need real credentials and consent.


### Continuation — profile/timeline delete, fake providers, Postgres slice, CI, ops (2026-12-13)

- Profile delete: `DELETE /api/channel-profiles/:id` clears `projects.channel_profile_id` first, returns 204; missing id returns 404. Timeline delete: `DELETE /api/timelines/:id` returns 204; missing id returns 404. UI: profile edit loads a profile into the form and saves with `PUT /api/channel-profiles/:id`; profile rows have Edit and Delete buttons (confirm dialog); timeline rows have a Delete button (confirm dialog). Files: `apps/web/server.js`, `apps/web/src/App.tsx`.
- Fake-provider tests: `ELEVENLABS_BASE_URL`, `GOOGLE_OAUTH_BASE_URL`, and `YOUTUBE_UPLOAD_BASE_URL` overrides were added with real provider defaults. The YouTube upload URL check now accepts only the real Google host or the exact configured override origin. New tests run local fake servers and check the ElevenLabs request path/header/body, the media request auth/body, and the YouTube refresh-token form, resumable initiation, and byte PUT. No live provider call was made.
- Postgres check: the `postgres-migration` compose profile was started on loopback. `node postgres/migrate.js` completed (exit 0). A small SQLite-shaped slice (1 channel profile, 1 project, 1 revision, 1 model run) was copied with parameterized queries; row counts read back as 1 in each table and a JSONB value read back correctly. The test container and its volume were then removed. The app container stayed healthy and `/api/status` returned 200 after teardown. This proves schema apply plus a small copy only; it does not prove a full data migration or a hosted runtime switch.
- CI: `.github/workflows/ci.yml` runs web lint, tests, and build on Node 24, plus the Python CLI compile and tests. The workflow was written and read back locally; it has not run on GitHub yet.
- Ops docs: `docs/ops.md` covers health check, backup, restore, key rotation, and cost caps. Backup still means: stop the app, then copy the `.bytecut` files together (`.sqlite` + `-wal` + `-shm`).
- Still user-only or unverified: rotate keys exposed before the F-02 fix; live ElevenLabs, media, and YouTube calls with real credentials; browser drive of the new buttons; screen-reader pass. None of those were done here.

### Browser drive in Brave Browser Nightly, compose password fix (2026-12-13)

- Compose fix: `docker compose up -d --build bytecut` failed when `BYTECUT_POSTGRES_PASSWORD` was missing, because Compose reads the whole file each time. Fix in `apps/web/compose.yml`: the variable now defaults to blank, and the `postgres` service has a startup guard that refuses to run with an empty password. Verified: app-only config and build now work with no password set; Postgres alone still refuses to start without one.
- Browser drive: Brave Browser Nightly was driven with a temporary automation script (kept outside the repo). Profile flow passed: pair, create, Edit loads the name into the form, Update shows, edited name appears, Delete asks for confirm, row is gone. Timeline flow passed: open a project, Save timeline works, Delete button is present, confirm shows, row is gone. Database check after the runs: 0 timelines and 0 profiles named `Browser test%`, so the test rows were cleaned by the deletes themselves.

### Keyboard tab fix, verified in Brave Browser Nightly (2026-12-13)

- Problem found by keyboard drive: all 8 tabs were separate Tab stops, and ArrowLeft, ArrowRight, Home, and End did nothing. A voice reader user would hear 8 stops and could not move between tabs with arrows.
- Fix in `apps/web/src/App.tsx`: only the selected tab is a Tab stop (`tabIndex` 0); other tabs use -1. ArrowRight and ArrowLeft move and wrap. Home goes to the first tab. End goes to the last tab. Focus moves to the new tab.
- Verified in Brave Browser Nightly with real key presses: Script, then ArrowRight to Storyboard, ArrowRight to Metadata, ArrowLeft back to Storyboard, End to Analytics, Home to Script. Focus stayed on the tab after each key. Outline was solid 3px on each stopped tab. This run shows `outline: none` only right after a script-forced focus, before any real key press; real Tab and arrow keys showed the solid outline.
- Checks after the fix: web tests 45/45 pass, lint 0 errors, build pass, app container rebuilt and `/api/status` 200.

### Repo gaps closed + verify list run (2026-12-13)

Repo gaps:
- License: `LICENSE` added (MIT, code only). Content under `examples/` is excluded from Git and is not covered. Its rights are still unverified.
- CI: `.github/workflows/ci.yml` already existed (Node 24 web lint/test/build, Python CLI tests). It has not run on GitHub yet.
- Backup/restore: already in `docs/ops.md`. Retention statement added to the same file (latest 100 revisions kept per project; sessions 12h in memory; OAuth states 10min; deleted-project asset files stay on disk; backups manual).
- Threat model: `docs/threat-model.md` added. It states loopback scope, pairing defense, and known weak spots (not multi-user, plain refresh-token file, no TLS).

Verify list results:
- UI drive F-03/F-07 in Brave Browser Nightly: 11 of 12 checks passed. Sections survived a topic edit. Section edit plus Save-as-new-revision worked. Reload kept one project with no duplicate. Test project was deleted after. The one miss was the stale banner: it shows only for AI sections by design (`if (aiSections)` in `src/App.tsx`), so a local generate does not trigger it. Sections still survived. Database after cleanup: 12 projects, 0 test projects left.
- UI drive F-18: earlier same-session checks passed (22 of 22 pairing/tab name checks, arrow-key tabs fixed and retested). Voice reader aloud was not done.
- Popup blocking and upload success (F-12), live provider calls (OpenRouter/ElevenLabs/media), live YouTube upload: still need user credentials and consent. Fake-shape tests already cover request shapes. No live call was made in this run.
- Large upload over 5 minutes: local path already proven earlier (346.7s drip upload, STATUS F-29). Live YouTube upload over 5 minutes still needs user OAuth.
- PostgreSQL migration on real data copy: schema applied (exit 0). Full copy of a read-only copy of the live SQLite set (`.sqlite` + `-wal` + `-shm` together; the `.sqlite` file alone is an empty shell) matched counts in both: projects 12, project_revisions 16, model_runs 1, all other tables 0. Test Postgres container and volume were removed after. App container stayed healthy. This proves schema apply plus a full count-matched copy of current data. It does not prove a hosted runtime switch; the app runtime is still SQLite.
- Clean image build: `docker compose build --no-cache bytecut` passed. App recreated, `/api/status` 200, page 200 seen.
- Rights to `examples/` content: confirmed untracked and ignored (`git ls-files examples` empty, `.gitignore` has the path). Rights source is still unverified. Owner must confirm before any publish of that content.
- Compose guard fix found during this run: the Postgres startup guard read a value Compose filled too early, so Postgres with a password refused to start. Fixed by escaping the value for the container (`$$BYTECUT_GUARD_PASSWORD`) in `apps/web/compose.yml`. Verified: empty password still refuses; app-only build needs no password; Postgres with password started healthy and migrated.

Checks after this work: web tests, build, lint, and Python CLI tests were run again before commit (results in the commit session log). Still needs user: rotate old exposed keys; live provider/OAuth/private upload tests; voice reader aloud test; confirm `examples/` rights; change the MIT holder line if a different holder is wanted.

### CI result and examples rights review (2026-12-13)

- CI: GitHub Actions run 49098863748 for commit `2090cd4` completed successfully (workflow "CI" #1, main branch, 21 seconds, shown on the Actions page). This is the first CI run. It covers web lint/test/build on Node 24 and the Python CLI compile plus tests.
- Examples rights review (files inspected, no content changed):
  - `git ls-files examples` is empty. `.gitignore` line 11 excludes `/examples/nice-person-personality/`. So no examples content is in Git or on GitHub from this repo.
  - The folder holds 13 files (228K): hand-made start files (script, storyboard, thumbnail ideas, video ideas/prompts), one large transcript file (`Transcript 1 to 5.md`, 3997 lines, timestamped caption style, starts with a caffeine topic, not the nice-person topic), and an app-generated output set under `generated/`.
  - No file states a copyright holder, a license, permission, or a source link. The word hits for "permission" are ordinary script words, not rights statements.
  - Several files name `@EverythingProfessor` as the reference channel model. That names a style model. It does not grant rights to channel material, and no permission record was found in the files.
  - Verdict: rights stay unverified. Safe position: keep the folder out of Git (already done). Do not publish, share, or upload this content until the owner confirms, per file, that it is original work, public-domain/CC material, or covered by written permission. The transcript file needs special care: timestamped captions usually come from a third-party video. Confirm its source video and rights, or remove that file before any sharing.
  - App-generated files under `generated/` still contain copied text from the start files (see `project.json` Problem summary), so their rights follow the start files. They are not clean by themselves.

### Hosted deploy on Render (2026-12-14)

- ByteCut is live at https://bytecut.onrender.com (Render service `bytecut`, `srv-dcf8ur7f3r2c73845750`, commit `89e568a16843ad1174536d16d7cb4e98bf7132c0`). Verified this session: `GET /` HTTP 200, `GET /api/status` HTTP 200 with `hosted: true` and `configured: true`, unauthenticated `GET /api/projects` HTTP 401, password sign-in 200, authenticated `GET /api/projects` HTTP 200. No other Render service was changed in this work.
- Render settings now: Root Directory `apps/web`; Build Command `npm ci --include=dev && npm run build`; Start Command `node server.js`. Render-side env vars (names only, no values in this file): `NODE_ENV`, `BYTECUT_HOSTED`, `HOST`, `BYTECUT_LOGIN_PASSWORD`, `BYTECUT_MAX_COST_USD`, `BYTECUT_DAILY_MAX_COST_USD`, `OPENROUTER_API_KEY`, `BYTECUT_DATA_DIR`.
- Disk caveat: there is no persistent disk on the service yet. Render refused disk creation with a payment-required message. The app start with `BYTECUT_DATA_DIR=/var/data` failed with `EACCES: permission denied, mkdir '/var/data'` (Render log, deploy `dep-dcfh4rutlv9c73dhr7cg`). Current value is `/opt/render/project/src/apps/web/.bytecut`, so data is lost on restart or new deploy. To fix: add a payment card in Render billing, attach a disk at `/var/data`, then set `BYTECUT_DATA_DIR=/var/data` again.
- Env incident during deploy (fixed and verified): one env-vars PUT set only `BYTECUT_DATA_DIR` and removed the other seven vars, because the PUT endpoint replaces the full set. All eight vars were restored from the local `.env` and re-read back from Render. No secret values were printed. Lesson: PUT env-vars with the complete list every time.
- Live provider config (checked 2026-12-14, `GET /api/status` 200): OpenRouter configured (budget configured, max cost $0). Not configured: ElevenLabs TTS, local TTS, image provider, video provider, YouTube, Postgres (runtime is SQLite).
- Still user-only: (1) delete the Render API key pasted in chat and make a new one only if needed - do not paste keys in chat; (2) set a daily cost cap and a hard key limit in the OpenRouter account dashboard; (3) add the payment card and persistent disk above; (4) rotate provider keys exposed before the F-02 fix.
- History note: an earlier cleanup wrongly deleted five pre-existing Render services (`sentrix-bait-owa-staging`, `sentrix-api-staging`, `aegis-web`, `aegis-api`, `vanta-api`). They were recreated as new services with the same names and repos; old data, secrets, and domains did not come back. The user rebuilt Vanta, Aegis, and Sentrix. Rule going forward: never delete a Render service without an explicit name list from the user; only the `bytecut` service was touched by the assistant after that.
- Earlier deploy fixes on record: `64cc47c` made the Render build install dev tools (`npm ci --include=dev`, `rootDir: apps/web`, start = server only) because production installs skip `tsc`/`vite`; `89e568a` fixed CI (build before test, hosted test creates a minimal `dist/index.html` fixture) after CI failed at `test/server-security.test.js:500` with 404 on a clean checkout.

# ByteCut Codebase Analysis

**Prepared:** 2026-12-11
**Repository state:** Local workspace, not a Git repository
**Primary source:** `/Volumes/ByteSmith/VideoCreation/ByteCut`
**Method:** Repository inspection, entry-point review, dependency review, baseline test/build checks, and implementation-plan trace

> **Current-state update (2026-12-11):** The app now includes a Docker browser
> preview at `http://localhost:5173`, SQLite persistence, local API pairing,
> persisted YouTube refresh tokens, and tests for API access controls, upload
> confinement, quality gates, and project history. PostgreSQL remains
> schema-migration groundwork only; the Express application still runs
> SQLite. The user-provided OpenRouter key is configured in the ignored local
> `.env` and is never included here; `BYTECUT_MAX_COST_USD` is set to `0`.
> After recreating Docker, the live model catalog contained the requested free
> model and one short generation returned non-empty output at provider-reported
> cost `$0`. Empty model output is now rejected rather than returned as a
> successful response. Treat `STATUS.md` and `UserGuide.md` as authoritative
> for current state and setup.
>
> Sections 4–5 and 13–15 preserve the original baseline review and proposed
> backlog. They are historical context, not a claim that those gaps remain
> open; use `STATUS.md` for current task state.

## 1. Executive summary

ByteCut is a local-first YouTube production MVP. Its current foundation combines:

- A React 19 and Vite 8 browser interface
- An Express 5 local API proxy
- A Python Markdown generation CLI
- Optional OpenRouter model discovery and chat completion
- SQLite project/revision persistence and a structured generation pipeline
- Local Docker development preview, with integrations configured through a server-side `.env`

The app remains a local/single-user MVP, not a hosted production system. A
local access token pairs browsers with the API, but the app has no user
identity or multi-user authorization. YouTube refresh tokens persist locally
with restrictive file permissions but are not encrypted. PostgreSQL is not
the application runtime. Quality checks are heuristic and external provider
calls still require provider credentials and live validation.

## 2. Repository map

```text
ByteCut/
├── AGENTS.md
├── STATUS.md
├── README.md
├── ByteCut Codebase Analysis.md
├── apps/
│   └── web/
│       ├── src/App.tsx
│       ├── src/App.css
│       ├── server.js
│       ├── lib/
│       ├── package.json
│       ├── package-lock.json
│       └── vite.config.ts
├── cli/
│   ├── engine.py
│   └── tests/test_engine.py
├── docs/
└── examples/
```

Local `docs/reference/` material is unrelated to ByteCut, and the
`examples/nice-person-personality/` directory contains source transcripts and
derived creative material whose redistribution rights have not been
established. Both remain local and are excluded from the initial GitHub push.

## 3. Current architecture

### 3.1 Browser application

Entry point:

- `apps/web/src/main.tsx`
- `apps/web/src/App.tsx`

The browser uses React state with debounced project autosave and provides:

- Topic, niche, and notes inputs
- Markdown/text file import
- Template and optional OpenRouter generation
- OpenRouter model selection
- Script, storyboard, metadata, review, profiles, timeline, integrations, and analytics panels
- Browser ZIP export
- Project switching and revision-backed persistence
- Editable, general-purpose section outline with the behavioral-psychology structure available as an optional seed example

Current limitations: the collaboration panels are local/single-user and some
integrations are adapter-only. API access requires local pairing; this does
not provide hosted authentication or multiple user accounts.

### 3.2 API server

Entry point:

- `apps/web/server.js`

The server provides:

- `/api/status`, `/api/models`, and `/api/generate`
- SQLite-backed projects, revisions, assets, comments, approvals, profiles, timelines, captions, sources, quality reports, and analytics snapshots
- TTS/media/YouTube adapter endpoints with explicit missing-configuration errors

The server validates request inputs and keeps provider credentials
server-side. API access is protected by a local pairing token, a session
cookie, and loopback Host/Origin checks. It is intended for local use; hosted
identity/authorization and encrypted token storage remain incomplete.

OpenRouter generation requires a configured `BYTECUT_MAX_COST_USD`. The
provider router estimates worst-case exposure before requests, reserves the cap
across retries/fallbacks, requires pricing, and checks provider-reported cost.
Provider account/key spending limits remain necessary for a billing-side cap.

### 3.3 Python CLI

Entry point:

- `cli/engine.py`

The CLI generates template packages and supports optional direct OpenRouter generation. It is useful for batch generation and smoke testing but is disconnected from browser persistence and structured stages.

### 3.4 Persistence

Implemented in the local SQLite runtime:

- SQLite database under a configurable data directory
- Projects
- Revisions
- Assets
- Comments
- Approvals
- Exports
- Channel profiles
- Quality reports
- Pipeline runs
- Model usage
- Sources
- Blind evaluations
- Analytics snapshots

PostgreSQL schema/migration groundwork exists, but the Express app does not connect to it. A hosted deployment requires an async persistence adapter, tested schema/data migration, backups, and access control.

## 4. Verified baseline

The following claims are from commands executed during implementation:

- Docker CLI and Docker Compose are available.
- Node exposes built-in `node:sqlite` with `DatabaseSync`.
- Python CLI unit tests passed: 3 tests.
- The workspace is not a Git repository.
- `ARTEX Codebase Analysis.md` was not found.
- Web dependencies were previously removed and required `npm ci`.
- Server JavaScript syntax validation passed in the baseline.
- An initial SQLite schema draft was started but was incomplete and contained a schema typo before correction.
- The provider implementation has no provider-independent retry/fallback abstraction in the baseline UI/server.

## 5. Original baseline gap analysis

The following checklist records gaps observed before the implementation work.
Many are now addressed in part or in full; see the current task tracker in
`STATUS.md` before treating any item as open.

### P0 — Build and startup correctness

1. Development scripts assume dependencies are installed.
2. Port and origin configuration is hardcoded partially.
3. Server and CLI should share configuration keys and naming.
4. No package scripts exist for database smoke tests or server tests.

### P0 — Persistence and data loss

1. Browser work is held only in React state.
2. No project list or project loading.
3. No revision history or rollback.
4. No export or asset history.
5. No source-of-truth record for generated claims.

### P0 — Core AI correctness

1. OpenRouter responses are not retried.
2. No fallback model list is enforced.
3. Cost and latency budgets are not normalized.
4. Model usage is provider-shaped rather than ByteCut-owned.
5. No stage-level output validation in the browser flow.

### P1 — Human quality control

1. No source ledger.
2. Unsupported claims are not checked systematically.
3. Speaking time and readability are estimated only outside a formal quality stage.
4. No mandatory approval checkpoint.
5. No evidence that revisions have passed review.

### P1 — Structured pipeline

1. Template generation and AI generation are separate code paths.
2. Ten script sections are hardcoded while no formal stage model exists.
3. No stage records explain why output advanced or stopped.
4. No stage-specific regeneration or rollback.

### P1 — Collaboration

1. No comments.
2. No approval state.
3. No reusable channel profiles.
4. No brand voice or character memory.
5. No asset-level annotation or timeline state.

### P1 — Production integrations

1. ElevenLabs/local TTS is not implemented.
2. Image/video providers are not connected.
3. YouTube OAuth/upload is not connected.
4. Timeline, captions, chapters, and analytics are not represented in the application model.

### P1 — Benchmarking

1. No side-by-side model run history.
2. No blind evaluation workflow.
3. No script quality conversion/retention metrics.
4. CTR and watch time require YouTube Analytics ingestion and cannot be guessed.

## 6. Target architecture

```text
Browser UI
  -> API boundary
  -> Project service
  -> Pipeline service
  -> Stage validators
  -> Quality service
  -> Provider router
  -> OpenRouter / future providers
  -> SQLite local database

Optional integrations
  -> TTS
  -> Image/video providers
  -> YouTube API
  -> analytics ingestion
```

## 7. Data model

The SQLite implementation should keep:

- Projects as the aggregate root
- Revisions as immutable project snapshots
- Assets as linked artifacts
- Comments as review discussions
- Approvals as stage decisions
- Sources as claim evidence
- Quality reports as stage audit results
- Pipeline runs as stage progress records
- Model runs as provider-neutral usage records
- Blind evaluations and analytics snapshots as benchmarking data
- Channel profiles as reusable creative identity

## 8. Stage contract

Every pipeline stage must produce JSON and pass a validator before advancing:

| Stage | Required output |
|---|---|
| Research | Claims and source placeholders |
| Hook concepts | Multiple alternatives with risk notes |
| Script | Structured sections and word count |
| Storyboard | Ordered scenes |
| Visual prompts | Scene-specific image prompts |
| Voiceover | Narration text, pace, pauses |
| Thumbnail | Multiple concepts |
| Metadata | Title, description, tags, chapters |
| Quality audit | Issues and required approvals |
| Export | Format, revision, and output record |

The stage service must not silently continue after validation failure.

## 9. Provider contract

Every provider should return ByteCut’s normalized shape:

```json
{
  "content": "string",
  "model": "provider-model-id",
  "usage": {
    "promptTokens": 0,
    "completionTokens": 0,
    "totalTokens": 0
  },
  "cost": {
    "promptUsd": 0,
    "completionUsd": 0,
    "totalUsd": 0
  },
  "latencyMs": 0,
  "attempts": 0,
  "fallbacksUsed": []
}
```

Fallback behavior must be deterministic: primary model, configured fallbacks, then `openrouter/free` if applicable. Retrying the same model is separate from fallback.

## 10. Human quality gates

Before export, ByteCut should require:

- Script review
- Source verification for factual claims
- Readability and speaking-time review
- Thumbnail/title review
- Metadata review
- Final approval

Unsupported claim detection can only flag likely issues. It cannot prove truth or replace human verification.

## 11. Integration strategy

### TTS

- ElevenLabs adapter
- Local command adapter
- Store provider, voice, text, duration, and output asset record

### Image/video

- Provider-neutral adapter interface
- Store prompt, seed, provider, asset path, and revision
- No silent overwrite

### YouTube

- OAuth credentials remain server-side
- Upload is user-authorized
- Analytics snapshots are imported and timestamped
- No fake CTR/watch-time metrics

### Timeline/captions

- Timeline JSON remains project data
- Captions export VTT/SRT
- Chapters derive from validated script timestamps

## 12. Benchmarking policy

Supported measurements:

- Model choice
- Latency
- Usage
- Estimated cost
- Blind evaluator preference
- Human script quality ratings
- Hook concept conversion if actual experiments exist

Not inventable locally:

- CTR
- Watch time
- Retention
- Subscriber conversion

Those require external YouTube data or a controlled experiment.

## 13. Original prioritized task checklist

This is the historical implementation plan from the initial codebase review,
not the current status tracker.

| ID | Task | Priority | Status |
|---|---|---:|---|
| P0-01 | Restore dependencies and correct startup | P0 | In progress |
| P0-02 | SQLite schema and migration | P0 | In progress |
| P0-03 | Project CRUD and autosave revisions | P0 | In progress |
| P0-04 | Provider retry/fallback/normalized usage | P0 | Not started |
| P0-05 | Stage validation and pipeline state | P0 | Partially implemented |
| P1-01 | Source ledger and unsupported claims | P1 | Implemented |
| P1-02 | Comments, approvals, assets | P1 | Implemented |
| P1-03 | Channel profiles and brand memory | P1 | Implemented |
| P1-04 | Export history | P1 | Implemented |
| P1-05 | Blind evaluations and model runs | P1 | Implemented |
| P2-01 | TTS adapters | P2 | Partially implemented; live key/executable required |
| P2-02 | Image/video adapters | P2 | Partially implemented; provider endpoint/key required |
| P2-03 | YouTube upload and analytics | P2 | Implemented behind OAuth; live authorization required |
| P2-04 | Timeline/caption editor | P2 | Implemented |
| P2-05 | PostgreSQL deployment | P2 | Migration implemented; runtime adapter remains |

## 14. Implementation hazards

- SQLite is local and not suitable for simultaneous hosted users without migration.
- Built-in `node:sqlite` requires a modern Node runtime and should be documented.
- External provider model IDs and pricing can change.
- Free models are not guaranteed to be reliable or consistently available.
- Browser export is not a durable server-side export.
- Fact-checking models may hallucinate evidence and must not approve sources automatically.
- YouTube upload and analytics require OAuth, account permissions, and provider-specific terms.

## 15. Recommended next implementation slice

Complete and verify persistence APIs, then:

1. Add project and revision UI state.
2. Add provider fallback/retry and model-run records.
3. Add mandatory quality review endpoints.
4. Add channel profile UI.
5. Add a real stage pipeline UI.
6. Add adapter status panels and explicit configuration.
7. Add benchmarking and external analytics import.

## 16. Definition of done

ByteCut is ready for review only when:

- It builds and starts from the documented commands.
- Projects survive refresh and restart.
- Revisions, assets, comments, approvals, and exports are persisted.
- Every stage validates before advancing.
- Provider fallback and normalized usage are tested.
- Human review is mandatory for export.
- External integrations report configuration state honestly.
- Validation and remaining work are recorded accurately in `STATUS.md`.

## 17. Current runtime and deployment boundary

- `apps/web/compose.yml` starts the ByteCut development container and exposes
  Vite at port 5173 and the API/OAuth callback at port 8795.
- The app container persists SQLite data in a named Docker volume. The
  PostgreSQL container is isolated behind the `postgres-migration` profile and
  is not connected to the web application.
- `apps/web/.env.example` is the tracked credential template. The active
  `apps/web/.env` is local-only and must remain untracked.
- A production-ready deployment still requires an application persistence
  adapter, tested SQLite-to-PostgreSQL data transfer, encrypted secret
  storage, hosted authentication/authorization, and operational hardening.

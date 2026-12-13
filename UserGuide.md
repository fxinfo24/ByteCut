# ByteCut User Guide

ByteCut is a local-first YouTube content production workspace. It combines a
React browser interface, a local Express API, project history stored in SQLite,
and optional external provider integrations.

This guide covers setup and currently available workflows. It does not claim
that heuristic quality checks verify facts or that provider adapters have been
live-tested with your accounts.

## Architecture recommendation for one person on one machine

Keep the current React/Vite UI, local Node API, and SQLite. That already
provides a browser-based local app with durable projects and avoids remote
database operations. Flask would replace or duplicate an existing API without
solving a current need; Electron would add a desktop packaging and update
surface while the same local web app can already run in a browser. Use Docker
as an optional reproducible preview, not as a requirement for everyday work.

Revisit a desktop shell only if ByteCut needs OS-level workflows such as native
file dialogs, app-wide shortcuts, or a signed installer. Revisit PostgreSQL
only for hosted concurrent users. For the single-user version, prioritize
reliable backups/restore, clear local data locations, and keeping API keys
server-side.

## 1. Requirements

For native development:

- Node.js 24 or newer
- npm
- Python 3 for the optional CLI

For the browser container:

- Docker Desktop with Docker Compose

## 2. Start ByteCut in a browser with Docker

Open a terminal in `ByteCut/apps/web` and run:

```bash
cp -n .env.example .env
docker compose up --build -d bytecut
docker compose ps
```

Open **http://localhost:5173**. The API status endpoint is
**http://localhost:8795/api/status**.

The web container starts the Vite development server and Express API. Projects
and generated local assets are stored in the `bytecut-data` Docker volume and
survive container recreation. This is a development preview, not a production
deployment: do not expose these ports to an untrusted network.

On first use, ByteCut asks you to pair this browser with the local API. In a
second terminal, print the local access token into your terminal (do not paste
it into chat or a ticket):

```bash
docker compose exec -T bytecut node -e "process.stdout.write(require('node:fs').readFileSync('/app/.bytecut/access-token', 'utf8').trim())"
```

Enter that token in the browser pairing screen. The token is stored in the
Docker data volume with owner-only permissions; pairing sets an HttpOnly,
12-hour browser cookie. To pair a native run instead, open a terminal in
`apps/web` and run:

```bash
node -e "process.stdout.write(require('node:fs').readFileSync('.bytecut/access-token', 'utf8').trim())"
```

If `BYTECUT_ACCESS_TOKEN` is explicitly set in `.env`, use that value instead
of the generated file token. The API rejects unpaired requests and non-local
Host/Origin headers. This is a local single-user safeguard, not multi-user
identity or a substitute for keeping the machine private.

Useful container commands, run from `apps/web`:

```bash
docker compose logs -f bytecut
docker compose stop bytecut
docker compose start bytecut
docker compose down
```

`docker compose down` keeps the named data volume. Do not use
`docker compose down -v` unless you intend to delete local project data.

## 3. Run without Docker

From `ByteCut/apps/web`:

If the Docker app is already using the default ports, stop its service first:

```bash
docker compose stop bytecut
```

Then start the native app:

```bash
cp -n .env.example .env
npm ci
npm run dev
```

This stops the container without deleting its data volume. Start the native
process with `npm run dev`; stop it with Ctrl+C. To return to Docker later, run
`docker compose start bytecut`.

Open **http://localhost:5173**. The API listens on
**http://127.0.0.1:8795**. Local SQLite data is written to
`apps/web/.bytecut/` unless `BYTECUT_DATA_DIR` is changed.
The native app and Docker app use separate data directories by default:
projects in the Docker volume are not automatically copied into the native
directory, and vice versa. Stopping either mode preserves its data.

## 4. Configure credentials

The checked-in `.env.example` is a template, not the active credentials file.
Copy it to `apps/web/.env` and edit the blank values there. The `-n` option
preserves an existing `.env`; `.env` is ignored by Git and must never be
committed or pasted into chat. Restart the server/container after changing
environment values. For Docker, recreate the container so it reads the updated
environment:

```bash
docker compose up -d --force-recreate bytecut
```

| Integration | Environment variables | Notes |
|---|---|---|
| OpenRouter | `OPENROUTER_API_KEY`, `BYTECUT_MAX_COST_USD` | Both are required for generation. The ceiling applies to one complete generation operation, including retries and fallback attempts. |
| ElevenLabs | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Requires an account key and a voice ID available to that account. |
| Local text-to-speech | `BYTECUT_LOCAL_TTS_COMMAND`, `BYTECUT_LOCAL_TTS_ARGS` | Command must be executable by the API process. Arguments may be a JSON array; `{text}` and `{output}` are substituted. In Docker, the executable must exist inside the container. |
| Image generation | `IMAGE_PROVIDER_API_URL`, `IMAGE_PROVIDER_API_KEY` | The current adapter uses a generic JSON HTTP contract; vendor compatibility is not guaranteed. |
| Video generation | `VIDEO_PROVIDER_API_URL`, `VIDEO_PROVIDER_API_KEY` | The current adapter uses a generic JSON HTTP contract; vendor compatibility is not guaranteed. |
| YouTube upload and Analytics | `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REDIRECT_URI` | Configure the same redirect URI in Google Cloud Console. The app requests YouTube upload and read-only Analytics scopes through OAuth. |
| YouTube refresh token | `YOUTUBE_REFRESH_TOKEN` | Optional manual configuration. Tokens received through OAuth are persisted under `BYTECUT_DATA_DIR` with owner-only file permissions; they are not encrypted. |

`POSTGRES_URL` is used by the standalone PostgreSQL schema migration command
only. It does **not** switch the application away from SQLite.

### OpenRouter cost ceiling

Set `BYTECUT_MAX_COST_USD` to a non-negative USD amount before using OpenRouter.
If it is blank or invalid, generation is blocked. Before each model attempt,
ByteCut estimates worst-case exposure from the serialized prompt size, the
requested maximum output tokens, and the current OpenRouter model catalog. It
reserves that estimate across retries and fallback attempts, blocks attempts
that would exceed the configured amount, and checks the provider-reported cost
when the response returns. Unavailable pricing or provider-reported cost fails
closed.

This is a per-generation-operation guard, not an account-wide or lifetime spend
limit. It relies on upstream model pricing and is not a guarantee against
provider billing/routing discrepancies or charges incurred by a request that
the provider completes before returning an error. For a billing-side hard stop,
also configure a spending limit on the OpenRouter API key. The CLI applies the
same configured cap and requires a priced model (the `openrouter/free` alias is
treated as zero-priced).

## 5. Generate and save content

1. Open the **Script** workspace and enter a topic, niche, and research notes.
2. Use template generation for an offline draft, or select an OpenRouter model
   after adding the API key. Model choices are loaded from OpenRouter at runtime;
   the requested free model is preferred when it appears in the live catalog.
3. Edit the outline in the form. It starts with a general explainer structure;
   the behavioral-psychology structure is an optional seed example, not a
   required format. Keep 2-20 unique section titles.
4. Review and edit the script, storyboard, and metadata before exporting.
5. Create/open a project to persist work. Browser autosave writes revisions to
   the local database.
6. Use the review, channel profile, timeline, integrations, and analytics
   panels as available. Those panels do not imply that every external
   integration or collaborative multi-user workflow is production-ready.

The **Review** panel exposes the source ledger, quality reports, blind
candidate comparisons, comments, and approval records for the current project.
The quality audit is heuristic and source verification is a human decision.
Blind comparisons store candidate text and the selected preference without
model identities; this supports a simple manual comparison, not a randomized
or statistically controlled benchmark.

The starter output is an editorial draft, not publish-ready factual content.
Verify claims against primary sources and review rights, privacy, and platform
requirements yourself.

## 6. Python CLI

From the `ByteCut` directory:

```bash
python3 cli/engine.py generate "Why Sleep Matters" \
  --notes "Add your source-backed research notes here." \
  --output .tmp/generated
python3 -m unittest cli/tests/test_engine.py
```

The CLI can generate a package without a model provider. For optional
OpenRouter-backed CLI generation, set `OPENROUTER_API_KEY` in your shell and
set `BYTECUT_MAX_COST_USD` as well. Choose an outline with
`--outline-preset general` or `--outline-preset behavioral-psychology`, or
provide a custom outline with `--outline "Hook" "Evidence" "Next step"`.

## 7. PostgreSQL status and recommendation

The current web application uses SQLite with synchronous `node:sqlite`
queries. The PostgreSQL schema and migration script are groundwork for a
future hosted runtime; no PostgreSQL application adapter or SQLite-to-Postgres
data transfer exists today.

For one person running ByteCut locally, SQLite is the simpler and safer
default. Before hosted, concurrent, multi-user use, implement and test a real
PostgreSQL persistence layer, schema migrations, backup/restore, and a
verified transfer path for existing SQLite projects. Do not point the running
application at PostgreSQL by setting `POSTGRES_URL`.

The optional local PostgreSQL service can be started for schema/migration
development:

```bash
cd apps/web
docker compose --profile postgres-migration up -d postgres
POSTGRES_URL='postgresql://bytecut:bytecut-local@127.0.0.1:55432/bytecut' \
  npm run postgres:migrate
docker compose --profile postgres-migration stop postgres
```

The default development Compose startup does not start PostgreSQL. The
development database credentials above are not suitable for deployment.

## 8. Validation

From `ByteCut/apps/web`:

```bash
npm test
npm run lint
npm run build
```

From `ByteCut`:

```bash
python3 -m unittest cli/tests/test_engine.py
```

## 9. Known limitations

- Local API pairing and Host/Origin checks protect project APIs from unpaired
  browsers; ByteCut still has no multi-user identity or hosted authorization.
- PostgreSQL is not the active application database.
- YouTube refresh tokens persist locally with restrictive file permissions but
  are not encrypted at rest.
- External integrations need credentials and provider-specific testing.
- The image/video adapters use a generic contract and may need vendor adapters.
- Unsupported-claim detection is heuristic; it is not fact verification.
- Real CTR, watch-time, and retention measurements require authorized YouTube
  data after publication.

For architecture and current implementation status, see
[ByteCut Codebase Analysis](./ByteCut%20Codebase%20Analysis.md) and
[STATUS](./STATUS.md).

# ByteCut

ByteCut is a local-first YouTube production engine. It has:

- A Python CLI for repeatable Markdown package generation
- A React + Vite dashboard for editing, previews, and ZIP exports
- An optional server-side OpenRouter integration

## Python CLI

Generate a package from a topic:

```bash
python3 cli/engine.py generate "Why Sleep Matters" \
  --notes "Poor sleep reduces focus and makes stress feel permanent." \
  --output .tmp/generated
```

Generate from an existing Markdown document you have permission to use:

```bash
python3 cli/engine.py generate \
  --from-file "/path/to/your-script.md" \
  --niche "Practical education" \
  --outline-preset behavioral-psychology \
  --output .tmp/generated
```

That psychology outline is an optional seed example, not a required product
structure. The default is a general explainer outline. Provide custom titles
with `--outline "Hook" "Evidence" "Practical takeaway"` or use
`--outline-preset general`.

Run tests:

```bash
python3 -m unittest cli/tests/test_engine.py
```

Each package includes:

- `master-package.md`
- `script.md`
- `storyboard.md`
- `thumbnail.md`
- `metadata.md`
- `project.json`

## Web app

For setup, credentials, Docker, and feature limitations, see the
[User Guide](./UserGuide.md).

Start the browser preview in Docker:

```bash
cd apps/web
cp -n .env.example .env
docker compose up --build -d bytecut
```

Open <http://localhost:5173>. The API status is available at
<http://localhost:8795/api/status>. The container persists local SQLite data
in a Docker volume. On first use, pair the browser with the local access token
as described in the [User Guide](./UserGuide.md#2-start-bytecut-in-a-browser-with-docker).
Stop the service with `docker compose down`.

Run natively instead:

```bash
cd apps/web
npm ci
npm run dev
```

Build for deployment:

```bash
cd apps/web
npm run build
```

The web app accepts pasted notes or uploaded Markdown/text files, previews the generated script, storyboard, and metadata, and exports a ZIP package.

## OpenRouter

Copy the environment template and add a server-only key:

```bash
cd apps/web
cp -n .env.example .env
# Set OPENROUTER_API_KEY=... inside .env
npm run dev
```

The UI can list available models and filter free models. The key is read only by `server.js`; it is not sent to or bundled in the browser.

OpenRouter generation requires `BYTECUT_MAX_COST_USD` in `apps/web/.env`.
It caps one complete generation operation, including its retries and fallback
attempts. Generation fails closed if the cap is missing or a model's pricing
cannot be checked. For account-wide billing protection, also set a spending
limit on the OpenRouter API key; the application cannot control provider-side
billing or pricing discrepancies.

Generate with OpenRouter from the CLI:

```bash
export OPENROUTER_API_KEY="..."
export BYTECUT_MAX_COST_USD="0.10"
python3 cli/engine.py generate "Why Sleep Matters" \
  --provider openrouter \
  --model openrouter/free \
  --notes "Poor sleep reduces focus and makes stress feel permanent." \
  --output .tmp/generated
```

Additional server settings:

```text
OPENROUTER_FALLBACK_MODELS=
OPENROUTER_RETRIES=2
OPENROUTER_TIMEOUT_MS=120000
BYTECUT_MAX_COST_USD=
BYTECUT_DATA_DIR=.bytecut
BYTECUT_WEB_ORIGIN=http://localhost:5173
ELEVENLABS_API_KEY=
ELEVENLABS_VOICE_ID=
BYTECUT_LOCAL_TTS_COMMAND=
BYTECUT_LOCAL_TTS_ARGS=
IMAGE_PROVIDER_API_URL=
IMAGE_PROVIDER_API_KEY=
VIDEO_PROVIDER_API_URL=
VIDEO_PROVIDER_API_KEY=
YOUTUBE_CLIENT_ID=
YOUTUBE_CLIENT_SECRET=
YOUTUBE_REDIRECT_URI=http://localhost:8795/api/youtube/callback
YOUTUBE_REFRESH_TOKEN=
POSTGRES_URL=
```

`BYTECUT_MAX_COST_USD` must be a non-negative number before model generation;
blank means generation is blocked. It is the limit for one generation operation
(all app retries and fallbacks), not total lifetime account spend.

## PostgreSQL migration groundwork

The app remains SQLite-backed. To test the PostgreSQL schema/migration in an
optional local container:

```bash
cd apps/web
docker compose --profile postgres-migration up -d postgres
POSTGRES_URL='postgresql://bytecut:bytecut-local@127.0.0.1:55432/bytecut' \
  npm run postgres:migrate
```

This does not configure the application to use PostgreSQL. See the [User
Guide](./UserGuide.md#7-postgresql-status-and-recommendation) before considering
a hosted deployment.

```bash
docker compose --profile postgres-migration stop postgres
```

The PostgreSQL schema is a hosted-deployment migration foundation. The current Express application runtime is still SQLite-backed.

## Validation

```bash
cd apps/web
npm ci
npm test
npm run lint
npm run build

cd ../..
python3 -m unittest cli/tests/test_engine.py
```

Implementation status: [STATUS.md](./STATUS.md)

Operations (backup, restore, key rotation, health, retention): [docs/ops.md](./docs/ops.md)

Threat model: [docs/threat-model.md](./docs/threat-model.md)

Repository scope and architecture: [ByteCut Codebase Analysis.md](./ByteCut%20Codebase%20Analysis.md)

> Docker note: the app now runs as the `node` user. If an existing `bytecut-data` volume is owned by root, run `docker compose exec -T bytecut chown -R node:node /app/.bytecut` (or recreate the volume) before first use.

## License

Code in this repository is under the MIT License. See [LICENSE](./LICENSE).

Content under `examples/` is not in Git and is not covered by that license. Its source rights are unverified. Confirm the source before you share or publish it.

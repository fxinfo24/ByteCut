# ByteCut Web App

React + TypeScript + Vite interface for the ByteCut content engine.

For complete setup, credentials, Docker, and feature limitations, see the
[User Guide](../../UserGuide.md).

Start the browser preview from this directory:

```bash
cp -n .env.example .env
docker compose up --build -d bytecut
```

Open <http://localhost:5173>. The API status endpoint is
<http://localhost:8795/api/status>. The container binds to localhost and
persists SQLite data in a named Docker volume.

Run natively instead:

```bash
cp -n .env.example .env
npm ci
npm run dev
```

The development command starts the Vite app and the local API proxy.

Optional OpenRouter configuration:

Set `OPENROUTER_API_KEY` in `.env`. Never put the key in React source or Vite variables.
Also set `BYTECUT_MAX_COST_USD`; generation is blocked if the per-operation
ceiling is blank or invalid. Configure a separate OpenRouter key-level spending
limit for account-wide billing protection.
The checked-in PostgreSQL schema/migration is not connected to the Express
runtime; the application currently uses SQLite.

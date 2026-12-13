# ByteCut threat model (short)

ByteCut is a local, single-user app. This note states what it defends, what it does not, and where the weak spots are. It matches the current code. If the code changes, update this note.

## Assets to protect

- Provider keys in `apps/web/.env` (OpenRouter, ElevenLabs, media, YouTube client secret). They cost money if abused.
- The local pairing token and session cookies.
- The YouTube refresh token stored on disk.
- Project data in the `.bytecut` folder (scripts, assets, notes).
- The host machine, if a web page could make the app read or write local files.

## Who we defend against

1. A web page in another browser tab or site. It tries to call the local API, or trick the user into opening a local file path.
2. Another local process or person on the same machine who can read files. Partial defense only. See weak spots.
3. A provider reply that is wrong, huge, or tries to push the app to spend more.

## Defenses in place

- **Loopback only.** The server binds to `127.0.0.1` outside Docker. In Docker, ports publish to `127.0.0.1` only. See `apps/web/compose.yml` and the bind check in `apps/web/server.js`.
- **Pairing.** API routes need a session. The user copies a private token from the data folder into the browser pairing screen. Sessions are random IDs kept on the server, valid 12 hours, revoked on lock. See `apps/web/lib/local-auth.js`.
- **Host and origin checks.** Foreign Host or Origin values are rejected. See `apps/web/lib/local-auth.js`.
- **No secret files over HTTP.** The dev server denies `.env` and `.bytecut` paths. See `apps/web/vite.config.ts`. Docker also keeps `.env` out of the image (`.dockerignore`).
- **File modes.** Data folder is `0700` and the database file is `0600`, best effort. See `apps/web/lib/database.js`.
- **Path confinement.** Video uploads and assets must resolve under the managed assets folder, with an allowed type. See `apps/web/lib/youtube-assets.js`.
- **Cost caps.** One generation has a hard ceiling (`BYTECUT_MAX_COST_USD`; blank fails closed). A rolling 24-hour cap (`BYTECUT_DAILY_MAX_COST_USD`) can block generate, TTS, and media calls.
- **Outbound timeouts.** Provider calls time out (default 30s for most calls). See `timedFetch` in `apps/web/server.js`.
- **Error redaction.** Server logs redact bearer tokens and long secret-like strings. See `redactError` in `apps/web/server.js`.

## Known weak spots (accepted, stated plainly)

- **Not multi-user.** Pairing is a local gate, not accounts, roles, or per-user data isolation. Anyone with the token or an open session has full access.
- **Refresh token at rest.** The YouTube refresh token is a plain file with `0600` mode. It is not encrypted. Anyone who can read the data folder can use it.
- **Same-machine reader.** File modes stop other users in some setups. A process running as the same user can still read the token, keys, and database.
- **No TLS.** Traffic stays on loopback, so plain HTTP is accepted for local use. Do not expose the ports to a network.
- **Running browser is trusted.** A paired browser can delete projects and call paid providers up to the caps. Malware in the browser defeats pairing.

## Rules for safe use

- Keep ports on loopback. Do not publish to `0.0.0.0`.
- Never share the pairing token in chat. Rotate provider keys that were ever exposed (see `docs/ops.md`).
- Set a hard limit on each provider key itself, in the provider account.
- Back up the whole `.bytecut` folder as one set. See `docs/ops.md`.

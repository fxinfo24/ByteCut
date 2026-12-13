# ByteCut operations

Short notes for local use. No secret values belong in this file.

## Health check

- Open `http://localhost:8795/api/status`. A good reply has HTTP 200.
- In Docker, `docker compose ps` should show the `bytecut` service as healthy.
- If status fails, read the container log first: `docker compose logs bytecut`.

## Backup

1. Stop the app: `docker compose stop bytecut` (in `apps/web`).
2. Copy the whole data folder together, so the database files stay in sync:
   - Docker volume `bytecut-data`, or native folder `apps/web/.bytecut`.
   - Copy `bytecut.sqlite`, `bytecut.sqlite-wal`, and `bytecut.sqlite-shm` as one set.
   - Also copy `access-token` and `youtube-refresh-token` if present. Keep them private.
3. Start the app again: `docker compose up -d bytecut`.

Do not copy only the `.sqlite` file while the app is running. The `-wal` file can hold recent data.

## Restore

1. Stop the app.
2. Put the copied files back into the data folder or volume, all files together.
3. Start the app and check `/api/status`.
4. Pair the browser again if the session was cleared by a restart.

## Rotate a key

1. Make a new key in the provider account.
2. Put the new value only in the private `apps/web/.env` file. Do not commit that file.
3. Restart the app: `docker compose restart bytecut`.
4. Check `/api/status`, then delete the old key in the provider account.
5. Rotate any key that was ever shared, saved in plain chat, or stored outside the private env file.

## Cost caps

- `BYTECUT_MAX_COST_USD` limits one generation. Blank fails closed.
- `BYTECUT_DAILY_MAX_COST_USD` limits spend in any rolling 24 hours. Blank means off.
- Set a hard limit on the provider key itself as a second guard.

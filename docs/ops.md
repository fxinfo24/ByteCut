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

## Data retention

What the app keeps, and what it drops on its own:

- **Project revisions:** only the latest 100 revisions per project are kept. Older ones are deleted when a new revision is saved. See `recordRevision` in `apps/web/server.js`.
- **Login sessions:** kept in memory only, for 12 hours. A restart clears them. You pair again after a restart.
- **YouTube login handshakes:** kept in memory for 10 minutes, at most 500 at a time.
- **Model list cache:** kept in memory for 5 minutes.
- **Deleted projects:** the delete route removes the project row and its revision rows, and linked rows through cascade rules. Asset files on disk under `.bytecut/assets` are not deleted by that route. Remove them by hand if you need the space.
- **Backups:** manual only (see Backup above). The app makes no automatic backup and sets no automatic expiry date for backup copies. Delete old backup copies yourself when they are no longer needed.

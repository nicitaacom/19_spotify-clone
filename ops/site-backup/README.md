# Full-site backup operations

The worker supports the dedicated self-hosted Supabase Compose project. It needs Node.js 22 or later,
GNU tar and coreutils, Docker Compose v2, and host access to the project’s data mounts. The website
container talks to the worker over a private interface and uses its regular site-owner sign-in.

## Configure the VPS

1. Copy the files in this directory to `/opt/jokik-site-backup`. Copy `config.example.json` to
   `/etc/jokik-site-backup.json`. Confirm the actual Compose service names with `docker compose
   config --services` and use `docker inspect --format '{{json .Mounts}}' <container>` to identify
   container mount targets. Set `database.key` and, for a nested `PGDATA`, `database.subdirectory`.
   Include every persistent media backend mount. The example uses MinIO. For a filesystem-backed
   Storage service, configure its persisted object directory instead. External WAL, tablespaces,
   and remote object storage require a different snapshot mechanism.
2. Ensure PostgreSQL and all configured media services are part of the dedicated project and its
   `stop` lifecycle. Reserve enough space for two compressed archives and the staged data. Make the
   spool root-only and put it on persistent storage. Use a private host address reachable from the
   music container for `bind`. Restrict access to that container and host administrators in the VPS
   firewall. Verify the gateway URL reaches the same target project.
3. Use a root-owned, mode `0600` `/etc/jokik-site-backup.secrets` with `SITE_BACKUP_KEY` (32 random
   bytes encoded as base64), `SITE_BACKUP_WORKER_TOKEN` (a separate high-entropy secret), and
   `SUPABASE_SERVICE_ROLE_KEY` for the target. Store the recovery key securely off-host. Supply the
   same recovery key for restores on another compatible VPS. Configure only `SITE_BACKUP_WORKER_URL`
   and `SITE_BACKUP_WORKER_TOKEN` in the website service.
4. Install `jokik-site-backup.service` in `/etc/systemd/system`, set `ExecStart` to the host Node
   binary if needed, and start it with systemd. Take a backup and rehearse a restore against an
   isolated copy of the exact PostgreSQL and storage images and volume layout before exposing the
   controls on the live site. Configure the destination gateway, JWT and service credentials,
   OAuth, and owner IDs. The Compose database credentials must match the roles in the snapshot.

## Restore and rollback

The worker records the active mounts in `active-compose.json` inside its spool. Use the same
Compose project and include that file as the final `-f` argument for every subsequent Compose
start, stop, or update. Keep the spool with the host operational state. A worker restart uses its
maintenance journal to recover an interrupted cutover. Temporary jobs and cached downloads expire
after 24 hours. Previously active volumes are retained for rollback. Remove old inactive volumes
manually after confirming the live and rollback mount sets.

Run the isolated database and media test from a Docker host with access to its volume files using
`node --test tests/siteBackupWorker.test.mjs`. It creates a separate Compose project and checks
snapshot replacement, corrupted archives, upload resumption, unsuccessful activation, and rollback.

If the website sign-in is unavailable, start the compatible destination stack and use the worker
from the host with its existing environment. Both commands replace the database and stored media.

```bash
node /opt/jokik-site-backup/recover.mjs restore /path/to/snapshot.musicbackup --replace
node /opt/jokik-site-backup/recover.mjs rollback --replace
```

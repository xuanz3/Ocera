# Hosting, upgrades and recovery

## Run one local instance

Use Node.js 24 or later. Run `npm ci` and `npm run build` from the repository root, or unpack a prebuilt web release. Start the account service with `node serve.mjs --hub` and open [the local app](http://127.0.0.1:4178/). Setting `OCERA_DB` also enables accounts. Leave it unset and omit `--hub` to run only the editor.

The default database is `~/Library/Application Support/Ocera/hub.sqlite` on macOS. On Windows and Linux, look for `Ocera/hub.sqlite` under the local application data or XDG data directory. The browser library is separate. Before upgrading, record the exact site address, browser profile and database path, and verify the backups.

## Host the Node service

The example uses a single Linux host, persistent storage and an HTTPS reverse proxy on the same machine. Ocera binds to the loopback interface.

1. Install the built app under `/opt/ocera`. Create an `ocera` user and group without interactive login. Make the app directory read-only. Create `/etc/ocera` and restrict `/var/lib/ocera` to the service user.
2. Copy the [environment example](../deploy/runtime.env.example) to `/etc/ocera/runtime.env`. Set the complete HTTPS origin without a trailing slash. Generate a separate random invitation of at least 16 characters. Restrict this file to administrators. Changing the invitation affects new registrations only.
3. For a **new database**, run `node server/maintenance.mjs keygen /etc/ocera/storage.key`. Give ownership to the service user, set permissions to `0600` and keep a separate offline copy. Encrypted backups require this key. For existing databases, follow the migration procedure below.
4. Install the [systemd unit](../deploy/ocera.service) and check the absolute Node executable path. Adapt the [Caddy configuration](../deploy/Caddyfile) to your domain. The proxy must overwrite the client address header. Keep configuration files outside Git and `dist`.
5. Start the service. Check `GET /healthz` for process health and `GET /readyz` for the web entry point and database. Monitor disk space, failed requests and backup age. Exclude authorization headers, request bodies and invitation codes from logs.

The Node service measures storage in bytes of uncompressed project JSON. Defaults are 64 MiB per account, 70 MiB per request, 200 accounts and 500 project records per account, including withdrawal markers. Size the service for available storage and backups. The service can read synced content and metadata. Browser storage and exported files have separate protection requirements.

## Back up, migrate and restore

Run commands from the app directory. Create the parent directories first and choose a **new destination file** for each operation. Online backup is supported. Stop writes before migration or restore, and retain the original database and application.

```sh
export OCERA_KEY_FILE=/etc/ocera/storage.key
node server/maintenance.mjs backup /var/lib/ocera/hub.sqlite /backups/hourly.sqlite
node server/maintenance.mjs verify /backups/hourly.sqlite
node server/maintenance.mjs restore /backups/hourly.sqlite /var/lib/ocera/restored.sqlite
node server/maintenance.mjs verify /var/lib/ocera/restored.sqlite
```

- **Plaintext migration.** Unset `OCERA_KEY_FILE` to back up and verify a plaintext database. Then set the new key file and run `node server/maintenance.mjs encrypt /backups/plain.sqlite /var/lib/ocera/sealed.sqlite`. Verify the result before changing `OCERA_DB`. Protect the original plaintext snapshot separately.
- **Restore.** Restoration clears device sessions and pending key rotations. Account key digests and projects return to the snapshot revision. Review subsequent withdrawals, account deletions and key changes before reopening access. Preserve unsent drafts on every device.
- **Retention.** The database contains synced projects only. It excludes private projects and device-local notes. Schedule backups, keep off-host copies, expire old snapshots and rehearse restores.
- **Cutover.** Verify the replacement database, switch configuration and restart. Check readiness, login, reading and a test save. For rollback, preserve any later writes before stopping the service and restoring the matching app and snapshot.

This setup targets individuals and small invitation groups. It does not provide multi-instance coordination, external identity providers or email recovery. Test network access, load, restoration and retention in your hosting environment before opening registration.

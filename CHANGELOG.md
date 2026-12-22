# Ocera changelog

## 0.9.2 · A quieter workspace

- The sample novel uses a typeset cover, character initials and location labels. Opening an older library or backup retires the five bundled illustrations and preserves custom media.
- The web edition has a compact account form and a new download page with matching light and dark screenshots.
- The standalone packages include the updated offline workspace. Use the same browser profile and site address to reopen existing web drafts.

## 0.9.1 · Web accounts and downloads

- Edit a pen name, bio and avatar color. Review active devices, synced projects and storage use in one place.
- Redeem an invitation for a founding author badge and twice the standard sync quota.
- Choose a platform on the download page, check installation requirements and verify a download against the SHA-256 manifest. Standalone packages remain at 0.9.0.
- Deploy the web app and account service together on Cloudflare Workers with a SQLite-backed Durable Object.

## 0.9.0 · Accounts, sync and recovery

This release supports individual writers and small invite-only groups. Keep the original browser profile and site address when upgrading an existing library.

### Accounts and devices

- Each new sign-in receives a revocable device credential. Review active devices, remove a lost device or sign out of the current one.
- Save a replacement sign-in key before confirming the rotation within ten minutes. Deleting an account requires the original credential and leaves local drafts in place.
- External hosting requires HTTPS, an invitation, a persistent database and a separate storage key. The service can read synced content.

### Manuscript recovery

- Sync compares project revisions. Concurrent edits preserve a private local copy. If storage is tight, the client can send image previews while keeping originals on the device.
- Withdrawing a project blocks delayed uploads. Other devices preserve unsent changes when they next sync successfully.
- New maintenance commands back up, verify, encrypt and restore databases. Restoring into a new file clears device sessions.
- Fixed same-origin requests in WebKit and preserved earlier local entry points and project revisions.

### Installation and upgrades

- **Web and account service.** Extract `Ocera-0.9.0-Web.zip` and run `node serve.mjs --hub --open` with Node.js 24 or later. Build source archives first.
- **Upgrades.** Back up ordinary projects and the account database. Stop the old service and reuse the original address and database path. Confirm your sign-in key is safe before signing out and back in for a device credential. Convert existing plaintext databases offline before enabling encryption.
- **Standalone apps.** The macOS universal build is ad hoc signed. Windows and Linux archives include x64 and ARM64 builds. Android uses a test signature. The iOS simulator build targets Apple silicon, and the device build requires your own signature. These apps save locally.
- **Checksums.** Compare the SHA-256 digest of your download with the same filename in `SHA256SUMS.txt`. Try saving and reopening the sample before moving a manuscript.

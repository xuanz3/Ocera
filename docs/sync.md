# Accounts and project sync

Ocera saves edits in the local library first. When sync is enabled, the foreground [scheduler](../src/cloud.ts) waits for pending writes and checks revisions for the selected projects. A [worker](../src/cloud.worker.ts) prepares snapshots and image previews. Typing, chapter changes and undo remain available while a request is in flight.

The [client](../src/hubClient.ts) sends same-origin JSON to the [account service](../hub.mjs). The [vault](../server/vault.mjs) scopes each project to the authenticated account. SQLite transactions keep revision checks and writes together.

## Requests

Send a UTF-8 JSON object with a string `action` to `POST /api/ocera`. Set `Content-Type: application/json`. Authentication uses `Authorization: Bearer <token>` except for registration. Never put credentials in URLs. Timestamps are Unix milliseconds.

| Action | Additional fields | Result |
| --- | --- | --- |
| `register` | `name`, `invite` when required | Returns `me` and the sign-in key as `token`. Save the key immediately. |
| `connect` | `label` | Exchanges a sign-in key for a device `token`, `expires` and `me`. |
| `state`, `profile` | None for reads. Supply `name` for edits. | Returns `me` with the account ID and pen name. |
| `sessions` | None | Lists active `devices` and the `current` device ID. |
| `removeSession`, `disconnect` | `device` for another device, none for the current one | Revokes a device credential and preserves local drafts. |
| `prepareRotation` | `master` | Returns `replacement` and `expires`. A new request supersedes the previous one. |
| `confirmRotation` | `master`, `replacement` | Confirm within ten minutes. Invalidates the previous key and other device sessions. Confirming with the master credential clears all device sessions. |
| `deleteAccount` | `master`, `confirm` | Requires the account ID as confirmation. Removes the server account, devices and synced copies. |
| `index` | None | Returns `quota` and `files` with `id`, `rev`, `bytes` and `gone`. |
| `pull` | `id` | Returns a saved `project` and its `rev`. |
| `push` | `id`, `base`, `project` | Checks ownership, project ID, privacy, format, quota and base revision. Returns the new revision. |
| `revoke` | `id` | Clears the content and retains a `gone=1` marker. Repeating the request returns the same withdrawal revision. |

Device credentials last 90 days. An account can have 24 active devices. Adding a device clears expired entries and removes the oldest remaining session if necessary. A device credential alone cannot replace a lost sign-in key.

## Conflicts and withdrawals

A first upload uses `base=0`. If two devices start at revision 1, only one can commit revision 2. The other receives `409 revision_conflict` and checks the index again. When both copies changed, the client preserves local work as a new private project before accepting the remote revision. It also checks the index after losing an upload response.

If an upload finishes first, withdrawal immediately removes its content. If withdrawal wins, late uploads receive `410 withdrawn`, including a first upload that was in flight. Create a new ordinary copy to sync again. Other devices process withdrawals on their next successful sync and preserve unsent work. Deleting a local copy alone does not withdraw a synced project.

## Failure handling

Branch on `code`. The `error` string is intended for display.

| Response | Handling |
| --- | --- |
| `401` or `403` | Check credentials, origin, invitation and project privacy. |
| `409` | Distinguish a stale revision from `project_limit` or `rotation_expired`. |
| `413` | Inspect `quota_exceeded` or `body_limit`. A smaller image preview can reduce the transfer size. Keep the original locally. |
| `422 invalid_project` | Preserve the draft and check project format and app version. |
| `429` | Respect `Retry-After`. Keep local changes until connectivity returns. |

The [HTTP regression tests](../tests/http.test.mjs) cover two-device writes, withdrawals and storage accounting. See [operations](operations.md) for backups and recovery.

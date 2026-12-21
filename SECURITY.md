# Security and privacy

Report suspected issues affecting manuscripts, account access or devices privately to [@xuanz3](https://github.com/xuanz3) through a mutually verified private channel. Keep credentials, real manuscripts, databases, backups, browser storage and network traces out of issues, pull requests and build logs.

## What to include

Provide the version, operating system, entry point, scope, expected result and observed behavior. Reproduce the issue with a fictional project in a fresh browser profile. Remove account identifiers from diagnostic messages. If data may already be missing, preserve the local copy and pause sync on other devices before trying to reproduce it.

## Responding to a problem

| Situation | Action |
| --- | --- |
| Lost device | From a trusted device, open account settings and revoke the lost device. Copies already downloaded to that device remain there. |
| Exposed sign-in key | Rotate the key on a trusted device. Save the replacement separately and confirm it within ten minutes. Review the device list and synced projects. |
| Leaked invitation | Replace the invitation in the service configuration and apply the change. Review recent registrations. Existing accounts remain valid. |
| Compromised host or storage key | Suspend external access, isolate the host and review logs and snapshots. Preserve the original key for recovery. Restore in a trusted environment and assess whose data may be affected. |

## Data boundaries

- A signed-in browser stores a revocable device credential. Use a separate operating system account and browser profile on shared computers. Signing out leaves local manuscripts intact.
- The server operator controls the storage key. The running service can decrypt synced content. Project identifiers, revisions, sizes, timestamps and device names may be visible as metadata.
- Withdrawal prevents future uploads under the same project ID. Offline devices process the withdrawal on their next successful sync. Exports and older backups have independent retention requirements.
- Local private projects stay outside account sync. Verify a direct device transfer before clearing site data or uninstalling an app.

Maintenance targets the latest release. Follow the [operations guide](docs/operations.md) to back up and test restoration before upgrading.

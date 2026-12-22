# Deploy Ocera on Cloudflare Workers

One Worker serves the editor, downloadable apps and account API on the same origin. A SQLite-backed Durable Object stores accounts and synced projects. The Wrangler configuration includes the binding and initial migration. No separate Pages site, D1 database or R2 bucket is required.

## Connect GitHub

1. Open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages), select **Create application** and choose **GitHub**. Select `xuanz3/Ocera`. Access to this repository is sufficient.
2. Configure the production build as shown below. Select **Save and Deploy**. The site and packages will be public. Until the next step is complete, the account API returns HTTP 503.
3. In the Worker, open **Settings → Variables and Secrets → Add**. Choose **Secret** and enter both runtime secrets. Select **Deploy**. Build variables alone are available only to the build process.

| Setting | Value |
| --- | --- |
| Worker name | `ocera`, matching `wrangler.jsonc` |
| Production branch | `cloudflare` |
| Root directory | Repository root |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Preview branches | Disable unless using isolated test data |

| Runtime secret | Value |
| --- | --- |
| `OCERA_CREATOR_CODE` | An invitation code of 8 to 128 characters, used for registration and rewards. |
| `OCERA_STORAGE_KEY` | 32 random bytes encoded as 64 hexadecimal characters. Preserve the original value for upgrades. |

If you have a local deployment kit, copy each value from its private `.ocera-secrets.json` file without the surrounding quotation marks. Keep a secure backup outside the repository. Losing the storage key may make existing projects unreadable. Keep credentials out of build commands, the source tree and `dist`.

The [package catalog](../download/catalog.json) records the size and SHA-256 checksum of each file in `download/packages`. A clean build verifies all six packages. No GitHub download token is needed. After connecting the repository, production branch pushes can deploy automatically. Review triggers under **Settings → Build**.

See [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/), [build configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) and [runtime secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

## Verify the deployment

Start with the Worker address shown in the dashboard. If the editor loads but `/readyz` returns 503, check the two runtime secrets and the storage binding in the production Worker. Keep the existing storage key.

| Path | Expected result |
| --- | --- |
| `/readyz` | HTTP 200 and `{"ok":true}` once account storage is available. |
| `/#/account/cloud` | Register a test account and save the sign-in key. Check the founding author badge and 128 MiB quota. |
| `/download/` | Select a build for the current platform and verify its SHA-256 digest. |
| `/` | Open the editor. Sign in on another device using the same site and test sync with a fictional project. |

[Ocera on the web](https://ocera.xzcompany.workers.dev/) and its [download center](https://ocera.xzcompany.workers.dev/download/) ship with version 0.9.2. The standalone apps store projects locally. See the [platform notes](../native/README.md) for signing limitations. For iPhone and iPad, open the web app in Safari and choose **Share → Add to Home Screen**.

Changing the site address creates a separate browser library. Export and import ordinary projects or transfer private projects directly between devices. Existing local accounts do not automatically move to the server. The running service can read synced projects.

## Invitations and limits

Registration requires an invitation by default. Invited authors receive the founding author badge and a personal limit of 128 MiB. To enable ordinary 64 MiB accounts, set `OCERA_REQUIRE_INVITE` to the string `"false"` in `wrangler.jsonc` and redeploy. Existing authors can redeem a code in account settings. Rewards do not stack. Changing the code leaves previous grants intact.

The configuration allows up to 100 accounts, 6 MiB per synced project and 512 MiB across the site. Personal quotas share the remaining site capacity. Installer files are separate. Check [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [Durable Objects usage](https://developers.cloudflare.com/durable-objects/platform/pricing/) before expanding access.

## Optional Mac deployment kit

From the `cloudflare` checkout, run `npm ci`, `npm run build` and `npm run bundle:cloudflare -- ../Ocera-deploy`. Choose a new output directory. The packager verifies the files and never copies production secrets.

Place the two secrets in a private JSON object at `.ocera-secrets.json` in the kit directory. Restrict permissions to `0600`. Preserve both values on upgrades. Run `./Deploy\ Ocera.command --check` to validate locally. To publish manually, open the command file, authorize Wrangler in the browser and verify the account and Worker name before confirming.

The kit uses [Wrangler deployment options](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy) to publish the service, web assets and runtime secrets together. Back up the private file separately and keep the kit out of version control.

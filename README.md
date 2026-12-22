<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/header-dark-3x.png">
  <img src="public/brand/header-light-3x.png" width="182" alt="Ocera">
</picture>

# A writing studio for novels and their worlds

Ocera keeps your manuscript, characters, maps and timeline in one local library. Write offline, trace a detail back to the paragraph where it first appeared, or explore a different ending without changing the original story.

[Open Ocera](https://ocera.xzcompany.workers.dev/) · [Get the app](https://ocera.xzcompany.workers.dev/download/) · [Releases](https://github.com/xuanz3/Ocera/releases/latest) · [Run locally](#run-locally) · [Deploy on Cloudflare](https://github.com/xuanz3/Ocera/blob/cloudflare/docs/cloudflare.md) · [Data and privacy](SECURITY.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/writing-dark.jpg">
  <img src="docs/screenshots/writing.jpg" alt="Chapter four of Mist Harbor, with the manuscript between the chapter list and notes about the cast, setting and unresolved clues.">
</picture>

## Follow a thread through the book

In *Mist Harbor*, Lin finds a letter with tomorrow’s postmark. What does she know when she steps off the ferry? Who handed her the attic key? Open a chapter to see the facts established by that point in the story.

- **Write.** Compare chapters side by side, preview replacements across a book and restore a passage from an earlier draft. Adjust type, line spacing, text width, paragraph focus and motion.
- **Track continuity.** Link a character, clue or event to a passage. If the text changes, Ocera keeps the confirmed detail and flags the source for review.
- **Build a world.** Draw a coastline, zoom into a district and connect places to chapters. Several books can share a world and its timeline.
- **Try another ending.** Branch from a chapter to explore a different sequence of events while preserving the original.

| World map | Character profiles |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/planet-dark.jpg"><img src="docs/screenshots/planet.jpg" alt="The continents and seas of Pelagos, with Mist Harbor marked on the coast."></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/people-dark.jpg"><img src="docs/screenshots/people.jpg" alt="Chapter-aware profiles for Lin Wei, Shen Yu and Aunt May."></picture> |

Screenshots use a fictional English manuscript. The interface supports English, Simplified Chinese, Traditional Chinese, Japanese and Korean. Changing the interface language leaves your manuscript untouched.

## Run locally

Use **Node.js 24 or later**. To run the packaged web app, extract `Ocera-0.9.2-Web.zip` from [Releases](https://github.com/xuanz3/Ocera/releases/latest) and run `node serve.mjs --hub --open` in the folder containing `serve.mjs`.

To build from source, run these commands in the repository root.

```sh
npm ci
npm run build
npm start
```

Open [localhost on port 4178](http://127.0.0.1:4178/). You can start writing without an account. For a local editor without the account service, leave `OCERA_DB` unset and run `node serve.mjs`. For frontend development, use `npm run dev`.

The [cloudflare branch](https://github.com/xuanz3/Ocera/tree/cloudflare) contains the Workers deployment, account dashboard and download center. Follow the [deployment guide](https://github.com/xuanz3/Ocera/blob/cloudflare/docs/cloudflare.md) to connect GitHub and configure runtime secrets.

## Where your drafts live

Your web library lives in IndexedDB, scoped to a browser profile and origin. If a library looks empty, check the original browser, profile, protocol, host and port before clearing any site data.

| Task | How to do it |
| --- | --- |
| Back up a project | Export an ordinary project as an `.ocera` file. Importing it creates a separate copy. |
| Continue on another device | Open the same hosted site on both devices. Save your sign-in key, review project selection and enable [sync](docs/sync.md). |
| Move a private project | Use direct device transfer. Verify the chapters and media on the receiving device before deleting the original. |
| Reconcile simultaneous edits | Compare the local private conflict copy with the synced project before merging passages. |
| Preserve device-only material | Move important simulation notes and inbox entries into the project before switching devices. |

The standalone apps in the current release store drafts locally. Synced projects use the web account service, which can read their contents. Review the [platform notes](native/README.md) and [security guide](SECURITY.md) before migrating.

## Development

[Contributing](CONTRIBUTING.md) · [Hosting and recovery](docs/operations.md) · [Sync protocol](docs/sync.md) · [Release history](CHANGELOG.md) · [Third-party licenses](NOTICE.txt)

The editor uses React and ProseMirror. [Client code](src) includes the writing workspace, world model, local storage and background workers. The [server](server) handles accounts, device sessions, project revisions and recovery. Run `npm run check` for formatting, type checks and automated tests.

All rights reserved for Ocera source code, branding and sample text. Third-party components retain their respective licenses.

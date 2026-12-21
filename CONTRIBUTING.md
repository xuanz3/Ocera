# Contributing to Ocera

## Local checks

Use Node.js 24 or later, npm, Chrome and Playwright WebKit. Run the following from the repository root.

```sh
npm ci
npm run check
npm run build
npx playwright install webkit
npm run test:access
```

Start a temporary account service with `OCERA_DB=:memory: node serve.mjs --port 42718`. Its test accounts disappear when the process exits. Use a fresh browser profile. In another terminal, run the relevant checks.

```sh
export OCERA_URL=http://127.0.0.1:42718/
npm run test:layout -- chromium webkit
npm run test:studio
npm run test:space
```

## Choose regression tests

Run the scripts below with `npm run`.

| Area | Scripts and checks |
| --- | --- |
| Typing and layout | `test:studio`, `test:writing`, `test:repeat`. Check composition, held deletion, selection and undo on real keyboards. |
| Local storage | `test:browser`. Reopen projects, edit in two windows, recover older projects and test quota failures. |
| Accounts and sync | `test:server`, `test:access`, `test:space`. Cover conflicts, withdrawal, expiry, restart and recovery. |
| Worldbuilding | `test:world`, `test:planet`, `test:adaptation`. Check chapter boundaries, branch isolation and map persistence. |
| Navigation and languages | `test:layout`, `test:space`. Check 320 px layouts, keyboard focus and both themes. |

Keep interface labels aligned across all four translations in `src/locales`. Include the device, refresh rate, manuscript size and sampling method with performance results.

## Screenshots

After a production build, run `npm run screenshots` to capture the writing desk, world map and character profiles in English. The test uses a disposable Chrome profile and a fictional manuscript. Inspect the six captures in `docs/screenshots` for truncated titles, clipped controls and map labels. Never use an author's workspace.

## Submitting changes

Keep a branch focused on one problem. Describe the behavior change in each commit. Include a legacy fixture, failure cases and rollback instructions for format changes. Report the checks you ran and any untested platforms.

Before releasing, verify version numbers, the changelog and runtime licenses. Build from a clean checkout. Check the offline manifest, [platform packages](native/README.md) and SHA-256 checksums. Follow the [security policy](SECURITY.md) when handling keys or author data.

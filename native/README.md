# Building the standalone apps

Start in the repository root. Run `npm ci` and `npm run build`. Check that `dist` contains the current HTML, assets and service worker. Use a fresh staging directory for each build. The native shells open the shared web editor in a standalone window or system WebView.

## macOS and iOS

Use a Mac with Xcode. Build for Apple silicon, the iOS simulator and iOS devices, then merge the Intel slice into a fresh Mac build. Run the universal script only once per staging directory.

```sh
stage=$(mktemp -d)
sh native/apple/build.sh "$stage"
sh native/apple/universal.sh "$stage"
codesign --verify --strict --all-architectures "$stage/macosx/Ocera.app"
```

The bundled listener serves local resources over loopback on port 41971 for macOS and 41972 for iOS. The page loads no external scripts. The Mac and simulator builds are signed locally. The Mac archive has no notarization. The device build requires a valid team signature and provisioning profile. These are test builds for local writing.

## Android

Use a JDK, Android API 36 and the SDK tools [AAPT2](https://developer.android.com/tools/aapt2), D8, zipalign and apksigner. Set `JAVA_HOME`, `ANDROID_JAR` and `BUILD_TOOLS` to the JDK, android.jar and build tools directory. See [Android command-line builds](https://developer.android.com/build/building-cmdline).

```sh
stage=$(mktemp -d)
export OCERA_KEYSTORE="$stage/debug.keystore"
sh native/android/build.sh "$stage/Ocera.apk" "$stage"
```

The script generates a debug key when the file is absent. Keep production keys away from this script. Reuse your own test key for in-place upgrades. Never distribute the keystore. The Android shell resolves `appassets.androidplatform.net` inside the app and uses the system document picker.

## Windows and Linux

Install the [Go toolchain](https://go.dev/dl/). The desktop shell uses only the standard library. The script builds amd64 and arm64 binaries for both platforms and a reference Mac server. The distributed Mac app uses the Swift shell.

```sh
stage=$(mktemp -d)
sh native/desktop/build.sh "$stage/bin" "$stage"
```

Include the generated `Go-LICENSE.txt` and the repository `NOTICE.txt` with the Windows and Linux archives. The desktop app serves files locally and opens an application window in a supported browser. Use `--serve` to inspect the static server alone. The Windows test binaries are unsigned.

## Verify a build

Compare the bundled entry page, translations, styles, offline manifest and workers against the intended web build. Save and reopen a sample chapter offline, then test migration with a copy of an ordinary project. Standalone packages exclude the account database. Run the [web service](../README.md) separately for multi-device sync.

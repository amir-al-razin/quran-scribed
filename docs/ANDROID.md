# Android app

Quran Scribe ships as an offline-first Android app built with Capacitor 9 from the same web codebase (`src/`). All Quran text, translations, all 604 Madani mushaf page fonts, and the on-device PP-OCRv5 Arabic handwriting recogniser (ONNX model + ONNX Runtime Web WASM) are packaged inside the APK so the app works in airplane mode from the first launch with no downloads. Only two things need internet, both from Quran Foundation's servers over HTTPS: a recitation, when Play is pressed, and the meanings of single words, which stay on the phone for less than a week. No service worker runs inside the Android app.

## Install the APK on a phone

1. Download `app-debug.apk` from the GitHub Actions workflow artifacts (or take it from `android/app/build/outputs/apk/debug/app-debug.apk` after a local build).
2. Transfer it to your Android phone (or open the download directly on the phone).
3. Tap the APK file to install. Android may ask you to allow installing apps from your browser or file manager ("Install unknown apps").
4. Open **Quran Scribe** from your app drawer. It works offline immediately.

Note: `app-debug.apk` is signed with a local debug key for testing and sideloading. It is not meant for Play Store submission.

## Build it again

Requirements:
- Node.js 24+
- JDK 21 (for Capacitor 9 / Android Gradle Plugin)
- Android SDK with Build-Tools and Platform 37

Steps:

```bash
npm install
npm run build
node scripts/android-sync.mjs
cd android
./gradlew assembleDebug assembleRelease --no-daemon
```

If Gradle cannot find the SDK automatically, set `ANDROID_HOME` or create `android/local.properties` (git-ignored) with:

```properties
sdk.dir=/path/to/your/Android/Sdk
```

Outputs:
- Debug APK (local debug key): `android/app/build/outputs/apk/debug/app-debug.apk`
- Release APK (unsigned): `android/app/build/outputs/apk/release/app-release-unsigned.apk`

## Handwriting recognition

Default on Android (and web): **PP-OCRv5 Arabic + word-by-word forced CTC**, bundled directly inside the APK (no download required, works offline from first launch).

Comparison on **97 clean single-word Calliar test files** (3+ letters, MIT) run inside the Android emulator (`qs_test`):

| Recogniser | Correct confirmed (TP) | Near-miss FP | Random-wrong FP | Avg ms / word | First-launch download? |
|---|---:|---:|---:|---:|---|
| **PP-OCRv5 Arabic (default, bundled)** | **30 / 97 (30.9%)** | 1 / 97 (1.03%) | 0 / 97 (0.00%) | **22.0 ms** | None |
| ML Kit Digital Ink `ar` (no `preContext`, top-1 exact) | 23 / 97 (23.7%) | 0 / 97 (0.00%) | 0 / 97 (0.00%) | 43.6 ms | Yes (~12s download) |
| ML Kit Digital Ink `ar` (with `preContext`, top-1 exact) | 26 / 97 (26.8%) | 0 / 97 (0.00%) | 0 / 97 (0.00%) | 45.1 ms | Yes (~12s download) |

PP-OCRv5 remains the default because it needs no download, works offline from first launch, confirms more words, and runs roughly twice as fast on-device. Both follow the same rule: confirm only when sure and leave everything else as **Please check**. This is not perfect: in this test the default confirmed one wrong word out of 97 (it read احمد for محمد). The samples are single words, not whole ayahs.

## Colour tokens

Android theme, splash, adaptive icon, and notification colours live in one small file:
- `android/app/src/main/res/values/colors.xml`

At runtime, status bar and navigation bar colours are read directly from the `--bg` CSS variable in `src/ui/styles.css`.

## Permissions used

- `INTERNET`: fetches a recitation when the user presses Play, and word meanings when an ayah is opened to practise or a word is tapped in the mushaf (and an optional remote model download, if ever invoked); nothing written leaves the device.
- `POST_NOTIFICATIONS`: asked at runtime (Android 13+) only when the user turns daily reminders on.
- `RECEIVE_BOOT_COMPLETED`: keeps scheduled daily reminders after a device restart.
- `VIBRATE`: optional light tap vibration controlled in Settings.
- Camera feature is declared optional (`android:required="false"`). No broad storage permissions and no `SCHEDULE_EXACT_ALARM` permission are requested.

## What a Play Store release would need

1. **Release signing key**: generate an upload keystore stored outside the repo (or in CI secrets), never committed to git, and sign an Android App Bundle (`.aab`) with `./gradlew bundleRelease`. Enable Play App Signing in Play Console.
2. **Version bumping**: increment `versionCode` and `versionName` in `android/app/build.gradle` for each upload.
3. **Target API & 64-bit / R8 review**: verify the release bundle with Play Console's pre-launch report on real devices under R8 minification (`minifyEnabled true`).
4. **Store listing assets**: feature graphic, high-res icon, screenshots across phone/tablet sizes, short and full descriptions.
5. **Privacy policy & Data safety form**: host a plain privacy policy URL and declare that no user data is collected or shared. Mention that pressing Play fetches a recording from Quran Foundation's servers, which see the IP address.
6. **Testing track**: roll out to an internal/closed testing track first and verify daily reminders, camera capture, stylus input, and backup export/import on physical phones across Android versions.

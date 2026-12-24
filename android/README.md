# Lumaire Native Android & Google TV Apps

Multi-module Kotlin + Jetpack Compose project for **Lumaire** phones/tablets (`:app-mobile`) and **Google TV / Android TV** (`:app-tv`).

## Download Prebuilt APKs

Every push affecting `android/` triggers [`.github/workflows/build-android.yml`](../.github/workflows/build-android.yml) and publishes fresh APKs to the `android-latest` GitHub Release:

- **[Download `lumaire-android.apk`](https://github.com/Entervive/Lumiere/releases/download/android-latest/lumaire-android.apk)** — Android phone & tablet app (with Google Cast and TV pairing)
- **[Download `lumaire-tv.apk`](https://github.com/Entervive/Lumiere/releases/download/android-latest/lumaire-tv.apk)** — Google TV / Android TV app (D-pad UI, Sign in from Phone, zero casting)
- **[Browse the `android-latest` release](https://github.com/Entervive/Lumiere/releases/tag/android-latest)**

> Allow **Install unknown apps** for your browser/file manager on Android or Google TV when installing sideloaded APKs.

## Modules

| Module | Purpose |
| --- | --- |
| `:core:model` | Shared Kotlin data models, filename/series parser (`MediaParser`), Dimensions & Up Next logic, and JUnit tests |
| `:core:design` | Shared OLED-dark Lumaire theme (`#050505`, `#111114`, `#f2a93b`) |
| `:core:network` | In-memory `SessionStore`, local non-secret cache, Google Drive API v3 client, `/api/sync/v1/*` client, metadata/segments clients, and `/api/tv-auth/*` pairing client |
| `:core:player` | Shared Media3 ExoPlayer engine (direct play, HLS, audio remux, transcode, WebVTT subtitles, IntroDB/TheIntroDB skip prompts) — **zero Cast dependencies** |
| `:app-mobile` | Phone/tablet app (`pl.entervive.lumaire`) with Google Sign-In (`drive.readonly`), **Google Cast**, Drive folder browser, IMDb matching, and **Link a TV** approval flow |
| `:app-tv` | Dedicated Google TV / Android TV app (`pl.entervive.lumaire.tv`) with **10-foot D-pad UX**, **Sign in from Phone** (QR + 6-character code), and **strictly no casting** |

## Strictly No Casting on TV

Google Cast (`play-services-cast-framework`, `androidx.mediarouter`, `CastOptionsProvider`, `MobileCastManager`, and `/api/cast/*` calls) lives exclusively inside `:app-mobile`. `:app-tv` and all `:core:*` modules have zero Cast dependencies, icons, or UI.

## Sign in from Phone (Google TV)

Google's TV Device Authorization Grant does not support the full `drive.readonly` scope. Lumaire solves this cleanly with ephemeral, single-use, in-memory pairing:

1. **TV (`TvPairingScreen`)** calls `POST /api/tv-auth/sessions` and displays a high-contrast **QR code** + **6-character code** (5-minute TTL).
2. **Phone** scans the QR code (opens `https://lumaire.entervive.pl/tv?code=XXXXXX` or deep-links into Lumaire Android via `lumaire://tv?code=XXXXXX`) or opens **Link a TV** in Settings.
3. User confirms the code and approves with Google (`drive.readonly`).
4. Server (`serverTvAuth.ts`) verifies the Firebase ID token signature (RS256) and Drive token, creates a server-memory media session, and returns credentials **once** to the TV's `X-TV-Poll-Secret`-authenticated poll before wiping and deleting the pairing entry.

OAuth tokens and Firebase ID tokens stay strictly in memory on both TV and phone (never persisted to SharedPreferences, files, or Firestore).

## Build & Test

Requires JDK 17+ (JDK 21 recommended) and Android SDK `compileSdk 36`.

```bash
cd android
./gradlew :core:model:test
./gradlew :app-mobile:assembleDebug :app-tv:assembleDebug
```

Override the default backend URL (`https://lumaire.entervive.pl`) via Gradle property `-PLUMAIRE_SERVER_URL=https://your-server` or inside each app's **Server URL** setting.

## Google Sign-In Setup (Phone App)

`:core:network` reads public Firebase/OAuth values directly from `../firebase-applet-config.json` (no `google-services.json` required). To run real Google Sign-In on a phone/emulator:

1. In Google Cloud Console for project `gen-lang-client-0187807762`, create an **Android OAuth 2.0 Client ID** with package name `pl.entervive.lumaire` and your debug/release keystore SHA-1.
2. Confirm the **Google Drive API** is enabled and `https://www.googleapis.com/auth/drive.readonly` is listed on the OAuth consent screen.
3. On **Google TV**, no separate Android OAuth client is required because sign-in happens from your phone via `/tv` or the signed-in Lumaire phone app.

## Persistent Release Signing (GitHub Actions)

To keep a **stable SHA-1** across all GitHub Release builds (required for Google Sign-In on `lumaire-android.apk` and clean in-place APK upgrades):

1. Generate a keystore once on your machine (keep it **out of git**):

   ```bash
   keytool -genkeypair -v -keystore ~/lumaire-release.jks \
     -alias lumaire -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Print its SHA-1 and register it in **Google Cloud Console → Credentials → Android OAuth client** (`pl.entervive.lumaire`):

   ```bash
   keytool -list -v -keystore ~/lumaire-release.jks -alias lumaire | grep SHA1:
   ```

3. Base64-encode the keystore and add these **4 repository secrets** in **GitHub → Settings → Secrets and variables → Actions**:

   - `ANDROID_KEYSTORE_BASE64`: output of `base64 -i ~/lumaire-release.jks | tr -d '\n'`
   - `ANDROID_KEYSTORE_PASSWORD`: your keystore password
   - `ANDROID_KEY_ALIAS`: `lumaire`
   - `ANDROID_KEY_PASSWORD`: your key password

Once configured, `.github/workflows/build-android.yml` automatically builds and publishes signed release APKs (`app-mobile-release.apk` and `app-tv-release.apk`) to `android-latest`.

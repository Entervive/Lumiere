# Lumaire

A sleek, OLED-dark personal cloud cinema that turns your **Google Drive** folders into a streaming library — complete with automatic posters, movie & TV series grouping, compatibility transcoding, and real-time **Watch Together** rooms.

> **Read-only by design:** Lumaire only requests the `drive.readonly` Google OAuth scope. It never modifies, moves, or deletes files in your Google Drive, and OAuth tokens are kept strictly in memory (never written to `localStorage` or invite links).

---

## Features

- **Google Drive Cloud Streaming** — Browse My Drive and Shared Drives, pick specific movie/TV folders (or scan all videos), detect sidecar `.srt`/`.vtt` subtitles automatically, and stream directly with byte-range seeking.
- **Smart Library Grouping** — Parses messy filenames (`S01E01`, `1x02`, `Season X`, `101 - Title`, `DS9`/`TNG`/`ENT` abbreviations) to group multi-season TV series cleanly, strip release noise, and keep bonus clips / `Extras` folders tucked inside **Extras & Featurettes** instead of cluttering Movies.
- **Automatic Artwork & Metadata** — Fetches official posters, backdrops, synopses, cast lists, and widescreen TV episode stills automatically (IMDb, TVMaze, Wikipedia). Includes a built-in **Match from IMDb** picker (search by title or paste an IMDb URL/`tt` ID) and one-click **Download poster**.
- **Persistent Disk Caching** — Posters, episode stills, lookup metadata, and fallback `ffmpeg` frame grabs are cached under `.cache/` (with automatic size pruning and 30-day immutable browser headers) so images aren't downloaded repeatedly.
- **Up Next & Dimensions Filtering** — Local browser tracking for resume timestamps, watched status, next-episode cues, custom Collections, and **Pace / Mood / Complexity** filters.
- **Expanded Cinema Player**
  - Direct play, **HLS** streams (`.m3u8`), local files, and direct `http(s)` video URLs.
  - Automatic on-the-fly **compatibility remuxing & transcoding** via `ffmpeg`/`ffprobe` for MKV, HEVC, and unsupported audio codecs.
  - Subtitle styling (size, color, background opacity) and live timing offset.
  - Web Audio volume boost (up to 250%), stereo pan, and video picture controls (brightness, contrast, saturation, warmth).
- **Watch Together Rooms** — Spin up a temporary 6-character room code (`?room=CODE`) to stream from the host's read-only Drive session via WebSocket with live chat, floating reactions, and shared play/pause/seek controls — no Google sign-in required for guests.

---

## Prerequisites

- **Node.js 20+** (or **Bun**)
- **`ffmpeg` & `ffprobe`** installed and available on your `PATH` (for MKV/codec compatibility transcoding and fallback frame previews)
- A **Firebase project** with **Google Sign-In** enabled and the **Google Drive API** enabled in the linked Google Cloud project (requesting scope `https://www.googleapis.com/auth/drive.readonly`)

---

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   # or
   bun install
   ```

2. **Configure environment variables**

   Copy `.env.example` to `.env` and fill in your values (for self-hosting, set `APP_URL` to your site URL). To use your own Firebase and Google OAuth project, copy `firebase-applet-config.example.json` to `firebase-applet-config.json` and replace the placeholder values:

   ```bash
   cp .env.example .env
   ```

3. **Run in development**

   ```bash
   npm run dev
   ```

   The Express server (API + WebSocket + Vite middleware) starts on `http://localhost:3000`.

4. **Build for production**

   ```bash
   npm run build
   npm run lint
   ```

   To run the TypeScript server entry point directly in production, use `npx tsx server.ts` with `NODE_ENV=production`.

---

## Deployment to MyDevil

Production is hosted at https://lumaire.entervive.pl using MyDevil's Node.js
application and Passenger. The deployment builds the frontend and server locally,
uploads them over SSH, installs the locked production dependencies on the host,
and restarts the domain.

To enable deployment after each commit on `main` in a checkout:

```bash
npm install
git config core.hooksPath .githooks
```

The hook requires an SSH key authorized on the hosting account. By default it
uses `~/.ssh/lumaire_deploy`; set `LUMAIRE_SSH_KEY` to use another key.
The key stays outside the repository. The hook deploys the committed snapshot,
so uncommitted changes are excluded. A failed deployment does not undo the
commit. Retry the committed version with:

```bash
bash scripts/deploy.sh
```

`npm run deploy` explicitly publishes the current working tree, including
uncommitted source changes. The host needs Node.js 22, npm, rsync, and the
`devil` CLI. The deployment preserves the live `.env`, `.cache`, and `tmp`
directories. Firebase must authorize `lumaire.entervive.pl` for Google sign-in.

## Cross-Platform Sync REST API (`/api/sync/v1/*`)

Lumaire syncs watch progress, episode and series resume state, collections, Dimensions tags, connected Drive folders, IMDb matches, and playback preferences to **Firebase Firestore** (owner-isolated under `/users/{uid}/...`, runs fully on the free Spark tier).

Future **Android**, **iPhone**, TV, or desktop apps can authenticate with **Google Sign-In / Firebase Auth** and pass their Firebase ID token to the versioned REST API:

```text
Authorization: Bearer <Firebase ID Token>
```

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/sync/v1/health` | Public API discovery & configured project ID |
| `GET /api/sync/v1/snapshot?since=<epochMs>` | Full or delta JSON dump across all synced buckets |
| `GET / PUT /api/sync/v1/preferences` | Playback settings, subtitle/audio EQ, connected Drive folders |
| `GET /api/sync/v1/progress?since=<epochMs>` | List per-file resume timestamps and watched status |
| `PUT / DELETE /api/sync/v1/progress/:fileId` | Update or clear resume point for a movie or episode |
| `GET /api/sync/v1/series-state?since=<epochMs>` | Compact per-series **Up Next** / last-watched rollup |
| `PUT /api/sync/v1/series-state/:seriesKey` | Update series resume rollup directly |
| `GET /api/sync/v1/collections?since=<epochMs>` | List custom collections (including soft-delete tombstones) |
| `PUT / DELETE /api/sync/v1/collections/:id` | Create/update a collection or mark it deleted |
| `GET /api/sync/v1/meta?since=<epochMs>` | List custom metadata and Dimensions tags |
| `PUT /api/sync/v1/meta/:itemKey` | Update title, overview, genres, or Dimensions |
| `GET /api/sync/v1/artwork?since=<epochMs>` | List synced IMDb matches and poster metadata |
| `PUT /api/sync/v1/artwork/:itemKey` | Save a manual IMDb match across devices |
| `POST /api/sync/v1/batch` | Flush an offline queue (up to 50 writes) in one request |

Example:

```bash
curl -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \
  https://lumaire.entervive.pl/api/sync/v1/snapshot?since=0
```

Conflict resolution uses per-record last-write-wins by `updatedAt` (epoch milliseconds). Each server request verifies the Firebase ID token signature, issuer, audience, and expiration using Google's public certificates, then forwards the caller's token to Firestore so database security rules remain enforced end-to-end (no service account key or extra server packages required).

---

## Project Structure

```text
server.ts                     Express backend, Drive stream/thumb proxies, ffmpeg transcoding,
                              metadata & cached poster proxy, Watch Together WebSocket server
serverSyncApi.ts              Token-verified REST sync API (/api/sync/v1/*) forwarding to Firestore
firestore.rules               Owner-only Firestore security rules (strict schema & timestamp checks)
firebase-blueprint.json       Firestore entity schema & collection path definitions
src/
  App.tsx                     Main app shell, library state, cloud sync coordinator, artwork enrichment
  types.ts                    Shared TypeScript models
  services/
    auth.ts                   Firebase Google sign-in & Firestore init (in-memory Drive token only)
    cloudSync.ts              Firestore merge engine, throttled writes & real-time listeners
    drive.ts                  Paginated Google Drive browsing, sync & subtitle pairing
    parser.ts                 Filename/folder parser, series grouping, extras detection, Dimensions
    metadata.ts               IMDb search, tt-ID lookup, episode artwork & poster download helpers
    rooms.ts                  Watch Together REST & WebSocket helpers
    storage.ts                Local browser persistence (progress, collections, settings, artwork)
  components/
    CinemaPlayer.tsx          Full video player (HLS, transcode modes, subtitles, audio/picture EQ)
    DetailModal.tsx           Details, IMDb matcher, poster download, episodes & extras
    FoldersView.tsx           Drive folder picker, playback settings, Cloud Sync & Mobile API panel
    WatchPartySidebar.tsx     Live room chat, members & reactions
    SpotlightHero.tsx         Hero backdrop & framed 2:3 poster showcase
    MediaArtwork.tsx          Cascading artwork loader with dynamic accent extraction
    ...
```

---

## Privacy & Security

- Requests only **`https://www.googleapis.com/auth/drive.readonly`**.
- Google OAuth access tokens stay strictly in browser and server memory (never persisted in `localStorage`, URLs, invite links, or subprocess CLI arguments).
- Watch Together guests stream via opaque room-scoped proxy URLs and never receive the host's OAuth token.
- External poster proxying and downloads are restricted to an explicit HTTPS host allowlist (`m.media-amazon.com`, `static.tvmaze.com`, `upload.wikimedia.org`).
- Cached disk assets live in `.cache/` (git-ignored) and are confined inside the cache directory with automatic size pruning.

---

## License

Released under the [MIT License](./LICENSE).

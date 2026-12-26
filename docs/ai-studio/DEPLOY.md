# AI Marketing Studio: going live

Nothing here has been done on the live server. Each step needs the owner's go-ahead.

## Before

1. **FFmpeg on the backend server.** On Railway set `RAILPACK_DEPLOY_APT_PACKAGES=ffmpeg` on the backend service (with the older Nixpacks builder: `NIXPACKS_APT_PKGS=ffmpeg`). Not tried on Railway yet; the admin page says at the top if FFmpeg, one of its parts, or private storage is missing.
2. **Private storage.** `OBJECT_STORAGE_PRIVATE_BUCKET` (already used by other features) or `PRIVATE_STORAGE_DIR` on a volume.
3. **Memory.** One video used about 220 MB on top of the backend. Keep at least 512 MB free.

| Setting | Default | Meaning |
|---|---|---|
| `FFMPEG_PATH` | `ffmpeg` | Where FFmpeg is, if not on the PATH |
| `AI_STUDIO_THREADS` | 2 | Processor threads per video |
| `AI_STUDIO_CONCURRENCY` | 1 | Videos at once on this server. `0`: this server makes none |

`WEB_BASE_URL` must be the public website, because it is printed in the booking QR code. File links are signed with a key made from `JWT_ACCESS_SECRET`; no new secret is needed.

## Order

1. Deploy the backend. `prisma migrate deploy` adds new tables only. Everything stays off.
2. Deploy the website for the admin page.
3. Release the app. The studio needs no new native part, so an over-the-air update works. The corrected camera, microphone and photo messages in `app.json` need a **new store build**; do that before opening the studio to all shops, because the old camera message says no photo is uploaded.
4. In Admin → Settings → AI Marketing Studio check that there is no warning, choose **Only chosen shops**, and add one shop.
5. Make a real reel on an Android phone and an iPhone: film, choose from the gallery, share, save. Watch server memory and "Average time to make a video".
6. Add shops, then **On for all shops**.

## Going back

- **At once, no deploy:** admin page → **Off for everyone**. The menu item disappears and new requests are refused.
- **Stop making videos only:** `AI_STUDIO_CONCURRENCY=0` and restart. Jobs wait.
- **Code:** deploy the previous version. The new tables can stay; nothing else reads them.
- **Tables:** drop the `ai_studio_*` tables only when no shop needs its videos. This cannot be undone.

## Watching it

The admin page shows videos made, share finished without a problem, average time, jobs waiting, and storage used. If jobs wait for long, raise `AI_STUDIO_CONCURRENCY` only with enough processor and memory, or run a second backend for videos.

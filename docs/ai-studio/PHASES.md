# AI Marketing Studio: what is done, tested and left

Branch `claude/video-edit-a5be29`, 26 December 2026. Not pushed, merged or deployed. The studio is off by default.

## Done

| Phase | What works |
|---|---|
| 1. Upload and projects | Several photos and clips at once, uploads that continue after a lost connection, order, remove, replace, before/after, drafts, clear limits |
| 2. Editing engine | Best parts chosen, blurred, dark and repeated shots dropped, crop on the person, cuts on the beat, 8 styles, 20 templates, 10 to 60 seconds or automatic, 9:16, 4:5 and 1:1, 1080p H.264 and AAC, picture posts |
| 3. Words and brand | Brand kit, logo, colour, booking QR code, captions and hashtags in English, Hindi and Hinglish, own music |
| 4. Owner app | Create, edit with undo and redo, watch, share, save, My Creations, Content Calendar with ideas, Hindi, light and dark |
| 5. Running it | Queue, cancel, retry, progress, "ready" notification, credits, cleaning up, signed links, admin page with switch, limits, credits, templates and numbers |

## Changed in existing files

Shared index, types and translations; notification kinds; `schema.prisma`; `app.module.ts`; owner menu and shop screens list; admin menu and admin access rule; permission sentences in `apps/mobile/app.json`; `qrcode` is now a normal backend dependency. FFmpeg is needed on the server.

## Test results

| Check | Result |
|---|---|
| Backend, all unit tests | 3,077 passed, 42 skipped, 0 failed |
| Studio from start to end, with a real database and real videos | 12 of 12 passed |
| Owner app, all tests | 867 passed, 0 failed |
| Website, all tests | 1,867 passed, 5 failed. The same 5 in `ArrivalAlertOverlay.test.jsx` fail without this work |
| Type checks: backend, app, website | Clean |
| Browser | Owner app and admin page used with real photos and a clip: reel, Hindi before/after with an offer, post, caption, undo, cancel, chosen-shops switch |
| Speed on the test computer, 2 threads | 15-second 1080p reel: 24 s, about 30 s in an earlier run. 10-second reel: 14 s |

The browser check found and fixed four things: people cut off in wide photos, an unreadable admin page in dark mode, progress shown out of view, and a booking link running out of its card.

## Not done

- **Not tried:** a production build of the website, a real Android phone or iPhone, FFmpeg on Railway, many shops at once, HEIC photos sent straight to the server. Nobody has listened to the music; only its loudness was measured.
- **Not built:** spoken subtitles, steadying shaky clips, noise removal, voice recording, adding music from the admin page, posting straight to Instagram or Facebook or at a set time, credits earned by bookings or referrals (the admin can give credits by hand), staff access, the studio on the owner's website, a separate video server.
- **Cropping** is good, not perfect. With two people far apart it follows one. The owner can tap the part to keep.

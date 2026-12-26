# AI Marketing Studio: how it works

A shop owner adds photos and clips in the FastQue app and gets a finished reel or picture post to share.
Everything runs on our own server. No outside AI or video service is called, so a video costs only server time.

## The flow

1. **Add media.** The app makes a project and sends each file in 1 MB pieces. After a lost connection it asks how much arrived and carries on from there.
2. **Prepare.** `complete` checks the real file type, turns photos upright, removes location and camera data, turns clips into standard H.264 at 30 or 60 fps, and measures sharpness, brightness, movement, scene cuts, near-duplicates and where to crop.
3. **Plan.** `engine/timeline.ts` picks a template, drops blurred, dark and repeated shots, chooses the best part of each clip, and cuts to the beat of the music. "Make another version" changes the plan.
4. **Make.** A render row is the queue. The worker (inside the backend) takes one, draws the words and logo with `sharp`, and runs FFmpeg. Result: 1080p, 30 fps, H.264 and AAC, or a JPEG post.
5. **Watch and share.** The owner watches it first, then shares it with the phone's own share sheet or saves it. FastQue never posts by itself.

## What "AI" means here

The choices are measured rules, not a language or image model. Cropping looks for skin tones and detail; it does not recognise anyone or store anything about a face. Captions come from checked sentences and the shop's real name, city, services and booking link. They never invent a price, discount, review or result: an offer appears only if the owner typed it.

## Parts

| Part | Where |
|---|---|
| Shared types, limits, paths | `packages/shared/src/ai-studio.ts` |
| Engine: measure, plan, words, music, render | `apps/backend/src/ai-studio/engine/` |
| API, worker, brand kit, credits, admin | `apps/backend/src/ai-studio/` |
| Tables | `ai_studio_*`, migration `20270103000000_ai_studio` (only adds) |
| Owner app | `apps/mobile/screens/owner/OwnerStudio*.tsx`, `components/owner/studio/`, `lib/ai-studio.ts` |
| Admin page | `/dashboard/admin/ai-studio`, `apps/web/components/admin/ai-studio/` |

## Rules

- **Who:** the shop's owner, platform admin and co-founder. Every request checks the shop. Only platform admin and co-founder may change settings.
- **Switch:** off for everyone, chosen shops only, or all shops. Starts **off**. While off, the app does not show the menu item.
- **Consent:** every render needs the "everyone shown has agreed" tick, and its time is stored.
- **Credits:** a finished video or post uses one. Waiting and running jobs reserve one; failed and cancelled ones give it back. The same request sent twice makes one video.
- **Files:** private storage. Links are signed and expire within two hours.
- **Queue:** one job at a time per server by default. A job whose server dies is taken over after 90 seconds, at most three attempts. The worker sleeps when nothing waits, so the database can sleep too.
- **Limits:** 12 files a project, photos 20 MB, clips 100 MB (first two minutes used), 300 MB a project, and a daily limit per shop set by the admin.
- **Cleaning:** unfinished uploads go after 48 hours, unused projects after the number of days set by the admin (180). Saved projects are kept.

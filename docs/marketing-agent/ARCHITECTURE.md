# Architecture

```
sources ─► insights ─► ideas ─► score, similarity ─► script + storyboard ─► claims check
                                                                              │
   lessons ◄─ results ◄─ posts ◄─ calendar ◄─ PERSON approves ◄─ review ◄─ video (HEAVY job)
                           │
                           └─ /go/CODE ─► WhatsApp or enquiry form ─► touch ─► AI Sales Agent
```

Code: `apps/backend/src/marketing-agent/`, contract in `packages/shared/src/marketing-agent.ts`, screens in
`apps/web/components/admin/marketing-agent/`.

| File                                        | Does                                                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `ma-config.service.ts`                      | Settings, switches, mode, emergency stop, spending limits, Brand Kit, history                  |
| `ma-library.service.ts`                     | Characters, series, pictures with licence and consent, cache of finished parts                 |
| `ma-ideas.service.ts`                       | Research, ideas, points, daily choice (Creative Director)                                      |
| `ma-studio.service.ts`                      | Scripts, versions, language and city versions, production, review, approval                    |
| `ma-publish.service.ts`, `platforms.ts`     | Calendar, publishing adapters, numbers from platforms                                          |
| `ma-leads.service.ts`, `engine/comments.ts` | Links, attribution, handover, comments                                                         |
| `ma-growth.service.ts`, `ads.ts`            | Campaigns, adverts, results, comparisons, lessons                                              |
| `ma-daily.service.ts`, `ma-jobs.service.ts` | Six-o'clock plan, hourly work, job queue                                                       |
| `ma-llm.service.ts`, `ma-media.service.ts`  | The only places that call a language model or buy pictures and clips                           |
| `engine/`                                   | Pure functions without a database: drawing, sound, voice, cutting, review, story blocks, seeds |

## Video

One of our own programs, not a wrapper around a video product (see [LICENCES.md](LICENCES.md)):

1. **Voice.** Kokoro (local) speaks each line. Hindi is spelled out in sounds by `hindi-sounds.ts`, so no GPL
   program is needed. Hinglish is written in Latin letters and spoken from a Devanagari form.
2. **Pictures.** Scenes are SVG drawings with the same characters every time (`art.ts`). An own photo, a real
   FastQue screen, an AI picture or an AI clip can take a scene's place. Words, prices, logo and QR code are
   always drawn by the program, never by an AI model.
3. **Sound.** Music and effects are calculated, so nobody owns rights in them. Music goes down under speech;
   loudness is set to about -15 LUFS.
4. **Cut.** Frames go straight into FFmpeg: 1080 × 1920 (also 1:1, 4:5, 16:9), 25 frames, H.264 and AAC.
   Captions appear word by word inside the safe area. An SRT file comes with it.
5. **Review.** The finished file is measured: streams, black frames, silence, loudness, overlaps, captions,
   QR code read back from the picture, claims, licences, originality. Whisper listens and compares what it
   hears with the script. 100 points in nine parts; 85 are needed, and all eight safety rules must hold. A bad
   part is made again alone, at most twice; then a person decides. The rules cannot judge taste, and say so.

Modes: **Economy** draws everything (no provider cost), **Standard** adds AI pictures, **Premium** AI clips.

## Data

23 tables, all starting with `mk_`, none of the existing tables changed. Contents keep every version; a
render, review, approval and post belong to one version, so an edit needs a new video and approval. A post
is unique per content, platform and time. Files are in the private storage under `ai-studio/marketing/` and
opened with signed links.

## Jobs

`mk_jobs` with a LIGHT and a HEAVY lane. HEAVY (video) runs one at a time and only where
`MARKETING_RENDER_HERE` is not `false`. Each job has a unique key, a lock that expires, up to five tries with growing
pauses, then "failed" with a button to try again. Finished parts are cached, so a retry goes on where it stopped.
Every job asks the switches and the emergency stop again right before it acts.

**Publishing never guesses.** If a platform's answer is lost after sending, the post is marked "may be online"
and a person looks before anyone tries again.

## Handover to the AI Sales Agent

A link carries a code such as `M4K2PQR`. It leads to WhatsApp with `(FQ-M4K2PQR)` in the text, or to the enquiry
form with the code as campaign. Every hour the agent finds the code in `li_inbound` and `sa_messages`, writes a
touch, and adds to the sales lead: which film, theme, language and need. The Sales Agent then decides alone about
permission, conversation and visit. Back come only counts: qualified, onboarded, active.

## Learning

Once a week, from FastQue's own numbers. A suggestion needs enough posts and views and is only a suggestion: an
admin accepts it, and only then settings change (mix of themes, hours). Facts, offers, brand and safety are never
changed by it. A comparison names a winner only with enough views and 95 percent certainty.

# Tests

| What                                                                               | How                                                                                                | Result on 27 December 2026                    |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Scripts, 110 concepts, copies, captions, Hindi sounds, subtitles, review, adapters | `npx jest src/marketing-agent` in `apps/backend`                                                   | 61 of 61                                      |
| Whole agent on a real database                                                     | `npx jest --config ./test/jest-e2e.json test/marketing-agent.e2e-spec.ts`, database `marketing_ci` | 40 of 40, twice in a row                      |
| AI Sales Agent                                                                     | its own end-to-end tests, database `sales_ci`                                                      | 31 of 31                                      |
| Lead Intelligence                                                                  | its own end-to-end tests, database `li_ci`                                                         | 18 of 18                                      |
| Admin screens of both agents                                                       | `npx jest marketing-agent sales-agent` in `apps/web`                                               | 24 of 24                                      |
| All 151 migrations on an empty database, no drift, rollback and apply again        | `prisma migrate deploy`, `migrate diff`, `rollback.sql`                                            | Passed                                        |
| Real films                                                                         | Ten scripts made through the running app: drawn, spoken, cut, listened to, measured                | See [REPORT.md](REPORT.md)                    |
| Screens in a browser                                                               | Every section at 1280 pixels in light and dark; phone width for a part of them                     | No error, no overflow, after one calendar fix |
| From link to lead in the running app                                               | `/go/CODE`, enquiry form, collection                                                               | The owner appeared under the right film       |

The end-to-end tests use stand-ins for Meta, YouTube, language model and voice. They cover permissions, switches,
approval, budgets with two spenders at once, emergency stop, injected instructions in feeds, forbidden claims,
picture licences, publishing once, comments, attribution, handover, adverts, lessons and restart after a crash.
They refuse to run on any database not named `marketing_ci`.

GitHub runs the same on each pull request that touches the agent (`marketing-agent-certification.yml`). That
workflow has not run yet, because nothing has been pushed.

## What the review of a film measures

It opens the finished file: length, size, black or frozen pictures, loudness, and the QR code read from the
picture. Whisper listens to each spoken line and the result is compared with the script. A line that is not
understood is spoken again more slowly, then the film is judged again. Mandatory checks cannot be overruled.
Points for taste are held back, because a machine cannot judge them: no film gets 100.

## Whole website test suite

1,947 of 1,953 passed. One test (offers) only failed under load and passes alone. Five voice-alert tests in
`ArrivalAlertOverlay.test.jsx` also fail alone: their stand-in for the browser has no `getVoices`, which
`lib/voice-preference.ts` calls. Neither file was changed by this work.

## Not tested

- A real post, comment or number from Instagram, Facebook, YouTube or LinkedIn. No accounts are connected.
- A real language model, AI picture, AI clip or paid voice. No paid call was made.
- A real advert.
- Railway: FFmpeg and voice files there, and how long a film takes.
- Native speakers have not judged the Hindi and Hinglish voices.
- The whole backend test suite. Only the agent, both older agents and the shared helpers were run again.

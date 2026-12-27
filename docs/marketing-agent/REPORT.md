# Report, 27 December 2026

The agent is built and runs on a local computer. It makes finished films in Hindi, Hinglish and English without
any paid service. **It has not published anything, is not deployed and is not committed.** It is ready for draft
mode; it is not proven for live publishing.

## What it does

| Part                          | State                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Ideas                         | 110 original concepts, scored each day by audience, need, theme and repetition. More ideas from a language model    |
| Scripts                       | 10 finished ones with storyboard, plus built-in story blocks in three languages. Free writing needs a model         |
| Films                         | Drawn characters, sets, camera, real FastQue screens, voices, music, effects, subtitles, QR code, end card          |
| Shapes                        | 9:16, 1:1, 4:5, 16:9, and pictures                                                                                  |
| Review                        | Eight mandatory checks and a score; under 85 a person has to decide                                                 |
| Approval                      | Always a person, for one exact version. Automatic publishing is off behind two switches                             |
| Publishing                    | Instagram, Facebook, YouTube, LinkedIn, website, WhatsApp through the Sales Agent; otherwise "by hand"              |
| Comments                      | Fixed answers only, off by default; complaints go to a person                                                       |
| Leads                         | Own link and code for each film; the Sales Agent gets the story once, no second list of contacts                    |
| Adverts, comparisons, lessons | Built, limited and approved by an admin. Adverts are off                                                            |
| Admin                         | Command centre, Idea lab, Video studio, Calendar, Campaigns, Brand kit, Market & lessons, Leads & results, Settings |

On by default inside the agent: ideas, scripts, films, review, calendar, platform publishing (simulated in draft
mode), lead capture, comparisons, lessons, human approval. Off: premium AI video, LinkedIn, WhatsApp broadcasts,
automatic replies, adverts, automatic publishing. The whole agent is off until the server flag is set.

## Films made through the app

All fictional, and they say so on screen. "Heard" is how much of the speech Whisper recognised.

| Film                          | Language | Shapes          | Seconds | Heard | Points |
| ----------------------------- | -------- | --------------- | ------- | ----- | ------ |
| Papa ki kursi                 | Hinglish | 9:16            | 32      | 91%   | 92     |
| Bas do minute                 | Hinglish | 9:16            | 24      | 88%   | 92     |
| Pehla din                     | Hinglish | 9:16, 4:5       | 25      | 90%   | 92     |
| App to bade salon ke liye hai | Hinglish | 9:16            | 24      | 91%   | 90     |
| Register kahan hai?           | Hinglish | 9:16            | 23      | 91%   | 90     |
| मंगलवार की ख़ाली कुर्सी       | Hindi    | 9:16            | 28      | 88%   | 92     |
| ग्यारह बजे तीन दुल्हनें       | Hindi    | 9:16            | 25      | 85%   | 90     |
| त्योहार से एक दिन पहले        | Hindi    | 9:16            | 23      | 89%   | 90     |
| Three salons, one cup of tea  | English  | 9:16            | 25      | 96%   | 92     |
| One scan at the door          | English  | 9:16, 1:1, 16:9 | 25      | 100%  | 85     |

The files are in `demo-videos/`, which is kept out of git. The points come from fixed rules, not from viewers.
"Register kahan hai?" first failed with 82 points: it did not say it was about a salon. The script was
corrected, not the limit. The style is flat animation, not photo-real people.

## How it is built

Own NestJS module `apps/backend/src/marketing-agent`, 23 new tables with the prefix `mk_`, one migration
(`20270106000000_ai_marketing_agent`) that changes no existing table. Screens in
`apps/web/components/admin/marketing-agent`, public pages `/go/CODE` and `/salon-stories`. See
[ARCHITECTURE.md](ARCHITECTURE.md) and [API.md](API.md).

Reused: login and roles, private storage, AI Studio's text and voice engine, the Sales Agent's contacts and
WhatsApp, Lead Intelligence's enquiry form and safe fetching, prices from the live price list, fonts and logo.
Changed in existing code: `safe-fetch.ts`, the scheduler's type list, menu, route access, flags and the privacy
policy (a new section in English and Hindi; **have it checked by whoever is responsible for it**).

Open source: FFmpeg, Kokoro, sherpa-onnx, Whisper. Everything looked at and rejected, with licences:
[LICENCES.md](LICENCES.md).

## Tests

All tests of this agent, the Sales Agent and Lead Intelligence pass. In the whole website suite five older
voice-alert tests fail, in files this work did not change. Details and what was not tested: [TESTING.md](TESTING.md).

## Costs

- A film of this kind: no provider cost, two to three minutes of processor time on 4 threads.
- Limits set at the start: US$1 a day, US$20 a month for AI services. They are reserved before a call.
- AI pictures, clips and a language model cost what their provider charges; prices are entered in the settings.

## Known limits

- Without a language model there are no new free scripts, and the ten finished ones exist in one language each.
- "Register" links count clicks, but a shop that signs up directly is not yet linked to a film. Enquiries and WhatsApp messages are.
- Income from salons is not linked to films.
- QR codes and links in the films work only after the website is deployed with the flag on.
- Views and watch time are "not known" until a platform is connected or numbers are typed in.
- Trends come from feeds and notes that an admin adds. Google Trends and social networks are not read.

## What FastQue has to provide

Business WhatsApp number, Meta app with review, YouTube project with audit, LinkedIn app if wanted, a language
model with a limit, a server with FFmpeg and the voice files. The list with pitfalls and the staged start is in
[DEPLOY.md](DEPLOY.md).

## Going back

"Stop everything" halts it at once. `MARKETING_AGENT_ENABLED=false` removes it from use. `rollback.sql` removes
the tables; tested. Nothing else in FastQue depends on them.

# FastQue Lead Intelligence

Finds salons that are not on FastQue yet, shows how sure each fact is, scores them, and hands the good
ones to the existing CRM. Admin dashboard: **Regional Sales → Lead Intelligence**
(`/dashboard/admin/lead-intelligence`).

It never calls, messages or emails anyone, never starts or pays for an ad, and never makes up a lead.
Everything is off by default: while off, every route answers 404 and the sidebar is unchanged.

## 1. What works today

| Part | State |
| --- | --- |
| Business discovery (Overture Maps, salon websites, imported lists) | Works, free, no key |
| OpenStreetMap | Works, off by default (few Indian salons, almost no phones) |
| Leads, map, areas, duplicates, scoring, CRM hand-over, export, monitoring | Works |
| Public enquiry form `/salon-enquiry` | Works, own switch |
| Staff paste a public post by hand | Works |
| YouTube, Instagram, Reddit search | Code and simulated tests only. **Not connected**: needs keys and each platform's approval |
| Meta and Google lead forms | Code and simulated tests only. **Not connected**: needs an ad account |
| Google Places check (one lead at a time) | Code and simulated tests only. **Not connected**: paid |
| IRISH AI for unclear posts | Uses the Growth AI model router. **Off**: paid |
| Retargeting (engine D) | **Not built.** It needs a consent banner and an ad account first. No viewing history is collected |
| Facebook groups and LinkedIn search | **Not possible**: no public API allows it. Staff can paste a post by hand |

## 2. How it works

```mermaid
flowchart LR
  T[Timer or Run now] --> Q[(li_run_tasks<br/>database queue)]
  Q --> O[Overture / OSM]
  Q --> W[Salon websites<br/>safe fetch, robots.txt]
  Q --> S[YouTube / Instagram / Reddit<br/>off]
  F[Enquiry form, ad forms] --> P
  I[CSV / Excel import] --> P
  O --> P[Match, remove duplicates,<br/>leave out FastQue salons]
  W --> P
  S --> L[Language rules<br/>optional IRISH AI] --> P
  P --> R[Score 0 to 100<br/>with reasons and evidence]
  R --> D[Admin dashboard]
  D -->|Give to sales| C[Existing CRM]
  C -->|results| K[Feedback, keyword suggestions,<br/>new scoring versions]
  K --> R
```

- Backend `apps/backend/src/lead-intel`, shared rules `packages/shared/src/lead-intel*.ts`, screens
  `apps/web/components/admin/lead-intel`, migration `20270103000000_lead_intelligence` (new tables only).
- The queue is rows in PostgreSQL with leases: a step that stops goes on from its last saved block.
  Failed steps are retried up to 4 times, with growing waits. No Redis is needed.
- One monthly map release is read once per area; later daily runs skip it and check more websites.

### Score

Intent 30, feature relevance 20, business need 15, owner certainty 15, contact 10, place 5, recency 5.
Unknown facts give 0 points and are shown as "not known", not as bad; the screen also shows the highest
score still possible. "Contact fit" is a separate number for deciding whom to visit first.
New weights are saved as a new version, compared on real sales results, and used only when an admin says so.

## 3. Pilot (26 December 2026, real data, disposable local database)

Greater Noida (9 km), Noida (10 km) and Ghaziabad (10 km), one manual run on a home connection.

| | Greater Noida area | Noida area | Ghaziabad area | Total |
| --- | --- | --- | --- | --- |
| Leads | 127 | 945 | 528 | **1,600** |
| With phone | 111 | 851 | 480 | 1,442 (90%) |
| With email | 75 | 525 | 309 | 909 |
| With website | 42 | 370 | 181 | 593 |
| With social page | 116 | 860 | 493 | 1,469 |
| Probable owner name | 0 | 3 | 0 | 3 |
| Highest score | 38 | 43 | 38 | 43 |

- Areas overlap, and the Noida circle reaches into Delhi: by city it is Noida 647, Ghaziabad 443, Greater
  Noida 247, Delhi 244, others 19. A salon counts for the area that found it first.
- Listings read: 2,079. Joined automatically as duplicates: 14. Waiting for a person: 40 pairs.
- Websites tried: 99 (33 per area and run). Read: 62. Not reachable: 33. Asked not to be read: 4.
- Intent: none of the 1,600 has shown interest. No social source was connected.
- **Qualified leads (score 70+): 0. Verified owners: 0.** The aim of 100 qualified leads per city and day was
  not met and cannot be met from map listings. It needs enquiries, ads, or social sources.
- Leads with a contact fit of 80 or more: 653. This is the useful visiting list.
- Cost of outside services: US$0. Data read: 57 MB. Working time: about 4 minutes. In an earlier try one
  download timed out; the agent retried by itself and finished.
- Accuracy was **not** checked by phone. Real accuracy appears under "Results & scoring" once sales enters results.

A made-up enquiry ("QA Synthetic Salon") tested the form, the score (88) and the CRM hand-over. It is not in
these numbers. No contact data from the pilot is in the repository.

### Language rules

68 made-up, labelled examples (English, Hindi, Hinglish) are in `lead-intel.test.ts`: salon-side detection
precision 1.00 and recall 1.00, role 0.94, intent level 1.00. We wrote the examples ourselves and improved the
rules after the first run (level was 0.95 then), so expect **lower** numbers on real posts. Repeat with
`LEAD_EVAL=1 npx jest lead-intel` in `packages/shared`.

### What would improve results most

1. Switch on the enquiry form and link it from the website, QR codes and ads: only these give real interest.
2. Let sales enter results, so scores can be tested on facts.
3. Ask Google and Meta for approval of the YouTube and Instagram use.

## 4. Switching it on

1. Deploy the migration with the usual release (new tables and default areas only).
2. Backend: `LEAD_INTEL_ENABLED=true`, a random `LEAD_INTEL_HASH_KEY` (32+ characters, keep it forever: it
   protects the "do not contact" list). Node 22.15 or newer is needed for the map files.
3. Website: `NEXT_PUBLIC_LEAD_INTEL_ENABLED=true`, then rebuild.
4. Open Control centre, check areas and choose **Run now**. When happy, set `LEAD_INTEL_SCHEDULER_ENABLED=true`
   for the daily 6 AM run.
5. Optional form: `LEAD_INTEL_ENQUIRY_ENABLED=true` and `NEXT_PUBLIC_SALON_ENQUIRY_ENABLED=true`.

A run can use about 450 MB of memory for a short time. On a small server, run it at a quiet hour.
To undo: set `LEAD_INTEL_ENABLED=false`. Nothing else in FastQue depends on it.

All variables with short notes are in `apps/backend/.env.example`.

| Source | Set | First you need |
| --- | --- | --- |
| YouTube | `LEAD_INTEL_YOUTUBE_API_KEY` | Google Cloud project; Google must accept this use of the data |
| Instagram hashtags | `LEAD_INTEL_INSTAGRAM_TOKEN`, `_USER_ID` | Business account and Meta App Review; 30 hashtags in 7 days |
| Reddit | `LEAD_INTEL_REDDIT_CLIENT_ID`, `_SECRET` | Written approval from Reddit for commercial use |
| Google Places check | `GOOGLE_PLACES_API_KEY`, `LEAD_INTEL_GOOGLE_PLACES_USD_PER_1000` | Billing account; current price; spending limit above 0 in the dashboard |
| Meta lead forms | `LEAD_INTEL_ADS_ENABLED`, `LEAD_INTEL_META_*` | Webhook `/api/v1/lead-intel/meta-webhook` for `leadgen` |
| Google lead forms | `LEAD_INTEL_ADS_ENABLED`, `LEAD_INTEL_GOOGLE_LEAD_KEY` | Webhook `/api/v1/lead-intel/google-lead-form` with the same key |
| IRISH AI | `LEAD_INTEL_AI_ENABLED` and the Growth AI model settings | A paid model account; also a switch and limit in the dashboard |

## 5. Running cost

| | Free (now) | Low cost | Premium |
| --- | --- | --- | --- |
| Sources | Overture, websites, imports, enquiry form | plus YouTube and Instagram once approved, IRISH AI for unclear posts | plus Google Places checks, Meta and Google ads |
| Outside cost | US$0 | YouTube and Instagram free within limits. AI by use: 1,000 posts of about 700 tokens in and 100 out at US$0.10 / US$0.50 per million tokens is about US$0.12 | Google by request and your own ad spend |
| Protection | No paid call is possible | Daily and monthly limit in the dashboard (default US$0) | Same limit; ad spend is set only in Meta or Google |

The AI price is the one in `.env.example` (checked 25 November 2026). Check prices before switching on.
Your server and database cost stay as they are; 1,600 leads use little space.

## 6. Guide for the team

| Tab | Use it to |
| --- | --- |
| Overview | See totals, cost and what needs a decision |
| Leads | Search, filter, see the map, rank areas, select several, give to sales, reject with a reason, export |
| Public posts | Read found posts, or paste one from Facebook or LinkedIn |
| Duplicates | Decide "Same salon" or "Keep both". Branches are separate salons. A merge can be undone |
| Keywords | Approve suggested phrases, add or switch off phrases |
| Enquiries & ads | See which connections are on and campaign results |
| Results & scoring | See what sales found out and try new score weights |
| Control centre | Run, pause, areas, sources, limits, imports, change history |
| Monitoring | Follow a run, cancel it, retry a failed step |

A good daily routine: Leads → order "Best to contact first" → phone "Has a phone" → choose an area → give to sales.
After a visit enter "What happened?". Results from the CRM come back by themselves.

| Who | See | Change leads, run | Settings, export, delete |
| --- | --- | --- | --- |
| Platform admin, co-founder | Yes | Yes | Yes |
| Sales admin | Yes | Yes | No |
| Platform viewer | Yes | No | No |

## 7. Safety and personal data

- Permissions are checked on the server for every route. Exports, changes and deletions are logged.
- Outside pages and posts are data only: text in them cannot give orders, and neither rules nor AI can mark a
  lead as "asked FastQue directly". Only a real form can.
- Website reading allows only public addresses, checks every redirect, limits size and time, and follows
  robots.txt. Names from listings are always shown as text. Export cells cannot run as formulas.
- Consent text and time are kept for each enquiry. **Delete on request** removes a lead and stops the agent from
  finding it again. If a form later arrives with that number, it is kept but marked "please check", because
  anyone can type a number. Posts and rejected leads are deleted after the days set in the Control centre.
- Phone numbers in map listings are business contacts, but some belong to a person. Before calling, follow the
  Indian rules on commercial calls and the DPDP Act. **Please have a lawyer check this use before launch.**

## 8. Source terms and tools looked at

- [Overture](https://docs.overturemaps.org/attribution/): open licences; keep each record's licence (shown as evidence).
- [Google Places](https://developers.google.com/maps/documentation/places/web-service/policies): listings may not be stored,
  so only the place ID is kept.
- [YouTube](https://developers.google.com/youtube/terms/developer-policies): stored data is refreshed or deleted within 30 days.
- [Instagram hashtags](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/hashtag-search).
- [Public Overpass servers](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) are not meant as an app backend: set your own
  with `LEAD_INTEL_OVERPASS_URL` for regular use.

| Project | Licence | Decision |
| --- | --- | --- |
| hyparquet | MIT | **Used** to read map files (pinned version) |
| overturemaps-py | MIT | Not needed, replaced by hyparquet |
| gosom/google-maps-scraper | MIT | Rejected: scraping breaks Google's terms |
| Dukotah/leadgen | MIT | Not used: small Python project, no gain over own code |
| mabdullahb/Locus | AGPL-3.0 | Rejected: licence |
| firecrawl | AGPL-3.0 | Rejected: licence |
| crawl4ai | Apache-2.0 | Not needed: a small safe reader is enough |
| langgraphjs, bullmq | MIT | Not needed: fixed steps and a database queue |
| whisper, ollama | MIT | Possible later, need a stronger server |

## 9. Troubleshooting

| You see | Do |
| --- | --- |
| "Switched off on the server" | Set `LEAD_INTEL_ENABLED=true` and restart |
| No menu entry | Set `NEXT_PUBLIC_LEAD_INTEL_ENABLED=true` and rebuild the website |
| Runs do not start by themselves | Set `LEAD_INTEL_SCHEDULER_ENABLED=true`; check the area is on and the agent not paused |
| "The source did not answer in time" | Nothing: it tries again. After 4 failures use "Try again" |
| "Skipped: nothing new since release…" | Normal: map data changes about once a month |
| "Needs 22.15 or newer" | Update Node on the server |
| All scores are low | Normal without enquiries or posts. Use "Best to contact first" |
| "Not connected" | The key for that source is missing; the Control centre names it |

## 10. Tests

Backend: `npx jest src/lead-intel`. With a disposable database called `li_ci`: `test/lead-intel.e2e-spec.ts`.
Shared: `npx jest lead-intel`. Website: `npx jest lead-intelligence`. All salons in tests are made up.

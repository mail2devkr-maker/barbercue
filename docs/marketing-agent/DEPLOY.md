# Start, accounts, rollback

## Settings on the server

All names are in `apps/backend/.env.example` (search for "AI Marketing Agent"). The least that is needed:

| Name                                                              | Why                                                                                                                                                                                                                             |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MARKETING_AGENT_ENABLED=true`                                    | Switches the API on, in draft mode                                                                                                                                                                                              |
| `NEXT_PUBLIC_MARKETING_AGENT_ENABLED=true`                        | Website: admin screens, `/go/CODE`, `/salon-stories`. Set at build time                                                                                                                                                         |
| `NEXT_PUBLIC_SALON_ENQUIRY_ENABLED`, `LEAD_INTEL_ENQUIRY_ENABLED` | The enquiry form most links lead to                                                                                                                                                                                             |
| `PRIVATE_STORAGE_DIR`                                             | Videos                                                                                                                                                                                                                          |
| `MARKETING_RENDER_HERE`                                           | `false` on servers that should only answer requests. One server must keep it on; it needs FFmpeg and about 1 GB RAM. A 30-second film took two to three minutes on 4 threads                                                    |
| `FFMPEG_PATH`                                                     | Any FFmpeg with libx264. `AI_STUDIO_THREADS` limits the processor                                                                                                                                                               |
| `MARKETING_VOICE_DIR`                                             | Folder `kokoro-multi-lang-v1_0` from the sherpa-onnx "tts-models" release (about 350 MB)                                                                                                                                        |
| `MARKETING_LISTEN_DIR`                                            | Folder `sherpa-onnx-whisper-small` from the "asr-models" release (about 610 MB to download, 1.3 GB unpacked; only the two `int8` files and the token list are used, about 375 MB). Without it, speech is checked by length only |

On Railway the voice is unpacked into the image by the build command (`/app/.voice`), so no volume is needed; FFmpeg comes from `RAILPACK_DEPLOY_APT_PACKAGES`.

While `MARKETING_AGENT_LIVE_ENABLED` is off, the agent wakes once a day at 6:00 and not every hour, so the database can sleep.

## Accounts (FastQue has to get them)

| Platform            | Needed                                                                                                                             | Watch out                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Instagram, Facebook | Meta app with app review for content publishing and comments; professional Instagram account linked to the page; system-user token | `MARKETING_API_URL` must be public, Meta fetches the video from it       |
| YouTube             | Google Cloud project, OAuth consent, refresh token of the channel                                                                  | Until Google's audit, uploads by API stay private                        |
| LinkedIn            | App with the Community Management API                                                                                              | Switch it on in the settings too                                         |
| WhatsApp            | Nothing here                                                                                                                       | Goes through the AI Sales Agent, only to owners who agreed               |
| Website             | Nothing                                                                                                                            | Works as soon as the website is deployed                                 |
| Adverts (Meta)      | Advert account, token with `ads_management`                                                                                        | Google adverts are planned here and made by hand                         |
| Language model      | Provider, model, both prices                                                                                                       | Without it: 110 ideas, 10 finished scripts and the built-in story blocks |

A platform without keys is not an error: its post waits as "Publish by hand", with file, text and link ready.

## Staged start

1. Migration, `MARKETING_AGENT_ENABLED=true`. Look at the videos, save the Brand Kit once (this is a check before going live), enter the WhatsApp number.
2. Draft mode for a week: run the daily plan, approve, plan. Posts are only simulated.
3. `MARKETING_AGENT_LIVE_ENABLED=true`, connect one platform, press "Live". Publish **one** post and look at it on the phone.
4. More platforms. Then a language model with a small limit.
5. AI pictures, comparisons, lessons. Adverts last, with a small daily limit.

Automatic publishing without a person: only after many good weeks. There are two switches for it on purpose.

## Stop and go back

| Need          | Do                                                                                                                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Now           | "Stop everything" in the admin. Halts production, publishing and adverts, also waiting jobs. The answer names adverts that could not be paused |
| Longer        | Switch off a part in the settings, or go back to draft mode                                                                                    |
| Whole feature | `MARKETING_AGENT_ENABLED=false`, redeploy                                                                                                      |
| Remove data   | `rollback.sql`, after a backup. Tested: remove and apply again                                                                                 |

## When something is wrong

| You see                             | Look at                                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| A video stays at 0%                 | `MARKETING_RENDER_HERE`, FFmpeg, storage and voice under Settings → Connections; another video may be in work |
| Video "Needs a person"              | The review says which rule or part. Edit the script and make it again                                         |
| "Needs a language model" on an idea | Only ideas with a finished script or story block can be written without one                                   |
| Post "Publish by hand"              | The keys are missing, or the platform refused. The reason stands next to it                                   |
| Post says it may already be online  | Look at the account first, then "I published it" or "Try again"                                               |
| No owners in the list               | The link must be `/go/CODE`, and the enquiry form or WhatsApp number must be on                               |

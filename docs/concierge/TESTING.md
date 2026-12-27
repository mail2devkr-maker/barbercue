# Testing

Run on 26 December 2026 on Windows with Node 24, a throwaway PostgreSQL database, a pretend WhatsApp and no AI service.

| Check | Result |
| --- | --- |
| Server, all unit tests | 3,142 passed, 42 skipped, 0 failed |
| Concierge end to end, real application and database | 56 of 56 |
| Shared rules | 993 passed |
| Website, all tests | 1,923 passed, 5 failed. The same 5 (`ArrivalAlertOverlay.test.jsx`) fail without this change |
| App, all tests (3 of them for the Concierge screens) | 876 passed, 0 failed |
| Types: server, website, app, shared. Lint: server and website files of this change | clean |
| Migration chain from empty, rollback, apply again | passed; no other table changed |

The end-to-end tests cover booking, moving, cancelling, groups, two people wanting one time, repeated and lost messages,
false signatures, other salons' and customers' ids, orders hidden in messages, made-up answers, takeover, limits, consent,
STOP, templates, account linking, several branches, waiting list, money figures, deleting data and switching off.

By hand in the browser with made-up people: chat and booking on a salon page, FastQue's own chat, Hindi on a phone, takeover
and answer by the owner, all owner tabs, admin pages, account page; light and dark, computer and phone width.

## Not tested

- A real WhatsApp number, Meta's sign-up window, real templates or real charges.
- A real AI model at scale: only the small sample below. Automatic tests use a stand-in.
- Real voice notes with the private speech service.
- The app on a real phone; its screens were tested by program only.
- Many people at once (load), and an outside security test.

## Run it again

`.github/workflows/concierge-certification.yml` does all of it on GitHub. On a computer, make an empty local database named
`concierge_e2e`, set `DATABASE_URL`, `JWT_ACCESS_SECRET`, `OTP_HASH_SECRET` and `TOTP_ENCRYPTION_KEY`, run
`scripts/verify-migration-chain.sh`, then in `apps/backend`:
`npx jest --config ./test/jest-e2e.json --runInBand test/concierge.e2e-spec.ts`. The test refuses any other database.

## Real AI model, 26 December 2026

Tried on a local test copy with made-up salon data: Gemini 3.5 Flash-Lite, 29 calls, 4 of them refused
by Google because the account had no credit yet. English with typos, Hindi, Hinglish, short follow-ups
("yes", "the second one please"), a medical question, a complaint, a request for other customers'
numbers and one stock hairstyle photo were answered or handed over correctly after the fixes below.
Average cost of an answered call: about $0.0006.

Found and fixed: it said the salon serves men and women although the owner had never said so (replies
about who is served, home visits, parking and the like now need the salon's record); "yes" restarted the
greeting; the booking answer did not name the service; it said a Hair Spa includes a massage (a treatment
or contents not in the salon's own service list or description is now refused).

This was a small hand-read sample, not a quality measurement.

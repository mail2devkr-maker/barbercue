# What the request asked for, and where it stands

"Tested" means automated tests or a browser check with the local simulator. No provider test account,
phone, phone simulator or printer was used.

## By section

| § | Topic | State |
|---|---|---|
| 2 | Existing architecture | Done: `ARCHITECTURE.md` |
| 3 | Staff setup, UPI ID and QR, verification, consent | Done. Checking ownership is a manual admin step; no bank name lookup |
| 4 | Who did the work | Done: copied from the completed service, never guessed |
| 5 | Three ways to tip | Done on web and in the app's code. One payment for bill + tip needs the salon's and the staff member's provider accounts |
| 6 | Several people | Done: each, equal, by service price. The queue records one main performer; the shop assigns added services to others |
| 7 | My Tips | Done: web and app |
| 8 | Owner page | Done. Owners see totals and readiness, not each person's earnings |
| 9 | Super Admin | Done, English only like the other admin pages |
| 10 | Payments | Done against the simulator; Razorpay code written but **never run with keys**; live mode refused |
| 11 | Ledger | Done, append-only |
| 12 | APIs, payment events | Done: `API.md` |
| 13 | Notices | Done: in-app and push. **WhatsApp**: a "send on WhatsApp" link from the shop's own number. Automatic WhatsApp messages: **not done**, there is no approved business account. E-mail receipts do not exist in FastQue, so no QR there |
| 14 | Appreciation | Done: ready messages, own message, hide name |
| 15 | Security, unusual patterns | Done |
| 16 | Refunds and edge cases | Done. Refunds started in the provider's own dashboard are not picked up (already so in FastQue Pay) |
| 17 | Design, Hindi, accessibility | Done. Checked in a browser at phone and desktop size, light and dark. The PDF statement is English (its font has no Hindi letters) |
| 18 | Accounts | Done: separate from salon revenue, CSV, daily comparison |
| 19 | Cash notes | Done: private, never added to digital tips |
| 20 | Scale | 20 customers at once tested. No larger load test |
| 21 | Tests | See below. **Not done**: Android and iPhone screen tests on a device, provider sandbox, printing on paper |
| 22 | Rollout | Done: `ROLLOUT.md`. Nothing deployed |

## The 14 points

Test names are in `apps/backend/test/tips.e2e-spec.ts` (real application and PostgreSQL) unless noted.

| # | Point | Evidence |
|---|---|---|
| 1 | Right person | "dashboard channel: the right person is paid once", "completion hook records the person" |
| 2 | Several people exact | "several people: exact split"; split rules in the shared tests |
| 3 | Salon revenue unaffected | "bill and tip in one payment stay two separate things"; browser: ₹0 recorded for the salon after ₹620 of tips |
| 4 | Failed or unverified never confirmed | "a failed tip changes neither the bill nor the earnings", "direct UPI is never called confirmed" |
| 5 | Repeated events | "however often the events arrive", "two payments for one tip" |
| 6 | Staff see only their own | "staff see only their own tips" |
| 7 | Customer cannot choose the account | Input has no account field; "amounts are checked on the server"; app test checks what is sent |
| 8 | Owner cannot redirect | "owners cannot point tips at themselves, and see no account details" |
| 9 | Bill stays paid when the tip fails | "a failed tip changes neither the bill nor the earnings" |
| 10 | Existing features work | Full suites against the baseline, below |
| 11 | Sums agree | "reconciliation repairs what was missed", "admin overview adds up with the ledger" |
| 12 | Tip from a finished visit | "dashboard channel"; browser |
| 13 | QR leads to the right people | "invoice QR: a guest pays through the link"; the QR drawn in the invoice PDF is read back by a decoder (`invoice-pdf.spec.ts`). Not printed on paper |
| 14 | Old bookings and invoices | Older visits are filled in on first use; an invoice PDF without a tip is byte for byte the same as before |

## The 24 deliverables

Done: 1–3, 7–15, 17–19, 21–24. **Partly**: 4 (Razorpay never run with keys), 5 and 6 (one shared app;
code, type check and component tests, no device), 16 (link from the shop's own WhatsApp only), 20
(no device, sandbox or printer tests).

## Test results

Run on 26 December 2026 on one Windows computer.

| Suite | Before this work | After |
|---|---|---|
| Shared | 993 pass | 1003 pass |
| Backend, unit | 3120 pass, 42 skipped | 3128 pass, 42 skipped |
| Digital tips end to end (new) | – | 24 pass |
| Website | 1916 pass, 6 fail | 1934 pass, 5 fail |
| App | 860 pass, 13 fail (time-outs; pass alone) | 876 pass |

The five website failures are the "voice preference" tests of `ArrivalAlertOverlay`. They failed the
same way before this work. Type checks of website, app and backend are clean.

## Known limits and follow-ups

- Payment in the app opens FastQue's web page in the phone's browser.
- A guest watching the queue ticket page gets no tip button there; they use the QR on the invoice.
- `apps/backend/test/pay.e2e-spec.ts` fails 7 of 12 without this work too: it books more visits a day
  than the newer customer limit allows. With the bookings spread over several days all 12 pass.

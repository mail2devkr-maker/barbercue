# Digital Tips: rollout, operation and rollback

**State: finished code, switched off, tested with the local simulator only.** This build refuses live
payment mode. Nothing here has been tried with Razorpay keys, on a phone or on a printer.

## What must be answered first (outside the code)

1. **Can salon staff be paid?** Ask Razorpay in writing whether *individual* salon staff can be Route
   linked accounts, which KYC each needs, and whether tips are an allowed use. If the answer is no,
   tips through FastQue cannot start; only direct UPI (never confirmed) or another provider remains.
2. **Who pays the provider's fee?** The code has one policy: FastQue pays it, the person gets the whole
   tip. That needs enough balance at the provider. Any other policy is a business decision and new work.
3. **Tax and payment rules.** Ask a professional about tax on tips, payment-aggregator rules and the
   wording of the terms for staff. The privacy text already has a paragraph; have it reviewed.
4. FastQue's own Razorpay activation: `docs/pay/RAZORPAY_ACTIVATION_CHECKLIST.md`.

## Settings

| Where | Name | Meaning |
|---|---|---|
| Server | `TIPS_ENABLED=true` | the routes exist |
| Server | `TIPS_RECONCILE` | the five-minute check; leave it `true` |
| Server | `PAY_ENABLED`, `PAY_PURPOSES` with `STAFF_TIP`, `PAY_ROUTE_ENABLED=true` | tips paid through FastQue |
| Server | `WEB_BASE_URL` | the address inside QR codes and links |
| Website (at build) | `NEXT_PUBLIC_TIPS_ENABLED=true` | shows the pages |
| App (at build) | `EXPO_PUBLIC_TIPS_ENABLED=true` | shows the screens |
| Admin page | platform, FastQue Pay tips, direct UPI, bill + tip in one payment, salon by salon | |
| Salon owner | tips on, QR on invoices, reminder | |
| Staff member | tips on, own verified account | |

Secrets belong in the hosting provider's secret settings, never in git, chat or a ticket.

## Steps

1. **Development**: simulator (`PAY_PROVIDER=simulator`). Done.
2. **Provider test mode on staging**: test keys, one test linked account per demo staff member. Add
   the events `transfer.processed`, `transfer.failed`, `payment.failed`, `payment.captured`,
   `order.paid`, `refund.processed`, `refund.failed` to the one FastQue Pay webhook. Check a tip, two
   people, a failed payment, a refund before and after the payout, and a lost webhook.
3. **Internal**: one demo salon; real phones (Android and iPhone); print the QR on 58 mm and 80 mm.
4. **Pilot**: live mode is separate, reviewed work, after the answers above. Then 2–3 salons, daily sums.
5. **Wider**: more salons after two weeks without an unexplained alert.

## Staff onboarding

The staff member opens My Tips → Payment account, agrees, and types the UPI ID or uploads their UPI
QR. An admin checks that the account belongs to that person (Admin → Digital Tips → Staff accounts),
creates the linked account in the provider's dashboard after its KYC and enters its `acc_…` id. Without
that id the person can only receive direct UPI tips. A new account never replaces the old one until
it is verified. Details typed by the owner count only after the staff member confirms them.

## Database

One migration, `20270104000000_digital_tips`: new tables, and new values for two existing types. It
changes no existing row. Take a backup first, apply with the normal `prisma migrate deploy`.

## Watching it

Every five minutes the server looks up unfinished payments, retries transfers, reads payouts and
compares sums. Results are on Admin → Digital Tips (Overview → "Last check", Alerts & questions).

| Alert | What to do |
|---|---|
| `PAYMENT_MISMATCH`, `TRANSFER_MISMATCH`, `LEDGER_MISMATCH` | Pause the platform switch, compare with the provider's dashboard, correct with a two-person correction |
| `SETTLEMENT_FAILED` | Read the reason; fix the person's account; "Retry" sends only to that same person |
| `SETTLEMENT_SLOW` | Ask the provider with the transfer id |
| `REVERSAL_FAILED`, `REFUND_UNMAPPED` | Check the refund at the provider, then a correction |
| `BILL_UNUSED`, `BILL_TRANSFER_BLOCKED` | The bill part was not needed or the salon has no account: return the bill part |
| `SHARED_ACCOUNT`, `LARGE_AFTER_CHANGE`, `MANY_TIPS`, `MANY_FROM_ONE` | Unusual pattern: talk to the people involved. An alert never stops money by itself |

## Support answers

- *"I paid, it says pending"*: wait five minutes, then Admin → Digital Tips → "Check payments now".
- *"I was charged twice"*: search the reference; a second payment for one tip is returned automatically.
- *"The tip went to the wrong person"*: the shop can correct who did the work only before a tip. After
  one, refund it and let the customer tip again.
- *"The tip is not in my bank"*: "With the bank" means the provider has it; "In your account" means paid out.
- *"Not verified"*: a direct UPI payment. FastQue cannot check it; the person checks their own UPI app.

## Rollback

1. Admin → Digital Tips → Settings → off. New tips stop at once; paid tips still settle.
2. If needed `TIPS_ENABLED=false`: every page and route goes away. **Paid tips are then not settled or
   checked**, so do this only when "On the way to staff" is zero, or for a short time.
3. Website and app: build without their switch.
4. Leave the tables in place. They hold money records; old versions of FastQue ignore them.

## Ready for live money?

- [ ] Written answers to the four questions above
- [ ] Provider test mode passed on staging, including a refund after the payout
- [ ] Android and iPhone tried on real devices; QR read from 58 mm and 80 mm paper
- [ ] Live mode added and reviewed separately
- [ ] Someone named to read the alerts every day
- [ ] Backup taken and restore tried

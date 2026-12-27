# FastQue Digital Tips: architecture and plan

A customer can reward the people who served them. The money goes to that person's own verified
account. Everything is off by default and nothing about the service bill changes.

## What already existed and is reused

| Need | Reused part |
|---|---|
| Orders, checkout, signatures, webhooks, refunds, provider reconciliation, payment audit | FastQue Pay (`apps/backend/src/pay`) |
| "A service was completed" event | `ServiceCompletedHook` |
| Who did the work | `ServiceSession.staffId` of the completed session |
| Bills | `Invoice`, automatic issue on completion, PDF writer |
| Reading an uploaded UPI QR | `decodePaymentQr` (worker thread, size and type limits) |
| Encryption at rest | `CryptoService` and the key rotation targets |
| Notices | `NotificationDeliveryService` (one notice per event, in-app and push, retries) |
| WhatsApp | the shop's own "send on WhatsApp" links; there is no WhatsApp Business API in FastQue |

## One engine, three ways in

```
bill payment ──┐
invoice QR   ──┼─► TipOrdersService ─► FastQue Pay intent (STAFF_TIP) ─► provider
my bookings  ──┘         │                      │ verified payment or signed webhook
                         ▼                      ▼
                 TipVisit (who did what)   StaffTipPayable.fulfil, same database transaction
                                                │  allocations CONFIRMED + ledger entries
                                                ▼
                                     TipSettlementService: one transfer per person
                                                ▼
                                     TipReconcileService: retries, settled status, exceptions
```

The three ways in differ only in `channel`. Amounts, recipients, checks, ledger, settlement and
notices are the same code.

## Decisions

1. **Who gets the tip.** The completed session's staff member, copied to `tip_visit_credits` when the
   service is completed (or on first use for older visits). Later staff or profile changes do not
   touch it. A visit closed without a session (for example "Did the customer come?") has no known
   performer. FastQue does not guess: the preferred barber on the booking is only a wish. The shop
   says who did it, and only then can that person be tipped.
2. **Owner corrections.** An owner can fill in a missing performer, or correct one within 48 hours
   and only while nobody has tipped that visit. An owner cannot put themself in place of someone
   else. The old row is kept, the change is audited and both people are told.
3. **Where the money goes.** `tip_destinations` rows are versions. UPI ID and name never change after
   they are written (database trigger); a change is a new version that must be verified by FastQue.
   The old verified version stays in use until then. An owner may only propose details, which wait
   for the staff member to confirm them. An owner sees masked details only.
4. **No holding of staff money.** A tracked tip is offered only when the provider can split payments
   (`PAY_ROUTE_ENABLED`) and every chosen person has a verified provider account. Otherwise the
   customer is offered a direct UPI payment, which FastQue marks *not verified* and never adds to
   confirmed earnings.
5. **Bill and tip in one payment.** The bill part lives inside the *tip* order (`billPaise`), not the
   other way round. The bill is recorded as an ordinary invoice payment and the salon gets its own
   transfer, so no existing salon payment, revenue or commission code had to learn about tips.
   If the bill was settled at the counter meanwhile, only the bill part is given back.
   This needs its own switch and split payments; otherwise the tip is a separate, disclosed payment.
6. **Fees.** FastQue takes 0% of tips. Commission rules and coupons cannot be created for tips. The
   only fee policy in the code is `PLATFORM_ABSORBS`: the person gets the whole tip and FastQue
   carries the provider's fee, which is stored on the order and shown to admins. Any other policy is
   a money decision for the business.
7. **Payment and settlement are separate.** "Confirmed" means the provider captured the money.
   "Settled" means the provider reports it paid out to the bank. A processed transfer is only
   *with the bank*.
8. **Problems never move money to someone else.** A failed settlement stays with the same person,
   raises an alert and can only be retried to that person's own verified account.
9. **History is never edited.** Earnings are the sum of `tip_ledger_entries` (append-only trigger,
   one unique key per event). Refunds, chargebacks and corrections add entries. A manual adjustment
   needs two different admins.
10. **Guests.** An invoice QR carries a random 128-bit token after `#`, so it does not reach server
    logs. It opens only that visit's tipping page. It expires, can be revoked and names no customer.
11. **Twice by accident.** An idempotency key covers a repeated request. A second tip to the same
    person for the same visit within 10 minutes needs a clear yes. Older tips are shown as "already
    tipped" and another one is allowed.

## Data model (all new tables, nothing changed in old ones)

`tip_platform_config`, `tip_salon_settings`, `tip_staff_profiles`, `tip_destinations`, `tip_visits`,
`tip_visit_credits`, `tip_links`, `tip_orders`, `tip_allocations`, `tip_settlements`, `tip_refunds`,
`tip_ledger_entries`, `tip_adjustments`, `tip_disputes`, `tip_alerts`, `tip_cash_records`,
`tip_audit_events`. Payments, webhook events, idempotent provider calls and reconciliation runs stay
in the `pay_*` tables. The only change to an old type is one new value in `PayPurpose` and one in
`PayPayeeType`.

## Switches (all off)

`TIPS_ENABLED` (server; every route answers 404 without it), `NEXT_PUBLIC_TIPS_ENABLED` (website),
`EXPO_PUBLIC_TIPS_ENABLED` (app), then in the database: platform on, tracked payments on, direct UPI
on, one payment on, salon allowed (admin), salon on (owner), person on (staff member, with consent).

## Phases

1. Engine: schema, ledger, visits, destinations, orders, settlement, reconciliation, tests.
2. Customer: bill payment, invoice QR and PDF, bookings and "My Tips Given".
3. Staff "My Tips", owner section, admin section.
4. App screens, notices, documents, full comparison with the baseline.

See also `API.md`, `ROLLOUT.md` and `COVERAGE.md`.

## Risks

- Razorpay Route has never been used with real keys here, and it may not accept individual staff
  members as linked accounts. See `ROLLOUT.md`.
- A person's own UPI payment cannot be verified by anyone but them.
- Tax and payment-aggregator questions need a professional answer before live money.

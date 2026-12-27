# Digital Tips API

All paths start with `/api/v1`. Every route answers **404** unless `TIPS_ENABLED=true` (except
`GET tips/config`, which answers `{"enabled": false}`). Amounts are whole paise. Input shapes are the
zod schemas in `packages/shared/src/tips.ts`; the server refuses unknown recipients and amounts.
Creating an order needs an `Idempotency-Key` header. Paying and guest routes are rate limited.

| Who | Routes |
|---|---|
| Anybody | `GET tips/config` |
| Guest with an invoice QR | `POST tips/guest/visit`, `POST tips/guest/orders`, then with the `x-tip-key` header: `GET tips/guest/orders/:id`, `POST …/retry`, `…/verify`, `…/cancel`, `…/report` |
| Customer | `GET tips/me/visit`, `POST tips/me/visit-by-link`, `POST tips/me/eligible`, `POST tips/me/orders`, `POST tips/me/orders-by-link`, `GET tips/me/orders`, `GET tips/me/orders/:id`, `GET …/receipt.pdf`, `POST …/retry`, `…/web-pay`, `…/verify`, `…/cancel`, `…/report`, `POST tips/me/allocations/:id/disputes`, `GET tips/me/disputes` |
| Staff member (own data only) | `tips/staff/:salonId/`: `GET dashboard`, `transactions`, `statement.csv`, `statement.pdf`; `POST transactions/:id/acknowledge`, `transactions/:id/disputes`; `GET/PUT account`; `POST account/destinations`, `account/destinations/:id/confirm`, `account/read-qr`; `GET account/qr`; `GET/POST cash`, `DELETE cash/:id` |
| Shop | `tips/salons/:salonId/`: `GET link`, `POST link/revoke`, `GET visit`, `PUT visit/services/:id/staff`, `GET dashboard`, `exceptions`, `report.csv`, `PATCH settings`, `POST staff/:staffId/destination` |
| FastQue admin | `admin/tips/`: `overview`, `transactions(.csv)`, `config`, `salons`, `destinations(/:id/decision)`, `disputes(/:id/decision)`, `alerts(/:id/resolve)`, `audit`, `allocations/:id/refund`, `orders/:id/refund-bill`, `allocations/:id/adjustments`, `adjustments(/:id/decision)`, `allocations/:id/retry-settlement`, `reconcile` |
| Local simulator only | `tips/simulator/guest-orders/:id/checkout`, `tips/simulator/allocations/:id/payout` (refused in production) |

`web-pay` gives the phone app a link to `<WEB_BASE_URL>/tip#pay:…`. The key in it works for that one
order for 30 minutes. The part after `#` is not sent to servers, so it does not reach access logs.

Provider events arrive at the existing FastQue Pay address, `POST /pay/webhooks/razorpay`. They are
checked against the raw body, stored once per event, and processed in one database transaction with
the tip. There is no separate tips webhook.

Error codes: `TipErrorCode` in `packages/shared/src/tips.ts`.

# Starting, rollback, troubleshooting

The Concierge branch has to be deployed first: this module uses its WhatsApp adapter.

## Credentials

| For | Needed |
| --- | --- |
| Practice only | `SALES_AGENT_ENABLED=true`, website build with `NEXT_PUBLIC_SALES_AGENT_ENABLED=true` |
| WhatsApp | A new phone number (not a salon's), verified Meta business, `SALES_WA_*`, `CONCIERGE_META_GRAPH_VERSION`, webhook `https://<api>/api/v1/sales-agent/whatsapp/webhook` with field `messages`, payment method at Meta |
| Stop list | `CONTACT_LEDGER_HASH_KEY` (exists for the contact ledger; do not change it) |
| AI model (optional) | `SALES_LLM_ENABLED=true` and one tier with its prices |

## Stages

1. Deploy with everything off. Run `prisma migrate deploy`.
2. Enable practice. Read the playbook, correct it, run the practice test, approve, release.
3. Connect WhatsApp, first with `SALES_TEST_PHONES` set to your own phones (at most five): nobody else can be messaged and
   strangers are not stored, in production too. Set it **before** `SALES_AGENT_LIVE_ENABLED=true`. Enter Meta's price and budgets,
   choose **Approval**, and go through the table in [WHATSAPP-TEST.md](WHATSAPP-TEST.md). The server has its own https address, so
   cloudflared and the relay are not needed.
4. Add templates in WhatsApp Manager and here with the same name and text. When the test has passed and FastQue has decided to
   start, empty `SALES_TEST_PHONES`. One city, 5 to 10 owners a day.
5. Read every conversation for two weeks. Only then switch on "Fully autonomous campaigns" and choose **Autonomous**.

## Rollback

1. "Stop everything" on the dashboard: at once.
2. `SALES_AGENT_LIVE_ENABLED=false`: simulation. `SALES_AGENT_ENABLED=false`: gone, data kept.
3. A bad playbook: open an older version, "Go back to this version".
4. Remove the tables (deletes all sales talks and permissions; take a backup): `rollback.sql`.

## Troubleshooting

| Sign | Look at |
| --- | --- |
| Nothing is sent | Lead, message status "Held back": the reason is written there |
| Messages wait | "Waiting for approval", working hours, daily limit |
| Mode cannot be changed | Control centre: list with ✗ |
| No answers arrive | Control centre, last owner message; Meta webhook subscription, app secret |
| No salesperson | Territory text must contain the city or area; open leads limit; another visit within 90 minutes |
| "Gave up" jobs | Control centre, read the problem, "Try again" |

## Cost

Without a model the only running cost is Meta's price per delivered marketing message, plus hosting. Meta's price for
India has to be read from Meta's current price list and entered; the module does not guess it. Example at an assumed
US$0.01: 20 messages a day are US$6 a month. Answers inside 24 hours are counted as free. Default limits: US$2 a day, US$30 a month.

# Going live, step by step

The settings are listed with notes in `apps/backend/.env.example` and `apps/web/.env.example`. Keys belong in the host's
secret settings, never in the website, the app or git.

1. **Deploy with everything off.** The migration `20270104000000_ai_concierge` only adds tables. Check booking as usual.
2. **Website chat, one salon.** `CONCIERGE_ENABLED=true`, `CONCIERGE_WEB_ENABLED=true`, website built with
   `NEXT_PUBLIC_CONCIERGE_ENABLED=true`. In admin choose "Selected" and one friendly salon. No AI model yet. One week.
3. **AI model.** Set `CONCIERGE_FAST_*` with its prices, `CONCIERGE_LLM_DAILY_BUDGET_USD` (start low) and `CONCIERGE_LLM_ENABLED=true`.
   This starts to cost money.
4. **WhatsApp, one salon.** After Meta's approval: META-SETUP.md, `CONCIERGE_WHATSAPP_ENABLED=true`. Test with your own phone first.
5. **Reminders**, then offers: `CONCIERGE_PROACTIVE_ENABLED=true`. Meta charges for these.
6. One city, then more.

Look every day at: unsafe answers stopped, chats waiting for a person, failed messages, failed bookings, cost per booking.
Go on only when a person has read at least 50 real chats and found no wrong price or booking.

## Stop

Fastest first: the owner presses Pause; admin sets the rollout to nobody; `CONCIERGE_LLM_ENABLED=false` for the model only;
`CONCIERGE_ENABLED=false` for all. Bookings already made stay valid and normal booking is not touched.

## Remove completely

Take a backup, switch it off, then run [rollback.sql](rollback.sql). Chats and settings are lost for good; bookings stay.

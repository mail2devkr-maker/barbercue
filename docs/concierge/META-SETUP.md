# Connecting Meta (WhatsApp Cloud API)

Read against Meta's documentation on 26 December 2026. Meta changes prices and rules: check again before going live.

1. In Meta for Developers create a **Business** app and add WhatsApp. FastQue must become a **Tech Provider** (or work
   with a Solution Partner), with business verification and app review for `whatsapp_business_management` and
   `whatsapp_business_messaging`.
2. Add Facebook Login for Business and create an **Embedded Signup** configuration (version 4). Its number is `CONCIERGE_META_CONFIG_ID`.
3. Allow the website's own https address for the JavaScript SDK and login. Meta refuses http.
4. Settings on the server only: `CONCIERGE_META_APP_ID`, `_APP_SECRET`, `_CONFIG_ID`, `_GRAPH_VERSION` (`v27.0` when this
   was written), `_VERIFY_TOKEN` (a long random text you make up), and `CONCIERGE_WA_PROVIDER=meta`.
5. Webhook address: `https://<api host>/api/v1/concierge/whatsapp/webhook`, with the same verify token. Subscribe to
   `messages`, `account_update`, `history`, `smb_app_state_sync` and `smb_message_echoes`.
   FastQue does not import old chats: `history` and `smb_app_state_sync` are accepted and not stored.
6. Templates for messages outside the 24-hour window: name them `fastque_<kind>`, for example `fastque_reminder_day`,
   `fastque_reminder_soon`, `fastque_slot_opened`, `fastque_feedback`, `fastque_repeat`. "Check now" on the owner's
   page reads which ones Meta approved. Without an approved template nothing is sent.
7. Enter Meta's current India prices in Admin > AI Concierge > Rollout and limits, with the date you checked them.

## What the owner does

Operations > AI Concierge > WhatsApp > Connect. Meta's window opens; the owner signs in and picks the number. A number
already used in the WhatsApp Business app (2.24.17 or newer) can stay there: when the owner answers in that app, the
assistant goes silent. Such a number is disconnected in the WhatsApp Business app itself.

## Meta rules built in

- Free text only within 24 hours of the customer's last message.
- At most 3 buttons, or a list of at most 10 rows.
- The assistant talks only about salon visits and always offers a person: Meta bars general-purpose bots.
- People may be known only by Meta's own user id, without a phone number.

Meta pages used: developers.facebook.com/documentation/business-messaging/whatsapp (embedded-signup, pricing,
webhooks/overview, business-scoped-user-ids, messages) and developers.facebook.com/docs/graph-api/changelog.

# FastQue AI Concierge

One assistant per salon, on the salon's FastQue page and on the salon's own WhatsApp number, plus one for
FastQue itself on the home, country and city pages. It gives prices, offers and free times, books, moves and
cancels through FastQue's normal booking code, joins the live queue, and hands the chat to a person.

Everything is **off by default**. Nothing was sent to a real customer and no paid service was used to build it.

| Document | What it covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Diagrams, data, rules the assistant cannot break, cost and size |
| [API.md](API.md) | Addresses, assistant tools, background jobs |
| [META-SETUP.md](META-SETUP.md) | Meta app, sign-up, webhook, templates |
| [SECURITY.md](SECURITY.md) | Security and privacy assessment |
| [DEPLOY.md](DEPLOY.md) | Settings, pilot steps, switching off, rollback |
| [LICENCES.md](LICENCES.md) | Open-source projects looked at, chosen and refused |
| [TESTING.md](TESTING.md) | What was tested, results, what was not tested |

## Four switches, all needed

1. Server: `CONCIERGE_ENABLED` and the switch of the channel (`_WEB_`, `_WHATSAPP_`).
2. Website build: `NEXT_PUBLIC_CONCIERGE_ENABLED`.
3. Admin > AI Concierge > Rollout: chosen salons, chosen cities, or everyone. FastQue's own chat has its own box.
4. The owner switches it on in Operations > AI Concierge (website, or the menu of the app).

Messages the assistant starts itself also need `CONCIERGE_PROACTIVE_ENABLED`, the owner's box for that kind of
message, an approved template and, for offers, the customer's agreement.

## What is built

- Website chat for salons and for FastQue: prices, offers, packages, products in stock, hours, directions, styles,
  photo upload, browser voice typing, service and salon cards, free times, chosen stylist, group up to 4,
  waiting list, live queue, booking, moving, cancelling, one-message repeat of the last visit, talk to a person.
- WhatsApp through Meta's official Cloud API: connect in a Meta window, keep using the WhatsApp Business app
  (coexistence), several branches on one number, text, buttons, lists, photos, voice notes, delivery status,
  retry, duplicates, disconnect, health check, templates.
- Owner: live chats and takeover, results, settings, own answers, questions it could not answer, own styles, limits, questions about own figures.
  In the Android and iOS app: chats and takeover, results, on/off, main settings, WhatsApp status.
- Admin: numbers, cost, misuse, rollout, features, limits, WhatsApp prices, extra credits, FastQue support chats.
- Customer: account page to switch memory on or off, link WhatsApp, stop offers, delete chats.
- English, Hindi and Hinglish. It always says that it is automated.

## Known limits

- **A real Meta connection has not been tested.** It needs FastQue's own Meta app with Tech Provider approval.
- No AI model was called with a real key. The model part was tested with a stand-in; the fixed rules answer without it.
- An assistant answer on WhatsApp has text, buttons and lists, but no pictures and no voice.
- Voice notes work only when FastQue's private speech service is configured; otherwise the customer is asked to type.
- If the server stops between Meta accepting a message and FastQue saving its number, that message can go twice.
- Meta's 1,000 free service messages per number per month are shown to the admin but not deducted from the cost.
- A WhatsApp customer whose account is not linked books as a guest of the salon and gets no online-only discount.
- Payment links are those the existing booking gives; the assistant never takes card or UPI details.
- "Ask about my salon" only reads. Changing prices, hours or offers by chat is not built.
- Only the owner sees customer chats, not staff. In the app, photos in a chat are opened on the website.
- Connecting WhatsApp from the app opens the owner's website page in the browser: Meta's window needs a web page.
- The chat button is on the website. The app's customer pages do not show it yet.

# WhatsApp test with your own phones

Uses the free test number Meta gives every WhatsApp app. No salon number, no payment method. Read against Meta's pages on
27 December 2026; Meta moves buttons around.

**The lock:** with `SALES_TEST_PHONES` set, only those phones (at most five) can be messaged, on any channel. Real WhatsApp
outside production refuses everybody while the list is empty. A message from any other phone is not stored.

## 1. Meta

1. developers.facebook.com/apps, sign in, **Create App**. Name it for example "FastQue Sales Test".
2. Use case **Connect with customers through WhatsApp**, choose or create a business portfolio, **Create app**.
3. **Start using the API** opens **API Setup**. Connect or create a WhatsApp Business account there.
4. **From**: Meta's test number. **To**: add your own phone and confirm the code WhatsApp sends. Repeat for a second phone.
5. **Generate access token**. It expires quickly: make a new one on the day of the test.
6. **Send message** there. "hello_world" has to arrive on your phone. If not, stop here: the rest cannot work either.
7. App settings > Basic: **App secret**.

## 2. Settings

Copy the values into `whatsapp-test.env` (outside git). Then, in `apps/backend` with that file loaded:

    node scripts/sales-wa-test/check.cjs               # sends nothing, shows no secret
    node scripts/sales-wa-test/check.cjs --subscribe   # connects the account to the app

## 3. Address for Meta

Meta needs a public https address. `relay.cjs` passes on only the webhook path; everything else on the computer answers 404.

    node scripts/sales-wa-test/relay.cjs
    cloudflared tunnel --url http://127.0.0.1:4762

In Meta: WhatsApp use case > Configuration. Callback URL `https://<name>.trycloudflare.com/api/v1/sales-agent/whatsapp/webhook`, the
verify token from the file, **Verify and save**, then subscribe to the field **messages**. The address changes with every new tunnel.

## 4. Test

In the dashboard: release a playbook, enter a price and choose **Approval**. Then write from your phone to the test number:

| Send | Expect |
| --- | --- |
| Namaste, FastQue kya hai? | An answer that says it is an AI |
| A whole talk up to a visit | Time and address repeated, then "Ready for a visit" on the dashboard |
| A voice note, a photo | No guess: the lead waits for a person |
| STOP | One goodbye, then silence, also after more messages |
| Anything from a phone that is not listed | No answer, no lead |

Also look for delivered and read marks. STOP is final for that phone in this database, so test it last.

## If something is missing

| Sign | Cause |
| --- | --- |
| Code 190 | Token expired |
| Code 131030 | Phone not added under **To** |
| Verify fails | Tunnel, relay or API not running, or another verify token |
| Sent, but nothing arrives here | Field `messages` not subscribed, account not connected (`--subscribe`), or the app has to be **Live**. Meta says some webhooks are not sent in development mode; Live needs a privacy policy address |

Not covered: approved marketing templates, first messages to owners, real prices, and joining links (they point to this computer).

## Afterwards

Stop the tunnel, the relay and the API, delete the callback address in Meta, revoke the token, empty the settings file.

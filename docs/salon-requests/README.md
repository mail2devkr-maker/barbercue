# Salons that have not joined FastQue

Customers can ask for a time at a salon that is not a partner yet. A person from the team phones the
salon and records the answer. Only the salon's own yes confirms a visit. Nothing dials by itself.

## Switches (all off by default)

| Backend | Website | What opens |
| --- | --- | --- |
| `SALON_REQUESTS_ENABLED` | `NEXT_PUBLIC_SALON_DESK_ENABLED` | Admin > Sales > Salon Calls |
| `SALON_REQUESTS_PUBLIC_ENABLED` (needs the first) | `NEXT_PUBLIC_SALON_REQUESTS_ENABLED` | "More salons nearby" in search, `/ask-salon/:id`, `/account/salon-requests` |

Somebody has to call from 10 AM to 7 PM before the customers' side is opened: every request needs a call.

## Rules

- Salons come from Lead Intelligence (`li_prospects`, open-licence Overture data). They are shown without a
  first call (owner's decision, 28 Dec 2026), marked "Not a partner yet"; no visit is confirmed without the
  salon's yes. Spas, salons already on FastQue (also by phone number), salons without a number, a second
  entry of the same outlet and names that do not read like a salon (`looksLikeSalon`) do not appear.
- A salon that refuses to be shown, a wrong number and "Never call us" hide it. A checked salon is always shown.
- When a salon cannot take a visit or is not reached, the customer sees up to three partner salons and three
  others within 10 km.
- Calls from 10 AM to 7 PM. A customer can ask for a time at least two calling hours ahead, up to 14 days.
- At most two unanswered calls for one request, then the customer is told it is not booked.
- "Never call us" is permanent: the number disappears from the screen.
- A salon can take itself off on its page; it is hidden at once and comes first in the calling list.
- The salon hears only the first name, service, time and note. Customers never see the salon's number.
- Accepting another time asks the salon once more. Cancelling a confirmed visit asks the team to tell the salon.
- Pages are not for search engines.

Who may use the calling screen: the same people as Lead Intelligence; a platform viewer can only look.

## Not included

Automatic or AI calls, Exotel, SMS or WhatsApp, payments, and the mobile app's own screens.

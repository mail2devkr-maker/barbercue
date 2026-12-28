# Salons that have not joined FastQue

Customers can ask for a time at a salon that is not a partner yet. A person from the team phones the
salon and records the answer. Only the salon's own yes confirms a visit. Nothing dials by itself.

## Switches (all off by default)

| Backend | Website | What opens |
| --- | --- | --- |
| `SALON_REQUESTS_ENABLED` | `NEXT_PUBLIC_SALON_DESK_ENABLED` | Admin > Sales > Salon Calls |
| `SALON_REQUESTS_PUBLIC_ENABLED` (needs the first) | `NEXT_PUBLIC_SALON_REQUESTS_ENABLED` | "More salons nearby" in search, `/ask-salon/:id`, `/account/salon-requests` |

Open the calling screen first, get enough salons to agree, then open the customers' side.

## Rules

- Salons come from Lead Intelligence (`li_prospects`). Only a salon that said yes on the phone is shown.
  Spas, salons already on FastQue and salons without a number never appear.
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

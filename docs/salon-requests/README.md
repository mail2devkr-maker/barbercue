# Salons that have not joined FastQue

Customers can ask for a time at a salon that is not a partner yet. A person from the team phones the
salon and records the answer. Only the salon's own yes confirms a visit. Nothing dials by itself.

## Switches (all off by default)

| Backend | Website | What opens |
| --- | --- | --- |
| `SALON_REQUESTS_ENABLED` | `NEXT_PUBLIC_SALON_DESK_ENABLED` | Admin > Sales > Salon Calls |
| `SALON_REQUESTS_PUBLIC_ENABLED` (needs the first) | `NEXT_PUBLIC_SALON_REQUESTS_ENABLED` | "More salons nearby" in search, `/ask-salon/:id`, `/account/salon-requests` |
| `SALON_INFO_PAGES_ENABLED` (needs the first) | `NEXT_PUBLIC_SALON_INFO_ENABLED` | `/salon-info/:slug` for people who come from Google |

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
- A customer picks services with prices from the salon's own list (`sr_services`: read from its website or told
  on the phone, one "Haircut 150" per line in the check form), gives a span of half an hour to four hours, a name
  and a mobile number. Without a list the page says that the price comes with the confirmation.
- The salon hears only the first name, service, time and note, never the customer's number. The team uses that
  number to tell the answer. Customers never see the salon's number.
- Customers see only salons with a real photo (`sr_photos`; owner's decision, 29 Dec 2026). The team adds up to ten
  on the Salon Calls page and says whether the salon sent them or our team took them. Photos copied from Google or
  other websites are not allowed. They are deleted when the salon refuses to be shown.
- Salon Calls has a WhatsApp button for salons with a mobile number that did not refuse. It opens a ready message in the
  caller's own WhatsApp; the person presses Send, nothing is sent by FastQue. Who opened it and when is kept as an
  `sr_calls` row with outcome WHATSAPP, which does not count as a call.
- A salon without its own photos can have Google's, from Google's Places API when a customer opens the salon's page (`SALON_REQUESTS_GOOGLE_PHOTOS` and
  `GOOGLE_PLACES_API_KEY`), with author and "Google Maps". Google allows only its place id to be kept
  (`sr_google_places`), so photos are never stored. `sr_google_use` keeps a day below India's free amount.
  Without them the page links to Google Maps.
- Customers see only "Request booking", "Waiting for confirmation" and "Confirmed", not how it is done.
- A salon with a foreign number, or an address in another country, is never shown.
- Accepting another time asks the salon once more. Cancelling a confirmed visit asks the team to tell the salon.
- Booking hooter: a small Windows program sounds on every caller's laptop when a booking comes. Each laptop has
  its own code, made on the Salon Calls page (`sr_hooters`, only the hash is kept); it works only while that
  person may record calls. The first OK takes the booking (`takenById`, logged in `sr_takes`) and gets both phone
  numbers; the others see who took it and stop. While no booking waits the laptops are answered without the
  database.
- `/ask-salon` pages are not for search engines.
- `/salon-info` pages are (owner's decision, 29 Dec 2026): one for each salon with at least three services on its own
  price list. The page says that the salon is not on FastQue and cannot be booked, shows the price list with its date
  and partner salons within 15 km, and never the phone number or a photo. Google and people get the same page. They are
  in the sitemap, not in FastQue's search or app. The salon can take its page off there; it is gone within five minutes.
- `search_visits` counts visits from Google and other search engines for each page and day, without anything about the
  visitor (admin home, "Visits from Google and other search").

Who may use the calling screen: the same people as Lead Intelligence; a platform viewer can only look.

## All India, for admins and co-founders only

Salon Calls has the list "All India": salons from open business lists (Overture Maps, OpenStreetMap) that have an
Indian phone number (owner's decision, 30 Dec 2026). Customers, guests, Google and the rest of the team never see it.

- The list is its own table (`sr_india_salons`). No search, city list, public page, app screen, sitemap, lead score,
  sales or marketing agent reads it. It is loaded once from a file, not by the daily lead runs.
- When an admin or co-founder records a call, opens a WhatsApp message or adds a photo, the salon moves to the leads
  with `sr_listings.teamOnly`. It then stands in the other lists of Salon Calls, for admins and co-founders only, and
  everything for customers leaves such salons out, also with a photo, a price list or a yes on the phone.
- A salon whose number joins FastQue is not offered any more. Erasing a lead also takes its number out of this list.
- `batch` says from which file a salon came. `DELETE FROM "sr_india_salons" WHERE "batch" = '...'` undoes one load;
  `rollback-india-salons.sql` undoes the whole feature.

## Not included

Automatic or AI calls, Exotel, SMS or WhatsApp, payments, and the mobile app's own screens.

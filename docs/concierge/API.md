# Addresses, tools and jobs

All under `/api/v1/concierge`. Every address answers 404 while `CONCIERGE_ENABLED` is off.

| Address | Who | What |
| --- | --- | --- |
| `GET chat/available?salonId` | anyone | Is the chat on here? |
| `POST chat` | anyone | Start; returns the chat key once |
| `GET chat/:id?after=` | chat key | Read new messages |
| `POST chat/:id/messages` | chat key | `{clientMessageId, text \| action \| location}`; the same id counts once |
| `POST chat/:id/photo` | chat key | JPG, PNG or WebP up to 6 MB |
| `GET, POST whatsapp/webhook` | Meta | Verify token; signature over the exact bytes |
| `GET, PATCH me`, `POST me/link-code`, `DELETE me/links/:id`, `DELETE me/data` | signed-in customer | Own choices |
| `GET salons/:salonId`, `PATCH .../settings` | owner | Overview and settings |
| `.../inbox`, `.../inbox/:id`, `/reply`, `/state`, `/photo/:messageId` | owner | Read, answer, take over, give back |
| `.../insights`, `.../ask`, `.../faqs`, `.../styles` | owner | Results, own figures, answers, styles |
| `DELETE .../unanswered/:messageId` | owner | Take a question off the "could not answer" list |
| `.../whatsapp`, `/:id/check`, `DELETE /:id` | owner | Connect, check, disconnect |
| `admin`, `admin/config`, `admin/credits`, `admin/support/...`, `admin/jobs/:id/retry` | platform admin | |
| `admin/simulate/:phoneNumberId` | platform admin | Pretend customer; only with `CONCIERGE_WA_PROVIDER=fake`, which production refuses |

The chat key goes in the header `x-concierge-token`. Once somebody signs in to a chat, that person's session is needed too.

## Tools

| Tool | Rules | AI model |
| --- | --- | --- |
| `salon_info`, `list_services`, `list_offers`, `queue_status`, `style_ideas` | yes | yes, read only |
| `list_packages`, `list_staff`, `products`, `check_availability`, `my_bookings`, `search_salons` | yes | no |
| `start_booking` | yes | yes; only prepares a proposal |
| `propose_cancel`, `commit_*` | after the customer's yes | never |
| `handover` | yes | yes |

Each use is written to `cg_tool_calls` with the ids it returned, the time it took and the result.

## Jobs

`WA_IN`, `WA_ECHO`, `WA_SEND`, `WA_STATUS` for WhatsApp; `PLAN`, `FOLLOW`, `WAIT`, `DAILY` for reminders, the waiting
list and cleaning. A job is added once per key, retried with growing pauses, and then waits in the admin's list.

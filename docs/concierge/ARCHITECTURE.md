# Architecture

```mermaid
flowchart LR
  W[Website chat] --> C[Conversations]
  M[Meta webhook<br/>signature checked] --> J[(cg_jobs)] --> C
  C -->|one message at a time| A[Assistant]
  A --> R[Fixed rules<br/>EN / HI / Hinglish]
  R -. not understood .-> L[AI model<br/>optional]
  L -->|read-only tools| T[Tools]
  R --> T
  T --> B[FastQue's existing<br/>booking, queue, offers]
  L --> G[Answer check] --> C
  C --> O[Owner inbox<br/>website and app]
  C --> S[WhatsApp sender] --> J
```

## One turn

```mermaid
sequenceDiagram
  participant U as Customer
  participant C as Conversations
  participant A as Assistant
  participant B as Booking code
  U->>C: message (own id, stored once)
  C->>C: lock this chat; is a person answering? limits left?
  C->>A: message + salon id from the server
  A->>B: read services, free times
  A-->>U: "Haircut, 5 PM, ₹250. Shall I book?"
  U->>A: yes (to this exact proposal)
  A->>B: check price and time again, book
  B-->>A: saved booking
  A-->>U: confirmation written from the saved booking
```

## Rules the assistant cannot break

- The salon comes from the page or from Meta's verified number id, never from what somebody writes.
- The AI model has reading tools, `start_booking`, `open_screen` (shows the same live step a button opens) and `handover`. It has no tool that books, cancels, pays,
  discounts or reads the database.
- A booking, move or cancel needs the customer's yes to one stored proposal. The proposal has an id and an
  end time, works once, and is checked again before it is carried out.
- A model answer is thrown away if it has a number, price, offer or booking claim that no tool gave in that
  turn. The fixed answer is sent instead and the event is counted.
- Whoever waits for a person, or got no answer, also gets a button to call the salon. It shows the salon's own number and
  only while the owner shows that number to customers (`showPhoneToCustomers`).
- While a person answers, the assistant is silent. This is checked under the chat's lock just before it answers.

## Data

Twenty new tables, all starting `cg_`. No existing table was changed. Bookings stay in the normal booking table;
`cg_bookings` only notes which chat made them, with price at booking. WhatsApp tokens are encrypted with the
existing key and are part of its key rotation. Photos lose their hidden data and are kept in private storage.

Jobs run when they are added; the shared deadline scheduler wakes later ones. There is no loop asking the
database all day. A job is claimed with a lock, so more than one server can run.

## Cost and size

- The fixed rules cost nothing. Everything that is not plainly one of those words goes to the
  model with up to four earlier messages: no customer record, phone number or older chat.
- Limits: answers per salon per month, messages per chat per day, model calls per chat per day, one daily limit in
  USD for all of FastQue, and the owner's own monthly limit. At a limit the fixed rules or a person take over.
- Cost of a model call = input tokens x price + output tokens x price, both set by you in the settings. For example
  1,500 in and 150 out at $1 and $5 per million is $0.00225, about ₹0.20 at ₹90. This is arithmetic, not a measurement.
- Meta charges per delivered message by kind and country. Prices change, so an admin enters them; until then the
  screen says "Not known", never ₹0.
- First limits to expect when it grows: Meta's sending speed (20 messages a second for a number shared with the
  WhatsApp Business app), then database connections. Add servers before raising the job count. No load test was run.

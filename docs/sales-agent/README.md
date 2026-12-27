# FastQue AI Sales Agent

Takes the salons found by Lead Intelligence, writes only to owners who allowed it, talks in English, Hinglish or
Hindi, and hands a salesperson a visit the owner really agreed to. Off by default.

| Read | For |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How it works, data, open-source decisions |
| [API.md](API.md) | Routes and roles |
| [DEPLOY.md](DEPLOY.md) | Credentials, staged start, rollback, troubleshooting |
| [SECURITY.md](SECURITY.md) | Protections and what they do not cover |
| [TESTING.md](TESTING.md) | How it is tested |
| [WHATSAPP-TEST.md](WHATSAPP-TEST.md) | First live test with your own phones |
| [VOICE.md](VOICE.md) | Contract for a later voice worker |

Modes: **Simulation** (default, nothing is sent), **Approval** (a person approves every first message and
follow-up; answers to owners who write go out by themselves), **Autonomous** (approved campaigns run by themselves).

## What exists and what does not

| Part | State |
| --- | --- |
| Lead pickup, permission, conversation, scoring, visit gate, CRM handover, campaigns, playbook, dashboard | Built, tested with a stand-in for WhatsApp |
| WhatsApp (Meta Cloud API) | Built on the Concierge's adapter. **Never tested with a real number** |
| AI model | Optional, off. Tested only without a real model call |
| Email, SMS, Exotel calls | Adapter only, off, never tested live. Campaigns can use email; no screen starts calls or SMS |
| Voice worker (Pipecat) | Not built. The server side of its contract is ([VOICE.md](VOICE.md)) |
| Instagram | Sending adapter only; incoming messages are not connected |
| Outgoing voice notes | Only an approved audio file from the playbook; no generated speech |

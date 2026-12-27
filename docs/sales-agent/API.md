# API (`/api/v1`)

Every route answers 404 while `SALES_AGENT_ENABLED` is not `true`. Roles are read from the database on each request.
View: PLATFORM_ADMIN, CO_FOUNDER, SALES_ADMIN, PLATFORM_VIEWER. Manage: the first three. Configure: the first two.

| Route | Needs |
| --- | --- |
| `GET admin/sales-agent/me, overview, analytics?days=, health, events, settings` | view |
| `PUT settings`, `POST mode {mode}`, `POST jobs/:id/retry` | configure |
| `POST stop {stopped, reason}` | manage to stop, configure to start |
| `GET leads`, `GET leads/:id` | view |
| `POST leads/pickup`, `GET leads/:id/people`, `POST leads/:id/consent, control, message, ready` | manage |
| `GET approvals`, `POST approvals {ids, approve}` | view, manage |
| `GET campaigns, campaigns/:id, campaigns/:id/preview`, `POST campaigns`, `PUT campaigns/:id` | view, manage |
| `POST campaigns/:id/action {approve, pause, resume, finish}`, `POST templates` | configure |
| `GET templates`, `POST templates/sync` | view, manage |
| `GET playbooks, playbooks/:id, playbooks/:id/scenarios`, `POST playbooks/:id/practice` | view |
| `POST playbooks`, `PUT playbooks/:id`, `POST playbooks/:id/test`, `POST practice` | manage |
| `POST playbooks/:id/approve, publish` | configure |
| `GET employee/sales-visits`, `GET :id/conversation`, `POST :id/accept, reschedule, escalate, outcome` | employee, own leads only |
| `GET, POST sales-agent/whatsapp/webhook` | Meta's verify token, `X-Hub-Signature-256` |
| `POST sales-agent/voice/turn` | `X-FastQue-Signature` (VOICE.md) |
| `POST sales-agent/join/open {token}` | the link; shows only salon name and city |
| `POST sales-agent/join/claim {token}` | the link and a signed-in user |

Request shapes: the `sales...Schema` definitions in `packages/shared/src/sales-agent.ts`.

# ChatGPT connector

Lets ChatGPT read FastQue admin reports. Read-only, and off until three settings are present.

## Why MCP and not an API key

OpenAI retired custom GPTs and their Actions (OpenAPI schema plus API key) on 11 December 2026. ChatGPT now
connects to a private API through a **custom MCP server**, and signs in to it with **OAuth**; it cannot send a
plain API key. OpenAI lists custom MCP servers for ChatGPT **Business and Enterprise/Edu**, on the web.

It lives in the NestJS backend rather than a separate FastAPI service, so it reuses the existing admin
reports, database access, admin sign-in and audit log.

## Set up

1. Deploy (runs the migration `20270113000000_chatgpt_connector`, one new table).
2. Create the credentials. They are written to a private file in your home folder, not to the terminal:

       node apps/backend/scripts/create-chatgpt-credentials.mjs https://fastque.com

3. Add the three `CHATGPT_CONNECTOR_*` lines from that file to the **backend** service in Railway, and redeploy it.
   Railway gets only a SHA-256 of the secret.
4. In ChatGPT (workspace admin or owner): **Plugins > + > Add custom MCP server**. Enter the server URL, choose OAuth, and
   enter the client ID and secret from the file.
5. ChatGPT opens FastQue. Sign in as a **platform admin** (password and authenticator) and choose **Approve**.

Connections are listed in the admin portal under **Settings > ChatGPT Connection**, with a Disconnect button.

## What ChatGPT can read

Business overview, dashboard summary, today, trends, activity by shop, live queue, open/closed shops, bookings,
new shop onboarding, and salon/city lookup. These services never return a customer's, owner's or staff member's name, phone
or email. Do not add the customer, staff, CRM, verification or export services: they carry personal data.
Business figures, including service value and salon names, do go to OpenAI.

## Security

- Only a `PLATFORM_ADMIN` can approve. Losing that role, suspension, or Disconnect stops access on the next request.
- Authorization code with PKCE S256, single use, 5 minutes. Reusing a code ends the connection it created.
- Codes are only sent to ChatGPT's own callback addresses.
- Access tokens last one hour and open nothing but the connector. A connection unused for 90 days ends.
- Codes and refresh tokens are stored as hashes. Every report read is written to `audit_logs`
  (`CHATGPT_CONNECTOR_READ`), with the tool and filters.

**Replace the credentials** (for example if the file leaks): run the script again, change the Railway values, reconnect.
Every existing connection stops as soon as the backend restarts. **Turn it off:** remove any of the three settings.

## Files

- `apps/backend/src/chatgpt-connector/` OAuth, MCP endpoint and tools
- `apps/web/app/(dashboard)/dashboard/admin/chatgpt/` approval and connections pages
- `apps/web/next.config.ts` serves the two `/.well-known/oauth-*` addresses
- Tests: `apps/backend/test/chatgpt-connector.e2e-spec.ts` (disposable database whose name ends in `_e2e`)

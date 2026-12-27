# Testing

```
npx jest src/sales-agent                                   # apps/backend: logic, 900+ practice conversations
npx jest --config test/jest-e2e.json test/sales-agent      # needs a disposable local database named sales_ci
npx jest components/admin/__tests__/sales-agent.test.jsx   # apps/web
```

Build the database with `scripts/verify-migration-chain.sh`; plain `prisma migrate deploy` on an empty one stops at an older
migration. The end-to-end test runs the whole application with a stand-in for WhatsApp: roles, pickup, permission,
practice, playbook release, approval, webhook, visit, employee portal, stop, every limit, stop button, broken connections,
80 webhooks at once, double assignment, joining link, silent channels, reports, deletion.

The practice test in the dashboard (117 situations, three languages) has to pass before a playbook can be released: at
least 200 conversations and 95%, and no wrong "ready", forbidden claim or missed stop. These conversations are written by us. They
show that the rules hold, not how real owners react; that needs stage 4 of DEPLOY.md.

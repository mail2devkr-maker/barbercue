-- Rollback of 20270105000000_ai_sales_agent. First set SALES_AGENT_ENABLED=false and redeploy, take a
-- backup, then run this. It removes sales chats, consents, campaigns and the playbook for good.
-- CRM leads, meetings and salons made with the agent's help are ordinary records and stay.
BEGIN;
DROP TABLE IF EXISTS "sa_evidence", "sa_objections", "sa_consents", "sa_messages", "sa_leads", "sa_campaigns",
  "sa_templates", "sa_playbooks", "sa_jobs", "sa_usage", "sa_events", "sa_config";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270105000000_ai_sales_agent';
COMMIT;

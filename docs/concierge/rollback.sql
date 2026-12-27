-- Rollback of 20270104000000_ai_concierge. First set CONCIERGE_ENABLED=false and redeploy, take a backup,
-- then run this. It removes chats, settings, WhatsApp connections and consents for good. Bookings made
-- through the assistant are ordinary bookings and stay. Photos of chats stay in storage: delete the
-- keys listed by   SELECT "imageKey" FROM cg_messages WHERE "imageKey" IS NOT NULL   before running it.
BEGIN;
DROP TABLE IF EXISTS
  "cg_config",
  "cg_salon_settings",
  "cg_faqs",
  "cg_styles",
  "cg_wa_accounts",
  "cg_templates",
  "cg_conversations",
  "cg_messages",
  "cg_jobs",
  "cg_tool_calls",
  "cg_usage",
  "cg_bookings",
  "cg_waits",
  "cg_link_codes",
  "cg_wa_links",
  "cg_preferences",
  "cg_consents",
  "cg_follow_ups",
  "cg_feedback",
  "cg_audit" CASCADE;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270104000000_ai_concierge';
COMMIT;

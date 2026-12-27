-- Rollback of 20270106000000_ai_marketing_agent. First set MARKETING_AGENT_ENABLED=false and redeploy, take a
-- backup, then run this. It removes ideas, scripts, videos' records, the calendar and results for good.
-- Posts that are already online, files under ai-studio/marketing/ in the private storage and the notes
-- "Came from" in sales leads stay. Delete the files by hand if you do not need them.
BEGIN;
DROP TABLE IF EXISTS "mk_touches", "mk_clicks", "mk_metrics", "mk_comments", "mk_ads", "mk_experiments", "mk_learnings",
  "mk_posts", "mk_campaigns", "mk_reviews", "mk_renders", "mk_versions", "mk_contents", "mk_ideas", "mk_insights",
  "mk_assets", "mk_cache", "mk_series", "mk_characters", "mk_jobs", "mk_usage", "mk_events", "mk_config" CASCADE;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270106000000_ai_marketing_agent';
COMMIT;

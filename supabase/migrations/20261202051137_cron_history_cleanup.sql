-- Keep a week of pg_cron run history (#55). pg_cron writes one
-- cron.job_run_details row per run and never deletes any: push-receipts (every
-- 15 min) and news-scheduled (every minute) alone add ~1,540 rows a day. A week
-- is enough to check a scheduled news item or a receipts run after the fact.
--
-- A plain command, no private wrapper: postgres (the job's owner) may delete from
-- cron.job_run_details directly. No index on start_time either: the daily scan
-- covers about a week and a day of rows (~12k), and only the primary key exists.
--
-- 03:17 UTC: off the hour, so it doesn't start in the same second as other
-- schedules. cron.schedule() with an existing job name updates that job, so
-- re-running this keeps one job.

select cron.schedule(
  'cron-history-cleanup',
  '17 3 * * *',
  $$delete from cron.job_run_details where start_time < now() - interval '7 days'$$
);

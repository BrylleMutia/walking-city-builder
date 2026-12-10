-- #129: public.rls_auto_enable() is Supabase's "automatically enable RLS on new
-- tables" feature, not one of ours: the event trigger ensure_rls runs it after
-- CREATE TABLE / CREATE TABLE AS / SELECT INTO and turns on RLS for new tables in
-- public. Default privileges gave EXECUTE to PUBLIC, anon and authenticated, so
-- the security advisor lists it as callable through /rest/v1/rpc. It isn't a game
-- RPC, so the API roles lose EXECUTE. The trigger keeps working: Postgres checks
-- EXECUTE on a trigger function when the trigger is created, never when it fires.
-- The function stays in public, where the dashboard setting expects it.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

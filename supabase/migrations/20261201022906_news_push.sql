-- News as a push (#17). private.broadcast_news() still writes one bell row per
-- player, then queues one HTTP call (pg_net) to the Edge Function `push-news`,
-- which sends the news to every phone registered with news on (#16's
-- push_tokens) through Expo's push service.
--
-- The function is guarded by a shared secret that lives only in Vault: it is
-- generated here, inside the database, so it never appears in the repo, the app
-- or a function setting. pg_net sends it in a header; the function hands it back
-- to news_push_tokens()/forget_push_tokens(), which refuse anything else.

create extension if not exists pg_net;

-- ── Secrets ───────────────────────────────────────────────────────────────────

select vault.create_secret(
  encode(extensions.gen_random_bytes(32), 'hex'),
  'push_news_secret',
  'Shared secret between broadcast_news (pg_net) and the push-news Edge Function'
)
where not exists (select 1 from vault.secrets where name = 'push_news_secret');

select vault.create_secret(
  'https://siiktkvhgvfbepksffoh.supabase.co/functions/v1/push-news',
  'push_news_url',
  'Where broadcast_news sends news to be pushed'
)
where not exists (select 1 from vault.secrets where name = 'push_news_url');

create function private.push_news_secret_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_secret, '') <> '' and p_secret = (
    select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_news_secret'
  );
$$;
revoke all on function private.push_news_secret_ok(text) from public, anon, authenticated;

-- ── For the push-news function (service role + the secret) ────────────────────

-- The phones that want news.
create function public.news_push_tokens(p_secret text)
returns table (token text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.push_news_secret_ok(p_secret) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select t.token from public.push_tokens t where t.news order by t.token;
end;
$$;
revoke execute on function public.news_push_tokens(text) from public, anon, authenticated;
grant execute on function public.news_push_tokens(text) to service_role;

-- Tokens Expo answered DeviceNotRegistered (app uninstalled, token expired).
-- Returns how many were deleted.
create function public.forget_push_tokens(p_secret text, p_tokens text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not private.push_news_secret_ok(p_secret) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.push_tokens where token = any (coalesce(p_tokens, '{}'));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.forget_push_tokens(text, text[]) from public, anon, authenticated;
grant execute on function public.forget_push_tokens(text, text[]) to service_role;

-- ── Broadcast ─────────────────────────────────────────────────────────────────

-- Same as before (one `news` row per player, returns the count), plus one queued
-- push request. pg_net sends it after this transaction commits, so a broadcast
-- that rolls back (e.g. a test ending in `raise`) pushes nothing.
create or replace function private.broadcast_news(p_title text, p_body text, p_link text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_url text;
  v_secret text;
begin
  insert into public.notifications (user_id, kind, title, body, link)
  select p.id, 'news', p_title, p_body, p_link
  from public.profiles p;
  get diagnostics v_count = row_count;

  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'push_news_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'push_news_secret';
  if v_url is not null and v_secret is not null then
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('title', p_title, 'body', p_body, 'link', p_link),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
      timeout_milliseconds := 30000
    );
  end if;
  return v_count;
end;
$$;
revoke all on function private.broadcast_news(text, text, text) from public, anon, authenticated;

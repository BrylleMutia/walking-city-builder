-- Test-send news to one account (#47). Until now broadcast_news() always reached
-- every player, so the only safe test was a block ending in `raise`, which also
-- rolled back the push and never showed what players would see. Now an optional
-- p_user_id sends the bell row and the push to that one player only (the owner's
-- own account), through the same path as a real broadcast.
--
-- Both functions are dropped and recreated rather than overloaded: next to the
-- old 3-argument broadcast_news, a 3-argument call would match both versions
-- ("function is not unique"), and PostgREST can't choose between overloads of
-- news_push_tokens either. The push-news version deployed before this migration
-- calls news_push_tokens with p_secret only, which the new default still accepts.

-- ── Broadcast ─────────────────────────────────────────────────────────────────

drop function private.broadcast_news(text, text, text);

-- One `news` row per player (or only p_user_id's), returns the count, plus one
-- queued push request carrying the same target. pg_net sends it after this
-- transaction commits, so a broadcast that rolls back pushes nothing.
create function private.broadcast_news(
  p_title text,
  p_body text,
  p_link text default null,
  p_user_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_url text;
  v_secret text;
  v_push jsonb;
begin
  if p_user_id is not null and not exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'unknown_player';
  end if;

  insert into public.notifications (user_id, kind, title, body, link)
  select p.id, 'news', p_title, p_body, p_link
  from public.profiles p
  where p_user_id is null or p.id = p_user_id;
  get diagnostics v_count = row_count;

  v_push := jsonb_build_object('title', p_title, 'body', p_body, 'link', p_link);
  if p_user_id is not null then
    v_push := v_push || jsonb_build_object('user_id', p_user_id);
  end if;

  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'push_news_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'push_news_secret';
  if v_url is not null and v_secret is not null then
    perform net.http_post(
      url := v_url,
      body := v_push,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
      timeout_milliseconds := 30000
    );
  end if;
  return v_count;
end;
$$;
revoke all on function private.broadcast_news(text, text, text, uuid) from public, anon, authenticated;

-- ── For the push-news function (service role + the secret) ────────────────────

drop function public.news_push_tokens(text);

-- The phones that want news: everyone's, or only p_user_id's.
create function public.news_push_tokens(p_secret text, p_user_id uuid default null)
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
  return query
    select t.token from public.push_tokens t
    where t.news and (p_user_id is null or t.user_id = p_user_id)
    order by t.token;
end;
$$;
revoke execute on function public.news_push_tokens(text, uuid) from public, anon, authenticated;
grant execute on function public.news_push_tokens(text, uuid) to service_role;

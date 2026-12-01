-- Push tokens (#16). The Android app build registers its Expo push token with
-- the player's choice for news, so the team can later send news as a push (#17:
-- `select token from push_tokens where news and platform = 'android'`). Rows are
-- written only through register/unregister below; players read their own.
--
-- A token belongs to one phone, and a phone to one account at a time: when the
-- phone switches account (sign-in, or sign-out to a new guest) the next register
-- moves the token to the caller. No live-sync trigger: the app never shows this
-- table, its toggle is the phone's own setting.

-- ── Table ─────────────────────────────────────────────────────────────────────

create table public.push_tokens (
  token text primary key check (char_length(token) between 1 and 200),
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('android', 'ios')),
  news boolean not null default true,
  updated_at timestamptz not null default now()
);
create index push_tokens_user on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;
create policy "Players read their own push tokens" on public.push_tokens
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.push_tokens from anon, authenticated;

-- ── Register ──────────────────────────────────────────────────────────────────

-- Saves this phone's token for the caller with their news choice. A token that
-- belonged to another account (same phone, different player) moves to the caller.
create function public.register_push_token(p_token text, p_platform text, p_news boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if p_token is null or char_length(p_token) not between 1 and 200
     or p_platform is null or p_platform not in ('android', 'ios')
     or p_news is null then
    raise exception 'invalid_push_token';
  end if;
  insert into public.push_tokens (token, user_id, platform, news, updated_at)
  values (p_token, v_uid, p_platform, p_news, now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        news = excluded.news,
        updated_at = excluded.updated_at;
end;
$$;
revoke execute on function public.register_push_token(text, text, boolean) from public, anon;
grant execute on function public.register_push_token(text, text, boolean) to authenticated;

-- ── Unregister ────────────────────────────────────────────────────────────────

-- Forgets the caller's token (sign-out). Another player's token is left alone.
-- Returns whether a row was removed.
create function public.unregister_push_token(p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_count integer;
begin
  delete from public.push_tokens where token = p_token and user_id = v_uid;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;
revoke execute on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text) to authenticated;

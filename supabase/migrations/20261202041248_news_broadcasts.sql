-- One record per news broadcast (#48). Until now a broadcast was only N copies of
-- the same `news` row plus a pg_net response that pg_net deletes after a few
-- hours: nothing tied the copies together, so a typo meant matching on title +
-- body + created_at by hand, and the push result ({ sent, failed, removed }) was
-- lost. Now every broadcast_news() call writes one private.news_broadcasts row,
-- its bell rows point at it, push-news reports back into it, and correct_news() /
-- withdraw_news() change all the copies at once.
--
-- The app needs nothing new: get_my_state returns the newest 50 notifications and
-- the app rebuilds its list from them on every refresh, so a corrected row shows
-- its new text and a deleted one disappears. The live-sync trigger now also fires
-- on delete, so a withdrawal reaches online players without waiting for a refresh.

-- ── The record ────────────────────────────────────────────────────────────────

-- created_at = when it was made, posted_at = when the bell rows were written. They
-- are the same moment today; scheduled news (next issue) will separate them.
create table private.news_broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 500),
  link text check (link ~ '^/[a-z0-9/_-]{1,80}$'),
  target_user uuid,                -- null = every player; else a test send (#47)
  recipients integer not null default 0,
  created_at timestamptz not null default now(),
  posted_at timestamptz,
  pushed_at timestamptz,
  push_result jsonb,               -- { sent, failed, removed } from push-news
  withdrawn_at timestamptz
);
-- Owner-only (SQL editor and the functions below): not exposed, no policies.
alter table private.news_broadcasts enable row level security;
revoke all on table private.news_broadcasts from public, anon, authenticated;

-- No `on delete` action: a broadcast that still has bell rows can't be deleted by
-- hand. withdraw_news() removes the rows and keeps the record.
alter table public.notifications
  add column broadcast_id uuid references private.news_broadcasts (id);
create index notifications_broadcast_id on public.notifications (broadcast_id);

-- ── Backfill ──────────────────────────────────────────────────────────────────

-- Every existing broadcast wrote its rows in one statement, so they share title,
-- body, link and created_at. The push result was never kept (null). A group with a
-- single row while other players already existed was a test send (#47).
with groups as (
  select n.title, n.body, n.link, n.created_at,
    count(*)::integer as recipients,
    (array_agg(n.user_id))[1] as first_user
  from public.notifications n
  where n.kind = 'news' and n.broadcast_id is null
  group by n.title, n.body, n.link, n.created_at
),
made as (
  insert into private.news_broadcasts (title, body, link, target_user, recipients, created_at, posted_at)
  select g.title, g.body, g.link,
    case
      when g.recipients = 1
        and (select count(*) from public.profiles p where p.created_at <= g.created_at) > 1
      then g.first_user
    end,
    g.recipients, g.created_at, g.created_at
  from groups g
  returning id, title, body, link, created_at
)
update public.notifications n
set broadcast_id = m.id
from made m
where n.kind = 'news' and n.broadcast_id is null
  and n.title = m.title and n.body = m.body
  and n.link is not distinct from m.link and n.created_at = m.created_at;

-- ── Broadcast ─────────────────────────────────────────────────────────────────

-- Returns the broadcast id now instead of the row count (that's `recipients` on
-- the record), so the return type changes: drop + create, never an overload.
drop function private.broadcast_news(text, text, text, uuid);

-- One record, one `news` row per player (or only p_user_id's) pointing at it, and
-- one queued push request carrying the same target and the broadcast id. pg_net
-- sends it after this transaction commits, so a broadcast that rolls back pushes
-- nothing.
create function private.broadcast_news(
  p_title text,
  p_body text,
  p_link text default null,
  p_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer;
  v_url text;
  v_secret text;
  v_push jsonb;
begin
  if p_user_id is not null and not exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'unknown_player';
  end if;

  insert into private.news_broadcasts (title, body, link, target_user)
  values (p_title, p_body, p_link, p_user_id)
  returning id into v_id;

  insert into public.notifications (user_id, kind, title, body, link, broadcast_id)
  select p.id, 'news', p_title, p_body, p_link, v_id
  from public.profiles p
  where p_user_id is null or p.id = p_user_id;
  get diagnostics v_count = row_count;

  update private.news_broadcasts set recipients = v_count, posted_at = now() where id = v_id;

  v_push := jsonb_build_object('broadcast_id', v_id, 'title', p_title, 'body', p_body, 'link', p_link);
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
  return v_id;
end;
$$;
revoke all on function private.broadcast_news(text, text, text, uuid) from public, anon, authenticated;

-- ── For the push-news function (service role + the secret) ────────────────────

-- push-news reports what Expo accepted. Returns false for an unknown broadcast.
create function public.record_news_push(
  p_secret text,
  p_broadcast_id uuid,
  p_sent integer,
  p_failed integer,
  p_removed integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.push_news_secret_ok(p_secret) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update private.news_broadcasts
  set pushed_at = now(),
      push_result = jsonb_build_object(
        'sent', greatest(coalesce(p_sent, 0), 0),
        'failed', greatest(coalesce(p_failed, 0), 0),
        'removed', greatest(coalesce(p_removed, 0), 0)
      )
  where id = p_broadcast_id;
  return found;
end;
$$;
revoke execute on function public.record_news_push(text, uuid, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.record_news_push(text, uuid, integer, integer, integer) to service_role;

-- ── Fixing a broadcast (owner-only, SQL editor) ───────────────────────────────

-- Rewrites the broadcast and every bell row at once. Read state is kept and no new
-- push goes out (a push already on phones keeps its old text). p_link replaces the
-- link: pass the old one again to keep it, null removes it. Returns the rows changed.
create function private.correct_news(p_id uuid, p_title text, p_body text, p_link text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_withdrawn timestamptz;
  v_count integer;
begin
  select b.withdrawn_at into v_withdrawn from private.news_broadcasts b where b.id = p_id for update;
  if not found then
    raise exception 'unknown_broadcast';
  end if;
  if v_withdrawn is not null then
    raise exception 'withdrawn';
  end if;

  update private.news_broadcasts set title = p_title, body = p_body, link = p_link where id = p_id;
  update public.notifications set title = p_title, body = p_body, link = p_link where broadcast_id = p_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.correct_news(uuid, text, text, text) from public, anon, authenticated;

-- Deletes the broadcast's bell rows and stamps withdrawn_at (the first time only);
-- the record stays. A push that already reached phones can't be recalled: it stays
-- in their notification shade until dismissed, and tapping it opens its route (the
-- bell, or the news link). Returns the rows deleted.
create function private.withdraw_news(p_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform 1 from private.news_broadcasts b where b.id = p_id for update;
  if not found then
    raise exception 'unknown_broadcast';
  end if;

  delete from public.notifications where broadcast_id = p_id;
  get diagnostics v_count = row_count;
  update private.news_broadcasts set withdrawn_at = coalesce(withdrawn_at, now()) where id = p_id;
  return v_count;
end;
$$;
revoke all on function private.withdraw_news(uuid) from public, anon, authenticated;

-- ── Live sync on delete ───────────────────────────────────────────────────────

-- private.notify_player_changed() already reads `old` on DELETE; only the trigger
-- was missing the event.
drop trigger notifications_notify_player on public.notifications;
create trigger notifications_notify_player
  after insert or update or delete on public.notifications
  for each row execute function private.notify_player_changed();

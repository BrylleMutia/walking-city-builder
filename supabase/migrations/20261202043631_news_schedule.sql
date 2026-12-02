-- Scheduled news (#49). A broadcast can now be written ahead and go out at a set
-- UTC moment, bell and push together, without the owner at the SQL editor. A
-- scheduled item is an ordinary private.news_broadcasts row with a send_at and no
-- posted_at yet; a pg_cron job posts it once it's due.
--
-- Posting moves into one function, private.post_news(), used by broadcast_news()
-- (at once) and by the job (later), so both paths write the same bell rows and
-- send the same push request (including #47's single-player target).
--
-- One UTC moment for everyone: the server doesn't know players' time zones (the
-- app keeps reminder quiet hours on the phone), so "9:00 local" isn't possible yet.
--
-- No index for the job: news_broadcasts holds a handful of rows the owner writes
-- by hand, so the every-minute scan stays trivial.

-- ── The send time ─────────────────────────────────────────────────────────────

-- null = posted at once (every row from before this migration).
alter table private.news_broadcasts add column send_at timestamptz;

-- ── Posting ───────────────────────────────────────────────────────────────────

-- Writes the bell rows for one broadcast and queues its push. Locks the record so
-- two callers can't post it twice; an already-posted or withdrawn record is left
-- alone (returns null). Bell rows get created_at = now (the posting transaction),
-- not the time the item was written, so a scheduled item sorts as new in the bell.
-- A targeted player who was deleted meanwhile gets nothing: the record is still
-- marked posted (0 recipients) and no HTTP call is made, so the job never stalls on
-- it. pg_net sends after the transaction commits: a rolled-back post pushes nothing.
-- Returns the number of bell rows written.
create function private.post_news(p_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b private.news_broadcasts;
  v_count integer;
  v_url text;
  v_secret text;
  v_push jsonb;
begin
  select * into v_b from private.news_broadcasts b where b.id = p_id for update;
  if not found then
    raise exception 'unknown_broadcast';
  end if;
  if v_b.posted_at is not null or v_b.withdrawn_at is not null then
    return null;
  end if;

  insert into public.notifications (user_id, kind, title, body, link, broadcast_id, created_at)
  select p.id, 'news', v_b.title, v_b.body, v_b.link, v_b.id, now()
  from public.profiles p
  where v_b.target_user is null or p.id = v_b.target_user;
  get diagnostics v_count = row_count;

  update private.news_broadcasts set recipients = v_count, posted_at = now() where id = p_id;

  if v_count = 0 then
    return 0;
  end if;

  v_push := jsonb_build_object('broadcast_id', v_b.id, 'title', v_b.title, 'body', v_b.body, 'link', v_b.link);
  if v_b.target_user is not null then
    v_push := v_push || jsonb_build_object('user_id', v_b.target_user);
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
revoke all on function private.post_news(uuid) from public, anon, authenticated;

-- ── Broadcast now ─────────────────────────────────────────────────────────────

-- Same signature and result as #48 (the broadcast id), so `create or replace`.
create or replace function private.broadcast_news(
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
begin
  if p_user_id is not null and not exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'unknown_player';
  end if;

  insert into private.news_broadcasts (title, body, link, target_user)
  values (p_title, p_body, p_link, p_user_id)
  returning id into v_id;

  perform private.post_news(v_id);
  return v_id;
end;
$$;

-- ── Broadcast later ───────────────────────────────────────────────────────────

-- Writes the broadcast without posting it; the news-scheduled job posts it once
-- send_at has passed (within a minute). Everything that could fail at send time is
-- checked now: the time (send_at_past), the target (unknown_player), and title /
-- body / link through the table's own checks. Write the time with an offset, e.g.
-- '2026-12-10 09:00+08'. To cancel: withdraw_news(id); to change the time: withdraw
-- and schedule again. correct_news(id, …) before the send changes what goes out.
create function private.schedule_news(
  p_title text,
  p_body text,
  p_send_at timestamptz,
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
begin
  if p_send_at is null or p_send_at <= now() then
    raise exception 'send_at_past';
  end if;
  if p_user_id is not null and not exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'unknown_player';
  end if;

  insert into private.news_broadcasts (title, body, link, target_user, send_at)
  values (p_title, p_body, p_link, p_user_id, p_send_at)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function private.schedule_news(text, text, timestamptz, text, uuid) from public, anon, authenticated;

-- Posts every due, unposted, not-withdrawn broadcast, oldest send time first.
-- `skip locked` lets an overlapping run (or a withdraw_news in progress) pass over
-- rows another transaction holds instead of waiting and posting them again; post_news
-- re-checks posted_at / withdrawn_at under the lock anyway. Nothing due → no writes,
-- no HTTP call. Returns how many broadcasts it posted.
create function private.post_due_news()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_posted integer := 0;
begin
  for v_id in
    select b.id from private.news_broadcasts b
    where b.send_at <= now() and b.posted_at is null and b.withdrawn_at is null
    order by b.send_at
    for update skip locked
  loop
    perform private.post_news(v_id);
    v_posted := v_posted + 1;
  end loop;
  return v_posted;
end;
$$;
revoke all on function private.post_due_news() from public, anon, authenticated;

-- cron.schedule with a job name replaces an existing job of that name.
select cron.schedule('news-scheduled', '* * * * *', 'select private.post_due_news()');

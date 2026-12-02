-- Push receipts (#43). A push ticket only says Expo accepted the message; whether
-- Google/Apple still know the phone shows up ~15 min later in the push receipt
-- (Expo: check receipts after 15 minutes, they are cleared after 24 hours). Until
-- now push-news deleted a token only when its *ticket* said DeviceNotRegistered,
-- so uninstalled apps and replaced tokens stayed in push_tokens for good.
--
-- Now push-news keeps each accepted ticket's id here, a pg_cron job wakes it every
-- 15 minutes while any ticket is due, and it deletes the tokens whose receipt says
-- DeviceNotRegistered. Same guard as news_push: every function checks the Vault
-- secret and only the service role may call them.

create extension if not exists pg_cron with schema pg_catalog;

-- ── Tickets waiting for their receipt ─────────────────────────────────────────

-- Not exposed through the API (private schema); RLS and revokes as a second guard.
-- A token's open tickets go with it (unregister, sign-out, earlier cleanup).
create table private.push_tickets (
  id text primary key check (char_length(id) between 1 and 100),
  token text not null references public.push_tokens (token) on delete cascade,
  created_at timestamptz not null default now()
);
create index push_tickets_created on private.push_tickets (created_at);
create index push_tickets_token on private.push_tickets (token);
alter table private.push_tickets enable row level security;
revoke all on private.push_tickets from public, anon, authenticated;

-- ── For the push-news function (service role + the secret) ────────────────────

-- Keeps the ids of the tickets Expo accepted in one send: [{ id, token }].
-- Tokens deleted meanwhile are skipped. Returns how many were saved.
create function public.save_push_tickets(p_secret text, p_tickets jsonb)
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
  insert into private.push_tickets (id, token)
  select x.id, x.token
  from jsonb_to_recordset(case when jsonb_typeof(p_tickets) = 'array' then p_tickets else '[]' end)
    as x (id text, token text)
  where char_length(x.id) between 1 and 100
    and exists (select 1 from public.push_tokens t where t.token = x.token)
  on conflict (id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.save_push_tickets(text, jsonb) from public, anon, authenticated;
grant execute on function public.save_push_tickets(text, jsonb) to service_role;

-- Tickets whose receipt should be ready (sent 15+ minutes ago), oldest first.
-- Drops tickets older than 24 hours first: Expo has cleared their receipts.
create function public.due_push_tickets(p_secret text, p_limit integer default 1000)
returns table (id text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.push_news_secret_ok(p_secret) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from private.push_tickets t where t.created_at < now() - interval '24 hours';
  return query
    select t.id from private.push_tickets t
    where t.created_at <= now() - interval '15 minutes'
    order by t.created_at, t.id
    limit greatest(1, least(coalesce(p_limit, 1000), 1000));
end;
$$;
revoke execute on function public.due_push_tickets(text, integer) from public, anon, authenticated;
grant execute on function public.due_push_tickets(text, integer) to service_role;

-- Settles checked tickets. p_dead are ticket ids whose receipt said
-- DeviceNotRegistered: their tokens are deleted, unless the phone registered the
-- token again after that ticket (register_push_token bumps updated_at on every
-- connect), because Expo asks to stop only until the device re-registers. Ticket
-- ids, not tokens, so this can only delete tokens we actually pushed to.
-- Returns how many tokens were deleted.
create function public.settle_push_tickets(p_secret text, p_checked text[], p_dead text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_removed integer;
begin
  if not private.push_news_secret_ok(p_secret) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  with dead as (
    select t.token, max(t.created_at) as sent_at
    from private.push_tickets t
    where t.id = any (coalesce(p_dead, '{}'))
    group by t.token
  )
  delete from public.push_tokens p
  using dead d
  where p.token = d.token and p.updated_at <= d.sent_at;
  get diagnostics v_removed = row_count;

  delete from private.push_tickets t
  where t.id = any (coalesce(p_checked, '{}')) or t.id = any (coalesce(p_dead, '{}'));
  return v_removed;
end;
$$;
revoke execute on function public.settle_push_tickets(text, text[], text[]) from public, anon, authenticated;
grant execute on function public.settle_push_tickets(text, text[], text[]) to service_role;

-- ── The 15-minute job ─────────────────────────────────────────────────────────

-- Wakes push-news to check receipts, but only when a ticket is due, so quiet
-- days cost one indexed lookup every 15 minutes and no HTTP call.
create function private.check_push_receipts()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not exists (
    select 1 from private.push_tickets t where t.created_at <= now() - interval '15 minutes'
  ) then
    return false;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'push_news_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'push_news_secret';
  if v_url is null or v_secret is null then
    return false;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('action', 'receipts'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 30000
  );
  return true;
end;
$$;
revoke all on function private.check_push_receipts() from public, anon, authenticated;

select cron.schedule('push-receipts', '*/15 * * * *', 'select private.check_push_receipts()');

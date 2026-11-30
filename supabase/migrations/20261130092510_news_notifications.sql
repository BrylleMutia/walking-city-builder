-- News in the bell (#15). The team posts news (a new set, a feature, something
-- leaving soon) to every player's bell with private.broadcast_news(), run by the
-- owner from the SQL editor. A notification may carry a `link`: an in-app route
-- the app opens from a "Take a look" button, after checking it against its own
-- allow-list (the server only checks the shape).

-- ── Link ──────────────────────────────────────────────────────────────────────

alter table public.notifications
  add column link text check (link ~ '^/[a-z0-9/_-]{1,80}$');

-- ── Broadcast ─────────────────────────────────────────────────────────────────

-- One `news` row per player; returns how many were written. Title and body are
-- checked by the table (1–80 and 1–500 characters). The notifications trigger
-- nudges every player who is online, so their bell refreshes by itself.
create function private.broadcast_news(p_title text, p_body text, p_link text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.notifications (user_id, kind, title, body, link)
  select p.id, 'news', p_title, p_body, p_link
  from public.profiles p;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.broadcast_news(text, text, text) from public, anon, authenticated;

-- ── State ─────────────────────────────────────────────────────────────────────

-- Same as notifications, plus each notification's `link` (same signature: the
-- grants stay).
create or replace function public.get_my_state(p_since date default null, p_city_id uuid default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with active as (
    select coalesce(
      (select c.id from public.cities c where c.user_id = (select auth.uid()) and c.id = p_city_id),
      (select c.id from public.cities c where c.user_id = (select auth.uid()) order by c.position limit 1)
    ) as id
  )
  select jsonb_build_object(
    'profile', (
      select jsonb_build_object(
        'display_name', p.display_name, 'step_goal', p.step_goal, 'avatar_id', p.avatar_id,
        'balance', p.balance, 'lifetime_steps', p.lifetime_steps, 'packs_opened', p.packs_opened,
        'is_tester', p.is_tester
      )
      from public.profiles p where p.id = (select auth.uid())
    ),
    'steps', coalesce((
      select jsonb_object_agg(d.day, d.steps)
      from public.daily_steps d
      where d.user_id = (select auth.uid())
        and d.day >= coalesce(p_since, (now() at time zone 'utc')::date - 30)
    ), '{}'::jsonb),
    'inventory', coalesce((
      select jsonb_object_agg(i.item_id, jsonb_build_object('count', i.quantity, 'foil', i.foil_cards))
      from public.inventory i where i.user_id = (select auth.uid())
    ), '{}'::jsonb),
    'cities', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.id, 'name', c.name, 'position', c.position,
          'lots', coalesce((
            select sum(jsonb_array_length(it.cells))
            from public.city_tiles t join public.items it on it.id = t.item_id
            where t.city_id = c.id
          ), 0)
        )
        order by c.position
      )
      from public.cities c where c.user_id = (select auth.uid())
    ), '[]'::jsonb),
    'city_id', (select id from active),
    'city', coalesce((
      select jsonb_agg(jsonb_build_object('x', c.x, 'y', c.y, 'item_id', c.item_id) order by c.placed_at)
      from public.city_tiles c
      where c.city_id = (select id from active) and c.user_id = (select auth.uid())
    ), '[]'::jsonb),
    'placed', coalesce((
      select jsonb_object_agg(x.item_id, x.n)
      from (
        select t.item_id, count(*) as n
        from public.city_tiles t where t.user_id = (select auth.uid())
        group by t.item_id
      ) x
    ), '{}'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', n.id, 'kind', n.kind, 'title', n.title, 'body', n.body,
          'created_at', n.created_at, 'read_at', n.read_at, 'link', n.link
        )
        order by n.created_at desc
      )
      from (
        select * from public.notifications
        where user_id = (select auth.uid())
        order by created_at desc
        limit 50
      ) n
    ), '[]'::jsonb)
  );
$$;

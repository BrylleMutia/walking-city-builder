-- Remember each day's step goal (#24). Until now a day stored only its steps and
-- the app judged every past day against today's goal, so raising the goal from
-- 6,000 to 10,000 could end a streak on the spot. Rule: a day is judged against
-- the goal in effect when that day ended. The newest day follows the current
-- goal; once the app syncs a later day, the older one never changes again.
--
-- The server doesn't know a player's local day: the app sends it (sync_steps'
-- p_day, and now update_profile's p_day), checked against the same UTC window.
-- "The player's today" is therefore their newest daily_steps row.

-- 1. The column. Existing rows get the player's current goal (the best we know),
--    then it's required, with the same bounds as profiles.step_goal.
alter table public.daily_steps add column goal integer;

update public.daily_steps d
set goal = p.step_goal
from public.profiles p
where p.id = d.user_id;

alter table public.daily_steps
  alter column goal set not null,
  add constraint daily_steps_goal_check check (goal between 1000 and 30000);

-- 2. sync_steps: a new row takes the current goal. A raise takes it only on the
--    player's newest day: the app back-fills the last 7 days from Health Connect /
--    the pedometer, so yesterday is often raised today, after a goal change, and
--    must keep its own goal. Same signature and result: replace keeps the grants.
create or replace function public.sync_steps(p_day date, p_steps integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_max integer;
  v_chance numeric;
  v_today date := (now() at time zone 'utc')::date;
  v_goal integer;
  v_new integer;
  v_old integer;
  v_delta integer := 0;
  v_wood integer := 0;
  v_balance integer;
begin
  if p_day is null or p_day > v_today + 1 or p_day < v_today - 7 then
    raise exception 'day_out_of_range' using errcode = 'P0001';
  end if;

  select max_daily_steps, wood_drop_chance into v_max, v_chance from public.game_config;
  v_new := least(greatest(coalesce(p_steps, 0), 0), coalesce(v_max, 60000));

  -- Lock the profile first: all wallet changes serialise on this row.
  select step_goal into v_goal from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_missing' using errcode = 'P0001';
  end if;

  insert into public.daily_steps (user_id, day, steps, goal)
  values (v_uid, p_day, 0, v_goal)
  on conflict (user_id, day) do nothing;

  select steps into v_old from public.daily_steps
  where user_id = v_uid and day = p_day;

  v_delta := greatest(v_new - v_old, 0);

  if v_delta > 0 then
    -- One roll per step (at most max_daily_steps rows): an exact binomial draw.
    select count(*)::integer into v_wood
    from generate_series(1, v_delta)
    where random() < coalesce(v_chance, 0.10);

    update public.daily_steps d
    set steps = v_new,
        goal = case
          when exists (
            select 1 from public.daily_steps n where n.user_id = v_uid and n.day > p_day
          ) then d.goal
          else v_goal
        end
    where d.user_id = v_uid and d.day = p_day;
    update public.profiles
    set balance = balance + v_wood, lifetime_steps = lifetime_steps + v_delta
    where id = v_uid
    returning balance into v_balance;
  else
    select balance into v_balance from public.profiles where id = v_uid;
  end if;

  return jsonb_build_object(
    'day', p_day,
    'steps', greatest(v_old, v_new),
    'credited', v_delta,
    'wood', v_wood,
    'balance', v_balance
  );
end;
$$;

-- 3. update_profile gains p_day (the app's local day). A new parameter changes
--    the signature, so drop and recreate: an overload would make a call with the
--    old three named arguments ambiguous. Every parameter stays optional, so
--    older apps work; they send no day and change no daily_steps row (today's
--    row still takes the new goal on its next step sync).
--    A new goal reaches p_day's row only when it is the player's newest row and
--    inside sync_steps' window. A bad day is skipped, not raised: it must not
--    lose the name or avatar change sent with it.
drop function public.update_profile(text, integer, text);

create function public.update_profile(
  p_display_name text default null,
  p_step_goal integer default null,
  p_avatar_id text default null,
  p_day date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_today date := (now() at time zone 'utc')::date;
  v_profile public.profiles;
begin
  update public.profiles
  set display_name = coalesce(nullif(btrim(p_display_name), ''), display_name),
      step_goal = coalesce(p_step_goal, step_goal),
      avatar_id = coalesce(nullif(btrim(p_avatar_id), ''), avatar_id)
  where id = v_uid
  returning * into v_profile;

  if p_step_goal is not null and p_day between v_today - 7 and v_today + 1 then
    update public.daily_steps d
    set goal = v_profile.step_goal
    where d.user_id = v_uid and d.day = p_day
      and not exists (
        select 1 from public.daily_steps n where n.user_id = v_uid and n.day > p_day
      );
  end if;

  return jsonb_build_object(
    'display_name', v_profile.display_name,
    'step_goal', v_profile.step_goal,
    'avatar_id', v_profile.avatar_id
  );
end;
$$;

revoke execute on function public.update_profile(text, integer, text, date) from public, anon;
grant execute on function public.update_profile(text, integer, text, date) to authenticated;

-- 4. get_my_state returns each day's goal as a new key, step_goals { day: goal },
--    with the same day filter as steps. steps keeps its { day: number } shape, so
--    older apps ignore the new key. Same signature: replace keeps the grants.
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
  ),
  days as (
    select d.day, d.steps, d.goal
    from public.daily_steps d
    where d.user_id = (select auth.uid())
      and d.day >= coalesce(p_since, (now() at time zone 'utc')::date - 30)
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
    'steps', coalesce((select jsonb_object_agg(days.day, days.steps) from days), '{}'::jsonb),
    'step_goals', coalesce((select jsonb_object_agg(days.day, days.goal) from days), '{}'::jsonb),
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

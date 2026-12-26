-- Streak rewards: reaching the daily goal streak_every days in a row pays Wood, and every further
-- streak_every days pays streak_wood_step more than the last time (50 after 5 days, 55 after 10, ...).
-- A missed day starts over.

alter table public.game_config
  add column streak_every integer not null default 5 check (streak_every > 0),
  add column streak_wood integer not null default 50 check (streak_wood >= 0),
  add column streak_wood_step integer not null default 5 check (streak_wood_step >= 0);

comment on column public.game_config.streak_every is 'A streak pays Wood every this many days.';
comment on column public.game_config.streak_wood is 'Wood for the first streak_every days in a row.';
comment on column public.game_config.streak_wood_step is 'How much more Wood each further streak_every days pay.';

-- The record of every payment, which is also what stops a second one.
create table public.streak_rewards (
  user_id uuid not null references public.profiles (id) on delete cascade,
  days integer not null check (days > 0),
  day date not null,
  wood integer not null check (wood >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, day, days)
);

comment on table public.streak_rewards is
  'Wood paid for streaks: the streak reached `days` days on `day`. Written only by private.grant_streak.';

alter table public.streak_rewards enable row level security;
revoke all on public.streak_rewards from anon, authenticated;
grant select on public.streak_rewards to authenticated;
create policy "Players read their own streak rewards" on public.streak_rewards
  for select to authenticated using (user_id = (select auth.uid()));

-- Pays what the streak around p_day has earned and not been paid yet, and returns that Wood. The
-- streak is every day in a row, before and after p_day, that reached its own goal, so a past day
-- that arrives late and closes a gap counts too. "Not paid yet" asks for a payment for the same
-- number of days anywhere in the streak: its first day can move when a gap closes, and today can
-- leave and rejoin it when the goal changes. The caller holds the lock on the profile row.
create function private.grant_streak(p_uid uuid, p_day date)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_first date;
  v_last date;
  v_wood integer;
begin
  select min(r.day), max(r.day) into v_first, v_last
  from (
    -- Within days in a row, day - row_number() stays the same (as in get_my_stats).
    select d.day, d.day - (row_number() over (order by d.day))::integer as run
    from public.daily_steps d
    where d.user_id = p_uid and d.steps > 0 and d.steps >= d.goal
  ) r
  group by r.run
  having bool_or(r.day = p_day);
  if not found then
    return 0;
  end if;

  with paid as (
    insert into public.streak_rewards (user_id, days, day, wood)
    select p_uid, n * g.streak_every, v_first + n * g.streak_every - 1,
           g.streak_wood + (n - 1) * g.streak_wood_step
    from public.game_config g
    cross join lateral generate_series(1, (v_last - v_first + 1) / g.streak_every) as n
    where not exists (
      select 1 from public.streak_rewards s
      where s.user_id = p_uid and s.days = n * g.streak_every and s.day between v_first and v_last
    )
    returning wood
  )
  select coalesce(sum(p.wood), 0)::integer into v_wood from paid p;

  if v_wood > 0 then
    update public.profiles set balance = balance + v_wood where id = p_uid;
  end if;
  return v_wood;
end;
$$;

revoke all on function private.grant_streak(uuid, date) from public, anon, authenticated;

-- The caller's newest streak: { days, last_day, rewards: [{ days, day, wood }] }. It may be over
-- (last_day before yesterday): only the phone knows the player's date. `rewards` holds the last
-- 8 days, as far back as sync_steps accepts steps, so an answer that got lost is made up for by the
-- next one. The app only holds 30 days of steps and can't count a longer streak itself.
create function public.get_my_streak()
returns jsonb
language sql
stable
set search_path = ''
as $$
  with run as (
    select count(*) as days, max(r.day) as last_day
    from (
      select d.day, d.day - (row_number() over (order by d.day))::integer as run
      from public.daily_steps d
      where d.user_id = (select auth.uid()) and d.steps > 0 and d.steps >= d.goal
    ) r
    group by r.run
    order by max(r.day) desc
    limit 1
  )
  select jsonb_build_object(
    'days', coalesce((select run.days from run), 0),
    'last_day', (select run.last_day from run),
    'rewards', coalesce((
      select jsonb_agg(jsonb_build_object('days', s.days, 'day', s.day, 'wood', s.wood) order by s.day, s.days)
      from public.streak_rewards s
      where s.user_id = (select auth.uid()) and s.day >= (now() at time zone 'utc')::date - 8
    ), '[]'::jsonb)
  );
$$;

revoke execute on function public.get_my_streak() from public, anon;
grant execute on function public.get_my_streak() to authenticated;

-- As before, plus the streak's Wood. It is in `balance`, not in `wood`: that is what the steps dropped.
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

  -- Also when nothing was credited: a lowered goal can complete a streak without a new step.
  v_balance := v_balance + private.grant_streak(v_uid, p_day);

  return jsonb_build_object(
    'day', p_day,
    'steps', greatest(v_old, v_new),
    'credited', v_delta,
    'wood', v_wood,
    'balance', v_balance,
    'streak', public.get_my_streak()
  );
end;
$$;

-- As before, plus `streak`.
create or replace function public.get_my_state(p_since date default null::date, p_city_id uuid default null::uuid)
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
  ),
  -- Same rules as private.pity_counts, for every active set.
  pity_cfg as (
    select g.pity_hard, g.epic_floor,
           (select r.tier from public.rarities r where r.id = 'legendary') as legendary_tier,
           (select r.tier from public.rarities r where r.id = 'epic') as epic_tier
    from public.game_config g
  ),
  pity as (
    select s.id as set_id,
           least(coalesce(min(b.ago) filter (where b.tier >= cfg.legendary_tier),
                          (select count(*) from public.pack_openings o
                           where o.user_id = (select auth.uid()) and o.set_id = s.id)), cfg.pity_hard)::int as since_legendary,
           least(coalesce(min(b.ago) filter (where b.tier >= cfg.epic_tier),
                          (select count(*) from public.pack_openings o
                           where o.user_id = (select auth.uid()) and o.set_id = s.id)), cfg.epic_floor)::int as since_epic
    from public.card_sets s
    cross join pity_cfg cfg
    left join lateral (
      select rc.ago, max(r.tier) as tier
      from (
        select o.id, (row_number() over (order by o.created_at desc, o.id desc) - 1)::int as ago
        from public.pack_openings o
        where o.user_id = (select auth.uid()) and o.set_id = s.id
        order by o.created_at desc, o.id desc
        limit greatest(cfg.pity_hard, cfg.epic_floor)
      ) rc
      join public.pack_cards pc on pc.opening_id = rc.id
      join public.rarities r on r.id = pc.rarity
      group by rc.ago
    ) b on true
    where s.is_active
    group by s.id, cfg.pity_hard, cfg.epic_floor, cfg.legendary_tier, cfg.epic_tier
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
          ), 0),
          'min_x', c.min_x, 'min_y', c.min_y,
          'width', c.width, 'height', c.height, 'expansions', c.expansions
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
    ), '[]'::jsonb),
    'pity', coalesce((
      select jsonb_object_agg(pity.set_id, jsonb_build_object(
        'since_legendary', pity.since_legendary, 'since_epic', pity.since_epic))
      from pity
    ), '{}'::jsonb),
    'streak', public.get_my_streak()
  );
$$;

-- As before, and it forgets the streak rewards: the days they were paid for are gone.
create or replace function public.reset_progress()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_cfg public.game_config;
  v_keep uuid;
begin
  if not coalesce((select u.is_anonymous from auth.users u where u.id = v_uid), false) then
    raise exception 'not_guest';
  end if;
  select * into v_cfg from public.game_config;
  perform 1 from public.profiles where id = v_uid for update;
  delete from public.city_tiles where user_id = v_uid;
  select id into v_keep from public.cities where user_id = v_uid order by position limit 1;
  delete from public.cities where user_id = v_uid and id is distinct from v_keep;
  if v_keep is null then
    insert into public.cities (user_id, position, width, height)
    values (v_uid, 0, v_cfg.grid_size, v_cfg.grid_size);
  else
    update public.cities
    set name = null, min_x = 0, min_y = 0, width = v_cfg.grid_size, height = v_cfg.grid_size, expansions = 0
    where id = v_keep;
  end if;
  delete from public.inventory where user_id = v_uid;
  delete from public.pack_openings where user_id = v_uid;
  delete from public.daily_steps where user_id = v_uid;
  delete from public.streak_rewards where user_id = v_uid;
  update public.profiles
  set balance = coalesce(v_cfg.starting_balance, 3000), lifetime_steps = 0, packs_opened = 0
  where id = v_uid;
  perform private.add_welcome_notification(v_uid);
  update public.notifications set read_at = null
  where user_id = v_uid and kind = 'welcome' and read_at is not null;
  return jsonb_build_object('balance', coalesce(v_cfg.starting_balance, 3000));
end;
$$;

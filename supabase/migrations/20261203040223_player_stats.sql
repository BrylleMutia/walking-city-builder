-- All-time player stats (#62). get_my_state sends only the last 30 days of steps
-- (on purpose: its size must stay small), but the server keeps every day and
-- every pack. A stats page wants all-time numbers; working them out here keeps
-- the payload small and the rules (each day judged by its own goal) in one place.
--
-- Read-only: no row locks, nothing written, so no live-sync trigger.

create or replace function public.get_my_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select private.require_uid() as uid
  ),
  profile as (
    select p.step_goal from public.profiles p, me where p.id = me.uid
  ),
  days as (
    select d.day, d.steps, coalesce(d.goal, (select step_goal from profile)) as goal
    from public.daily_steps d, me
    where d.user_id = me.uid
  ),
  -- Gaps and islands: within a run of consecutive met days, day - row_number()
  -- is constant, so each run becomes one group. A day without a row (or one
  -- under its goal) ends the run.
  met as (
    select day, day - (row_number() over (order by day))::integer as run
    from days
    where steps > 0 and steps >= goal
  ),
  -- The player's "today" is their newest step row (they may be ahead of UTC,
  -- see daily_step_goal); UTC today when that's later (they stopped walking).
  window_end as (
    select date_trunc('month', greatest(
      coalesce(max(day), (now() at time zone 'utc')::date),
      (now() at time zone 'utc')::date
    ))::date as month
    from days
  ),
  months as (
    select (w.month - make_interval(months => n))::date as month
    from window_end w, generate_series(0, 11) as n
  ),
  openings as (
    select o.id, o.set_id, o.cost
    from public.pack_openings o, me
    where o.user_id = me.uid
  ),
  cards as (
    select c.rarity, c.foil
    from public.pack_cards c
    join openings o on o.id = c.opening_id
  )
  select jsonb_build_object(
    'days_walked', (select count(*) from days where steps > 0),
    'best_day', (
      select jsonb_build_object('day', day, 'steps', steps)
      from days
      where steps > 0
      order by steps desc, day
      limit 1
    ),
    'longest_streak', coalesce((
      select max(n) from (select count(*) as n from met group by run) runs
    ), 0),
    'months', (
      select jsonb_agg(
        jsonb_build_object(
          'month', to_char(m.month, 'YYYY-MM'),
          'steps', coalesce((
            select sum(d.steps) from days d
            where d.day >= m.month and d.day < (m.month + interval '1 month')::date
          ), 0)
        )
        order by m.month
      )
      from months m
    ),
    'pulls', (
      select jsonb_object_agg(r.id, (select count(*) from cards c where c.rarity = r.id))
      from public.rarities r
    ),
    'foils', (select count(*) from cards where foil),
    'packs_by_set', coalesce((
      select jsonb_object_agg(set_id, n)
      from (select set_id, count(*) as n from openings group by set_id) s
    ), '{}'::jsonb),
    'wood_spent_on_packs', coalesce((select sum(cost) from openings), 0)
  );
$$;

revoke execute on function public.get_my_stats() from public, anon;
grant execute on function public.get_my_stats() to authenticated;

-- City expansion (#96): a player buys land for one of their cities, a strip
-- `expand_lots` deep along the whole length of one side, for Wood.
--
-- Coordinates never move: every city stores its own bounds. Expanding north or
-- west lowers min_y / min_x (negative lots), south or east grows height / width.
-- No tile is rewritten, so queued offline city ops, other devices' caches and
-- cached tiles of inactive cities stay valid (the 12 -> 16 migration had to shift
-- every tile; this doesn't).

-- Config ---------------------------------------------------------------------

alter table public.game_config
  add column expand_lots smallint not null default 5 check (expand_lots between 1 and 16),
  add column expand_price_step integer not null default 500 check (expand_price_step >= 0),
  add column max_city_size smallint not null default 26 check (max_city_size between 1 and 64),
  -- grid_size stays the size of a new city, so the cap can't be below it.
  add constraint game_config_max_city_size_grid check (max_city_size >= grid_size);

-- Per-city bounds --------------------------------------------------------------

-- Table checks can't read game_config, so these only keep every lot of a city
-- inside the city_tiles range (-32..63). expand_city enforces grid_size and
-- max_city_size from config, so the cap can change without a migration.
alter table public.cities
  add column min_x smallint not null default 0 check (min_x between -32 and 0),
  add column min_y smallint not null default 0 check (min_y between -32 and 0),
  add column width smallint not null default 16 check (width between 1 and 64),
  add column height smallint not null default 16 check (height between 1 and 64),
  add column expansions smallint not null default 0 check (expansions >= 0),
  add constraint cities_x_range check (min_x + width <= 64),
  add constraint cities_y_range check (min_y + height <= 64);

alter table public.city_tiles
  drop constraint city_tiles_x_check,
  drop constraint city_tiles_y_check,
  add constraint city_tiles_x_check check (x between -32 and 63),
  add constraint city_tiles_y_check check (y between -32 and 63);

-- Fit check: the city's own bounds instead of 0..grid_size-1 --------------------

create or replace function private.city_fit_error(
  p_city_id uuid,
  p_item_id text,
  p_x integer,
  p_y integer,
  p_ignore_x integer[] default '{}'::integer[],
  p_ignore_y integer[] default '{}'::integer[]
)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_city public.cities;
begin
  select * into v_city from public.cities where id = p_city_id;
  if p_x is null or p_y is null or v_city.id is null or exists (
    select 1 from private.item_cells(p_item_id) c
    where p_x + c.dx < v_city.min_x
       or p_y + c.dy < v_city.min_y
       or p_x + c.dx >= v_city.min_x + v_city.width
       or p_y + c.dy >= v_city.min_y + v_city.height
  ) then
    return 'out_of_bounds';
  end if;
  if exists (
    select 1
    from private.item_cells(p_item_id) c
    join private.city_covered_lots(p_city_id) l on l.x = p_x + c.dx and l.y = p_y + c.dy
    where not exists (
      select 1 from unnest(p_ignore_x, p_ignore_y) i(x, y) where i.x = l.ax and i.y = l.ay
    )
  ) then
    return 'tile_occupied';
  end if;
  return null;
end;
$$;

-- expand_city --------------------------------------------------------------------

-- Adds a strip `expand_lots` deep along the whole current length of one side.
-- Price per city: (expansions + 1) * expand_price_step. Errors, all checked
-- before anything is written: bad_side, max_size (that axis would pass
-- max_city_size), insufficient_wood, city_not_found.
create function public.expand_city(p_city_id uuid, p_side text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_cfg public.game_config;
  v_balance integer;
  v_city public.cities;
  v_price integer;
begin
  if p_side is null or p_side not in ('north', 'east', 'south', 'west') then
    raise exception 'bad_side' using errcode = 'P0001';
  end if;
  select * into v_cfg from public.game_config;
  -- Same lock order as the other city functions: profile first, then the city.
  select balance into v_balance from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_missing' using errcode = 'P0001';
  end if;
  select * into v_city from public.cities
  where id = private.require_city(v_uid, p_city_id)
  for update;

  if (p_side in ('east', 'west') and v_city.width + v_cfg.expand_lots > v_cfg.max_city_size)
     or (p_side in ('north', 'south') and v_city.height + v_cfg.expand_lots > v_cfg.max_city_size) then
    raise exception 'max_size' using errcode = 'P0001';
  end if;
  v_price := (v_city.expansions + 1) * v_cfg.expand_price_step;
  if v_balance < v_price then
    raise exception 'insufficient_wood' using errcode = 'P0001';
  end if;

  update public.cities set
    min_x = min_x - case when p_side = 'west' then v_cfg.expand_lots else 0 end,
    min_y = min_y - case when p_side = 'north' then v_cfg.expand_lots else 0 end,
    width = width + case when p_side in ('east', 'west') then v_cfg.expand_lots else 0 end,
    height = height + case when p_side in ('north', 'south') then v_cfg.expand_lots else 0 end,
    expansions = expansions + 1
  where id = v_city.id
  returning * into v_city;
  update public.profiles set balance = balance - v_price
  where id = v_uid
  returning balance into v_balance;

  return jsonb_build_object(
    'id', v_city.id,
    'min_x', v_city.min_x, 'min_y', v_city.min_y,
    'width', v_city.width, 'height', v_city.height,
    'expansions', v_city.expansions,
    'price', v_price,
    'balance', v_balance
  );
end;
$$;

revoke execute on function public.expand_city(uuid, text) from public, anon;
grant execute on function public.expand_city(uuid, text) to authenticated;

-- New cities are grid_size big ----------------------------------------------------

create or replace function public.create_city(p_name text default null::text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_cfg public.game_config;
  v_balance integer;
  v_count integer;
  v_position integer;
  v_price integer;
  v_name text := nullif(btrim(p_name), '');
  v_city public.cities;
begin
  select * into v_cfg from public.game_config;
  select balance into v_balance from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_missing' using errcode = 'P0001';
  end if;
  if v_name is not null and char_length(v_name) > 24 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  select count(*), coalesce(max(position), -1) into v_count, v_position
  from public.cities where user_id = v_uid;
  if v_count >= v_cfg.max_cities then
    raise exception 'city_limit' using errcode = 'P0001';
  end if;
  v_price := v_count * v_cfg.city_price_step;
  if v_balance < v_price then
    raise exception 'insufficient_wood' using errcode = 'P0001';
  end if;
  insert into public.cities (user_id, name, position, width, height)
  values (v_uid, v_name, v_position + 1, v_cfg.grid_size, v_cfg.grid_size)
  returning * into v_city;
  update public.profiles set balance = balance - v_price
  where id = v_uid
  returning balance into v_balance;
  return jsonb_build_object(
    'city', jsonb_build_object(
      'id', v_city.id, 'name', v_city.name, 'position', v_city.position, 'lots', 0,
      'min_x', v_city.min_x, 'min_y', v_city.min_y,
      'width', v_city.width, 'height', v_city.height, 'expansions', v_city.expansions
    ),
    'price', v_price,
    'balance', v_balance
  );
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, balance)
  values (new.id, coalesce((select starting_balance from public.game_config), 3000))
  on conflict (id) do nothing;
  insert into public.cities (user_id, position, width, height)
  values (
    new.id, 0,
    coalesce((select grid_size from public.game_config), 16),
    coalesce((select grid_size from public.game_config), 16)
  )
  on conflict (user_id, position) do nothing;
  perform private.add_welcome_notification(new.id);
  return new;
end;
$$;

-- A reset starts the game over, so the kept first city loses its bought land too.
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
  update public.profiles
  set balance = coalesce(v_cfg.starting_balance, 3000), lifetime_steps = 0, packs_opened = 0
  where id = v_uid;
  perform private.add_welcome_notification(v_uid);
  update public.notifications set read_at = null
  where user_id = v_uid and kind = 'welcome' and read_at is not null;
  return jsonb_build_object('balance', coalesce(v_cfg.starting_balance, 3000));
end;
$$;

-- get_my_state: every city carries its bounds -----------------------------------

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
    ), '[]'::jsonb)
  );
$$;

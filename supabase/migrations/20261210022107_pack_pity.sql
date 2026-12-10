-- Pity for booster packs, the "Legendary meter" (#120). Counted per set, from pack history:
-- soft pity raises the Legendary chance from the 8th pack without one, the 12th is guaranteed
-- one, and every 5th pack without an Epic or better is guaranteed one. No new table: the counts
-- come from pack_openings + pack_cards, so reset_progress (which deletes pack_openings) resets
-- them and existing players keep credit for the packs they already opened.

alter table public.game_config
  add column pity_soft_start smallint not null default 8 check (pity_soft_start between 1 and 100),
  add column pity_hard smallint not null default 12 check (pity_hard between 1 and 100),
  add column pity_soft_step numeric not null default 0.03 check (pity_soft_step between 0 and 1),
  add column epic_floor smallint not null default 5 check (epic_floor between 1 and 100),
  add constraint game_config_pity_soft_before_hard check (pity_soft_start <= pity_hard);

comment on column public.game_config.pity_soft_start is
  'Pack number (since the last Legendary of a set) from which each card gets a Legendary boost.';
comment on column public.game_config.pity_hard is
  'Pack number whose last card is a guaranteed Legendary. Also the cap of since_legendary.';
comment on column public.game_config.pity_soft_step is
  'Legendary boost per card added for each pack from pity_soft_start on (3%, 6%, 9%, ...).';
comment on column public.game_config.epic_floor is
  'Every this many packs without an Epic or better, the last card is a guaranteed Epic. Also the cap of since_epic.';

-- Serves pity_counts: the newest packs of one set for one player.
create index pack_openings_user_set_idx on public.pack_openings (user_id, set_id, created_at desc);

-- Packs of this set opened since the newest one holding a Legendary (since_legendary) or an Epic or
-- better (since_epic). Only the newest greatest(pity_hard, epic_floor) packs matter, because the
-- counts are capped there. Packs bought in the same instant are ordered by id.
-- get_my_state repeats this query inline (it runs as the player and can't call private): keep both alike.
create or replace function private.pity_counts(p_uid uuid, p_set_id text)
returns table (since_legendary integer, since_epic integer)
language sql
stable
set search_path = ''
as $$
  with cfg as (
    select g.pity_hard, g.epic_floor,
           (select r.tier from public.rarities r where r.id = 'legendary') as legendary_tier,
           (select r.tier from public.rarities r where r.id = 'epic') as epic_tier
    from public.game_config g
  ),
  recent as (
    select o.id, (row_number() over (order by o.created_at desc, o.id desc) - 1)::int as ago
    from public.pack_openings o
    where o.user_id = p_uid and o.set_id = p_set_id
    order by o.created_at desc, o.id desc
    limit (select greatest(cfg.pity_hard, cfg.epic_floor) from cfg)
  ),
  best as (
    select rc.ago, max(r.tier) as tier
    from recent rc
    join public.pack_cards pc on pc.opening_id = rc.id
    join public.rarities r on r.id = pc.rarity
    group by rc.ago
  )
  select
    least(coalesce((select min(b.ago) from best b where b.tier >= cfg.legendary_tier),
                   (select count(*) from recent)), cfg.pity_hard)::int,
    least(coalesce((select min(b.ago) from best b where b.tier >= cfg.epic_tier),
                   (select count(*) from recent)), cfg.epic_floor)::int
  from cfg;
$$;

revoke all on function private.pity_counts(uuid, text) from public, anon, authenticated;

create or replace function public.buy_pack(p_set_id text, p_force_legendary boolean default false, p_force_foil boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_cfg public.game_config;
  v_set public.card_sets;
  v_profile public.profiles;
  v_opening uuid;
  v_roll record;
  v_foil boolean;
  v_force text;
  v_balance integer;
  v_legendary_tier smallint;
  v_epic_tier smallint;
  v_since_legendary integer;
  v_since_epic integer;
  v_n integer;
  v_boost numeric := 0;
  v_hard boolean;
  v_floor boolean;
  v_best smallint := -1;
  v_guaranteed text;
begin
  select * into v_cfg from public.game_config;
  select * into v_set from public.card_sets where id = p_set_id;
  if not found or not v_set.is_active then
    raise exception 'set_not_available' using errcode = 'P0001';
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_missing' using errcode = 'P0001';
  end if;
  if v_profile.balance < v_set.price then
    raise exception 'insufficient_wood' using errcode = 'P0001';
  end if;

  -- Read after the profile lock, so two purchases at once can't both use the same counts.
  select pc.since_legendary, pc.since_epic into v_since_legendary, v_since_epic
  from private.pity_counts(v_uid, p_set_id) pc;
  select r.tier into v_legendary_tier from public.rarities r where r.id = 'legendary';
  select r.tier into v_epic_tier from public.rarities r where r.id = 'epic';

  -- n = this pack's number since the last Legendary. The counts are capped, so the guarantees
  -- use >= (an old player past the cap still gets them) and the boost stops growing at pity_hard.
  v_n := v_since_legendary + 1;
  if v_n >= v_cfg.pity_soft_start then
    v_boost := v_cfg.pity_soft_step * (least(v_n, v_cfg.pity_hard) - v_cfg.pity_soft_start + 1);
  end if;
  v_hard := v_n >= v_cfg.pity_hard;
  v_floor := v_since_epic + 1 >= v_cfg.epic_floor;

  insert into public.pack_openings (user_id, set_id, cost)
  values (v_uid, p_set_id, v_set.price)
  returning id into v_opening;

  for i in 1 .. v_cfg.cards_per_pack loop
    v_force := case when i = 1 and p_force_legendary and v_profile.is_tester then 'legendary' end;
    if v_force is null and i = v_cfg.cards_per_pack and v_hard and v_best < v_legendary_tier then
      v_force := 'legendary';
      v_guaranteed := 'legendary';
    elsif v_force is null and v_boost > 0 and random() < v_boost then
      v_force := 'legendary';
    end if;
    select * into v_roll from private.roll_card(p_set_id, v_force);

    -- The Epic floor lets the last card roll first, so it never takes away a Legendary.
    if i = v_cfg.cards_per_pack and v_floor and greatest(v_best, v_roll.tier) < v_epic_tier then
      select * into v_roll from private.roll_card(p_set_id, 'epic');
      v_guaranteed := 'epic';
    end if;
    v_best := greatest(v_best, v_roll.tier);

    v_foil := random() < v_cfg.foil_chance or (p_force_foil and v_profile.is_tester);

    -- Positions 100+ while rolling; renumbered by rarity below.
    insert into public.pack_cards (opening_id, position, item_id, rarity, foil)
    values (v_opening, 99 + i, v_roll.item_id, v_roll.rarity, v_foil);

    -- Path cards are bundles: one card adds several placeable tiles.
    insert into public.inventory (user_id, item_id, quantity, foil_cards)
    values (v_uid, v_roll.item_id, v_roll.tiles, v_foil::int)
    on conflict (user_id, item_id) do update
      set quantity = public.inventory.quantity + excluded.quantity,
          foil_cards = public.inventory.foil_cards + excluded.foil_cards;
  end loop;

  with ranked as (
    select pc.position as old_position,
           (row_number() over (order by r.tier, pc.position) - 1)::smallint as new_position
    from public.pack_cards pc
    join public.rarities r on r.id = pc.rarity
    where pc.opening_id = v_opening
  )
  update public.pack_cards pc
  set position = ranked.new_position
  from ranked
  where pc.opening_id = v_opening and pc.position = ranked.old_position;

  update public.profiles
  set balance = balance - v_set.price, packs_opened = packs_opened + 1
  where id = v_uid
  returning balance into v_balance;

  return jsonb_build_object(
    'opening_id', v_opening,
    'set_id', p_set_id,
    'balance', v_balance,
    'cards', (
      select jsonb_agg(
        jsonb_build_object('position', pc.position, 'item_id', pc.item_id, 'rarity', pc.rarity, 'foil', pc.foil)
        order by pc.position
      )
      from public.pack_cards pc
      where pc.opening_id = v_opening
    ),
    -- Counts after this pack; guaranteed names the guarantee that forced a card, if any.
    'pity', jsonb_build_object(
      'since_legendary', case when v_best >= v_legendary_tier then 0
                              else least(v_since_legendary + 1, v_cfg.pity_hard) end,
      'since_epic', case when v_best >= v_epic_tier then 0
                         else least(v_since_epic + 1, v_cfg.epic_floor) end,
      'guaranteed', v_guaranteed
    )
  );
end;
$$;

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
    ), '{}'::jsonb)
  );
$$;

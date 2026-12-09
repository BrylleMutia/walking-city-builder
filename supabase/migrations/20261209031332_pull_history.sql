-- Pull history (#94). buy_pack already records every pack (pack_openings) and
-- its five cards (pack_cards), but the app only ever saw totals. This hands the
-- player their own cards back, newest pack first, a page at a time, for the pull
-- history page (#95).
--
-- Read-only: no row locks, nothing written, so no live-sync trigger (a purchase
-- changes the profile row, which already sends its own nudge).
--
-- Paging is by card, not by pack: offset paging is fine at 5 rows per pack and is
-- served by pack_openings_user_idx (user_id, created_at desc) and
-- pack_cards_pkey (opening_id, position).

create or replace function public.get_my_pulls(
  p_set_id text default null,
  p_offset integer default 0,
  p_limit integer default 10
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select private.require_uid() as uid
  ),
  cards as (
    select o.id as opening_id, o.created_at as opened_at, o.set_id,
           c.item_id, c.rarity, c.foil, c.position
    from public.pack_openings o
    join me on o.user_id = me.uid
    join public.pack_cards c on c.opening_id = o.id
    where p_set_id is null or o.set_id = p_set_id
  ),
  -- buy_pack stamps created_at with now() (transaction start), so two packs can
  -- share it: opening_id breaks the tie and keeps pages from overlapping.
  page as (
    select * from cards
    order by opened_at desc, opening_id desc, position
    offset greatest(coalesce(p_offset, 0), 0)
    limit least(greatest(coalesce(p_limit, 10), 1), 50)
  )
  select jsonb_build_object(
    'total', (select count(*) from cards),
    'rows', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'opening_id', opening_id,
          'opened_at', opened_at,
          'set_id', set_id,
          'item_id', item_id,
          'rarity', rarity,
          'foil', foil,
          'position', position
        )
        order by opened_at desc, opening_id desc, position
      )
      from page
    ), '[]'::jsonb)
  );
$$;

revoke execute on function public.get_my_pulls(text, integer, integer) from public, anon;
grant execute on function public.get_my_pulls(text, integer, integer) to authenticated;

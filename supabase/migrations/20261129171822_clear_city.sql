-- Empties one city in a single call: every object on it (buildings, props and
-- paths) goes back to the inventory (placeable = owned − placed). No refund.
-- `p_city_id` null = the player's first city, like the other city functions.
create function public.clear_city(p_city_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_city uuid;
  v_removed integer;
begin
  -- Same lock order as move_item / delete_city, so a clear and a placement can't deadlock.
  perform 1 from public.profiles where id = v_uid for update;
  v_city := private.require_city(v_uid, p_city_id);
  with gone as (
    delete from public.city_tiles where city_id = v_city returning 1
  )
  select count(*) into v_removed from gone;
  return jsonb_build_object('id', v_city, 'removed', v_removed);
end;
$$;

revoke execute on function public.clear_city(uuid) from public, anon;
grant execute on function public.clear_city(uuid) to authenticated;

-- reset_progress wipes a player's cards, cities, steps and pack history. It exists
-- for testing (Profile → Testing in dev builds, and the e2e suite's fresh player).
-- On 2026-12-10 the e2e suite ran on an emulator signed in to a real email account
-- and reset it 10 times, with no backup to restore from (#132). From now on only
-- guest (anonymous) accounts can be reset: an account with an email is a real
-- player's, whatever is_tester says. The check runs before any write.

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
  update public.profiles
  set balance = coalesce(v_cfg.starting_balance, 3000), lifetime_steps = 0, packs_opened = 0
  where id = v_uid;
  perform private.add_welcome_notification(v_uid);
  update public.notifications set read_at = null
  where user_id = v_uid and kind = 'welcome' and read_at is not null;
  return jsonb_build_object('balance', coalesce(v_cfg.starting_balance, 3000));
end;
$$;

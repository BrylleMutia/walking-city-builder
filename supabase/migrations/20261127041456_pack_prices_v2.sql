-- Pack prices v2 (2026-11-27): Cozy Downtown is the starter set at 300 Wood,
-- every later set costs 500. New players start with exactly one starter pack.
-- Existing wallets are untouched. The app's SET_LISTINGS prices and
-- STARTING_WOOD must match.
update public.card_sets set price = case id when 'cozy-downtown' then 300 else 500 end;
update public.game_config set starting_balance = 300;

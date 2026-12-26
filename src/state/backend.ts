import { backendConfigured, clientForToken, supabase } from '../lib/supabase';
import type { FeedbackInfo, FeedbackKind } from '../logic/feedback';
import type { CitySide } from './gameLogic';
import type { ServerBuyFoil, ServerBuyPity, ServerCard, ServerCity, ServerState } from './serverState';
import { toPullPage, type PullPage } from './pullsState';
import { toPlayerStats, type PlayerStats } from './statsState';

/**
 * Thin wrapper over the Supabase game functions. Every call either resolves or
 * throws a BackendError with one of a few reasons the UI knows how to show.
 */
export type BackendReason =
  | 'not_configured'
  | 'offline'
  | 'anonymous_disabled'
  | 'not_authenticated'
  | 'insufficient_wood'
  | 'set_not_available'
  | 'none_available'
  | 'tile_occupied'
  | 'tile_empty'
  | 'out_of_bounds'
  | 'same_tile'
  // Cities
  | 'city_limit'
  | 'last_city'
  | 'city_not_found'
  | 'invalid_name'
  | 'max_size'
  | 'bad_side'
  // Recycling
  | 'bad_items'
  | 'stale_inventory'
  // Push tokens
  | 'invalid_push_token'
  // reset_progress or delete_guest_account on an email account (guests only, #132, #266)
  | 'not_guest'
  // The player's account no longer exists (deleted here or on another phone, #213)
  | 'profile_missing'
  // Feedback (`send_feedback`)
  | 'bad_kind'
  | 'bad_message'
  | 'bad_email'
  | 'bad_info'
  | 'too_many'
  // This phone's login ended and another account took its place (only from the store's connect, #216)
  | 'account_changed'
  // Email sign-up (guest -> email account)
  | 'email_invalid'
  | 'email_taken'
  | 'too_many_emails'
  | 'code_invalid'
  // Email sign-in (existing account on this phone)
  | 'no_account'
  | 'unknown';

export class BackendError extends Error {
  constructor(
    public reason: BackendReason,
    message?: string,
  ) {
    super(message ?? reason);
  }
}

const KNOWN: BackendReason[] = [
  'insufficient_wood',
  'set_not_available',
  'none_available',
  'tile_occupied',
  'tile_empty',
  'out_of_bounds',
  'same_tile',
  'city_limit',
  'last_city',
  'city_not_found',
  'invalid_name',
  'max_size',
  'bad_side',
  'bad_items',
  'stale_inventory',
  'invalid_push_token',
  'not_guest',
  'profile_missing',
  'not_authenticated',
  'bad_kind',
  'bad_message',
  'bad_email',
  'bad_info',
  'too_many',
];

/** Exported for tests. */
export function toBackendError(error: unknown): BackendError {
  if (error instanceof BackendError) return error;
  const e = error as { message?: string; code?: string; name?: string } | null;
  const text = `${e?.code ?? ''} ${e?.message ?? ''}`;
  if (text.includes('anonymous_provider_disabled') || /anonymous sign-ins are disabled/i.test(text)) {
    return new BackendError('anonymous_disabled', e?.message);
  }
  // Supabase Auth error codes (auth-js ErrorCode) for the email sign-up.
  if (text.includes('email_exists') || text.includes('user_already_exists')) return new BackendError('email_taken', e?.message);
  if (text.includes('email_address_invalid')) return new BackendError('email_invalid', e?.message);
  // Sign-in with shouldCreateUser: false and no account for that email.
  if (text.includes('otp_disabled') || /signups not allowed for otp/i.test(text)) {
    return new BackendError('no_account', e?.message);
  }
  if (text.includes('over_email_send_rate_limit') || text.includes('over_request_rate_limit')) {
    return new BackendError('too_many_emails', e?.message);
  }
  // Supabase answers a wrong code and an expired one the same way.
  if (text.includes('otp_expired') || /token has expired or is invalid/i.test(text)) {
    return new BackendError('code_invalid', e?.message);
  }
  const known = KNOWN.find((k) => text.includes(k));
  if (known) return new BackendError(known, e?.message);
  if (/network request failed|failed to fetch|fetch failed|timeout/i.test(text) || e?.name === 'TypeError') {
    return new BackendError('offline', e?.message);
  }
  return new BackendError('unknown', e?.message);
}

/**
 * The user of the login stored on this phone, or null when none is stored.
 *
 * An expired login is renewed first. When that fails, auth-js answers with an
 * error and no session, whether the server refused the login (then it's gone
 * from storage) or couldn't be reached (then it's still there and may work
 * later). Asking again tells the two apart: only a login that is still stored
 * gives the error twice. That one must never pass for "signed out": a new guest
 * would overwrite it, and a guest's city with it (#216).
 */
async function storedUser() {
  let { data, error } = await supabase.auth.getSession();
  if (error) ({ data, error } = await supabase.auth.getSession());
  if (error) throw new BackendError('offline', error.message);
  return data.session?.user ?? null;
}

/** Makes sure there's a signed-in player, a new guest when no login is stored; returns their user id. */
export async function ensureSession(): Promise<string> {
  if (!backendConfigured) throw new BackendError('not_configured');
  try {
    const user = await storedUser();
    if (user) return user.id;
    const { data: signIn, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    if (!signIn.user) throw new BackendError('unknown', 'No user returned');
    return signIn.user.id;
  } catch (e) {
    throw toBackendError(e);
  }
}

/** The signed-in player's saved email, or null while they're a guest. Throws when the login can't be checked. */
export async function getAccountEmail(): Promise<string | null> {
  const user = await storedUser();
  return user && !user.is_anonymous && user.email ? user.email : null;
}

/** What the stored login says about the account, or null when it can't be read now. */
export async function getLoginFacts(): Promise<{ guest: boolean; joined: string } | null> {
  try {
    const user = await storedUser();
    return user && { guest: !!user.is_anonymous, joined: user.created_at };
  } catch {
    return null;
  }
}

/**
 * Starts saving a guest's progress to an email: Supabase emails a 6-digit
 * code (the "Change email address" template must include {{ .Token }}).
 * The account, and so all progress, stays the same; only an email is added.
 */
export async function sendEmailCode(email: string): Promise<void> {
  try {
    const { error } = await supabase.auth.updateUser({ email });
    if (error) throw error;
  } catch (e) {
    throw toBackendError(e);
  }
}

/** Confirms the emailed code; afterwards the player is no longer a guest. Returns the saved email. */
export async function verifyEmailCode(email: string, code: string): Promise<string> {
  try {
    const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email_change' });
    if (error) throw error;
    // Verifying issues a fresh session; the guest session from before stays
    // valid unless revoked. Right now the only other sessions are that guest
    // one (a guest can't be signed in anywhere else), so close them. Best
    // effort: the account is already saved if this fails.
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {});
    return data.user?.email ?? email;
  } catch (e) {
    throw toBackendError(e);
  }
}

/**
 * Starts signing in to an account that already has an email (a returning
 * player on a new phone). Never creates an account, so a typo answers
 * `no_account` instead of making an empty one. The code arrives through the
 * "Magic Link" email template, which must include {{ .Token }}.
 */
export async function sendSignInCode(email: string): Promise<void> {
  try {
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) throw error;
  } catch (e) {
    throw toBackendError(e);
  }
}

/**
 * Signs this phone out; the account's other phones stay signed in. With the
 * `local` scope auth-js deletes the stored session before it calls the server
 * (which only revokes the refresh token), so this works offline too and a
 * failed call can be ignored.
 */
export async function signOutDevice(): Promise<void> {
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
}

/** The guest signed in on this phone, or null for an email account, no login or one that can't be read. */
async function storedGuest(): Promise<{ id: string; token: string } | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    return session?.user.is_anonymous ? { id: session.user.id, token: session.access_token } : null;
  } catch {
    return null; // signing in matters more than cleaning up
  }
}

/**
 * Confirms a sign-in code. The account's session replaces the guest one on
 * this phone. Returns the signed-in email, and the access token of the guest
 * it replaced (null when there was none): the only way left to reach that
 * guest, for `deleteGuest`.
 */
export async function verifySignInCode(
  email: string,
  code: string,
): Promise<{ email: string; replacedGuest: string | null }> {
  const guest = await storedGuest();
  try {
    const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
    if (error) throw error;
    if (!data.session) throw new BackendError('unknown', 'No session returned');
    // The same id: this guest was saved to that email on another phone, so it's the account itself.
    const replaced = guest && guest.id !== data.session.user.id ? guest.token : null;
    return { email: data.user?.email ?? email, replacedGuest: replaced };
  } catch (e) {
    throw toBackendError(e);
  }
}

async function rpc<T>(call: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  try {
    const { data, error } = await call;
    if (error) throw error;
    return data as T;
  } catch (e) {
    throw toBackendError(e);
  }
}

/**
 * Everything about the player, with the tiles of `cityId` only (the first city when null).
 * Only a signed-in player may ask, and every account has a profile from the start, so an
 * answer without one means the account was deleted.
 */
export async function fetchState(cityId: string | null = null): Promise<ServerState> {
  const state = await rpc<ServerState>(supabase.rpc('get_my_state', cityId ? { p_city_id: cityId } : {}));
  if (!state.profile) throw new BackendError('profile_missing');
  return state;
}

/** All-time stats (every day and pack, not just the cached 30 days). Read-only. */
export async function getMyStats(): Promise<PlayerStats> {
  return toPlayerStats(await rpc<unknown>(supabase.rpc('get_my_stats')));
}

/** Cards per pull history page (the server clamps any limit to 1–50). */
export const PULLS_PAGE_SIZE = 10;

/** One page (0-based) of the player's pulled cards, newest pack first; `setId` keeps one set. Read-only. */
export async function getMyPulls({ setId, page }: { setId?: string | null; page: number }): Promise<PullPage> {
  const offset = Math.max(0, Math.floor(page)) * PULLS_PAGE_SIZE;
  return toPullPage(
    await rpc<unknown>(
      supabase.rpc('get_my_pulls', {
        ...(setId ? { p_set_id: setId } : {}),
        p_offset: offset,
        p_limit: PULLS_PAGE_SIZE,
      }),
    ),
  );
}

export function syncSteps(day: string, steps: number) {
  // `balance` includes streak rewards, `wood` only what the steps dropped. `streak` came with
  // `streak_rewards`: read it through toStreakInfo.
  return rpc<{ day: string; steps: number; credited: number; wood: number; balance: number; streak?: unknown }>(
    supabase.rpc('sync_steps', { p_day: day, p_steps: Math.max(0, Math.floor(steps)) }),
  );
}

export function buyPack(setId: string, forceLegendary: boolean, forceFoil: boolean) {
  // `pity` came with `pack_pity` and `foil` with `foil_rewards` (older servers don't send
  // them): read them through toBuyPity and toBuyFoil.
  return rpc<{
    opening_id: string;
    set_id: string;
    balance: number;
    cards: ServerCard[];
    pity?: ServerBuyPity;
    foil?: ServerBuyFoil;
  }>(
    supabase.rpc('buy_pack', {
      p_set_id: setId,
      p_force_legendary: forceLegendary,
      p_force_foil: forceFoil,
    }),
  );
}

// City changes name their city; null is the player's first city. (The server
// casts a JSON null to uuid, so these always reach the city-aware overloads.)
type CityId = string | null;

export function placeItem(cityId: CityId, itemId: string, x: number, y: number) {
  return rpc<{ city_id: string; x: number; y: number; item_id: string }>(
    supabase.rpc('place_item', { p_city_id: cityId as string, p_item_id: itemId, p_x: x, p_y: y }),
  );
}

/** Moves an object to another lot; if that lot is taken, the two objects swap. */
export function moveItem(cityId: CityId, fx: number, fy: number, tx: number, ty: number) {
  return rpc<{ swapped: boolean }>(
    supabase.rpc('move_item', { p_city_id: cityId as string, p_from_x: fx, p_from_y: fy, p_to_x: tx, p_to_y: ty }),
  );
}

export function removeItem(cityId: CityId, x: number, y: number) {
  return rpc<{ x: number; y: number; item_id: string }>(
    supabase.rpc('remove_item', { p_city_id: cityId as string, p_x: x, p_y: y }),
  );
}

/**
 * Hands in spare cards for Wood (`recycle_cards`), all or nothing. `have` is the quantity this
 * phone last saw: the server refuses with `stale_inventory` when it has changed since.
 */
export function recycleCards(items: { item_id: string; cards: number; have: number }[]) {
  return rpc<{ wood: number; balance: number; inventory: Record<string, number> }>(
    supabase.rpc('recycle_cards', { p_items: items }),
  );
}

/** A new, empty city. The server charges (number of cities) × 1,000 Wood. */
export function createCity(name: string | null) {
  return rpc<{ city: ServerCity; price: number; balance: number }>(
    supabase.rpc('create_city', name ? { p_name: name } : {}),
  );
}

/**
 * Buys a strip of land on one side of a city (`expand_city`). The server charges
 * (expansions + 1) × 500 Wood and returns the city's new lawn and the balance.
 */
export function expandCity(cityId: CityId, side: CitySide) {
  return rpc<{
    id: string;
    min_x: number;
    min_y: number;
    width: number;
    height: number;
    expansions: number;
    price: number;
    balance: number;
  }>(supabase.rpc('expand_city', { p_city_id: cityId as string, p_side: side }));
}

/** An empty name goes back to the default one. */
export function renameCity(cityId: string, name: string | null) {
  return rpc<{ id: string; name: string | null }>(supabase.rpc('rename_city', { p_city_id: cityId, p_name: name ?? '' }));
}

/** Its buildings return to the inventory; the last city can't be deleted. */
export function deleteCity(cityId: string) {
  return rpc<{ id: string }>(supabase.rpc('delete_city', { p_city_id: cityId }));
}

/** Empties a city: everything on it returns to the inventory. `removed` = objects taken off. */
export function clearCity(cityId: string) {
  return rpc<{ id: string; removed: number }>(supabase.rpc('clear_city', { p_city_id: cityId }));
}

/** One city's tiles (previews of cities not visited on this phone). */
export function fetchCity(cityId: string) {
  return rpc<ServerState['city']>(supabase.rpc('get_city', { p_city_id: cityId }));
}

/**
 * Saves the player's name, step goal and portrait (the server trims the name and
 * keeps its own if empty). `day` is the phone's local day: the server moves that
 * day's step row to the new goal too, if it's the player's newest (`daily_step_goal`).
 */
export function updateProfile(profile: { displayName: string; goal: number; avatarId: string; day: string }) {
  return rpc<{ display_name: string; step_goal: number; avatar_id: string }>(
    supabase.rpc('update_profile', {
      p_display_name: profile.displayName,
      p_step_goal: profile.goal,
      p_avatar_id: profile.avatarId,
      p_day: profile.day,
    }),
  );
}

/** Marks the player's listed notifications read; returns how many changed (other ids are ignored). */
export function markNotificationsRead(ids: string[]) {
  return rpc<number>(supabase.rpc('mark_notifications_read', { p_ids: ids }));
}

/**
 * Saves this phone's push token for the signed-in player with their news choice.
 * A token registered by another account (same phone) moves to this one.
 */
export function registerPushToken(token: string, platform: string, news: boolean) {
  return rpc<null>(supabase.rpc('register_push_token', { p_token: token, p_platform: platform, p_news: news }));
}

/** Forgets this phone's push token for the signed-in player (sign-out). */
export function unregisterPushToken(token: string) {
  return rpc<boolean>(supabase.rpc('unregister_push_token', { p_token: token }));
}

/**
 * Saves a message for the owner; the server emails it. Safe to repeat after a lost answer:
 * the same message within an hour counts as sent.
 */
export function sendFeedback(f: { kind: FeedbackKind; message: string; replyEmail: string; info: FeedbackInfo }) {
  return rpc<void>(
    supabase.rpc('send_feedback', {
      p_kind: f.kind,
      p_message: f.message,
      ...(f.replyEmail ? { p_reply_email: f.replyEmail } : {}),
      p_info: f.info,
    }),
  );
}

/** Deletes the signed-in player's account and everything in it, for good. Harmless to repeat. */
export function deleteAccount() {
  return rpc<void>(supabase.rpc('delete_account'));
}

/**
 * Deletes the guest that owns `token`, for good, whoever is signed in now. The server refuses
 * an account with an email (`not_guest`): this phone may not know yet that the guest was saved
 * on another one.
 */
export function deleteGuest(token: string) {
  return rpc<void>(clientForToken(token).rpc('delete_guest_account'));
}

export function resetProgress() {
  return rpc<{ balance: number }>(supabase.rpc('reset_progress'));
}

/**
 * Listens for "something changed" nudges on the player's private Realtime topic
 * (sent by database triggers whenever their profile or city changes, from any
 * device). `onChange` also fires when the channel re-joins after a drop, since
 * nudges sent while disconnected are missed. Returns an unsubscribe function.
 */
export async function subscribePlayer(userId: string, onChange: () => void): Promise<() => void> {
  // Private channels authorize with the player's JWT.
  await supabase.realtime.setAuth();
  let joinedBefore = false;
  const channel = supabase
    .channel(`player:${userId}`, { config: { private: true } })
    .on('broadcast', { event: 'changed' }, () => onChange())
    .subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      // The first join happens right after connect() fetched the state.
      if (joinedBefore) onChange();
      joinedBefore = true;
    });
  return () => {
    void supabase.removeChannel(channel);
  };
}

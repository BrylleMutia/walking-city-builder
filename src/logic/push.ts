import type { PermissionStatus } from '../lib/notify';

/**
 * Push registration rules (#16), pure so they can be tested. The phone's Expo push
 * token goes to the server (`register_push_token`) with a `news` flag; the server
 * later sends news only to rows with `news` on (#17).
 */

/** What the server has (or should have) for this phone and account. */
export interface PushSent {
  token: string;
  news: boolean;
}

/** Same bound as the server column. */
export const PUSH_TOKEN_MAX = 200;

/**
 * What to register: news only when the player wants it **and** the phone may show
 * notifications, so the server never sends to a phone that would drop it. Read again
 * on every connect, so allowing notifications later in phone settings takes effect.
 */
export function pushWanted(token: string, pushNews: boolean, permission: PermissionStatus): PushSent {
  return { token, news: pushNews && permission === 'granted' };
}

/** The server doesn't have this yet (never registered for this account, new token or changed choice). */
export function pushPending(sent: PushSent | null, wanted: PushSent): boolean {
  return !sent || sent.token !== wanted.token || sent.news !== wanted.news;
}

/**
 * The News & updates switch:
 * - 'unsupported': Expo Go (or a phone without notifications): push needs the app build.
 * - 'on': wanted and allowed.
 * - 'blocked': wanted, but the phone says no (only its settings can fix it).
 * - 'off': switched off, or not allowed yet (it's on by default once permission is granted).
 */
export type NewsState = 'on' | 'off' | 'blocked' | 'unsupported';

export function newsState(supported: boolean, pushNews: boolean, permission: PermissionStatus | null): NewsState {
  if (!supported || permission === 'unavailable') return 'unsupported';
  if (!pushNews) return 'off';
  if (permission === 'granted') return 'on';
  return permission === 'denied' ? 'blocked' : 'off';
}

/** Cache sanitizer: a well-formed `PushSent`, or null (the next connect registers again). */
export function sanitizePushSent(v: unknown): PushSent | null {
  if (typeof v !== 'object' || v === null) return null;
  const { token, news } = v as Record<string, unknown>;
  if (typeof token !== 'string' || token.length < 1 || token.length > PUSH_TOKEN_MAX) return null;
  if (typeof news !== 'boolean') return null;
  return { token, news };
}

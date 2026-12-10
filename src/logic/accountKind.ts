import type { CloudStatus } from '../state/useGameStore';

export type AccountKind = 'guest' | 'email';

/**
 * Which kind of account the app is signed in to, or null while that isn't known.
 * `accountEmail` isn't persisted: it's null after a launch until `connect()` has
 * checked the session, and `connect()` sets it just before going `online`. So
 * only an online app can tell a guest from an email account; before that, a null
 * email doesn't mean "guest". The e2e guard relies on this (#132): it refuses to
 * run until the answer is `guest`.
 */
export function accountKind(cloud: CloudStatus, accountEmail: string | null): AccountKind | null {
  if (cloud !== 'online') return null;
  return accountEmail ? 'email' : 'guest';
}

import { PLAYABLE_SETS, SET_LISTINGS, cheapestListing, type SetListing } from '../data/sets';
import { BACKFILL_DAYS, dayKey, streak, type GameData } from '../state/gameLogic';

/**
 * Local reminders, planned ahead while the app is open (#13 schedules them).
 *
 * Once the app closes, nothing can correct a scheduled notification: steps walked
 * meanwhile only reach the server on the next sync. So every claim here has to stay
 * true while the app is closed. Wood never goes down without the app (a pack ready now
 * is still ready later), and a day's steps only go up (a goal met now stays met). The
 * copy therefore names the goal, a target, but never a step count that could be out of date.
 */

export type ReminderKind = 'walk' | 'packReady' | 'expiring';

export interface PlannedReminder {
  /** `<kind>-<day it fires>`: planning again the same day gives the same ids. */
  id: string;
  kind: ReminderKind;
  at: Date;
  title: string;
  body: string;
  /** Where a tap on the notification goes. */
  route: string;
}

export interface ReminderSettings {
  walk: boolean;
  packReady: boolean;
  expiring: boolean;
  /** Local time of the daily walk reminder. */
  time: { h: number; m: number };
}

/** The last-known state the plan is made from. */
export type ReminderSnapshot = Pick<GameData, 'dateKey' | 'stepsToday' | 'history' | 'historyGoals' | 'streakInfo' | 'goal' | 'balance'> & {
  /** The balance a pack-ready reminder was last planned for (null: none since the last purchase). */
  packReadyNotifiedFor: number | null;
};

/** How far ahead reminders are planned, in local days. */
export const PLAN_DAYS = 7;
/** packReady and expiring never fire before 9:00 or from 21:00 on. The walk keeps the exact time picked. */
export const QUIET_END_HOUR = 9;
export const QUIET_START_HOUR = 21;
/** A pack that's ready waits at most this long for the next walk reminder. */
export const PACK_READY_DELAY_MS = 2 * 60 * 60 * 1000;
/** Days of warning before unsynced steps stop counting (the server takes up to BACKFILL_DAYS back). */
export const EXPIRY_WARNING_DAYS = 2;
/** Below this share of the goal, today's walk reminder talks about the streak. */
export const STREAK_NUDGE_SHARE = 0.25;

// Fixed English names: the app's copy is English, and tests must not depend on the device locale.
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * `days` calendar days after `base`'s date, at a wall-clock time. Built from local date
 * parts, so a daylight-saving change keeps 18:00 at 18:00 (adding 24 h would drift an hour).
 */
function localAt(base: Date, days: number, h: number, m: number, s = 0): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, h, m, s);
}

/** Moves a time out of quiet hours, only ever later: into 9:00 the same or the next morning. */
export function outOfQuietHours(at: Date): Date {
  const h = at.getHours();
  if (h < QUIET_END_HOUR) return localAt(at, 0, QUIET_END_HOUR, 0);
  if (h >= QUIET_START_HOUR) return localAt(at, 1, QUIET_END_HOUR, 0);
  return at;
}

const goalText = (goal: number) => Math.round(goal).toLocaleString('en-US');

/**
 * Every reminder for the next PLAN_DAYS days, sorted by time, all after `now`.
 * Pure: the same snapshot, settings and `now` always give the same plan.
 */
export function planReminders(
  snapshot: ReminderSnapshot,
  settings: ReminderSettings,
  now: Date,
  listings: SetListing[] = SET_LISTINGS,
): PlannedReminder[] {
  const todayKey = dayKey(now);
  const limit = localAt(now, PLAN_DAYS, now.getHours(), now.getMinutes(), now.getSeconds());
  const inRange = (at: Date) => at.getTime() > now.getTime() && at.getTime() <= limit.getTime();
  const out: PlannedReminder[] = [];

  // A snapshot from an earlier day: its count belongs to that day (and keeps the
  // goal it ended with, like rollDay), and today has none yet.
  const stale = snapshot.dateKey !== todayKey;
  const stepsToday = stale ? 0 : snapshot.stepsToday;
  const days = {
    dateKey: todayKey,
    stepsToday,
    history: stale ? { ...snapshot.history, [snapshot.dateKey]: snapshot.stepsToday } : snapshot.history,
    historyGoals: stale ? { ...snapshot.historyGoals, [snapshot.dateKey]: snapshot.goal } : snapshot.historyGoals,
    goal: snapshot.goal,
    streakInfo: snapshot.streakInfo,
  };
  const goalMet = stepsToday >= snapshot.goal;
  const { h, m } = settings.time;

  if (settings.walk) {
    for (let n = 0; n <= PLAN_DAYS; n++) {
      const at = localAt(now, n, h, m);
      if (!inRange(at) || (n === 0 && goalMet)) continue;
      out.push({ id: `walk-${dayKey(at)}`, kind: 'walk', at, route: '/', ...walkCopy(n === 0, days, now) });
    }
  }

  if (settings.packReady) {
    const listing = cheapestListing(listings);
    if (listing && snapshot.balance >= listing.price && snapshot.packReadyNotifiedFor !== snapshot.balance) {
      const today = localAt(now, 0, h, m);
      const nextWalk = today.getTime() > now.getTime() ? today : localAt(now, 1, h, m);
      const soon = Math.min(nextWalk.getTime(), now.getTime() + PACK_READY_DELAY_MS);
      const at = outOfQuietHours(new Date(soon));
      if (inRange(at)) {
        out.push({
          id: `packReady-${dayKey(at)}`,
          kind: 'packReady',
          at,
          title: `A ${listing.name} pack is ready`,
          body: 'Open it and add something new to your town.',
          route: `/set/${listing.id}`,
        });
      }
    }
  }

  if (settings.expiring) {
    // Steps from today can still be synced for BACKFILL_DAYS; warn a couple of days before.
    const lead = BACKFILL_DAYS - EXPIRY_WARNING_DAYS;
    const at = outOfQuietHours(localAt(now, lead, now.getHours(), now.getMinutes(), now.getSeconds()));
    if (inRange(at)) {
      out.push({
        id: `expiring-${dayKey(at)}`,
        kind: 'expiring',
        at,
        title: `Steps from ${WEEKDAYS[now.getDay()]} stop counting in ${EXPIRY_WARNING_DAYS} days`,
        body: 'Open Stridewood to turn them into Wood.',
        route: '/',
      });
    }
  }

  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * Today's walk reminder uses what's known about today; later days' steps aren't known
 * yet, so they get the plain copy. Today's reminder only exists while the goal isn't met,
 * so the streak here is the run up to yesterday.
 */
function walkCopy(
  isToday: boolean,
  days: Parameters<typeof streak>[0],
  now: Date,
): { title: string; body: string } {
  if (isToday) {
    const run = streak(days, now);
    if (run >= 2 && days.stepsToday < days.goal * STREAK_NUDGE_SHARE) {
      return { title: `Keep your ${run}-day streak going`, body: `Reach today’s goal to make it ${run + 1} days.` };
    }
    return {
      title: 'Time for a walk',
      body: `There’s still time to reach your ${goalText(days.goal)}-step goal today.`,
    };
  }
  return { title: 'Time for a walk', body: 'Every step can drop Wood for your next pack.' };
}

// ── The player's reminder settings and the store side ─────────────────────────

export type ReminderPreset = 'morning' | 'midday' | 'evening' | 'custom';

/** The time chips (#14); a custom time keeps whatever was picked. */
export const REMINDER_PRESETS: Record<Exclude<ReminderPreset, 'custom'>, { h: number; m: number }> = {
  morning: { h: 9, m: 0 },
  midday: { h: 12, m: 30 },
  evening: { h: 18, m: 0 },
};

/** The preset a time belongs to, or 'custom' when it matches none. */
export function presetOf(time: { h: number; m: number }): ReminderPreset {
  const hit = (Object.keys(REMINDER_PRESETS) as Exclude<ReminderPreset, 'custom'>[]).find(
    (p) => REMINDER_PRESETS[p].h === time.h && REMINDER_PRESETS[p].m === time.m,
  );
  return hit ?? 'custom';
}

/** "6:00 PM" or "18:00", as the phone's locale writes times (`locale` is for tests). */
export function formatReminderTime(time: { h: number; m: number }, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(
    new Date(2000, 0, 1, time.h, time.m),
  );
}

/** What the player chose. `enabled` is the master switch; nothing is scheduled while it's off. */
export interface NotifySettings extends ReminderSettings {
  enabled: boolean;
  preset: ReminderPreset;
}

/** Off until the player says yes (and the phone allows it); then every kind, in the evening. */
export const DEFAULT_NOTIFY: NotifySettings = {
  enabled: false,
  walk: true,
  packReady: true,
  expiring: true,
  time: REMINDER_PRESETS.evening,
  preset: 'evening',
};

/**
 * The planner's snapshot from the store. A pack-ready reminder comes once per stretch
 * (decided for #13): while `packReadyNotified` is set the planner sees "already
 * notified for this balance", so it plans none, whatever the balance grew to.
 */
export function reminderSnapshot(
  s: Pick<GameData, 'dateKey' | 'stepsToday' | 'history' | 'historyGoals' | 'streakInfo' | 'goal' | 'balance'> & {
    packReadyNotified: boolean;
  },
): ReminderSnapshot {
  return {
    dateKey: s.dateKey,
    stepsToday: s.stepsToday,
    history: s.history,
    historyGoals: s.historyGoals,
    streakInfo: s.streakInfo,
    goal: s.goal,
    balance: s.balance,
    packReadyNotifiedFor: s.packReadyNotified ? s.balance : null,
  };
}

/**
 * A pack-ready stretch ends once no pack is affordable any more (a purchase, a new
 * city): the next time one is, it's worth a reminder again.
 */
export function packStretchOver(balance: number, listings: SetListing[] = SET_LISTINGS): boolean {
  const cheapest = cheapestListing(listings);
  return !cheapest || balance < cheapest.price;
}

const TAB_ROUTES = new Set(['/', '/city', '/shop', '/profile', '/notifications']);

/**
 * Where a tapped notification may take the player: the tabs, the bell, or a playable
 * set's page. The route arrives from outside the app's code (the notification's data),
 * so anything else is dropped rather than handed to the router.
 */
export function reminderRoute(data: unknown): string | null {
  const route = data && typeof data === 'object' ? (data as { route?: unknown }).route : undefined;
  if (typeof route !== 'string') return null;
  if (TAB_ROUTES.has(route)) return route;
  const set = /^\/set\/([a-z0-9-]+)$/.exec(route);
  return set && PLAYABLE_SETS.some((s) => s.id === set[1]) ? route : null;
}

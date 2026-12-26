import { dayKey, goalCelebrationDue, streak, type GameData } from '../state/gameLogic';

/**
 * Streak rewards: every 5 days in a row that reach the daily goal pay Wood. The server
 * pays (`private.grant_streak`); these rules decide what the streak card shows and when.
 */

/** Must match `game_config.streak_every` / `streak_wood` / `streak_wood_step`. Display only. */
export const STREAK = { every: 5, wood: 50, step: 5 } as const;

/** The card shows this many rewards at a time: 5-10-15, then 20-25-30, … */
export const STOPS = 3;
const PAGE_DAYS = STREAK.every * STOPS;

export interface StreakReward {
  days: number;
  /** The day that completed them. */
  day: string;
  wood: number;
}

/** The server's word on the streak. Over when `lastDay` is before yesterday. */
export interface StreakInfo {
  days: number;
  lastDay: string | null;
  /** Paid in the last 8 days, so a lost answer is made up for by the next. */
  rewards: StreakReward[];
}

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** From the cache; null when it isn't one (nothing known yet). */
export function sanitizeStreakInfo(v: unknown): StreakInfo | null {
  if (!isObj(v) || !isCount(v.days)) return null;
  const rewards = (Array.isArray(v.rewards) ? v.rewards : []).filter(
    (r): r is StreakReward => isObj(r) && isCount(r.days) && isDay(r.day) && isCount(r.wood),
  );
  return {
    days: v.days,
    lastDay: isDay(v.lastDay) ? v.lastDay : null,
    rewards: rewards.map(({ days, day, wood }) => ({ days, day, wood })),
  };
}

/** From `sync_steps` and `get_my_state`; null from a server older than `streak_rewards`. */
export function toStreakInfo(v: unknown): StreakInfo | null {
  return isObj(v) ? sanitizeStreakInfo({ ...v, lastDay: v.last_day }) : null;
}

/** The same number of days can be paid again in a later streak, so the day belongs to it. */
export const rewardKey = (r: StreakReward) => `${r.day}:${r.days}`;

/** The answer's streak in the store's shape; nothing changes when it has none. */
export function adoptStreak(
  s: Pick<GameData, 'streakInfo' | 'streakSeen'>,
  info: StreakInfo | null,
): Pick<GameData, 'streakInfo' | 'streakSeen'> {
  if (!info) return { streakInfo: s.streakInfo, streakSeen: s.streakSeen };
  const known = info.rewards.map(rewardKey);
  return { streakInfo: info, streakSeen: s.streakSeen.filter((k) => known.includes(k)) };
}

/** Wood for reaching `days` days in a row (a multiple of 5). */
export const stopWood = (days: number) => STREAK.wood + (days / STREAK.every - 1) * STREAK.step;

export interface Stop {
  days: number;
  wood: number;
}

/** What the streak card shows, fixed when it opens. */
export interface StreakCard {
  /** The day it was made for. */
  day: string;
  days: number;
  title: string;
  next: string;
  /** Today reached its goal, so this is today's card. */
  walked: boolean;
  /** Day the trail starts at; its three stops follow. */
  start: number;
  stops: Stop[];
  /** The bar moves from here to there, in days. */
  from: number;
  to: number;
  /** Wood that flies into the pill (already in the balance), and the stop it leaves from. */
  wood: number;
  paidStop: number | null;
  /** The rewards this card shows (`rewardKey`). */
  keys: string[];
}

const n = (v: number) => v.toLocaleString('en-US');

/**
 * `days`: the streak now, 0 without one. `rewards`: paid and not shown yet, oldest first.
 * `over`: those rewards belong to a streak that has ended since.
 */
export function makeStreakCard(c: {
  day: string;
  days: number;
  walked: boolean;
  rewards?: readonly StreakReward[];
  over?: boolean;
}): StreakCard {
  const rewards = c.rewards ?? [];
  const last = rewards.at(-1);
  const days = c.over && last ? last.days : c.days;
  // A reward stays on the trail it was earned on, also when it's first seen a day later.
  const start = Math.floor((Math.max(1, last?.days ?? days) - 1) / PAGE_DAYS) * PAGE_DAYS;
  const when = c.walked ? 'tomorrow' : 'today';
  const next = !c.over
    ? `Reach ${when}’s goal to make it ${n(days + 1)}.`
    : c.days > 0
      ? `You’re on day ${n(c.days)} of a new streak.`
      : 'Reach today’s goal to start a new one.';
  return {
    day: c.day,
    days,
    title: days === 1 ? 'New streak!' : `${n(days)}-day streak!`,
    next,
    walked: c.walked,
    start,
    stops: Array.from({ length: STOPS }, (_, i) => {
      const at = start + (i + 1) * STREAK.every;
      // What was really paid wins over what this build thinks it pays.
      return { days: at, wood: rewards.find((r) => r.days === at)?.wood ?? stopWood(at) };
    }),
    from: Math.max(start, rewards.length ? rewards[0].days - STREAK.every : days - 1),
    to: Math.min(days, start + PAGE_DAYS),
    wood: rewards.reduce((sum, r) => sum + r.wood, 0),
    paidStop: last?.days ?? null,
    keys: rewards.map(rewardKey),
  };
}

const unseenRewards = (s: Pick<GameData, 'streakInfo' | 'streakSeen'>) =>
  (s.streakInfo?.rewards ?? []).filter((r) => !s.streakSeen.includes(rewardKey(r)));

/**
 * The number for a header's Wood pill: a reward is left out until the streak card pays it
 * in, so the prize isn't given away before. Display only: spending goes by `balance`.
 */
export const shownWood = (s: Pick<GameData, 'balance' | 'streakInfo' | 'streakSeen'>) =>
  Math.max(0, s.balance - unseenRewards(s).reduce((sum, r) => sum + r.wood, 0));

type CardState = Parameters<typeof streak>[0] &
  Pick<GameData, 'streakInfo' | 'streakSeen' | 'streakShownDay'> & { goalCelebratedDay: string | null };

/**
 * The card that is due, or null: once a day after the goal card, and whenever a reward
 * was paid that this phone hasn't shown (walked with the app closed, or offline).
 */
export function streakCard(s: CardState): StreakCard | null {
  const day = s.dateKey;
  const unseen = unseenRewards(s).sort((a, b) => a.day.localeCompare(b.day) || a.days - b.days);
  const walked = s.goal > 0 && s.stepsToday >= s.goal;
  const todays = walked && s.goalCelebratedDay === day && s.streakShownDay !== day;
  if (!unseen.length && !todays) return null;
  const [y, m, d] = day.split('-').map(Number);
  const counted = walked && s.streakInfo?.lastDay === day;
  const days = counted ? s.streakInfo!.days : streak(s, new Date(y, m - 1, d));
  // A reward day the server hasn't counted yet: wait, rather than show a stop without its Wood.
  if (!unseen.length && days % STREAK.every === 0 && !counted) return null;
  const last = unseen.at(-1);
  // The run's first day: a reward from before it belongs to an earlier streak.
  const first = dayKey(new Date(y, m - 1, d - days + (walked ? 1 : 0)));
  return makeStreakCard({ day, days, walked, rewards: unseen, over: !!last && (days === 0 || last.day < first) });
}

/** Whether the card may open now: never over the Wood popup or the goal card, or while they may still come. */
export function streakCardDue(s: CardState & { showHaul: boolean; cloud: string }): boolean {
  if (s.showHaul || s.cloud === 'connecting' || goalCelebrationDue(s, s.goalCelebratedDay)) return false;
  return streakCard(s) !== null;
}

/** Where a day sits on the trail, 0..1. */
export const trailAt = (c: Pick<StreakCard, 'start'>, day: number) => (day - c.start) / PAGE_DAYS;

/** What a screen reader says for the trail: "5 days, 50 Wood, reached. 10 days, 55 Wood. …" */
export function trailA11yLabel(c: Pick<StreakCard, 'stops' | 'to'>): string {
  return c.stops.map((s) => `${n(s.days)} days, ${n(s.wood)} Wood${s.days <= c.to ? ', reached' : ''}.`).join(' ');
}

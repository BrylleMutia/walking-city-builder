import type { CardSet } from '../data/sets/types';
import {
  activeCityOf,
  collectedCount,
  foilsOwned,
  isSetComplete,
  lotsCovered,
  recentDays,
  weekSummary,
  type DayData,
  type GameData,
} from '../state/gameLogic';

/**
 * The numbers on the stats page (and Profile's "Your stats" card). Pure: built
 * from what the phone already caches, so they work offline. The phone keeps
 * about 30 days of steps (`get_my_state` sends today − 30 onwards), which is why
 * the walking window is 30 days; older totals belong to the server (#62).
 */

/** Lifetime steps per level. */
export const LEVEL_STEPS = 10_000;

/** 1 level per 10,000 lifetime steps, starting at level 1. */
export const levelOf = (lifetimeSteps: number) => Math.floor(Math.max(0, lifetimeSteps) / LEVEL_STEPS) + 1;

export interface LevelProgress {
  level: number;
  /** Share of the way to the next level, 0 ≤ pct < 1. */
  pct: number;
  /** Steps still needed for the next level (1 … LEVEL_STEPS). */
  toNext: number;
}

export function levelProgress(lifetimeSteps: number): LevelProgress {
  const into = Math.max(0, Math.floor(lifetimeSteps)) % LEVEL_STEPS;
  return { level: levelOf(lifetimeSteps), pct: into / LEVEL_STEPS, toNext: LEVEL_STEPS - into };
}

/** The walking window: as many days as the phone caches. */
export const STATS_DAYS = 30;

export interface WalkingStats {
  /** Calendar days in the window, ending today. */
  days: number;
  total: number;
  /**
   * Rounded mean over `activeDays`: from the first day with steps in the window up to
   * today. A player three days in isn't averaged over 27 days before they started.
   */
  average: number;
  activeDays: number;
  best: number;
  /** The best day's key (the latest one on a tie); null when the window has no steps. */
  bestDay: string | null;
  /** Days that reached their own goal (`goalOn`). Today counts once it's reached. */
  goalDays: number;
}

export function walkingStats(s: DayData, today: Date, days = STATS_DAYS): WalkingStats {
  const window = recentDays(s, today, days);
  const { total, best, goalsHit } = weekSummary(window);
  const first = window.findIndex((d) => d.steps > 0);
  const activeDays = first < 0 ? 0 : window.length - first;
  let bestDay: string | null = null;
  // Oldest → newest with ">=": a tie goes to the more recent day.
  for (const d of window) if (d.steps > 0 && d.steps >= best) bestDay = d.key;
  return {
    days: window.length,
    total,
    average: activeDays ? Math.round(total / activeDays) : 0,
    activeDays,
    best,
    bestDay,
    goalDays: goalsHit,
  };
}

/** The local calendar day a `dayKey` names, at midnight. Built from parts, never by parsing ISO (that's UTC). */
export function dateOfKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export interface SetProgress {
  id: string;
  name: string;
  collected: number;
  total: number;
  complete: boolean;
}

export interface CollectionStats {
  sets: SetProgress[];
  /** Distinct items owned across `sets`. */
  collected: number;
  total: number;
  foils: number;
  packsOpened: number;
  /** At least 1: before the first sync the phone only knows the city it holds. */
  cities: number;
  /** Lots covered in every city. */
  lots: number;
}

export function collectionStats(
  s: Pick<GameData, 'collection' | 'packsOpened' | 'city' | 'cities' | 'activeCityId'>,
  sets: readonly Pick<CardSet, 'id' | 'name' | 'items'>[],
): CollectionStats {
  const progress = sets.map((set) => ({
    id: set.id,
    name: set.name,
    collected: collectedCount(s, set),
    total: set.items.length,
    complete: isSetComplete(s, set),
  }));
  // The active city is counted from its live objects (an offline placement shows at
  // once); the others from the server's last count.
  const live = lotsCovered(s.city);
  const active = activeCityOf(s);
  const lots = s.cities.length
    ? s.cities.reduce((n, c) => n + (c.id === active ? live : c.lots), 0)
    : live;
  return {
    sets: progress,
    collected: progress.reduce((n, p) => n + p.collected, 0),
    total: progress.reduce((n, p) => n + p.total, 0),
    foils: foilsOwned(s),
    packsOpened: s.packsOpened,
    cities: Math.max(1, s.cities.length),
    lots,
  };
}

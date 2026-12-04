import { RARITY_ORDER, type Rarity } from '../data/rarity';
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
  type DayStat,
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

// ── Daily steps chart (stats page, #63) ─────────────────────────────────────

/** The chart's ranges: a week, or every day the phone caches. */
export const CHART_RANGES = [7, STATS_DAYS] as const;
export type ChartRange = (typeof CHART_RANGES)[number];

/**
 * The top of the chart's y scale: the larger of the best day and the highest
 * goal, so every goal tick stays on the chart even in a week of short walks.
 * Goals are at least 1 (`goalOn`), so this is never 0.
 */
export function chartMax(days: Pick<DayStat, 'steps' | 'goal'>[]): number {
  return days.reduce((m, d) => Math.max(m, d.steps, d.goal), 1);
}

export interface ChartBar extends DayStat {
  /** Bar height as a share of the chart's height, 0–1. */
  height: number;
  /** Where this day's own goal sits, 0–1 (goals can differ day to day, #24). */
  goalAt: number;
  /** Reached its own goal. */
  met: boolean;
  /** The last day: `recentDays` always ends today. */
  today: boolean;
}

export function chartBars(days: DayStat[], max = chartMax(days)): ChartBar[] {
  return days.map((d, i) => ({
    ...d,
    height: Math.min(1, d.steps / max),
    goalAt: Math.min(1, d.goal / max),
    met: d.steps >= d.goal,
    today: i === days.length - 1,
  }));
}

/**
 * The day under a finger at `x` across a chart `width` wide with `count` equal
 * slots: bars are centred in their slots, so the slot is the nearest bar.
 * Clamped to the ends, so a drag past the edge keeps the first/last day.
 * -1 when there's nothing to pick. A worklet: the chart's gestures call it on
 * the UI thread.
 */
export function dayAtX(x: number, width: number, count: number): number {
  'worklet';
  if (count <= 0 || width <= 0) return -1;
  return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** The chart's accessibility label: "Last 7 days: 52,300 steps, goal met on 5 days". */
export function chartSummary(days: Pick<DayStat, 'steps' | 'goal'>[]): string {
  const { total, goalsHit } = weekSummary(days);
  return `Last ${days.length} days: ${fmt(total)} steps, goal met on ${goalsHit} ${goalsHit === 1 ? 'day' : 'days'}`;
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

// ── All time (stats page, #64) ──────────────────────────────────────────────
// From `get_my_stats()` (the store's `allTimeStats`), not the 30-day cache.

export interface MonthBar {
  /** 'YYYY-MM'. */
  month: string;
  steps: number;
  /** Bar height as a share of the best month, 0–1. */
  height: number;
  /** The last month: the server's list ends with the current one. */
  current: boolean;
}

/** One bar per month, scaled to the best month (nothing walked yet → every bar 0). */
export function monthBars(months: { month: string; steps: number }[]): MonthBar[] {
  const max = months.reduce((m, x) => Math.max(m, x.steps), 0);
  return months.map((x, i) => ({
    month: x.month,
    steps: x.steps,
    height: max > 0 ? x.steps / max : 0,
    current: i === months.length - 1,
  }));
}

/** The first day of a 'YYYY-MM' month, local time (built from parts, like `dateOfKey`). */
export function dateOfMonth(month: string): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1);
}

/** The months chart's accessibility label: "Last 12 months: 412,000 steps, most in October 2026". */
export function monthsSummary(months: { month: string; steps: number }[]): string {
  const total = months.reduce((n, x) => n + x.steps, 0);
  const head = `Last ${months.length} ${months.length === 1 ? 'month' : 'months'}: ${fmt(total)} steps`;
  if (total === 0) return head;
  // The earliest month wins a tie, like the server's best day.
  const best = months.reduce((b, x) => (x.steps > b.steps ? x : b));
  return `${head}, most in ${dateOfMonth(best.month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}`;
}

export interface PullBar {
  rarity: Rarity;
  count: number;
  /** Bar length as a share of the most-pulled rarity, 0–1. */
  share: number;
}

/** A bar per rarity, lowest first, scaled to the most-pulled one, plus the total. */
export function pullBars(pulls: Record<Rarity, number>): { bars: PullBar[]; total: number } {
  const max = RARITY_ORDER.reduce((m, r) => Math.max(m, pulls[r] ?? 0), 0);
  const bars = RARITY_ORDER.map((rarity) => {
    const count = pulls[rarity] ?? 0;
    return { rarity, count, share: max > 0 ? count / max : 0 };
  });
  return { bars, total: bars.reduce((n, b) => n + b.count, 0) };
}

import { RARITY_ORDER, type Rarity } from '../data/rarity';

/**
 * All-time player stats from `get_my_stats()` (migration `player_stats`, #62).
 * The phone caches only 30 days of steps, so anything older comes from here.
 */
export interface PlayerStats {
  /** Days with at least one step. */
  daysWalked: number;
  /** The day with the most steps (the earliest on a tie); null before the first step. */
  bestDay: { day: string; steps: number } | null;
  /** Longest run of consecutive days that reached that day's own goal. */
  longestStreak: number;
  /** The last 12 calendar months, oldest first; months without steps are 0. */
  months: { month: string; steps: number }[];
  /** Cards pulled per rarity, every rarity present. */
  pulls: Record<Rarity, number>;
  foils: number;
  /** set id → packs opened. Sets this build doesn't know yet are kept: the UI decides. */
  packsBySet: Record<string, number>;
  woodSpentOnPacks: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

/** A whole, non-negative count; anything else (missing, NaN, negative, text) is 0. */
function count(v: unknown): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function record(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/**
 * Turns the server's JSON into `PlayerStats`. Tolerant on purpose: an older or
 * newer server, or a half-broken answer, gives zeros and empty lists rather than
 * a crash. Unknown rarities are dropped; bad month or day labels are skipped.
 */
export function toPlayerStats(raw: unknown): PlayerStats {
  const s = record(raw);

  const best = record(s.best_day);
  const bestDay =
    typeof best.day === 'string' && DAY.test(best.day) && count(best.steps) > 0
      ? { day: best.day, steps: count(best.steps) }
      : null;

  const months = (Array.isArray(s.months) ? s.months : []).flatMap((m) => {
    const r = record(m);
    return typeof r.month === 'string' && MONTH.test(r.month) ? [{ month: r.month, steps: count(r.steps) }] : [];
  });

  const rawPulls = record(s.pulls);
  const pulls = Object.fromEntries(RARITY_ORDER.map((r) => [r, count(rawPulls[r])])) as Record<Rarity, number>;

  const packsBySet: Record<string, number> = {};
  for (const [set, n] of Object.entries(record(s.packs_by_set))) {
    if (count(n) > 0) packsBySet[set] = count(n);
  }

  return {
    daysWalked: count(s.days_walked),
    bestDay,
    longestStreak: count(s.longest_streak),
    months,
    pulls,
    foils: count(s.foils),
    packsBySet,
    woodSpentOnPacks: count(s.wood_spent_on_packs),
  };
}

/**
 * A cached `PlayerStats` (the store's `allTimeStats`) back from disk. Same
 * tolerance as the server's answer, so it goes through `toPlayerStats` under
 * the server's key names. Anything that isn't an object is "never loaded"
 * (null), so the stats page shows its placeholder instead of zeros.
 */
export function sanitizePlayerStats(v: unknown): PlayerStats | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const s = v as Record<string, unknown>;
  return toPlayerStats({
    days_walked: s.daysWalked,
    best_day: s.bestDay,
    longest_streak: s.longestStreak,
    months: s.months,
    pulls: s.pulls,
    foils: s.foils,
    packs_by_set: s.packsBySet,
    wood_spent_on_packs: s.woodSpentOnPacks,
  });
}

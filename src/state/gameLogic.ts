import { cellsOf, footprintLabel, getItem, isFoilReward, isWalkable, sameFootprint, tilesPerCard } from '../data/items';
import { DEFAULT_AVATAR, type AvatarId } from '../data/avatars';
import { RECYCLE_WOOD } from '../data/rarity';
import { cheapestListing } from '../data/sets';
import type { CardSet, ItemDef, ItemId } from '../data/sets/types';
import type { PackPity, PityBySet } from '../logic/pity';
import type { StreakInfo } from '../logic/streakRewards';

/** Pure game rules. No React, no storage: easy to test and to reason about. */

export interface Owned {
  count: number;
  foil: number;
}

export interface Placed {
  itemId: ItemId;
  x: number;
  y: number;
}

/** One of the player's cities, as listed in the switcher. */
export interface CitySummary {
  id: string;
  /** null: the default name (see `cityDisplayName`). */
  name: string | null;
  /** Order in the list (ascending); there can be gaps after a delete. */
  position: number;
  /** Lots covered, as the server last counted them (the active city's live count comes from `city`). */
  lots: number;
  /** The city's own lawn (it grows with `expand_city`; coordinates never move). */
  bounds: Bounds;
  /** Strips bought so far: the next one costs `expandPrice`. */
  expansions: number;
}

/** A rectangle of lots: `x`, `y` is its top-left lot (negative after growing north or west). */
export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CitySide = 'north' | 'east' | 'south' | 'west';

export interface GameData {
  /** Local calendar day the `stepsToday` counter belongs to, e.g. 2026-11-16. */
  dateKey: string;
  stepsToday: number;
  /** Finished days only; today lives in `stepsToday`. */
  history: Record<string, number>;
  /**
   * The step goal each finished day is judged against: the goal in effect when
   * that day ended (the server's `daily_steps.goal`). Days missing here fall
   * back to the current `goal` (see `goalOn`).
   */
  historyGoals: Record<string, number>;
  lifetimeSteps: number;
  /** The streak as the server counts it (the phone only holds 30 days); null until it says so. */
  streakInfo: StreakInfo | null;
  /** Streak rewards the streak card has shown (`rewardKey`). */
  streakSeen: string[];
  /** Day the streak card last showed for, so it comes once a day. */
  streakShownDay: string | null;
  /**
   * Spendable Wood. Only the server changes it: each synced step has a chance
   * to drop one (`sync_steps`), packs cost some.
   */
  balance: number;
  goal: number;
  /** What the app calls the player (greeting, Profile). Stored on the server profile. */
  displayName: string;
  /** Chosen portrait (data/avatars.ts). Stored on the server profile. */
  avatarId: AvatarId;
  collection: Partial<Record<ItemId, Owned>>;
  /** The objects of the active city. Every placement rule works on this alone. */
  city: Placed[];
  /** The player's cities, in order. Empty until the first sync. */
  cities: CitySummary[];
  /** The city `city` belongs to; null means the first city (before the first sync). */
  activeCityId: string | null;
  /**
   * Shared pool: per item, the copies standing in the player's *other* cities.
   * A card stands in one place at a time, so these aren't available here.
   */
  placedElsewhere: Partial<Record<ItemId, number>>;
  packsOpened: number;
  /** The Legendary meter per set (the server's counts, `logic/pity.ts`). Missing = never bought. */
  pity: PityBySet;
}

/** The size of a new city: must match the server's `game_config.grid_size`. */
export const START_GRID = 16;
export const START_BOUNDS: Readonly<Bounds> = Object.freeze({ x: 0, y: 0, w: START_GRID, h: START_GRID });
/** Must match the server's `game_config.expand_lots`: how deep one bought strip is. */
export const EXPAND_LOTS = 5;
/** Must match the server's `game_config.expand_price_step`: the Nth strip of a city costs N × this. */
export const EXPAND_PRICE_STEP = 500;
/** Must match the server's `game_config.max_city_size`: no axis grows past it. */
export const MAX_CITY_SIZE = 26;
/** The lots `city_tiles` accepts on the server (`x`, `y` between these). */
export const LOT_MIN = -32;
export const LOT_MAX = 63;
/** Must match the server's `game_config.city_price_step`: the Nth city costs (N − 1) × this. */
export const CITY_PRICE_STEP = 1000;
/** Must match the server's `game_config.max_cities`. */
export const MAX_CITIES = 10;
/** Same bound as the server's `cities.name`. */
export const CITY_NAME_MAX = 24;
/** Must match the server's `game_config.starting_balance` (exactly one Cozy Downtown pack). */
export const STARTING_WOOD = 300;
/** Must match the server's `game_config.wood_drop_chance`; used only for "about N steps to go" hints. */
export const WOOD_DROP_CHANCE = 0.1;
export const DEFAULT_GOAL = 8000;
export const DEFAULT_NAME = 'Walker';
/** The server allows 32; the greeting and Profile header fit about this many. */
export const NAME_MAX = 20;

/**
 * Tidies a name typed by the player: strips control characters, collapses
 * inner whitespace and trims. Returns null when nothing usable is left or it's
 * too long (the input caps length, so that only happens with pasted text).
 */
export function cleanDisplayName(raw: string): string | null {
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (name.length === 0 || [...name].length > NAME_MAX) return null;
  return name;
}

export function dayKey(d: Date = new Date()): string {
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function initialData(today: string = dayKey()): GameData {
  return {
    dateKey: today,
    stepsToday: 0,
    history: {},
    historyGoals: {},
    lifetimeSteps: 0,
    streakInfo: null,
    streakSeen: [],
    streakShownDay: null,
    balance: STARTING_WOOD,
    goal: DEFAULT_GOAL,
    displayName: DEFAULT_NAME,
    avatarId: DEFAULT_AVATAR,
    collection: {},
    city: [],
    cities: [],
    activeCityId: null,
    placedElsewhere: {},
    packsOpened: 0,
    pity: {},
  };
}

/**
 * Whether this phone holds progress a sign-in would replace: anything beyond
 * a fresh install (packs, cards, buildings or walked steps).
 */
export function hasGuestProgress(
  s: Pick<GameData, 'packsOpened' | 'collection' | 'city' | 'lifetimeSteps' | 'stepsToday'>,
): boolean {
  return (
    s.packsOpened > 0 || s.city.length > 0 || Object.keys(s.collection).length > 0 || s.lifetimeSteps > 0 || s.stepsToday > 0
  );
}

/**
 * Moves yesterday's counter into history when the calendar day has changed, and
 * freezes the goal it ended with (the server does the same once the next day syncs).
 */
export function rollDay<T extends GameData>(s: T, today: string): T {
  if (s.dateKey === today) return s;
  const history = { ...s.history };
  const historyGoals = { ...s.historyGoals };
  if (s.stepsToday > 0) {
    history[s.dateKey] = s.stepsToday;
    historyGoals[s.dateKey] = s.goal;
  }
  return { ...s, history, historyGoals, dateKey: today, stepsToday: 0 };
}

export function addSteps<T extends GameData>(s: T, steps: number, today: string): T {
  const n = Math.max(0, Math.floor(steps));
  const rolled = rollDay(s, today);
  if (n === 0) return rolled;
  return {
    ...rolled,
    stepsToday: rolled.stepsToday + n,
    lifetimeSteps: rolled.lifetimeSteps + n,
  };
}

/**
 * Raises today's counter to a total reported by the phone (e.g. "steps since
 * midnight"), crediting only the difference. It never lowers the counter, so
 * reading the same total twice, or a total below what we already counted
 * (simulated steps), changes nothing.
 */
export function raiseStepsToday<T extends GameData>(s: T, total: number, today: string): T {
  const rolled = rollDay(s, today);
  if (!Number.isFinite(total)) return rolled;
  return addSteps(rolled, Math.floor(total) - rolled.stepsToday, today);
}

/** How many finished days the phone's own step history is read back for (the server accepts a week). */
export const BACKFILL_DAYS = 7;

/**
 * Raises finished days to totals the phone reports (steps walked while the
 * app was closed, before midnight). Like `raiseStepsToday` it never lowers a
 * day, and today is left to `raiseStepsToday`. Returns the days that went up,
 * for the server.
 */
export function raisePastDays<T extends GameData>(
  s: T,
  days: readonly { key: string; steps: number }[],
): { next: T; raised: { key: string; steps: number }[] } {
  const history = { ...s.history };
  const raised: { key: string; steps: number }[] = [];
  let added = 0;
  for (const d of days) {
    if (!Number.isFinite(d.steps) || d.key >= s.dateKey) continue;
    const steps = Math.floor(d.steps);
    const had = history[d.key] ?? 0;
    if (steps <= had) continue;
    history[d.key] = steps;
    added += steps - had;
    raised.push({ key: d.key, steps });
  }
  if (raised.length === 0) return { next: s, raised };
  return { next: { ...s, history, lifetimeSteps: s.lifetimeSteps + added }, raised };
}

/**
 * Steps and Wood credited by the server since the "your walk paid off" popup
 * last showed. It adds up across opens until it reaches HAUL_MIN_STEPS.
 */
export interface Haul {
  steps: number;
  wood: number;
}

export const EMPTY_HAUL: Haul = { steps: 0, wood: 0 };
/** The popup shows on an app open once at least this many steps were credited. */
export const HAUL_MIN_STEPS = 500;

export function addToHaul(h: Haul, credited: number, wood: number): Haul {
  const c = Number.isFinite(credited) ? Math.max(0, Math.floor(credited)) : 0;
  const w = Number.isFinite(wood) ? Math.max(0, Math.floor(wood)) : 0;
  if (c === 0 && w === 0) return h;
  return { steps: h.steps + c, wood: h.wood + w };
}

export const haulReady = (h: Haul) => h.steps >= HAUL_MIN_STEPS;

/** Rough steps still to walk for `wood` more Wood, for "~N steps to go" hints. */
export const stepsForWood = (wood: number) => Math.ceil(Math.max(0, wood) / WOOD_DROP_CHANCE);

export interface GoalEarnings {
  /** Wood a day at this goal, on average: every step is its own roll. */
  wood: number;
  /** Whole packs of the cheapest set a day; 0 when a pack takes longer. */
  packs: number;
  /** Days of walking per pack, rounded up so the hint never promises one too early. */
  daysPerPack: number;
}

/** What a daily goal is worth in the game, for the hint while picking one. */
export function goalEarnings(goal: number, packPrice = cheapestListing()?.price ?? STARTING_WOOD): GoalEarnings {
  const wood = Math.round(goal * WOOD_DROP_CHANCE);
  return { wood, packs: Math.floor(wood / packPrice), daysPerPack: Math.ceil(packPrice / wood) };
}

/**
 * `goalEarnings` as a sentence. No set name: during onboarding the player hasn't
 * met any set yet, and may have skipped the slide that explains packs. In two
 * parts, because the screen draws the log right before the word "Wood".
 */
export function goalEarningsParts({ wood, packs, daysPerPack }: GoalEarnings): { amount: string; rest: string } {
  const buys =
    packs > 0
      ? `${packs} ${packs === 1 ? 'pack' : 'packs'} of buildings`
      : `a pack of buildings every ${daysPerPack} days`;
  return { amount: `About ${wood.toLocaleString('en-US')}`, rest: `Wood a day, enough for ${buys}.` };
}

export function goalEarningsText(earnings: GoalEarnings): string {
  const { amount, rest } = goalEarningsParts(earnings);
  return `${amount} ${rest}`;
}

/** Returns null when the balance is too low; never lets it go negative. */
export function spend<T extends GameData>(s: T, cost: number): T | null {
  if (cost < 0 || s.balance < cost) return null;
  return { ...s, balance: s.balance - cost };
}

export function addCards<T extends GameData>(
  s: T,
  cards: readonly { item: { id: ItemId }; foil: boolean }[],
): T {
  const collection = { ...s.collection };
  for (const c of cards) {
    const prev = collection[c.item.id] ?? { count: 0, foil: 0 };
    // Path cards are bundles: one card is several tiles. `count` is what can be
    // placed (tiles); `foil` counts foil cards pulled.
    collection[c.item.id] = {
      count: prev.count + tilesPerCard(c.item.id),
      foil: prev.foil + (c.foil ? 1 : 0),
    };
  }
  return { ...s, collection, packsOpened: s.packsOpened + 1 };
}

export function placedCount(s: Pick<GameData, 'city'>, itemId: ItemId): number {
  return s.city.filter((p) => p.itemId === itemId).length;
}

/** Copies of an item that are owned but not standing in this city or any other. */
export function available(s: Pick<GameData, 'collection' | 'city' | 'placedElsewhere'>, itemId: ItemId): number {
  return (s.collection[itemId]?.count ?? 0) - placedCount(s, itemId) - (s.placedElsewhere[itemId] ?? 0);
}

// ── Recycling ────────────────────────────────────────────────────────────────

/** Spare cards of one item to hand in for Wood. Whole cards, also for paths. */
export interface RecyclePick {
  itemId: ItemId;
  cards: number;
}

type OwnedAndPlaced = Pick<GameData, 'collection' | 'city' | 'placedElsewhere'>;

/**
 * Whole cards of an item that can be recycled: not placed in any city, and beyond the copies the
 * player always keeps (one card, or every foil card if there are more). Must match `recycle_cards`.
 */
export function spareCards(s: OwnedAndPlaced, itemId: ItemId): number {
  const owned = s.collection[itemId];
  if (!owned || isFoilReward(itemId)) return 0;
  const tiles = tilesPerCard(itemId);
  const beyondKept = owned.count - Math.max(1, owned.foil) * tiles;
  return Math.max(0, Math.floor(Math.min(available(s, itemId), beyondKept) / tiles));
}

const sparePicks = (s: OwnedAndPlaced): RecyclePick[] =>
  (Object.keys(s.collection) as ItemId[])
    .map((itemId) => ({ itemId, cards: spareCards(s, itemId) }))
    .filter((p) => p.cards > 0);

/** All spare cards, of every set. */
export function spareTotal(s: OwnedAndPlaced): number {
  return sparePicks(s).reduce((n, p) => n + p.cards, 0);
}

/** Every common, uncommon and rare spare. Epics and legendaries are only ever picked by hand. */
export function quickPicks(s: OwnedAndPlaced): RecyclePick[] {
  return sparePicks(s).filter(({ itemId }) => {
    const rarity = getItem(itemId)?.rarity;
    return rarity === 'common' || rarity === 'uncommon' || rarity === 'rare';
  });
}

/** What the server pays for these cards. */
export function recycleWood(picks: readonly RecyclePick[]): number {
  return picks.reduce((wood, { itemId, cards }) => {
    const item = getItem(itemId);
    return item ? wood + cards * RECYCLE_WOOD[item.rarity] : wood;
  }, 0);
}

// ── Cities ───────────────────────────────────────────────────────────────────

/** The id of the city `city` holds (null before the first sync: the first city). */
export function activeCityOf(s: Pick<GameData, 'activeCityId' | 'cities'>): string | null {
  return s.activeCityId ?? s.cities[0]?.id ?? null;
}

/** Wood the next city costs when the player already has `count` (the first one is free). */
export const cityPrice = (count: number) => Math.max(0, count) * CITY_PRICE_STEP;

/** "<name>’s Town" for the first city, "Town N" for the others, unless renamed. */
export function cityDisplayName(cities: readonly CitySummary[], id: string | null, displayName: string): string {
  const i = id ? cities.findIndex((c) => c.id === id) : 0;
  const city = cities[i];
  if (city?.name) return city.name;
  return i <= 0 ? `${displayName}’s Town` : `Town ${i + 1}`;
}

/** Same tidy-up as display names, within the city-name bound. Null for an unusable name. */
export function cleanCityName(raw: string): string | null {
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (name.length === 0 || [...name].length > CITY_NAME_MAX) return null;
  return name;
}

const isInt = (v: unknown): v is number => Number.isInteger(v);

/**
 * A city's lawn from loose values (server JSON, a cache), with the same shape
 * checks as the server's `cities` table: every lot inside `LOT_MIN..LOT_MAX`,
 * the corner never right or below the starting one. Anything else reads as a
 * new city's lawn until the next sync corrects it.
 */
export function boundsFrom(x: unknown, y: unknown, w: unknown, h: unknown): Bounds {
  if (!isInt(x) || !isInt(y) || !isInt(w) || !isInt(h)) return { ...START_BOUNDS };
  const ok = (min: number, size: number) => min >= LOT_MIN && min <= 0 && size >= 1 && min + size <= LOT_MAX + 1;
  return ok(x, w) && ok(y, h) ? { x, y, w, h } : { ...START_BOUNDS };
}

/** The active city's lawn; a new city's before the first sync. */
export function boundsOf(s: Partial<Pick<GameData, 'cities' | 'activeCityId'>>): Bounds {
  const cities = s.cities ?? [];
  const id = activeCityOf({ cities, activeCityId: s.activeCityId ?? null });
  return cities.find((c) => c.id === id)?.bounds ?? START_BOUNDS;
}

export const inBounds = (b: Bounds, x: number, y: number) =>
  isInt(x) && isInt(y) && x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;

/** Row-major index of lot (x, y) inside `b` (only meaningful when `inBounds`). */
export const lotIndex = (b: Bounds, x: number, y: number) => (y - b.y) * b.w + (x - b.x);

/** The lot at row-major index `i` inside `b`. */
export const lotXY = (b: Bounds, i: number): [x: number, y: number] => [b.x + (i % b.w), b.y + Math.floor(i / b.w)];

/** Wood the city's next strip of land costs (same as the server's `expand_city`). */
export const expandPrice = (city: Pick<CitySummary, 'expansions'>) => (Math.max(0, city.expansions) + 1) * EXPAND_PRICE_STEP;

/** The lawn after buying a strip on `side`: north and west grow into lower coordinates. */
export function expandedBounds(b: Bounds, side: CitySide): Bounds {
  switch (side) {
    case 'north':
      return { ...b, y: b.y - EXPAND_LOTS, h: b.h + EXPAND_LOTS };
    case 'south':
      return { ...b, h: b.h + EXPAND_LOTS };
    case 'west':
      return { ...b, x: b.x - EXPAND_LOTS, w: b.w + EXPAND_LOTS };
    case 'east':
      return { ...b, w: b.w + EXPAND_LOTS };
  }
}

/** Whether a strip on `side` stays within `MAX_CITY_SIZE` (the server's `max_size` check). */
export function canExpand(city: Pick<CitySummary, 'bounds'>, side: CitySide): boolean {
  const size = side === 'east' || side === 'west' ? city.bounds.w : city.bounds.h;
  return size + EXPAND_LOTS <= MAX_CITY_SIZE;
}

export const CITY_SIDES: readonly CitySide[] = ['north', 'east', 'south', 'west'];

/** The sides a city can still buy a strip on (none: the Expand button hides). */
export const expandableSides = (city: Pick<CitySummary, 'bounds'>) => CITY_SIDES.filter((side) => canExpand(city, side));

/** The lots a strip on `side` adds: the part of `expandedBounds` outside `b`. */
export function expandStrip(b: Bounds, side: CitySide): Bounds {
  switch (side) {
    case 'north':
      return { x: b.x, y: b.y - EXPAND_LOTS, w: b.w, h: EXPAND_LOTS };
    case 'south':
      return { x: b.x, y: b.y + b.h, w: b.w, h: EXPAND_LOTS };
    case 'west':
      return { x: b.x - EXPAND_LOTS, y: b.y, w: EXPAND_LOTS, h: b.h };
    case 'east':
      return { x: b.x + b.w, y: b.y, w: EXPAND_LOTS, h: b.h };
  }
}

/** A strip's rows along the old edge, nearest first: they rise into place in this order. */
export function stripRows(b: Bounds, side: CitySide): Bounds[] {
  return Array.from({ length: EXPAND_LOTS }, (_, d) => {
    switch (side) {
      case 'north':
        return { x: b.x, y: b.y - 1 - d, w: b.w, h: 1 };
      case 'south':
        return { x: b.x, y: b.y + b.h + d, w: b.w, h: 1 };
      case 'west':
        return { x: b.x - 1 - d, y: b.y, w: 1, h: b.h };
      case 'east':
        return { x: b.x + b.w + d, y: b.y, w: 1, h: b.h };
    }
  });
}

/** "16 × 21": a lawn's size, lots across × lots deep. */
export const sizeLabel = (b: Pick<Bounds, 'w' | 'h'>) => `${b.w} × ${b.h}`;

/** The size to show after "lots built", only for a lawn that has grown (null for a new city's). */
export const grownSizeLabel = (b: Pick<Bounds, 'w' | 'h'>) =>
  b.w === START_GRID && b.h === START_GRID ? null : sizeLabel(b);

export const sameBounds = (a: Bounds, b: Bounds) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** The side whose strip turned `from` into `to`, if it was exactly one strip. */
export function grownSide(from: Bounds, to: Bounds): CitySide | null {
  return CITY_SIDES.find((side) => sameBounds(expandedBounds(from, side), to)) ?? null;
}

/** Lots a set of objects covers (multi-lot buildings count every lot). */
export const lotsCovered = (city: readonly Placed[]) => city.reduce((n, p) => n + cellsOf(p.itemId).length, 0);

function addCount(counts: Partial<Record<ItemId, number>>, itemId: ItemId, by: number) {
  const n = (counts[itemId] ?? 0) + by;
  if (n > 0) counts[itemId] = n;
  else delete counts[itemId];
}

/**
 * Makes `toId` the active city with `tiles` as its objects (cached, possibly
 * stale: the next sync corrects them). The outgoing city's objects join
 * `placedElsewhere` and the incoming ones leave it, so the pool stays shared.
 */
export function switchCity<T extends GameData>(s: T, toId: string, tiles: readonly Placed[]): T {
  if (toId === activeCityOf(s)) return s;
  const placedElsewhere = { ...s.placedElsewhere };
  for (const p of s.city) addCount(placedElsewhere, p.itemId, 1);
  for (const p of tiles) addCount(placedElsewhere, p.itemId, -1);
  return { ...s, activeCityId: toId, city: [...tiles], placedElsewhere };
}

/**
 * Empties a city (the server's clear_city): everything on it returns to the
 * shared pool. For an inactive city, `tiles` are its last-seen tiles, whose
 * copies leave `placedElsewhere`; without them the next refresh fixes the counts.
 */
export function clearCity<T extends GameData>(s: T, id: string, tiles: readonly Placed[] = []): T {
  const cities = s.cities.map((c) => (c.id === id ? { ...c, lots: 0 } : c));
  if (id === activeCityOf(s)) return { ...s, cities, city: [] };
  const placedElsewhere = { ...s.placedElsewhere };
  for (const p of tiles) addCount(placedElsewhere, p.itemId, -1);
  return { ...s, cities, placedElsewhere };
}

/** The object stored at exactly this anchor lot (not just covering it). */
export function tileAt(s: Pick<GameData, 'city'>, x: number, y: number): Placed | undefined {
  return s.city.find((p) => p.x === x && p.y === y);
}

/**
 * A city's objects plus, when known, which city they stand in: the rules then
 * use that city's lawn (`boundsOf`). Without `cities` they use a new city's.
 */
export type CityScope = Pick<GameData, 'city'> & Partial<Pick<GameData, 'cities' | 'activeCityId'>>;

/** Lot index (`lotIndex` inside `b`) → index in `city` of the object covering it, or -1. */
export function occupancy(city: readonly Placed[], b: Bounds = START_BOUNDS): Int16Array {
  const lots = new Int16Array(b.w * b.h).fill(-1);
  city.forEach((p, i) => {
    for (const [dx, dy] of cellsOf(p.itemId)) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (inBounds(b, x, y)) lots[lotIndex(b, x, y)] = i;
    }
  });
  return lots;
}

/**
 * The object covering lot (x, y), whichever of its cells that is. No bounds
 * check: objects only ever stand on the lawn, so this works on any city's lots.
 */
export function objectAt(s: Pick<GameData, 'city'>, x: number, y: number): Placed | undefined {
  for (const p of s.city) {
    for (const [dx, dy] of cellsOf(p.itemId)) {
      if (p.x + dx === x && p.y + dy === y) return p;
    }
  }
  return undefined;
}

/**
 * Whether `itemId` anchored at (x, y) lies fully on the lawn without covering
 * another object. `ignore` objects don't count (the ones being moved).
 */
export function fits(
  s: CityScope,
  itemId: ItemId,
  x: number,
  y: number,
  ignore: readonly Placed[] = [],
): boolean {
  return fitsIn(s.city, boundsOf(s), itemId, x, y, ignore);
}

function fitsIn(
  city: readonly Placed[],
  b: Bounds,
  itemId: ItemId,
  x: number,
  y: number,
  ignore: readonly Placed[],
): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  const lots = occupancy(city, b);
  for (const [dx, dy] of cellsOf(itemId)) {
    const cx = x + dx;
    const cy = y + dy;
    if (!inBounds(b, cx, cy)) return false;
    const owner = lots[lotIndex(b, cx, cy)];
    if (owner >= 0 && !ignore.includes(city[owner])) return false;
  }
  return true;
}

export function placeItem<T extends GameData>(
  s: T,
  itemId: ItemId,
  x: number,
  y: number,
): T | null {
  if (available(s, itemId) <= 0 || !fits(s, itemId, x, y)) return null;
  return { ...s, city: [...s.city, { itemId, x, y }] };
}

/**
 * Places `itemId` on each lot in order, skipping the ones `placeItem` refuses
 * (taken, off the lawn, or none left). `placed` lists the lots that took one.
 */
export function placeItems<T extends GameData>(
  s: T,
  itemId: ItemId,
  lots: readonly { x: number; y: number }[],
): { next: T; placed: { x: number; y: number }[] } {
  let next = s;
  const placed: { x: number; y: number }[] = [];
  for (const { x, y } of lots) {
    const after = placeItem(next, itemId, x, y);
    if (!after) continue;
    next = after;
    placed.push({ x, y });
  }
  return { next, placed };
}

/** Removes the object anchored at (x, y). */
export function removeAt<T extends GameData>(s: T, x: number, y: number): T | null {
  if (!tileAt(s, x, y)) return null;
  return { ...s, city: s.city.filter((p) => !(p.x === x && p.y === y)) };
}

/**
 * Moves the object anchored at (fx, fy) so its anchor lands on (tx, ty), if it
 * fits there (its own old lots don't count). When it doesn't, but an object
 * with the very same footprint is anchored at (tx, ty), the two swap places.
 * Same rule as the server's move_item. Null when nothing is anchored at the
 * source, both are the same lot, or neither works.
 */
export function moveItem<T extends GameData>(s: T, fx: number, fy: number, tx: number, ty: number): T | null {
  if (!inBounds(boundsOf(s), tx, ty) || (fx === tx && fy === ty)) return null;
  const from = tileAt(s, fx, fy);
  if (!from) return null;
  if (fits(s, from.itemId, tx, ty, [from])) {
    return { ...s, city: s.city.map((p) => (p === from ? { ...p, x: tx, y: ty } : p)) };
  }
  const to = tileAt(s, tx, ty);
  if (!to || !sameFootprint(from.itemId, to.itemId)) return null;
  return {
    ...s,
    city: s.city.map((p) => {
      if (p === from) return { ...p, x: tx, y: ty };
      if (p === to) return { ...p, x: fx, y: fy };
      return p;
    }),
  };
}

/**
 * Keeps the objects that fit, in order, dropping any that would leave the lawn
 * or cover an earlier one (they return to the inventory: "available" is owned
 * minus placed). For cities laid out before items had real footprints, and
 * caches that may not match their city's lawn.
 */
export function fitCity(city: readonly Placed[], b: Bounds = START_BOUNDS): Placed[] {
  const kept: Placed[] = [];
  for (const p of city) {
    if (fitsIn(kept, b, p.itemId, p.x, p.y, [])) kept.push(p);
  }
  return kept;
}

/**
 * A city change made locally that the server hasn't confirmed yet. `cityId`
 * null means the player's first city (changes queued before cities existed).
 */
export type CityOp = { cityId: string | null } & (
  | { op: 'place'; itemId: ItemId; x: number; y: number }
  | { op: 'remove'; x: number; y: number }
  | { op: 'move'; fx: number; fy: number; tx: number; ty: number }
);

/**
 * Re-applies queued city changes on top of a (server) state, in order. Changes
 * that no longer fit (tile taken, item not owned) are skipped, so the result is
 * always a valid city. Changes to other cities don't touch `city`, but their
 * placements still take a copy from the shared pool.
 */
export function applyCityOps<T extends GameData>(s: T, ops: readonly CityOp[]): T {
  let out = s;
  const active = activeCityOf(s);
  for (const o of ops) {
    if ((o.cityId ?? s.cities[0]?.id ?? null) !== active) {
      if (o.op === 'place' && available(out, o.itemId) > 0) {
        const placedElsewhere = { ...out.placedElsewhere };
        addCount(placedElsewhere, o.itemId, 1);
        out = { ...out, placedElsewhere };
      }
      continue;
    }
    const next =
      o.op === 'place'
        ? placeItem(out, o.itemId, o.x, o.y)
        : o.op === 'remove'
          ? removeAt(out, o.x, o.y)
          : moveItem(out, o.fx, o.fy, o.tx, o.ty);
    if (next) out = next;
  }
  return out;
}

/** The fields the daily step history (and each day's goal) is derived from. */
export type DayData = Pick<GameData, 'dateKey' | 'stepsToday' | 'history' | 'historyGoals' | 'goal'>;

/**
 * The goal `key` is judged against: today follows the current goal (a change
 * applies at once, even offline); a finished day keeps the goal it ended with,
 * or the current one when none was stored (caches and servers from before #24).
 */
export function goalOn(s: DayData, key: string): number {
  const goal = key === s.dateKey ? s.goal : (s.historyGoals[key] ?? s.goal);
  return Math.max(1, goal);
}

/** One calendar day: its steps and the goal it's judged against. */
export interface DayStat {
  key: string;
  steps: number;
  goal: number;
}

/** The last `days` calendar days ending today, oldest first. */
export function recentDays(s: DayData, today: Date, days = 7): DayStat[] {
  const out: DayStat[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = dayKey(d);
    out.push({ key, steps: key === s.dateKey ? s.stepsToday : (s.history[key] ?? 0), goal: goalOn(s, key) });
  }
  return out;
}

export interface WeekSummary {
  total: number;
  /** Rounded mean over every day passed in, including days with no steps. */
  average: number;
  /** Days that reached their own goal. */
  goalsHit: number;
  best: number;
}

export function weekSummary(week: Pick<DayStat, 'steps' | 'goal'>[]): WeekSummary {
  const total = week.reduce((a, d) => a + d.steps, 0);
  return {
    total,
    average: week.length ? Math.round(total / week.length) : 0,
    goalsHit: week.filter((d) => d.steps >= d.goal).length,
    best: week.reduce((a, d) => Math.max(a, d.steps), 0),
  };
}

/**
 * Consecutive days, ending today or yesterday, that reached the daily goal. Today
 * counts once it's reached; until then it doesn't break yesterday's run.
 * Each day is judged against its own goal (`goalOn`), so changing the goal never
 * ends or creates a streak after the fact.
 *
 * The phone holds 30 days, so a longer run up to yesterday comes from the server.
 * Today is always judged here: its latest steps and goal may not have been sent yet.
 */
export function streak(s: DayData & Pick<GameData, 'streakInfo'>, today: Date): number {
  const keyOf = (ago: number) => dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago));
  const reached = (key: string) => (key === s.dateKey ? s.stepsToday : (s.history[key] ?? 0)) >= goalOn(s, key);
  let before = 0;
  while (before < 366 && reached(keyOf(before + 1))) before++;
  const info = s.streakInfo;
  if (info?.lastDay === keyOf(0)) before = Math.max(before, info.days - 1);
  else if (info?.lastDay === keyOf(1)) before = Math.max(before, info.days);
  return before + (reached(keyOf(0)) ? 1 : 0);
}

/** Different items owned, out of what packs hold: foil rewards don't count ("39/39 collected", never 40). */
export function uniqueOwned(s: Pick<GameData, 'collection'>): number {
  return (Object.entries(s.collection) as [ItemId, Owned | undefined][]).filter(
    ([id, o]) => o && o.count > 0 && !isFoilReward(id),
  ).length;
}

/** Distinct items of `set` the player owns at least one card of ("8 of 13 collected"). */
export function collectedCount(s: Pick<GameData, 'collection'>, set: Pick<CardSet, 'items'>): number {
  return set.items.filter((i) => (s.collection[i.id]?.count ?? 0) > 0).length;
}

/**
 * The set page's "owned" badge ("×N"), or null when none is owned. N is `Owned.count`, what can
 * be placed: cards for buildings and props, tiles for paths (two Cobblestone cards read "×8").
 * The read-out says "tiles" for paths; foils get their own mark.
 */
export function ownedLabel(owned: Owned | undefined): string | null {
  const n = owned?.count ?? 0;
  return n > 0 ? `×${n}` : null;
}

/**
 * The set page's "In this set" order: owned items first, then missing ones, each rarest first.
 * A set lists its items common → legendary, so rarest first is that list reversed.
 */
export function ownedFirst<T extends Pick<ItemDef, 'id'>>(
  items: readonly T[],
  collection: GameData['collection'],
): T[] {
  const rarestFirst = [...items].reverse();
  const owned = (i: T) => (collection[i.id]?.count ?? 0) > 0;
  return [...rarestFirst.filter(owned), ...rarestFirst.filter((i) => !owned(i))];
}

/** What a screen reader says for a set page tile: "Ferris Wheel, legendary, owned, 1 foil". */
export function ownedA11yLabel(
  item: Pick<ItemDef, 'name' | 'rarity' | 'kind'>,
  owned: Owned | undefined,
): string {
  const n = owned?.count ?? 0;
  if (n <= 0) return `${item.name}, ${item.rarity}, not collected yet`;
  const parts = [item.name, item.rarity, 'owned'];
  if (item.kind === 'path') parts.push(n === 1 ? '1 tile' : `${n} tiles`);
  else if (n > 1) parts.push(`${n} cards`);
  const foils = owned?.foil ?? 0;
  if (foils > 0) parts.push(foils === 1 ? '1 foil' : `${foils} foils`);
  return parts.join(', ');
}

/** What a screen reader says for a City inventory tile: "Bakery, 2 by 1 lots, 3 left". */
export function inventoryA11yLabel(item: Pick<ItemDef, 'id' | 'name' | 'kind'>, free: number): string {
  const size = footprintLabel(item.id);
  const left = item.kind === 'path' ? `${free} ${free === 1 ? 'tile' : 'tiles'} left` : `${free} left`;
  return [item.name, size && (size.includes('×') ? `${size.replace('×', ' by ')} lots` : size), left].filter(Boolean).join(', ');
}

/** Every item of the set owned: the Shop banner and set page show a "Completed" tag. */
export function isSetComplete(s: Pick<GameData, 'collection'>, set: Pick<CardSet, 'items'>): boolean {
  return set.items.length > 0 && collectedCount(s, set) === set.items.length;
}

/** Different foils of `set` the player owns ("Foils 4 of 13"). */
export function foilCount(s: Pick<GameData, 'collection'>, set: Pick<CardSet, 'items'>): number {
  return set.items.filter((i) => (s.collection[i.id]?.foil ?? 0) > 0).length;
}

/**
 * The foil set is finished: the player owns its reward building. The server grants that with the
 * last missing foil, so owning it is the proof; a count of 13 alone isn't.
 */
export function isFoilComplete(s: Pick<GameData, 'collection'>, set: Pick<CardSet, 'reward'>): boolean {
  return (s.collection[set.reward.id]?.count ?? 0) > 0;
}

/** The one badge a set wears (a `GlowTag` variant): every foil outranks every item. */
export function setBadge(
  s: Pick<GameData, 'collection'>,
  set: Pick<CardSet, 'items' | 'reward'>,
): 'foil-complete' | 'completed' | null {
  if (isFoilComplete(s, set)) return 'foil-complete';
  return isSetComplete(s, set) ? 'completed' : null;
}

/** What a screen reader says for the set page's foil card. The building stays unnamed until it's won. */
export function foilSetA11yLabel(
  s: Pick<GameData, 'collection'>,
  set: Pick<CardSet, 'items' | 'reward'>,
): string {
  const foils = `${foilCount(s, set)} of ${set.items.length} foils`;
  if (!isFoilComplete(s, set)) return `Mystery building, locked, ${foils}`;
  return `${set.reward.name}, unlocked, ${foils}. ${set.reward.flavor}`;
}

/**
 * Buildings and props the player owns but hasn't put in any city yet: the
 * City tab's badge. Paths are left out (2–4 tiles per card would pin the badge
 * at 99+), and so are spare copies of something already standing somewhere, so
 * the badge clears once every kind of building is in town.
 */
export function notInTown(s: Pick<GameData, 'collection' | 'city' | 'placedElsewhere'>): number {
  let n = 0;
  for (const [id, owned] of Object.entries(s.collection) as [ItemId, Owned | undefined][]) {
    if (!owned || owned.count <= 0 || getItem(id)?.kind === 'path') continue;
    if (placedCount(s, id) + (s.placedElsewhere[id] ?? 0) === 0) n++;
  }
  return n;
}

/** What a pack's foils earned, from `buy_pack` (`toBuyFoil`). Already in the server's balance. */
export interface FoilPayout {
  /** Wood the pack's foils paid, without the reward's. */
  wood: number;
  /** The prize when this pack finished the foil set, else null. */
  reward: { itemId: ItemId; wood: number } | null;
}

/** What a just-opened pack changed in its set, for the summary ("NEW", "9/13 +2", "Set complete!"). */
export interface PackNews {
  /** Items the player had no copy of before this pack. */
  newIds: ReadonlySet<ItemId>;
  before: number;
  after: number;
  total: number;
  /** This pack finished the set. */
  completed: boolean;
  /** The set's Legendary meter before and after this pack (the summary's meter, #123). */
  pity: PackPity;
  /** Different foils of the set owned before and after this pack, and what its foils earned. */
  foil: FoilPayout & { before: number; after: number };
}

export function packNews(
  collectionBefore: GameData['collection'],
  cards: readonly { item: { id: ItemId }; foil: boolean }[],
  set: Pick<CardSet, 'items'>,
  pity: PackPity,
  payout: FoilPayout,
): PackNews {
  const newIds = new Set<ItemId>();
  for (const c of cards) {
    if ((collectionBefore[c.item.id]?.count ?? 0) <= 0) newIds.add(c.item.id);
  }
  const before = collectedCount({ collection: collectionBefore }, set);
  const after = before + set.items.filter((i) => newIds.has(i.id)).length;
  const total = set.items.length;
  const foilsBefore = foilCount({ collection: collectionBefore }, set);
  const newFoils = set.items.filter(
    (i) => (collectionBefore[i.id]?.foil ?? 0) <= 0 && cards.some((c) => c.foil && c.item.id === i.id),
  ).length;
  return {
    newIds,
    before,
    after,
    total,
    completed: total > 0 && before < total && after === total,
    pity,
    foil: { ...payout, before: foilsBefore, after: foilsBefore + newFoils },
  };
}

/** Today's steps reached the goal and today's celebration hasn't played yet. */
export function goalCelebrationDue(
  s: Pick<GameData, 'dateKey' | 'stepsToday' | 'goal'>,
  celebratedDay: string | null,
): boolean {
  return s.goal > 0 && s.stepsToday >= s.goal && celebratedDay !== s.dateKey;
}

/** Progress toward affording a pack of `price` Wood (the Home "Next pack" card). */
export function packProgress(balance: number, price: number): { ready: boolean; pct: number; stepsToGo: number } {
  const short = Math.max(0, price - balance);
  return {
    ready: short === 0,
    pct: price > 0 ? Math.min(1, Math.max(0, balance) / price) : 1,
    stepsToGo: stepsForWood(short),
  };
}

export function foilsOwned(s: Pick<GameData, 'collection'>): number {
  return Object.values(s.collection).reduce((a, o) => a + (o?.foil ?? 0), 0);
}

// ── Walkable network ─────────────────────────────────────────────────────────
// Paths auto-connect to walkable neighbours, and the same connections form the
// graph townsfolk (future NPCs) will walk along.

/** Neighbour bits for pathMask. Grid +x is screen down-right, +y is down-left. */
export const DIR = { N: 1, E: 2, S: 4, W: 8 } as const;

const STEPS: readonly [bit: number, dx: number, dy: number][] = [
  [DIR.N, 0, -1],
  [DIR.E, 1, 0],
  [DIR.S, 0, 1],
  [DIR.W, -1, 0],
];

function walkableAt(s: Pick<GameData, 'city'>, x: number, y: number): boolean {
  const t = objectAt(s, x, y);
  return !!t && isWalkable(t.itemId);
}

/** Which of the 4 neighbours of (x, y) are walkable, as DIR bits. */
export function pathMask(s: Pick<GameData, 'city'>, x: number, y: number): number {
  let mask = 0;
  for (const [bit, dx, dy] of STEPS) {
    if (walkableAt(s, x + dx, y + dy)) mask |= bit;
  }
  return mask;
}

export const tileKey = (x: number, y: number) => `${x},${y}`;

/** Adjacency list of walkable tiles ("x,y" → neighbouring "x,y" keys). */
export function walkGraph(s: Pick<GameData, 'city'>): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  for (const t of s.city) {
    if (!isWalkable(t.itemId)) continue;
    const next: string[] = [];
    for (const [, dx, dy] of STEPS) {
      if (walkableAt(s, t.x + dx, t.y + dy)) next.push(tileKey(t.x + dx, t.y + dy));
    }
    graph.set(tileKey(t.x, t.y), next);
  }
  return graph;
}

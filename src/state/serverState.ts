import { DEFAULT_AVATAR, isAvatarId } from '../data/avatars';
import { getItem, isFoilReward } from '../data/items';
import type { Rarity } from '../data/rarity';
import type { ItemId } from '../data/sets/types';
import type { PackCard } from '../logic/openPack';
import { cleanPity, pityBySet, type Pity, type PityBySet, type PityGuarantee } from '../logic/pity';
import { adoptStreak, rewardKey, toStreakInfo } from '../logic/streakRewards';
import { boundsFrom, sameBounds, type CitySummary, type FoilPayout, type GameData, type Owned, type Placed } from './gameLogic';
import type { ServerNotice } from './notifications';

/** Shape of `get_my_state()` from the database. */
export interface ServerState {
  profile: {
    display_name: string;
    step_goal: number;
    /** Older servers don't send it. */
    avatar_id?: string;
    balance: number;
    lifetime_steps: number;
    packs_opened: number;
    is_tester: boolean;
  } | null;
  /** day (YYYY-MM-DD) → steps */
  steps: Record<string, number>;
  /** day → the goal that day is judged against (same days as `steps`). Servers from before `daily_step_goal` don't send it. */
  step_goals?: Record<string, number>;
  inventory: Record<string, { count: number; foil: number }>;
  /** The tiles of one city: `city_id` (the requested one, or the first city). */
  city: { x: number; y: number; item_id: string }[];
  /** The player's cities. Servers from before multi_city don't send these three. */
  cities?: ServerCity[];
  city_id?: string | null;
  /** item id → copies placed across every city (the shared pool). */
  placed?: Record<string, number>;
  /** Newest 50, newest first. Servers from before the `notifications` migration don't send it. */
  notifications?: ServerNotice[];
  /** Read through `toStreakInfo`. Servers from before `streak_rewards` don't send it. */
  streak?: unknown;
  /** Legendary meter per active set. Servers from before `pack_pity` don't send it. */
  pity?: Record<string, ServerPity>;
}

/** One set's meter as `get_my_state` sends it. */
export interface ServerPity {
  since_legendary: number;
  since_epic: number;
}

/** `buy_pack`'s `pity`: the counts after this pack, and the guarantee that forced its last card. */
export interface ServerBuyPity extends ServerPity {
  guaranteed: 'legendary' | 'epic' | null;
}

/** `buy_pack`'s `foil`: Wood the pack's foils paid, and the prize if it finished the foil set. */
export interface ServerBuyFoil {
  wood: number;
  set_reward: { item_id: string; wood: number } | null;
}

/** One city as `get_my_state` and `create_city` send it. The lawn fields came with `city_expansion`. */
export interface ServerCity {
  id: string;
  name: string | null;
  position: number;
  lots: number;
  min_x?: number;
  min_y?: number;
  width?: number;
  height?: number;
  expansions?: number;
}

/** One card as returned by `buy_pack()`. */
export interface ServerCard {
  position: number;
  item_id: string;
  rarity: string;
  foil: boolean;
  /** Servers from before `foil_rewards` don't send it (their foils paid nothing). */
  foil_wood?: number;
}

/**
 * Replaces the local game data with the server's (the server is authoritative).
 * Ids the app doesn't know yet (e.g. a set added on the server before an app
 * update) are skipped rather than crashing the UI.
 */
export function applyServerState<T extends GameData>(
  s: T,
  server: ServerState,
  today: string,
  /**
   * True while today's local steps are still on their way to the server: steps
   * counted beyond the server's total for today are kept, so a refresh mid-walk
   * doesn't make the counter jump back. (Their Wood isn't known until the server
   * rolls it, so the balance is always the server's.)
   */
  keepUnsyncedSteps = false,
): T {
  const history: Record<string, number> = {};
  for (const [day, steps] of Object.entries(server.steps)) {
    if (day !== today && steps > 0) history[day] = steps;
  }
  // Today follows the profile goal (a pending local change wins, see keepLocalProfile);
  // the server's row for today catches up through update_profile's p_day.
  let historyGoals = s.historyGoals;
  if (server.step_goals) {
    historyGoals = {};
    for (const [day, goal] of Object.entries(server.step_goals)) {
      if (day in history && Number.isFinite(goal) && goal > 0) historyGoals[day] = goal;
    }
  }

  const collection: Partial<Record<ItemId, Owned>> = {};
  for (const [id, owned] of Object.entries(server.inventory)) {
    if (getItem(id as ItemId)) collection[id as ItemId] = { count: owned.count, foil: owned.foil };
  }

  const city = toPlaced(server.city);

  // A lawn that didn't change keeps its object: the City tab and its map treat
  // a new `bounds` as a lawn that changed (re-frame, end expand mode), and a
  // refresh comes with every live nudge.
  const cities = (server.cities ?? []).map((c) => {
    const next = toCitySummary(c);
    const prev = s.cities.find((o) => o.id === next.id)?.bounds;
    return prev && sameBounds(prev, next.bounds) ? { ...next, bounds: prev } : next;
  });
  // What stands in the other cities: every placed copy minus this city's own.
  const placedElsewhere: Partial<Record<ItemId, number>> = {};
  if (server.placed) {
    for (const [id, n] of Object.entries(server.placed)) {
      if (!getItem(id as ItemId)) continue;
      const here = city.filter((t) => t.itemId === id).length;
      if (n - here > 0) placedElsewhere[id as ItemId] = n - here;
    }
  }

  const streakInfo = toStreakInfo(server.streak);
  // The first this phone hears of the account's streak: its rewards were shown on another one.
  const streakSeen = streakInfo && !s.streakInfo ? streakInfo.rewards.map(rewardKey) : s.streakSeen;

  const p = server.profile;
  const serverToday = server.steps[today] ?? 0;
  const unsynced = keepUnsyncedSteps && s.dateKey === today ? Math.max(0, s.stepsToday - serverToday) : 0;
  return {
    ...s,
    dateKey: today,
    stepsToday: serverToday + unsynced,
    history,
    historyGoals,
    ...adoptStreak({ streakInfo: s.streakInfo, streakSeen }, streakInfo),
    collection,
    city,
    // An older server sends no meter: keep the cached one.
    pity: server.pity !== undefined ? toPityBySet(server.pity) : s.pity,
    // An older server knows one city only: keep what we have (nothing).
    ...(server.cities ? { cities, activeCityId: server.city_id ?? null, placedElsewhere } : {}),
    ...(p
      ? {
          balance: p.balance,
          goal: p.step_goal,
          displayName: p.display_name,
          avatarId: isAvatarId(p.avatar_id) ? p.avatar_id : DEFAULT_AVATAR,
          lifetimeSteps: p.lifetime_steps + unsynced,
          packsOpened: p.packs_opened,
        }
      : {}),
  };
}

/** A city from the server; a lawn it doesn't send (older servers) or that makes no sense reads as a new city's. */
export function toCitySummary(c: ServerCity): CitySummary {
  const expansions = Number.isInteger(c.expansions) && (c.expansions as number) >= 0 ? (c.expansions as number) : 0;
  return {
    id: c.id,
    name: c.name ?? null,
    position: c.position,
    lots: c.lots,
    bounds: boundsFrom(c.min_x, c.min_y, c.width, c.height),
    expansions,
  };
}

/** A city's tiles from the server, skipping items this build doesn't know. */
export function toPlaced(tiles: ServerState['city']): Placed[] {
  return tiles
    .filter((t) => getItem(t.item_id as ItemId))
    .map((t) => ({ itemId: t.item_id as ItemId, x: t.x, y: t.y }));
}

/** A Wood amount from the server, or null when it isn't one. */
const woodAmount = (raw: unknown): number | null =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? raw : null;

/** Turns server-rolled cards into the app's PackCard objects (already sorted). */
export function toPackCards(cards: ServerCard[]): PackCard[] {
  return [...cards]
    .sort((a, b) => a.position - b.position)
    .flatMap((c) => {
      const item = getItem(c.item_id as ItemId);
      if (!item) return [];
      return [
        {
          uid: `${c.position}-${c.item_id}`,
          item,
          rarity: c.rarity as Rarity,
          foil: c.foil,
          foilWood: c.foil ? (woodAmount(c.foil_wood) ?? 0) : 0,
        },
      ];
    });
}

/** `get_my_state`'s meters: broken counts read as 0 and are clamped, unknown sets dropped. */
export const toPityBySet = (raw: unknown): PityBySet => pityBySet(raw, ['since_legendary', 'since_epic']);

/** `buy_pack`'s `pity`, or null when the answer has none (the counts then follow from the cards). */
export function toBuyPity(raw: unknown): { after: Pity; guaranteed: PityGuarantee } | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  const g = p.guaranteed;
  return {
    after: cleanPity(p.since_legendary, p.since_epic),
    guaranteed: g === 'legendary' || g === 'epic' ? g : null,
  };
}

/**
 * `buy_pack`'s `foil`. Missing or broken parts (an older server, a building this build doesn't
 * ship) read as no Wood and no reward: the balance is the server's either way, and the next
 * `get_my_state` brings in a building this answer didn't name properly.
 */
export function toBuyFoil(raw: unknown): FoilPayout {
  if (typeof raw !== 'object' || raw === null) return { wood: 0, reward: null };
  const f = raw as Record<string, unknown>;
  return { wood: woodAmount(f.wood) ?? 0, reward: toFoilReward(f.set_reward) };
}

function toFoilReward(raw: unknown): FoilPayout['reward'] {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const itemId = r.item_id as ItemId;
  const wood = woodAmount(r.wood);
  return wood !== null && isFoilReward(itemId) ? { itemId, wood } : null;
}

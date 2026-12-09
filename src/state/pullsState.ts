import { getItem } from '../data/items';
import { RARITY_ORDER, type Rarity } from '../data/rarity';
import type { ItemId } from '../data/sets/types';

/**
 * One pulled card from `get_my_pulls()` (migration `pull_history`, #94): newest
 * pack first, then the order the cards came out of it.
 */
export interface PulledCard {
  openingId: string;
  /** When its pack was opened (ISO timestamp from the server). */
  openedAt: string;
  setId: string;
  itemId: ItemId;
  rarity: Rarity;
  foil: boolean;
  /** Its place in the pack (0 = first out). */
  position: number;
}

export interface PullPage {
  /** How many cards match on the server, dropped rows included: page by this, not by `rows.length`. */
  total: number;
  rows: PulledCard[];
}

function record(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function isRarity(v: unknown): v is Rarity {
  return typeof v === 'string' && (RARITY_ORDER as readonly string[]).includes(v);
}

function toCard(raw: unknown): PulledCard | null {
  const r = record(raw);
  const { opening_id, opened_at, set_id, item_id, rarity, foil, position } = r;
  if (typeof opening_id !== 'string' || opening_id === '') return null;
  if (typeof opened_at !== 'string' || Number.isNaN(Date.parse(opened_at))) return null;
  if (typeof set_id !== 'string' || set_id === '') return null;
  // A card from a set this build doesn't ship yet has no art or name to show.
  if (typeof item_id !== 'string' || !getItem(item_id as ItemId)) return null;
  if (!isRarity(rarity) || typeof foil !== 'boolean') return null;
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) return null;
  return { openingId: opening_id, openedAt: opened_at, setId: set_id, itemId: item_id as ItemId, rarity, foil, position };
}

/**
 * Turns the server's JSON into a `PullPage`. Tolerant on purpose, like
 * `toPlayerStats`: a malformed row or an unknown item is dropped, a bad `total`
 * is 0, and nothing here throws.
 */
export function toPullPage(raw: unknown): PullPage {
  const s = record(raw);
  const total = typeof s.total === 'number' && Number.isFinite(s.total) && s.total > 0 ? Math.floor(s.total) : 0;
  const rows = (Array.isArray(s.rows) ? s.rows : []).flatMap((r) => {
    const card = toCard(r);
    return card ? [card] : [];
  });
  return { total, rows };
}

/** Pages needed for `total` cards at `size` per page; 0 when there are none. */
export function pageCount(total: number, size: number): number {
  if (!(total > 0) || !(size > 0)) return 0;
  return Math.ceil(total / size);
}

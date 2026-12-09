import { getItem } from '../data/items';
import { RARITY_LABEL } from '../data/rarity';
import { PLAYABLE_SETS, getListing } from '../data/sets';
import type { PulledCard } from '../state/pullsState';
import { pageCount } from '../state/pullsState';

/**
 * When a pack was opened, for the pull history table: `date` and `time` for
 * the two lines of its cell, `spoken` for the row's read-out. The year joins
 * the date only when it isn't this year. Date and time are formatted apart and
 * joined with a comma: asked for both at once, newer ICU versions write
 * "6 December at 14:32", which reads oddly before the item's name.
 */
export function pullWhen(iso: string, now: Date, locale?: string) {
  const at = new Date(iso);
  const year = at.getFullYear() === now.getFullYear() ? {} : ({ year: 'numeric' } as const);
  const date = at.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...year });
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const long = at.toLocaleDateString(locale, { day: 'numeric', month: 'long', ...year });
  return { date, time, spoken: `${long}, ${time}` };
}

/** The set's display name; an id this build doesn't list stays readable as itself. */
export function setName(setId: string): string {
  return getListing(setId)?.name ?? setId;
}

/** One sentence per row: "6 December, 14:32: Ferris Wheel, legendary, foil, Neon Harbor". */
export function pullRowLabel(card: PulledCard, now: Date, locale?: string): string {
  const name = getItem(card.itemId)?.name ?? card.itemId;
  const parts = [name, RARITY_LABEL[card.rarity].toLowerCase(), ...(card.foil ? ['foil'] : []), setName(card.setId)];
  return `${pullWhen(card.openedAt, now, locale).spoken}: ${parts.join(', ')}`;
}

/** Whether row `i` is the first card of a pack that follows another one (a divider goes above it). */
export function startsPack(rows: readonly PulledCard[], i: number): boolean {
  return i > 0 && i < rows.length && rows[i].openingId !== rows[i - 1].openingId;
}

/** The set filter from `/pulls?set=<id>`: a playable set's id, else null (All). */
export function pullsFilterFrom(param: unknown): string | null {
  const id = Array.isArray(param) ? param[0] : param;
  return typeof id === 'string' && PLAYABLE_SETS.some((s) => s.id === id) ? id : null;
}

/**
 * Keeps a 0-based page inside the pages `total` cards fill (page 0 when there
 * are none), e.g. after a refresh finds fewer cards than before.
 */
export function clampPage(page: number, total: number, size: number): number {
  const last = Math.max(0, pageCount(total, size) - 1);
  return Math.min(Math.max(0, Math.floor(page)), last);
}

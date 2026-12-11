import { CARDS_PER_PACK, RARITY_WEIGHTS, rarityTier, type Rarity } from '../data/rarity';
import { PLAYABLE_SETS } from '../data/sets';

/**
 * The Legendary meter's rules. Must match the server's `game_config`
 * (`pity_soft_start`, `pity_hard`, `pity_soft_step`, `epic_floor`, migration
 * `pack_pity`): the server rolls, these only explain the odds to the player.
 */
export const PITY = { softStart: 8, hard: 12, softStep: 0.03, epicFloor: 5 } as const;

/** Packs of one set opened since its last Legendary / its last Epic or better (capped at `hard` / `epicFloor`). */
export interface Pity {
  sinceLegendary: number;
  sinceEpic: number;
}

/** Per set id; a set missing here has never been bought (all zeros). */
export type PityBySet = Partial<Record<string, Pity>>;

/** The guarantee that forced a pack's last card, if any. */
export type PityGuarantee = 'legendary' | 'epic' | null;

/** What one pack did to its set's meter (the pack summary, #123). */
export interface PackPity {
  before: Pity;
  after: Pity;
  guaranteed: PityGuarantee;
}

export const NO_PITY: Readonly<Pity> = Object.freeze({ sinceLegendary: 0, sinceEpic: 0 });

const PITY_SET_IDS = new Set(PLAYABLE_SETS.map((s) => s.id));

/** A set this build can show a meter for. */
export const isPitySet = (id: string) => PITY_SET_IDS.has(id);

const clampCount = (v: unknown, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0;

/** Counts from the server or the cache: non-numbers read as 0, the rest clamped to the server's caps. */
export function cleanPity(sinceLegendary: unknown, sinceEpic: unknown): Pity {
  return { sinceLegendary: clampCount(sinceLegendary, PITY.hard), sinceEpic: clampCount(sinceEpic, PITY.epicFloor) };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Meters per set from the server (`keys` = its snake_case names) or the cache.
 * Broken counts read as 0 (`cleanPity`); sets this build doesn't ship are dropped.
 */
export function pityBySet(raw: unknown, keys: readonly [legendary: string, epic: string] = ['sinceLegendary', 'sinceEpic']): PityBySet {
  const out: PityBySet = {};
  if (!isObj(raw)) return out;
  for (const [setId, p] of Object.entries(raw)) {
    if (isPitySet(setId) && isObj(p)) out[setId] = cleanPity(p[keys[0]], p[keys[1]]);
  }
  return out;
}

export const pityOf = (bySet: PityBySet, setId: string): Pity => bySet[setId] ?? NO_PITY;

/**
 * Each card's Legendary chance in the next pack. The server first rolls the
 * boost for a forced Legendary, and a card that misses rolls normally, so the
 * chance is boost + (1 − boost) × the base 2%. The boost stops growing at `hard`,
 * where the counts are capped.
 */
export function legendaryCardChance(since: number): number {
  const n = since + 1;
  const boost = n >= PITY.softStart ? PITY.softStep * (Math.min(n, PITY.hard) - PITY.softStart + 1) : 0;
  return boost + (1 - boost) * RARITY_WEIGHTS.legendary;
}

/** Chance the next pack holds at least one Legendary (1 once the hard pity is due). */
export function legendaryPackChance(since: number): number {
  if (since + 1 >= PITY.hard) return 1;
  return 1 - (1 - legendaryCardChance(since)) ** CARDS_PER_PACK;
}

/** Packs until a Legendary is certain, counting the next one (1 = the next pack). */
export const packsToGuarantee = (since: number) => Math.max(1, PITY.hard - since);

/** The next pack has boosted Legendary odds. */
export const inSoftPity = (since: number) => since + 1 >= PITY.softStart;

/** What the next pack is sure to hold. A due Legendary wins: it's also Epic or better. */
export function nextPackGuarantee({ sinceLegendary, sinceEpic }: Pity): PityGuarantee {
  if (sinceLegendary + 1 >= PITY.hard) return 'legendary';
  if (sinceEpic + 1 >= PITY.epicFloor) return 'epic';
  return null;
}

/** The counts after a pack with these rarities: the server's rule (`buy_pack`'s `pity`). */
export function advancePity(before: Pity, rarities: readonly Rarity[]): Pity {
  const best = Math.max(-1, ...rarities.map(rarityTier));
  return {
    sinceLegendary: best >= rarityTier('legendary') ? 0 : Math.min(before.sinceLegendary + 1, PITY.hard),
    sinceEpic: best >= rarityTier('epic') ? 0 : Math.min(before.sinceEpic + 1, PITY.epicFloor),
  };
}

/**
 * A pack's effect on its set's meter. The server's answer wins; without one
 * (an answer that lacks `pity`) the counts follow from the pack's cards.
 */
export function packPity(
  before: Pity,
  rarities: readonly Rarity[],
  answer: { after: Pity; guaranteed: PityGuarantee } | null,
): PackPity {
  return answer ? { before, ...answer } : { before, after: advancePity(before, rarities), guaranteed: null };
}

const packs = (n: number) => `${n} ${n === 1 ? 'pack' : 'packs'}`;

/** One sentence for screen readers: "Legendary meter: 7 of 12 packs. Odds rising. Guaranteed within 5 packs." */
export function pityA11yLabel(pity: Pity): string {
  const { sinceLegendary: since } = pity;
  const parts = [`Legendary meter: ${since} of ${packs(PITY.hard)}.`];
  const next = nextPackGuarantee(pity);
  if (next === 'legendary') {
    parts.push('Legendary guaranteed in the next pack.');
  } else {
    if (inSoftPity(since)) parts.push('Odds rising.');
    parts.push(`Guaranteed within ${packs(packsToGuarantee(since))}.`);
    if (next === 'epic') parts.push('Epic or better guaranteed in the next pack.');
  }
  return parts.join(' ');
}

/** "34%" / "22.4%": a chance (0..1) as a percentage, trailing ".0" dropped. */
export function pctLabel(chance: number, digits = 0): string {
  return `${Number((chance * 100).toFixed(digits))}%`;
}

/**
 * The set page meter's headline. `legendaryName` is the set's Legendary item;
 * `owned` says the player already has one, so the next is "another".
 */
export function pityHeadline(pity: Pity, legendaryName: string, owned: boolean): string {
  const since = pity.sinceLegendary;
  if (nextPackGuarantee(pity) === 'legendary') return 'Guaranteed in your next pack';
  if (inSoftPity(since)) return `Odds rising: ${pctLabel(legendaryPackChance(since))} next pack`;
  return `${owned ? 'Another ' : ''}${legendaryName} within ${packs(packsToGuarantee(since))}`;
}

/** The meter's second line. A due Legendary also counts: it's Epic or better. */
export function epicLine(pity: Pity): string {
  if (nextPackGuarantee(pity)) return 'Epic or better guaranteed next pack';
  return `Epic or better within ${packs(Math.max(1, PITY.epicFloor - pity.sinceEpic))}`;
}

/** The Shop card's hint: odds rising, or a Legendary sure in the next pack. */
export function shopPityTag(pity: Pity): 'soon' | 'guaranteed' | null {
  if (nextPackGuarantee(pity) === 'legendary') return 'guaranteed';
  return inSoftPity(pity.sinceLegendary) ? 'soon' : null;
}

/** How the pack summary's meter tells this pack's story (#123). */
export interface SummaryPity {
  /** Counts the meter steps through, one pip each, starting from `before.sinceLegendary`. */
  steps: number[];
  /** A Legendary was in the pack: after the last step the meter drains to 0 with a gold sweep. */
  drains: boolean;
  /** The count the meter rests at. */
  end: number;
  line: string;
  /** `legendary`: the pack's Legendary, gold. `epic`: the Epic floor, a quieter line. `soft`: the plain caption. */
  tone: 'legendary' | 'epic' | 'soft';
}

/**
 * What one pack did to the meter, as the summary shows it. A Legendary lights
 * its own pack's pip (the star when the guarantee paid) before the meter drains.
 * Otherwise the meter steps up to the new count: one pip normally, more when the
 * cached `before` was behind the server, none when it was ahead.
 */
export function summaryPity({ before, after, guaranteed }: PackPity): SummaryPity {
  const from = before.sinceLegendary;
  const to = after.sinceLegendary;
  if (to === 0) {
    const n = Math.min(from + 1, PITY.hard);
    return {
      steps: [n],
      drains: true,
      end: 0,
      line: guaranteed === 'legendary' ? 'Your meter paid off' : `Lucky! Found in pack ${n}`,
      tone: 'legendary',
    };
  }
  const steps = Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i + 1);
  if (guaranteed === 'epic') return { steps, drains: false, end: to, line: 'Your meter guaranteed an Epic', tone: 'epic' };
  let line: string;
  if (nextPackGuarantee(after) === 'legendary') line = 'Legendary guaranteed next pack';
  else if (inSoftPity(to)) line = `Odds rising: ${pctLabel(legendaryPackChance(to))} next pack`;
  else line = `Legendary within ${packs(packsToGuarantee(to))}`;
  return { steps, drains: false, end: to, line, tone: 'soft' };
}

import { getItem } from '../data/items';
import { PLAYABLE_SETS, cheapestListing, getListing } from '../data/sets';
import type { ItemId } from '../data/sets/types';
import {
  available,
  boundsOf,
  fits,
  goalCelebrationDue,
  lotXY,
  spareTotal,
  stepsForWood,
  type Placed,
} from '../state/gameLogic';
import type { useGameStore } from '../state/useGameStore';
import { accountKind } from './accountKind';
import { streakCard } from './streakRewards';

/**
 * Gets an e2e test player ready in one step, for the dev-only `dev/setup` screen (#247).
 * A recipe is words separated by spaces, in any order, always run in this one:
 * `fresh packs=<set>,<set> built=1 spares=1 wood=<n>`.
 */
export interface Recipe {
  /** Reset the player first. */
  fresh: boolean;
  /** Set ids to buy one pack of each, in this order. */
  packs: string[];
  /** A building or prop stands in the active city. */
  built: boolean;
  /** At least one spare card to recycle. */
  spares: boolean;
  /** At least this much Wood left at the end. */
  wood: number;
}

export type ParsedRecipe = { ok: true; recipe: Recipe } | { ok: false; error: string };

/** Kept under what one day of steps can pay for (60,000 steps, about 6,000 Wood). */
const MAX_WOOD = 5000;

export function parseRecipe(text: string, setIds: readonly string[] = PLAYABLE_SETS.map((s) => s.id)): ParsedRecipe {
  const recipe: Recipe = { fresh: false, packs: [], built: false, spares: false, wood: 0 };
  const bad = (error: string): ParsedRecipe => ({ ok: false, error });
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return bad('The recipe is empty');
  const seen = new Set<string>();
  for (const word of words) {
    const [key, value, extra] = word.split('=');
    if (seen.has(key)) return bad(`"${key}" is in the recipe twice`);
    seen.add(key);
    if (extra !== undefined) return bad(`Can't read "${word}"`);
    if (key === 'fresh') {
      if (value !== undefined) return bad('"fresh" takes no value');
      recipe.fresh = true;
    } else if (key === 'built' || key === 'spares') {
      if (value !== '1') return bad(`"${key}" must be ${key}=1`);
      recipe[key] = true;
    } else if (key === 'packs') {
      const packs = (value ?? '').split(',');
      const unknown = packs.find((id) => !setIds.includes(id));
      if (unknown !== undefined) return bad(`Unknown set "${unknown}"`);
      recipe.packs = packs;
    } else if (key === 'wood') {
      const wood = /^\d+$/.test(value ?? '') ? Number(value) : 0;
      if (wood < 1 || wood > MAX_WOOD) return bad(`"wood" must be a number from 1 to ${MAX_WOOD}`);
      recipe.wood = wood;
    } else {
      return bad(`Unknown word "${word}"`);
    }
  }
  return { ok: true, recipe };
}

/** Where a building goes first: the map's centre, which `08-city-top-view` looks at. */
const CENTRE = { x: 7, y: 7 };
/** Two Cozy Downtown packs nearly always give a spare, and one a building or prop. */
const MAX_EXTRA_PACKS = 6;
const POLL_MS = 100;
/** The step sync goes out after 1.2 s. When it takes longer than this, a connect sends the steps again. */
const WOOD_TIMEOUT_MS = 5000;
const CONFIRM_TRIES = 5;
const CONFIRM_WAIT_MS = 500;

/** The store, with `clearPack` for the one thing no action does: forgetting the pack bought last. */
export interface SetupStore {
  getState: () => Pick<
    ReturnType<typeof useGameStore.getState>,
    | 'cloud'
    | 'accountEmail'
    | 'accountId'
    | 'balance'
    | 'dateKey'
    | 'stepsToday'
    | 'goal'
    | 'goalCelebratedDay'
    | 'history'
    | 'historyGoals'
    | 'streakInfo'
    | 'streakSeen'
    | 'streakShownDay'
    | 'collection'
    | 'city'
    | 'cities'
    | 'activeCityId'
    | 'placedElsewhere'
    | 'packsOpened'
    | 'pendingCity'
    | 'connect'
    | 'reset'
    | 'addSteps'
    | 'buyPack'
    | 'placeItem'
    | 'dismissHaul'
    | 'markGoalCelebrated'
    | 'markStreakShown'
  >;
  clearPack: () => void;
  wait: (ms: number) => Promise<void>;
}

type State = ReturnType<SetupStore['getState']>;

/** Why the player isn't ready; the screen shows the message. */
class SetupError extends Error {}

/** The first free lot for an item, the centre before any other. */
function lotFor(s: State, itemId: ItemId): { x: number; y: number } | null {
  if (fits(s, itemId, CENTRE.x, CENTRE.y)) return CENTRE;
  const b = boundsOf(s);
  for (let i = 0; i < b.w * b.h; i++) {
    const [x, y] = lotXY(b, i);
    if (fits(s, itemId, x, y)) return { x, y };
  }
  return null;
}

const isObject = (itemId: ItemId) => getItem(itemId)?.kind !== 'path';

/**
 * Runs a recipe with the store's own actions. Resolves to null once the server has confirmed
 * everything, else to the reason it stopped. Changes nothing for an email account.
 */
export async function runSetup(
  recipe: Recipe,
  store: SetupStore,
  onStep: (step: string) => void = () => {},
): Promise<string | null> {
  const get = store.getState;
  let owner: string | null = null;

  /** Online as the guest it started with: a connect can end in another account (#216). */
  const online = async () => {
    if (get().cloud !== 'online') await get().connect();
    const kind = accountKind(get().cloud, get().accountEmail);
    if (kind === null) throw new SetupError('Offline: can’t reach the game server');
    if (kind === 'email') throw new SetupError('Signed in to an email account: only a guest can be set up');
    owner ??= get().accountId;
    if (get().accountId !== owner) throw new SetupError('The account changed during the setup');
  };

  /** Right after a change, in the same tick, so a popup it makes due never opens. */
  const closePopups = () => {
    get().dismissHaul();
    if (goalCelebrationDue(get(), get().goalCelebratedDay)) get().markGoalCelebrated();
    const card = streakCard(get());
    if (card) get().markStreakShown(card);
  };

  const ensureWood = async (target: number) => {
    while (get().balance < target) {
      onStep(`Walking for ${target} Wood`);
      await online();
      const before = get().balance;
      // Far enough above the average that one round is practically always enough.
      get().addSteps(Math.ceil(stepsForWood(target - before) * 1.25) + 500);
      closePopups();
      for (let ms = 0; get().balance === before && ms < WOOD_TIMEOUT_MS; ms += POLL_MS) {
        if (get().cloud === 'offline') break;
        await store.wait(POLL_MS);
      }
      if (get().balance > before) continue;
      // Sends today's steps again: a sync can get lost while the app reconnects.
      await get().connect();
      await online();
      if (get().balance <= before) throw new SetupError('No Wood for new steps: today’s step cap is reached');
    }
  };

  const buy = async (setId: string) => {
    onStep(`Buying a ${setId} pack`);
    await online();
    const result = await get().buyPack(setId);
    // `delivered_late`: only the answer was lost, the cards are there.
    if (!result.ok && result.reason !== 'delivered_late') {
      throw new SetupError(`Couldn’t buy a ${setId} pack: ${result.reason}`);
    }
  };

  /** Buys the cheapest packs until `done`: which cards come out is up to the server. */
  const buyUntil = async (done: () => boolean, what: string) => {
    const listing = cheapestListing();
    for (let n = 0; !done(); n++) {
      if (!listing || n === MAX_EXTRA_PACKS) throw new SetupError(`No ${what} in ${n} packs`);
      await ensureWood(listing.price);
      await buy(listing.id);
    }
  };

  const build = async (): Promise<Placed> => {
    const inHand = () => (Object.keys(get().collection) as ItemId[]).find((id) => isObject(id) && available(get(), id) > 0);
    await buyUntil(() => !!inHand(), 'building or prop');
    onStep('Building');
    await online();
    const itemId = inHand()!;
    const lot = lotFor(get(), itemId);
    if (!lot || !get().placeItem(itemId, lot.x, lot.y)) throw new SetupError(`No room in the city for ${itemId}`);
    return { itemId, ...lot };
  };

  /** Downloads the server's state until it holds what this run changed. */
  const confirm = async (packs: number, placed: Placed | null) => {
    onStep('Checking with the server');
    const there = () => {
      const s = get();
      return (
        s.pendingCity.length === 0 &&
        s.packsOpened >= packs &&
        s.balance >= recipe.wood &&
        (!placed || s.city.some((p) => p.itemId === placed.itemId && p.x === placed.x && p.y === placed.y))
      );
    };
    for (let n = 0; n < CONFIRM_TRIES; n++) {
      if (n > 0) await store.wait(CONFIRM_WAIT_MS);
      // A connect opens the Wood popup for steps credited since the last one.
      closePopups();
      await get().connect();
      await online();
      if (there()) return;
    }
    throw new SetupError('The server doesn’t have every change');
  };

  try {
    onStep('Connecting');
    // Always, even when online: coming to the front starts a connect too, and this joins it.
    await get().connect();
    await online();

    if (recipe.fresh) {
      onStep('Resetting');
      const result = await get().reset();
      if (result !== 'done') throw new SetupError(`Couldn’t reset: ${result}`);
    }
    if (recipe.packs.length > 0) {
      // One walk for the packs and the Wood to keep: each one waits for a step sync.
      const cost = recipe.packs.reduce((sum, id) => sum + (getListing(id)?.price ?? 0), 0);
      await ensureWood(cost + recipe.wood);
      for (const id of recipe.packs) await buy(id);
    }
    const placed = recipe.built && !get().city.some((p) => isObject(p.itemId)) ? await build() : null;
    if (recipe.spares) await buyUntil(() => spareTotal(get()) > 0, 'spare card');
    if (recipe.wood > 0) await ensureWood(recipe.wood);

    await confirm(get().packsOpened, placed);
    return null;
  } catch (e) {
    return e instanceof SetupError ? e.message : `Unexpected error: ${String(e)}`;
  } finally {
    // No owner: it stopped before touching anything, maybe on a real player's account.
    if (owner) {
      store.clearPack();
      closePopups();
    }
  }
}

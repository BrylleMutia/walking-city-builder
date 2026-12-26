import { PLAYABLE_SETS } from '../data/sets';
import type { ItemId } from '../data/sets/types';
import * as G from '../state/gameLogic';
import { streakCard } from './streakRewards';
import { parseRecipe, runSetup, type Recipe, type SetupStore } from './testSetup';

const EMPTY: Recipe = { fresh: false, packs: [], built: false, spares: false, wood: 0 };

describe('parseRecipe', () => {
  const error = (text: string) => {
    const parsed = parseRecipe(text);
    return parsed.ok ? null : parsed.error;
  };

  it('reads every part, in any order and with extra spaces', () => {
    expect(parseRecipe('  wood=1100 packs=cozy-downtown,cozy-downtown,neon-harbor   fresh spares=1 built=1 ')).toEqual({
      ok: true,
      recipe: {
        fresh: true,
        packs: ['cozy-downtown', 'cozy-downtown', 'neon-harbor'],
        built: true,
        spares: true,
        wood: 1100,
      },
    });
  });

  it('leaves out what is not asked for', () => {
    expect(parseRecipe('fresh')).toEqual({ ok: true, recipe: { ...EMPTY, fresh: true } });
  });

  it('knows every playable set', () => {
    const ids = PLAYABLE_SETS.map((s) => s.id);
    expect(parseRecipe(`packs=${ids.join(',')}`)).toEqual({ ok: true, recipe: { ...EMPTY, packs: ids } });
  });

  it.each([
    ['', 'The recipe is empty'],
    ['   ', 'The recipe is empty'],
    ['packs=atlantis', 'Unknown set "atlantis"'],
    ['packs=cozy-downtown,', 'Unknown set ""'],
    ['packs', 'Unknown set ""'],
    ['wood=1100 wood=5', '"wood" is in the recipe twice'],
    ['coins=5', 'Unknown word "coins=5"'],
    ['Fresh', 'Unknown word "Fresh"'],
    ['fresh=0', '"fresh" takes no value'],
    ['built=2', '"built" must be built=1'],
    ['spares', '"spares" must be spares=1'],
    ['wood=1=2', 'Can\'t read "wood=1=2"'],
  ])('refuses %j', (text, message) => {
    expect(error(text)).toBe(message);
  });

  it.each(['wood', 'wood=', 'wood=0', 'wood=-5', 'wood=1.5', 'wood=1e3', 'wood=lots', 'wood=5001'])(
    'refuses %j as an amount of Wood',
    (text) => {
      expect(error(text)).toMatch(/from 1 to 5000/);
    },
  );
});

/** What each bought pack holds, in order; the last one repeats. */
type Packs = ItemId[][];
const PATHS: ItemId[] = ['cobblestone-street', 'brick-sidewalk', 'pocket-lawn'];

/** A fake store: the real rules, a "server" that pays 1 Wood per 10 steps, and a log of the calls. */
function fakeStore(
  start: Partial<ReturnType<SetupStore['getState']>> = {},
  opts: { packs?: Packs; stepCap?: number; offline?: boolean; rejectBuild?: boolean; accountAfterBuy?: string } = {},
) {
  const calls: string[] = [];
  const packs = opts.packs ?? [['lamp-post', 'cobblestone-street']];
  let credited = 0;
  let haul = 0;
  let bought = 0;
  let packShown = false;
  const popups = { wood: false, seen: false };
  const cap = opts.stepCap ?? 60_000;
  const set = (patch: object) => {
    state = { ...state, ...patch };
  };
  const sync = () => {
    const now = Math.min(cap, state.stepsToday);
    const steps = Math.max(0, now - credited);
    credited = Math.max(credited, now);
    haul += steps;
    set({ balance: state.balance + Math.floor(steps / 10) });
  };
  let unsynced = false;
  let state: ReturnType<SetupStore['getState']> & G.GameData = {
    ...G.initialData('2026-12-24'),
    goalCelebratedDay: null,
    cloud: 'online',
    accountEmail: null,
    accountId: 'guest-1',
    pendingCity: [],
    connect: async () => {
      calls.push('connect');
      if (opts.offline) return set({ cloud: 'offline' });
      if (unsynced) sync();
      unsynced = false;
      if (haul >= G.HAUL_MIN_STEPS) popups.wood = true;
      if (opts.rejectBuild) set({ city: [] });
      set({ cloud: 'online' });
    },
    reset: async () => {
      calls.push('reset');
      credited = 0;
      set({ ...G.initialData('2026-12-24'), goalCelebratedDay: null });
      return 'done';
    },
    addSteps: (n) => {
      calls.push('steps');
      set(G.addSteps(state, n, state.dateKey));
      unsynced = true;
    },
    buyPack: async (setId) => {
      calls.push(`buy ${setId}`);
      const price = setId === 'cozy-downtown' ? 300 : 500;
      if (state.balance < price) return { ok: false, reason: 'insufficient_wood' };
      const collection = { ...state.collection };
      for (const id of packs[Math.min(bought, packs.length - 1)]) {
        const tiles = PATHS.includes(id) ? 4 : 1;
        collection[id] = { count: (collection[id]?.count ?? 0) + tiles, foil: 0 };
      }
      bought++;
      packShown = true;
      set({ balance: state.balance - price, collection, packsOpened: state.packsOpened + 1 });
      if (opts.accountAfterBuy) set({ accountId: opts.accountAfterBuy });
      return { ok: true };
    },
    placeItem: (itemId, x, y) => {
      calls.push(`place ${itemId} ${x},${y}`);
      const next = G.placeItem(state, itemId, x, y);
      if (next) set(next);
      return !!next;
    },
    dismissHaul: () => {
      haul = 0;
      popups.wood = false;
    },
    markGoalCelebrated: () => set({ goalCelebratedDay: state.dateKey }),
    markStreakShown: (card) => set({ streakSeen: [...state.streakSeen, ...card.keys], streakShownDay: card.day }),
    ...start,
  };
  const store: SetupStore = {
    getState: () => state,
    clearPack: () => {
      packShown = false;
    },
    // The step sync answers while the setup waits.
    wait: async () => {
      // Still due when the app gets to render: the player would have seen a popup.
      if (popups.wood || G.goalCelebrationDue(state, state.goalCelebratedDay) || streakCard(state)) popups.seen = true;
      if (unsynced && !opts.offline) sync();
      unsynced = false;
    },
  };
  return { store, calls, popups, state: () => state, packShown: () => packShown };
}

const recipe = (r: Partial<Recipe>): Recipe => ({ ...EMPTY, ...r });
/** The calls that change something. */
const changes = (calls: string[]) => calls.filter((c) => c !== 'connect');

describe('runSetup', () => {
  it('runs every part in the fixed order and ends with the Wood asked for', async () => {
    const f = fakeStore({}, { packs: [['lamp-post', 'lamp-post']] });
    const all = recipe({ wood: 1100, spares: true, built: true, packs: ['neon-harbor', 'cozy-downtown'], fresh: true });
    expect(await runSetup(all, f.store)).toBeNull();
    // Four lamp posts: one stands, one is kept, so spares are there without another pack.
    expect(changes(f.calls)).toEqual(['reset', 'steps', 'buy neon-harbor', 'buy cozy-downtown', 'place lamp-post 7,7']);
    expect(f.state().balance).toBeGreaterThanOrEqual(1100);
    expect(f.calls.at(-1)).toBe('connect');
  });

  it('does nothing for parts the player already has', async () => {
    const f = fakeStore({
      balance: 1200,
      collection: { 'lamp-post': { count: 3, foil: 0 } },
      city: [{ itemId: 'lamp-post', x: 2, y: 3 }],
    });
    expect(await runSetup(recipe({ built: true, spares: true, wood: 1100 }), f.store)).toBeNull();
    expect(changes(f.calls)).toEqual([]);
  });

  it('refuses an email account before changing anything', async () => {
    const f = fakeStore({ accountEmail: 'player@example.com' });
    const dismissHaul = jest.spyOn(f.state(), 'dismissHaul');
    expect(await runSetup(recipe({ fresh: true, wood: 500 }), f.store)).toMatch(/only a guest/);
    expect(changes(f.calls)).toEqual([]);
    expect(dismissHaul).not.toHaveBeenCalled();
  });

  it('says when it is offline', async () => {
    const f = fakeStore({}, { offline: true });
    expect(await runSetup(recipe({ fresh: true }), f.store)).toMatch(/Offline/);
    expect(changes(f.calls)).toEqual([]);
  });

  it('stops when the account changes halfway', async () => {
    const f = fakeStore({ balance: 5000 }, { accountAfterBuy: 'guest-2' });
    expect(await runSetup(recipe({ packs: ['cozy-downtown', 'cozy-downtown'] }), f.store)).toMatch(/account changed/);
    expect(changes(f.calls)).toEqual(['buy cozy-downtown']);
  });

  it('says when the daily step cap is reached', async () => {
    const f = fakeStore({}, { stepCap: 2000 });
    expect(await runSetup(recipe({ wood: 1100 }), f.store)).toMatch(/step cap/);
  });

  it('passes on why a pack could not be bought', async () => {
    const f = fakeStore({ balance: 1000, buyPack: async () => ({ ok: false, reason: 'unconfirmed' }) });
    expect(await runSetup(recipe({ packs: ['cozy-downtown'] }), f.store)).toBe('Couldn’t buy a cozy-downtown pack: unconfirmed');
  });

  it('leaves no popup and no pack behind', async () => {
    const f = fakeStore();
    expect(await runSetup(recipe({ packs: ['cozy-downtown'], wood: 1100 }), f.store)).toBeNull();
    expect(f.state().stepsToday).toBeGreaterThan(f.state().goal);
    expect(G.goalCelebrationDue(f.state(), f.state().goalCelebratedDay)).toBe(false);
    expect(f.popups).toEqual({ wood: false, seen: false });
    expect(f.packShown()).toBe(false);
  });

  it('buys more packs when the first ones hold only paths', async () => {
    const f = fakeStore({ balance: 300 }, { packs: [PATHS, PATHS, ['bakery']] });
    expect(await runSetup(recipe({ built: true }), f.store)).toBeNull();
    expect(f.calls.filter((c) => c === 'buy cozy-downtown')).toHaveLength(3);
    expect(f.state().city).toEqual([{ itemId: 'bakery', x: 7, y: 7 }]);
  });

  it('gives up after six packs without a building', async () => {
    const f = fakeStore({ balance: 5000 }, { packs: [PATHS] });
    expect(await runSetup(recipe({ built: true }), f.store)).toBe('No building or prop in 6 packs');
  });

  it('builds on another lot when the centre is taken by a path', async () => {
    const f = fakeStore({
      collection: { 'lamp-post': { count: 1, foil: 0 }, 'cobblestone-street': { count: 4, foil: 0 } },
      city: [{ itemId: 'cobblestone-street', x: 7, y: 7 }],
    });
    expect(await runSetup(recipe({ built: true }), f.store)).toBeNull();
    expect(changes(f.calls)).toEqual(['place lamp-post 0,0']);
  });

  it('is not ready when the server dropped the building', async () => {
    const f = fakeStore({ collection: { 'lamp-post': { count: 1, foil: 0 } } }, { rejectBuild: true });
    expect(await runSetup(recipe({ built: true }), f.store)).toMatch(/doesn’t have every change/);
  });
});

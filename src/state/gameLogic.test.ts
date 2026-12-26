import { RECYCLE_WOOD } from '../data/rarity';
import { cheapestListing } from '../data/sets';
import {
  DIR,
  START_GRID,
  EMPTY_HAUL,
  HAUL_MIN_STEPS,
  CITY_PRICE_STEP,
  STARTING_WOOD,
  activeCityOf,
  addCards,
  cityDisplayName,
  cityPrice,
  clearCity,
  cleanCityName,
  collectedCount,
  inventoryA11yLabel,
  isSetComplete,
  lotsCovered,
  switchCity,
  addToHaul,
  fitCity,
  fits,
  objectAt,
  addSteps,
  applyCityOps,
  cleanDisplayName,
  available,
  hasGuestProgress,
  haulReady,
  initialData,
  moveItem,
  pathMask,
  placeItem,
  placeItems,
  raiseStepsToday,
  recentDays,
  weekSummary,
  removeAt,
  rollDay,
  spend,
  stepsForWood,
  streak,
  uniqueOwned,
  spareCards,
  spareTotal,
  quickPicks,
  recycleWood,
  foilCount,
  foilSetA11yLabel,
  isFoilComplete,
  walkGraph,
  goalCelebrationDue,
  goalEarnings,
  goalEarningsText,
  goalOn,
  raisePastDays,
  notInTown,
  packNews,
  packProgress,
  START_BOUNDS,
  EXPAND_LOTS,
  MAX_CITY_SIZE,
  boundsFrom,
  boundsOf,
  canExpand,
  expandPrice,
  expandStrip,
  expandableSides,
  expandedBounds,
  grownSide,
  grownSizeLabel,
  sizeLabel,
  stripRows,
  inBounds,
  lotIndex,
  lotXY,
  occupancy,
  ownedA11yLabel,
  ownedFirst,
  ownedLabel,
  type CitySide,
  setBadge,
  type GameData,
} from './gameLogic';
import { getItem } from '../data/items';
import { cozyDowntown } from '../data/sets/cozyDowntown';
import type { ItemId } from '../data/sets/types';
import { NO_PITY } from '../logic/pity';

type TestId =
  | 'bakery'
  | 'lamp-post'
  | 'cobblestone-street'
  | 'pocket-lawn'
  | 'flower-kiosk'
  | 'grand-theater'
  | 'corner-cafe'
  | 'bookshop'
  | 'neon-diner';
const card = (id: TestId, foil = false) => ({ item: { id }, foil });
const noFoil = { wood: 0, reward: null };

describe('hasGuestProgress (sign-in warning)', () => {
  it('is false for a fresh install, even with the starting balance', () => {
    expect(hasGuestProgress(initialData('2026-11-16'))).toBe(false);
  });

  it('is true once the player walked, opened a pack or built something', () => {
    const s0 = initialData('2026-11-16');
    expect(hasGuestProgress(addSteps(s0, 1, '2026-11-16'))).toBe(true);
    expect(hasGuestProgress({ ...s0, packsOpened: 1 })).toBe(true);
    expect(hasGuestProgress({ ...s0, collection: { bakery: { count: 1, foil: 0 } } })).toBe(true);
    expect(hasGuestProgress({ ...s0, city: [{ itemId: 'bakery', x: 0, y: 0 }] })).toBe(true);
  });
});

describe('steps', () => {
  it('adds steps to today and lifetime, but not to the Wood balance', () => {
    const s = addSteps(initialData('2026-11-16'), 500, '2026-11-16');
    expect(s.stepsToday).toBe(500);
    expect(s.lifetimeSteps).toBe(500);
    // Wood is rolled by the server when the steps sync.
    expect(s.balance).toBe(STARTING_WOOD);
  });

  it('ignores negative and fractional input', () => {
    const s0 = initialData('2026-11-16');
    expect(addSteps(s0, -50, '2026-11-16').stepsToday).toBe(0);
    expect(addSteps(s0, 10.9, '2026-11-16').stepsToday).toBe(10);
  });

  it('archives the previous day on rollover and keeps the balance', () => {
    let s = addSteps(initialData('2026-11-15'), 4000, '2026-11-15');
    s = addSteps(s, 100, '2026-11-16');
    expect(s.history['2026-11-15']).toBe(4000);
    expect(s.stepsToday).toBe(100);
    expect(s.balance).toBe(STARTING_WOOD);
    expect(rollDay(s, '2026-11-16')).toBe(s);
  });

  it('reports the last seven days and the streak', () => {
    let s = addSteps(initialData('2026-11-14'), 1000, '2026-11-14');
    s = addSteps(s, 2000, '2026-11-15');
    s = addSteps(s, 3000, '2026-11-16');
    const today = new Date(2026, 10, 16);
    const days = recentDays(s, today);
    expect(days).toHaveLength(7);
    expect(days.slice(-3).map((d) => d.steps)).toEqual([1000, 2000, 3000]);
    expect(days[0].steps).toBe(0);
  });

  it('counts a streak only on days that reached the goal', () => {
    let s = { ...initialData('2026-11-13'), goal: 2000 };
    s = addSteps(s, 2500, '2026-11-13');
    s = addSteps(s, 1999, '2026-11-14'); // one step short: breaks the run
    s = addSteps(s, 2000, '2026-11-15');
    s = addSteps(s, 3000, '2026-11-16');
    const today = new Date(2026, 10, 16);
    expect(streak(s, today)).toBe(2);
    // A new day below the goal does not break yesterday's streak…
    const next = addSteps(rollDay(s, '2026-11-17'), 500, '2026-11-17');
    expect(streak(next, new Date(2026, 10, 17))).toBe(2);
    // …and counts once it reaches the goal.
    expect(streak(addSteps(next, 1500, '2026-11-17'), new Date(2026, 10, 17))).toBe(3);
    // Two days without reaching it end the streak.
    expect(streak(rollDay(s, '2026-11-18'), new Date(2026, 10, 18))).toBe(0);
  });

  it('takes the days the phone no longer holds from the server', () => {
    const today = new Date(2026, 10, 16);
    const at = (steps: number, lastDay: string, days = 40) =>
      streak({ ...initialData('2026-11-16'), goal: 6000, stepsToday: steps, streakInfo: { days, lastDay, rewards: [] } }, today);
    // The server counted up to yesterday: today joins once it reaches the goal here.
    expect(at(500, '2026-11-15')).toBe(40);
    expect(at(6000, '2026-11-15')).toBe(41);
    // It has counted today already.
    expect(at(6000, '2026-11-16')).toBe(40);
    // The goal was raised since, so today is open again.
    expect(at(500, '2026-11-16')).toBe(39);
    // Over: the last day was before yesterday.
    expect(at(6000, '2026-11-14')).toBe(1);
  });

  it('keeps the phone’s own count when the server is behind', () => {
    const s = {
      ...initialData('2026-11-16'),
      goal: 1000,
      stepsToday: 1000,
      history: { '2026-11-15': 1000, '2026-11-14': 1000 },
      streakInfo: { days: 1, lastDay: '2026-11-15', rewards: [] },
    };
    expect(streak(s, new Date(2026, 10, 16))).toBe(3);
  });

  it('summarises a week against each day\'s goal', () => {
    const days = (...steps: number[]) => steps.map((n) => ({ steps: n, goal: 10000 }));
    expect(weekSummary(days(0, 0, 0, 0, 0, 0, 0))).toEqual({ total: 0, average: 0, goalsHit: 0, best: 0 });
    // Exactly the goal counts as hit; the average includes the empty days.
    expect(weekSummary(days(0, 10000, 2500, 0, 12000, 500, 3000))).toEqual({
      total: 28000,
      average: 4000,
      goalsHit: 2,
      best: 12000,
    });
    expect(weekSummary([])).toEqual({ total: 0, average: 0, goalsHit: 0, best: 0 });
    // A day under today’s goal but over its own still counts.
    expect(weekSummary([{ steps: 6500, goal: 6000 }, { steps: 6500, goal: 10000 }]).goalsHit).toBe(1);
  });
});

describe('per-day goals', () => {
  // Goal 6,000 on Nov 14 and 15, raised to 10,000 today (Nov 16).
  const s = {
    ...initialData('2026-11-16'),
    goal: 10000,
    stepsToday: 2000,
    history: { '2026-11-14': 6500, '2026-11-15': 7000 },
    historyGoals: { '2026-11-14': 6000, '2026-11-15': 6000 },
  };
  const today = new Date(2026, 10, 16);

  it('judges today by the current goal and past days by their own', () => {
    expect(goalOn(s, '2026-11-16')).toBe(10000);
    expect(goalOn(s, '2026-11-15')).toBe(6000);
    expect(recentDays(s, today).slice(-3).map((d) => d.goal)).toEqual([6000, 6000, 10000]);
  });

  it('raising the goal today does not end yesterday\'s streak', () => {
    expect(streak(s, today)).toBe(2);
    // …and today joins once it reaches the new goal.
    expect(streak({ ...s, stepsToday: 10000 }, today)).toBe(3);
  });

  it('lowering the goal today does not create a streak after the fact', () => {
    const low = { ...s, goal: 3000, historyGoals: { '2026-11-14': 8000, '2026-11-15': 8000 } };
    expect(streak(low, today)).toBe(0);
  });

  it('a day under its own goal still breaks the streak', () => {
    const broken = { ...s, historyGoals: { '2026-11-14': 6000, '2026-11-15': 7500 } };
    expect(streak(broken, today)).toBe(0);
  });

  it('a day without a stored goal falls back to the current goal', () => {
    const old = { ...s, historyGoals: { '2026-11-14': 6000 } };
    expect(goalOn(old, '2026-11-15')).toBe(10000);
    expect(streak(old, today)).toBe(0);
    expect(streak({ ...old, goal: 7000 }, today)).toBe(2);
  });

  it('freezes the goal a day ended with when the day rolls over', () => {
    const rolled = rollDay(addSteps({ ...initialData('2026-11-16'), goal: 5000 }, 5200, '2026-11-16'), '2026-11-17');
    expect(rolled.historyGoals).toEqual({ '2026-11-16': 5000 });
    // A later goal change leaves it alone.
    expect(streak({ ...rolled, goal: 9000 }, new Date(2026, 10, 17))).toBe(1);
    // An empty day stores nothing.
    expect(rollDay(initialData('2026-11-16'), '2026-11-17').historyGoals).toEqual({});
  });
});

describe('spending', () => {
  it('refuses to overspend', () => {
    const s = initialData();
    expect(spend(s, STARTING_WOOD + 1)).toBeNull();
    expect(spend(s, 200)?.balance).toBe(STARTING_WOOD - 200);
    expect(spend(s, STARTING_WOOD)?.balance).toBe(0);
  });

  it('estimates the steps still needed for some Wood (10% drop chance)', () => {
    expect(stepsForWood(37)).toBe(370);
    expect(stepsForWood(0)).toBe(0);
    expect(stepsForWood(-5)).toBe(0);
  });
});

describe('what a daily goal earns (onboarding)', () => {
  const PRICE = 300;

  it('counts whole packs a day', () => {
    expect(goalEarnings(12000, PRICE)).toMatchObject({ wood: 1200, packs: 4 });
    expect(goalEarnings(6000, PRICE)).toMatchObject({ wood: 600, packs: 2 });
    expect(goalEarnings(5000, PRICE)).toMatchObject({ wood: 500, packs: 1 });
  });

  it('counts days per pack, rounded up, when a day is not enough for one', () => {
    expect(goalEarnings(2500, PRICE)).toEqual({ wood: 250, packs: 0, daysPerPack: 2 });
    expect(goalEarnings(1000, PRICE)).toEqual({ wood: 100, packs: 0, daysPerPack: 3 });
  });

  it('prices packs from the cheapest set', () => {
    expect(goalEarnings(6000)).toEqual(goalEarnings(6000, cheapestListing()!.price));
  });

  it('says it in one sentence', () => {
    const text = (goal: number) => goalEarningsText(goalEarnings(goal, PRICE));
    expect(text(12000)).toBe('About 1,200 Wood a day, enough for 4 packs of buildings.');
    expect(text(5000)).toBe('About 500 Wood a day, enough for 1 pack of buildings.');
    expect(text(2500)).toBe('About 250 Wood a day, enough for a pack of buildings every 2 days.');
  });
});

describe('haul (the "your walk paid off" popup)', () => {
  it('adds up credited steps and Wood across syncs', () => {
    let h = addToHaul(EMPTY_HAUL, 300, 31);
    h = addToHaul(h, 250, 22);
    expect(h).toEqual({ steps: 550, wood: 53 });
  });

  it('ignores missing, negative and fractional numbers (older servers send no wood)', () => {
    expect(addToHaul(EMPTY_HAUL, 0, 0)).toBe(EMPTY_HAUL);
    expect(addToHaul(EMPTY_HAUL, 120.7, undefined as unknown as number)).toEqual({ steps: 120, wood: 0 });
    expect(addToHaul(EMPTY_HAUL, -10, -3)).toBe(EMPTY_HAUL);
  });

  it(`is ready from ${HAUL_MIN_STEPS} steps`, () => {
    expect(haulReady({ steps: HAUL_MIN_STEPS - 1, wood: 99 })).toBe(false);
    expect(haulReady({ steps: HAUL_MIN_STEPS, wood: 0 })).toBe(true);
  });
});

describe('collection and city', () => {
  const owned = addCards(initialData(), [card('bakery'), card('bakery', true), card('lamp-post')]);

  it('counts cards and foils', () => {
    expect(owned.collection.bakery).toEqual({ count: 2, foil: 1 });
    expect(uniqueOwned(owned)).toBe(2);
    expect(owned.packsOpened).toBe(1);
  });

  it('knows when a set is complete', () => {
    const set = { items: [{ id: 'bakery' }, { id: 'lamp-post' }, { id: 'bookshop' }] } as unknown as Parameters<
      typeof isSetComplete
    >[1];
    expect(collectedCount(initialData(), set)).toBe(0);
    expect(isSetComplete(initialData(), set)).toBe(false);
    expect(collectedCount(owned, set)).toBe(2);
    expect(isSetComplete(owned, set)).toBe(false);
    const all = addCards(owned, [card('bookshop')]);
    expect(isSetComplete(all, set)).toBe(true);
    // An entry left at 0 (every copy traded away) doesn't count as owned.
    expect(isSetComplete({ collection: { ...all.collection, bookshop: { count: 0, foil: 0 } } }, set)).toBe(false);
    expect(isSetComplete(all, { items: [] })).toBe(false);
  });

  describe('foil sets', () => {
    const { items, reward } = cozyDowntown;
    const everyFoil = Object.fromEntries(items.map((i) => [i.id, { count: 1, foil: 2 }]));

    it('counts different foils of the set, 0 to 13', () => {
      expect(foilCount(initialData(), cozyDowntown)).toBe(0);
      expect(foilCount(owned, cozyDowntown)).toBe(1);
      expect(foilCount({ collection: everyFoil }, cozyDowntown)).toBe(13);
      // Neither another set's foil nor the reward is one of the 13.
      const others = { 'neon-diner': { count: 1, foil: 1 }, [reward.id]: { count: 1, foil: 1 } };
      expect(foilCount({ collection: others }, cozyDowntown)).toBe(0);
    });

    it("is complete once the player owns the set's building, whatever the count says", () => {
      expect(isFoilComplete({ collection: everyFoil }, cozyDowntown)).toBe(false);
      expect(isFoilComplete({ collection: { [reward.id]: { count: 1, foil: 0 } } }, cozyDowntown)).toBe(true);
      expect(isFoilComplete({ collection: { [reward.id]: { count: 0, foil: 0 } } }, cozyDowntown)).toBe(false);
      expect(isFoilComplete({ collection: { 'lantern-lake': { count: 1, foil: 0 } } }, cozyDowntown)).toBe(false);
    });

    it('wears one badge: every foil outranks every item', () => {
      const noFoils = Object.fromEntries(items.map((i) => [i.id, { count: 1, foil: 0 }]));
      expect(setBadge(initialData(), cozyDowntown)).toBeNull();
      expect(setBadge({ collection: noFoils }, cozyDowntown)).toBe('completed');
      expect(setBadge({ collection: everyFoil }, cozyDowntown)).toBe('completed');
      const won = { ...everyFoil, [reward.id]: { count: 1, foil: 0 } };
      expect(setBadge({ collection: won }, cozyDowntown)).toBe('foil-complete');
    });

    it('never names the building before it is won', () => {
      expect(foilSetA11yLabel(owned, cozyDowntown)).toBe('Mystery building, locked, 1 of 13 foils');
      expect(foilSetA11yLabel({ collection: everyFoil }, cozyDowntown)).not.toContain(reward.name);
      const won = { ...everyFoil, [reward.id]: { count: 1, foil: 0 } };
      expect(foilSetA11yLabel({ collection: won }, cozyDowntown)).toBe(
        `Golden Carousel, unlocked, 13 of 13 foils. ${reward.flavor}`,
      );
    });

    it('leaves the building out of "N collected"', () => {
      const collection = { ...everyFoil, [reward.id]: { count: 1, foil: 0 } };
      expect(uniqueOwned({ collection })).toBe(13);
      expect(collectedCount({ collection }, cozyDowntown)).toBe(13);
    });
  });

  describe('owned labels on the set page', () => {
    const bakery = getItem('bakery')!;
    const street = getItem('cobblestone-street')!;
    const twoStreets = addCards(initialData(), [card('cobblestone-street'), card('cobblestone-street')]);

    it('counts cards for buildings and props', () => {
      expect(ownedLabel({ count: 1, foil: 0 })).toBe('×1');
      expect(ownedLabel(owned.collection.bakery)).toBe('×2');
      expect(ownedA11yLabel(bakery, { count: 1, foil: 0 })).toBe('Bakery, uncommon, owned');
      expect(ownedA11yLabel(bakery, { count: 3, foil: 0 })).toBe('Bakery, uncommon, owned, 3 cards');
    });

    it('counts tiles for paths, and says so in the read-out', () => {
      // Two 4-tile cards are 8 placeable tiles: the badge reads ×8 like any other count.
      expect(twoStreets.collection['cobblestone-street']).toEqual({ count: 8, foil: 0 });
      expect(ownedLabel(twoStreets.collection['cobblestone-street'])).toBe('×8');
      expect(ownedA11yLabel(street, twoStreets.collection['cobblestone-street'])).toBe(
        'Cobblestone Street, common, owned, 8 tiles',
      );
    });

    it('has no badge for an item not owned', () => {
      expect(ownedLabel(undefined)).toBeNull();
      expect(ownedLabel({ count: 0, foil: 0 })).toBeNull();
      expect(ownedA11yLabel(bakery, undefined)).toBe('Bakery, uncommon, not collected yet');
      expect(ownedA11yLabel(street, { count: 0, foil: 0 })).toBe('Cobblestone Street, common, not collected yet');
    });

    it('says foils in the read-out, never in the badge', () => {
      expect(ownedLabel({ count: 1, foil: 1 })).toBe('×1');
      expect(ownedA11yLabel(bakery, { count: 1, foil: 1 })).toBe('Bakery, uncommon, owned, 1 foil');
      expect(ownedA11yLabel(bakery, owned.collection.bakery)).toBe('Bakery, uncommon, owned, 2 cards, 1 foil');
      expect(ownedA11yLabel(street, { count: 8, foil: 2 })).toBe('Cobblestone Street, common, owned, 8 tiles, 2 foils');
    });
  });

  describe('owned items first on the set page', () => {
    // A set lists its items common → legendary, like the real ones.
    const items: { id: ItemId }[] = [
      { id: 'lamp-post' },
      { id: 'park-bench' },
      { id: 'bakery' },
      { id: 'bookshop' },
      { id: 'clock-tower' },
    ];
    const ids = (list: { id: ItemId }[]) => list.map((i) => i.id);

    it('puts owned items before missing ones, each rarest first', () => {
      const collection = { 'park-bench': { count: 1, foil: 0 }, bookshop: { count: 2, foil: 1 } };
      expect(ids(ownedFirst(items, collection))).toEqual(['bookshop', 'park-bench', 'clock-tower', 'bakery', 'lamp-post']);
    });

    it('keeps rarest first when nothing or everything is owned', () => {
      const rarestFirst = ['clock-tower', 'bookshop', 'bakery', 'park-bench', 'lamp-post'];
      expect(ids(ownedFirst(items, {}))).toEqual(rarestFirst);
      const all = Object.fromEntries(items.map((i) => [i.id, { count: 1, foil: 0 }]));
      expect(ids(ownedFirst(items, all))).toEqual(rarestFirst);
    });

    it('treats an entry left at 0 as missing, and leaves the input alone', () => {
      const before = ids(items);
      expect(ids(ownedFirst(items, { 'clock-tower': { count: 0, foil: 0 }, bakery: { count: 1, foil: 0 } }))[0]).toBe('bakery');
      expect(ids(items)).toEqual(before);
    });
  });

  it('reads a City inventory tile out with its name, size and how many are left', () => {
    expect(inventoryA11yLabel(getItem('lamp-post')!, 1)).toBe('Lamp Post, 1 left');
    expect(inventoryA11yLabel(getItem('bakery')!, 3)).toBe('Bakery, 2 by 1 lots, 3 left');
    expect(inventoryA11yLabel(getItem('corner-cafe')!, 0)).toBe('Corner Café, 3 lots, 0 left');
    expect(inventoryA11yLabel(getItem('cobblestone-street')!, 8)).toBe('Cobblestone Street, 8 tiles left');
  });

  it('places only what is owned, on free lots inside the grid', () => {
    // The bakery is 2×1: it covers (0,0) and (1,0).
    const a = placeItem(owned, 'bakery', 0, 0)!;
    expect(available(a, 'bakery')).toBe(1);
    expect(placeItem(a, 'lamp-post', 0, 0)).toBeNull();
    expect(placeItem(a, 'lamp-post', 1, 0)).toBeNull();
    expect(placeItem(a, 'bakery', 1, 0)).toBeNull();
    const b = placeItem(a, 'bakery', 2, 0)!;
    expect(placeItem(b, 'bakery', 4, 0)).toBeNull(); // none left
    expect(START_GRID).toBe(16); // must match the server's game_config.grid_size
    expect(placeItem(owned, 'bakery', 14, 15)).not.toBeNull();
    expect(placeItem(owned, 'bakery', 15, 15)).toBeNull(); // its right half would be off the lawn
    expect(placeItem(owned, 'bakery', START_GRID, 0)).toBeNull();
    expect(placeItem(owned, 'bakery', -1, 0)).toBeNull();
    expect(placeItem(initialData(), 'bakery', 0, 0)).toBeNull();
  });

  it('places a row of tiles, skipping taken lots and stopping when none are left', () => {
    let s = addCards(initialData(), [card('cobblestone-street'), card('lamp-post')]); // 4 tiles
    s = placeItem(s, 'lamp-post', 2, 0)!;
    const lots = [0, 1, 2, 3, 4, 5, 6].map((x) => ({ x, y: 0 }));
    const { next, placed } = placeItems(s, 'cobblestone-street', lots);
    expect(placed).toEqual([0, 1, 3, 4].map((x) => ({ x, y: 0 })));
    expect(available(next, 'cobblestone-street')).toBe(0);
    expect(placeItems(next, 'cobblestone-street', lots).placed).toEqual([]);
  });

  it('returns a removed building to the inventory', () => {
    const a = placeItem(owned, 'lamp-post', 3, 3)!;
    expect(available(a, 'lamp-post')).toBe(0);
    const b = removeAt(a, 3, 3)!;
    expect(available(b, 'lamp-post')).toBe(1);
    expect(removeAt(b, 3, 3)).toBeNull();
  });
});

describe('paths', () => {
  it('turns one path card into a bundle of tiles', () => {
    const s = addCards(initialData(), [card('cobblestone-street', true), card('pocket-lawn')]);
    expect(s.collection['cobblestone-street']).toEqual({ count: 4, foil: 1 });
    expect(s.collection['pocket-lawn']).toEqual({ count: 2, foil: 0 });
  });

  // A small T-junction of street plus a lawn, with a bakery that isn't walkable:
  //   x→ 0 1 2
  // y0   S S S
  // y1   . S B
  // y2   . L .
  function town() {
    let s = addCards(initialData(), [
      card('cobblestone-street'),
      card('cobblestone-street'),
      card('pocket-lawn'),
      card('bakery'),
    ]);
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [2, 0],
      [1, 1],
    ]) {
      s = placeItem(s, 'cobblestone-street', x, y)!;
    }
    s = placeItem(s, 'pocket-lawn', 1, 2)!;
    s = placeItem(s, 'bakery', 2, 1)!;
    return s;
  }

  it('masks only walkable neighbours', () => {
    const s = town();
    expect(pathMask(s, 1, 0)).toBe(DIR.E | DIR.W | DIR.S);
    expect(pathMask(s, 1, 1)).toBe(DIR.N | DIR.S); // bakery on the east doesn't count
    expect(pathMask(s, 0, 0)).toBe(DIR.E);
    expect(pathMask(s, 1, 2)).toBe(DIR.N);
  });

  it('builds a walk graph of connected walkable tiles', () => {
    const g = walkGraph(town());
    expect(g.size).toBe(5);
    expect(g.has('2,1')).toBe(false);
    expect(new Set(g.get('1,0'))).toEqual(new Set(['2,0', '1,1', '0,0']));
    expect(g.get('1,2')).toEqual(['1,1']);
  });
});

describe('moveItem (top-down editing)', () => {
  const owned = addCards(initialData(), [card('flower-kiosk'), card('lamp-post')]);
  const built = applyCityOps(owned, [
    { cityId: null, op: 'place', itemId: 'flower-kiosk', x: 1, y: 1 },
    { cityId: null, op: 'place', itemId: 'lamp-post', x: 2, y: 2 },
  ]);

  it('moves an object to a free lot', () => {
    const s = moveItem(built, 1, 1, 6, 4)!;
    expect(s.city).toEqual([
      { itemId: 'flower-kiosk', x: 6, y: 4 },
      { itemId: 'lamp-post', x: 2, y: 2 },
    ]);
    // Moving never changes what is owned or placed.
    expect(available(s, 'flower-kiosk')).toBe(available(built, 'flower-kiosk'));
  });

  it('swaps two objects when the target lot is taken', () => {
    const s = moveItem(built, 1, 1, 2, 2)!;
    expect(s.city).toEqual([
      { itemId: 'flower-kiosk', x: 2, y: 2 },
      { itemId: 'lamp-post', x: 1, y: 1 },
    ]);
  });

  it('refuses the same lot, an empty source and off-lawn targets', () => {
    expect(moveItem(built, 1, 1, 1, 1)).toBeNull();
    expect(moveItem(built, 9, 9, 3, 3)).toBeNull();
    expect(moveItem(built, 1, 1, START_GRID, 0)).toBeNull();
    expect(moveItem(built, 1, 1, -1, 0)).toBeNull();
    expect(moveItem(built, 1, 1, 0.5, 0)).toBeNull();
  });

  it('replays queued moves, skipping ones that no longer fit', () => {
    const s = applyCityOps(built, [
      { cityId: null, op: 'move', fx: 1, fy: 1, tx: 2, ty: 2 }, // swap
      { cityId: null, op: 'move', fx: 7, fy: 7, tx: 0, ty: 0 }, // nothing there any more: skipped
      { cityId: null, op: 'move', fx: 2, fy: 2, tx: 3, ty: 3 },
    ]);
    expect(s.city).toEqual([
      { itemId: 'flower-kiosk', x: 3, y: 3 },
      { itemId: 'lamp-post', x: 1, y: 1 },
    ]);
  });
});

describe('applyCityOps', () => {
  const owned = addCards(initialData(), [card('flower-kiosk'), card('lamp-post')]);

  it('replays queued changes in order', () => {
    const s = applyCityOps(owned, [
      { cityId: null, op: 'place', itemId: 'flower-kiosk', x: 1, y: 1 },
      { cityId: null, op: 'place', itemId: 'lamp-post', x: 2, y: 1 },
      { cityId: null, op: 'remove', x: 1, y: 1 },
      { cityId: null, op: 'place', itemId: 'flower-kiosk', x: 5, y: 5 },
    ]);
    expect(s.city).toEqual([
      { itemId: 'lamp-post', x: 2, y: 1 },
      { itemId: 'flower-kiosk', x: 5, y: 5 },
    ]);
  });

  it('skips changes that no longer fit the state', () => {
    const base = placeItem(owned, 'flower-kiosk', 0, 0)!; // e.g. already on the server
    const s = applyCityOps(base, [
      { cityId: null, op: 'place', itemId: 'lamp-post', x: 0, y: 0 }, // tile taken
      { cityId: null, op: 'place', itemId: 'flower-kiosk', x: 3, y: 3 }, // no bakery left
      { cityId: null, op: 'remove', x: 9, y: 9 }, // nothing there
      { cityId: null, op: 'place', itemId: 'lamp-post', x: 4, y: 4 },
    ]);
    expect(s.city).toEqual([
      { itemId: 'flower-kiosk', x: 0, y: 0 },
      { itemId: 'lamp-post', x: 4, y: 4 },
    ]);
  });
});

describe('raiseStepsToday (phone-reported daily total)', () => {
  const start = () => initialData('2026-11-17');

  it('credits the difference up to the reported total', () => {
    const s = raiseStepsToday(addSteps(start(), 500, '2026-11-17'), 6200, '2026-11-17');
    expect(s.stepsToday).toBe(6200);
    expect(s.lifetimeSteps).toBe(6200);
    expect(s.balance).toBe(STARTING_WOOD);
  });

  it('never lowers the counter and never double-counts', () => {
    const walked = raiseStepsToday(start(), 3000, '2026-11-17');
    expect(raiseStepsToday(walked, 3000, '2026-11-17')).toBe(walked);
    // Simulated steps can put us above the sensor's total.
    expect(raiseStepsToday(walked, 1200, '2026-11-17')).toBe(walked);
    expect(raiseStepsToday(walked, NaN, '2026-11-17')).toBe(walked);
  });

  it('starts from zero on a new day', () => {
    const yesterday = raiseStepsToday(start(), 4000, '2026-11-17');
    const today = raiseStepsToday(yesterday, 250, '2026-11-18');
    expect(today.stepsToday).toBe(250);
    expect(today.history['2026-11-17']).toBe(4000);
    expect(today.lifetimeSteps).toBe(4250);
  });
});

describe('cleanDisplayName', () => {
  it('trims and collapses whitespace', () => {
    expect(cleanDisplayName('  Bry   Mutia ')).toBe('Bry Mutia');
  });

  it('rejects empty, whitespace-only and too-long names', () => {
    expect(cleanDisplayName('')).toBeNull();
    expect(cleanDisplayName('   ')).toBeNull();
    expect(cleanDisplayName('x'.repeat(21))).toBeNull();
    expect(cleanDisplayName('x'.repeat(20))).toBe('x'.repeat(20));
  });

  it('strips control characters and counts emoji as one character', () => {
    expect(cleanDisplayName('Ann\u0000a\n')).toBe('Anna');
    expect(cleanDisplayName('🦫'.repeat(20))).toBe('🦫'.repeat(20));
  });
});

describe('footprints (multi-lot items)', () => {
  const owned = addCards(initialData(), [
    card('grand-theater'),
    card('corner-cafe'),
    card('lamp-post'),
    card('bookshop'),
    card('bookshop'),
    card('flower-kiosk'),
  ]);

  it('covers every lot of the shape, and any of them finds the object', () => {
    const s = placeItem(owned, 'grand-theater', 4, 4)!; // 3×2: x 4..6, y 4..5
    expect(objectAt(s, 6, 5)).toEqual({ itemId: 'grand-theater', x: 4, y: 4 });
    expect(objectAt(s, 7, 5)).toBeUndefined();
    expect(fits(s, 'lamp-post', 6, 5)).toBe(false);
    expect(fits(s, 'lamp-post', 7, 4)).toBe(true);
    // A 3×2 needs room: anchored at x = 14 it would hang off the lawn.
    expect(fits(owned, 'grand-theater', 13, 14)).toBe(true);
    expect(fits(owned, 'grand-theater', 14, 14)).toBe(false);
  });

  it("leaves the L-shaped café's notch free for something else", () => {
    // ## / #. → covers (0,0) (1,0) (0,1); the notch (1,1) is free.
    const s = placeItem(owned, 'corner-cafe', 0, 0)!;
    expect(fits(s, 'lamp-post', 1, 1)).toBe(true);
    expect(placeItem(s, 'lamp-post', 1, 1)).not.toBeNull();
    expect(fits(s, 'lamp-post', 0, 1)).toBe(false);
  });

  it("leaves the mirrored-L diner's notch (front-left) free", () => {
    // ## / .# → covers (0,0) (1,0) (1,1); the notch (0,1) is free.
    const s = placeItem(addCards(initialData(), [card('neon-diner')]), 'neon-diner', 3, 3)!;
    expect(fits(s, 'lamp-post', 3, 4)).toBe(true);
    expect(fits(s, 'lamp-post', 4, 4)).toBe(false);
    expect(fits(s, 'ferris-wheel', 14, 13)).toBe(true); // 2×3 just fits the corner
    expect(fits(s, 'ferris-wheel', 14, 14)).toBe(false);
  });

  it('moves a big object onto lots it partly covers already', () => {
    const s = placeItem(owned, 'grand-theater', 4, 4)!;
    expect(moveItem(s, 4, 4, 5, 4)?.city).toEqual([{ itemId: 'grand-theater', x: 5, y: 4 }]);
    expect(moveItem(s, 4, 4, 14, 4)).toBeNull(); // off the lawn
  });

  it('swaps only objects with the same footprint', () => {
    let s = placeItem(owned, 'bookshop', 0, 0)!;
    s = placeItem(s, 'bookshop', 0, 1)!;
    s = placeItem(s, 'lamp-post', 2, 0)!;
    s = placeItem(s, 'flower-kiosk', 3, 0)!;
    // Bookshop onto the other bookshop's anchor: swap.
    expect(moveItem(s, 0, 0, 0, 1)?.city.slice(0, 2)).toEqual([
      { itemId: 'bookshop', x: 0, y: 1 },
      { itemId: 'bookshop', x: 0, y: 0 },
    ]);
    // Two 1×1s still swap, as before footprints.
    expect(moveItem(s, 2, 0, 3, 0)).not.toBeNull();
    // A 2×1 onto a lamp post: different shapes, no swap.
    expect(moveItem(s, 0, 0, 2, 0)).toBeNull();
  });

  it('fitCity drops objects that no longer fit, keeping the earlier ones', () => {
    expect(
      fitCity([
        { itemId: 'lamp-post', x: 1, y: 0 },
        { itemId: 'bakery', x: 0, y: 0 }, // would cover the lamp post
        { itemId: 'grand-theater', x: 15, y: 3 }, // off the lawn
        { itemId: 'bakery', x: 2, y: 0 },
      ]),
    ).toEqual([
      { itemId: 'lamp-post', x: 1, y: 0 },
      { itemId: 'bakery', x: 2, y: 0 },
    ]);
  });
});

describe('several cities (shared pool)', () => {
  const A = 'city-a';
  const B = 'city-b';
  const cities = [
    { id: A, name: null, position: 0, lots: 0, bounds: { x: 0, y: 0, w: 16, h: 16 }, expansions: 0 },
    { id: B, name: 'Harbor Side', position: 1, lots: 0, bounds: { x: 0, y: 0, w: 16, h: 16 }, expansions: 0 },
  ];
  const owned = { ...addCards(initialData(), [card('lamp-post'), card('flower-kiosk')]), cities, activeCityId: A };

  it('counts copies standing in other cities as taken', () => {
    const s = { ...owned, placedElsewhere: { 'lamp-post': 1 } };
    expect(available(s, 'lamp-post')).toBe(0);
    expect(placeItem(s, 'lamp-post', 0, 0)).toBeNull();
    expect(available(s, 'flower-kiosk')).toBe(1);
  });

  it('moves the pool with the player when switching, and back again', () => {
    const inA = placeItem(owned, 'lamp-post', 2, 2)!;
    const inB = switchCity(inA, B, []);
    expect(inB.city).toEqual([]);
    expect(inB.activeCityId).toBe(B);
    expect(available(inB, 'lamp-post')).toBe(0); // it stands in A
    const kiosk = placeItem(inB, 'flower-kiosk', 5, 5)!;
    const backInA = switchCity(kiosk, A, inA.city);
    expect(backInA.city).toEqual([{ itemId: 'lamp-post', x: 2, y: 2 }]);
    expect(backInA.placedElsewhere).toEqual({ 'flower-kiosk': 1 });
    expect(switchCity(backInA, B, kiosk.city).placedElsewhere).toEqual({ 'lamp-post': 1 });
    // Switching to the city on screen changes nothing.
    expect(switchCity(backInA, A, [])).toBe(backInA);
  });

  it('treats a null active city as the first one', () => {
    expect(activeCityOf({ activeCityId: null, cities })).toBe(A);
    expect(activeCityOf({ activeCityId: null, cities: [] })).toBeNull();
  });

  it('prices each new city one step higher (the first is free)', () => {
    expect(CITY_PRICE_STEP).toBe(1000);
    expect([cityPrice(0), cityPrice(1), cityPrice(2), cityPrice(4)]).toEqual([0, 1000, 2000, 4000]);
  });

  it('names cities by default until renamed', () => {
    const three = [...cities, { id: 'city-c', name: null, position: 5, lots: 0, bounds: { x: 0, y: 0, w: 16, h: 16 }, expansions: 0 }];
    expect(cityDisplayName(three, A, 'Bry')).toBe('Bry’s Town');
    expect(cityDisplayName(three, B, 'Bry')).toBe('Harbor Side');
    expect(cityDisplayName(three, 'city-c', 'Bry')).toBe('Town 3');
    expect(cityDisplayName([], null, 'Bry')).toBe('Bry’s Town');
    expect(cleanCityName('  Old   Town ')).toBe('Old Town');
    expect(cleanCityName('   ')).toBeNull();
    expect(cleanCityName('x'.repeat(25))).toBeNull();
  });

  it('replays only the active city’s changes, but other cities’ placements still take from the pool', () => {
    const s = applyCityOps(owned, [
      { cityId: B, op: 'place', itemId: 'lamp-post', x: 1, y: 1 },
      { cityId: A, op: 'place', itemId: 'lamp-post', x: 2, y: 2 }, // the only lamp is in B now
      { cityId: null, op: 'place', itemId: 'flower-kiosk', x: 3, y: 3 }, // null = the first city, A
      { cityId: B, op: 'remove', x: 3, y: 3 },
    ]);
    expect(s.city).toEqual([{ itemId: 'flower-kiosk', x: 3, y: 3 }]);
    expect(s.placedElsewhere).toEqual({ 'lamp-post': 1 });
  });

  it('clears the city on screen at once, and frees everything on it', () => {
    const built = placeItem(placeItem(owned, 'lamp-post', 2, 2)!, 'flower-kiosk', 4, 4)!;
    const withLots = { ...built, cities: cities.map((c) => (c.id === A ? { ...c, lots: 2 } : c)) };
    const cleared = clearCity(withLots, A);
    expect(cleared.city).toEqual([]);
    expect(cleared.cities.find((c) => c.id === A)?.lots).toBe(0);
    expect(available(cleared, 'lamp-post')).toBe(1);
    expect(available(cleared, 'flower-kiosk')).toBe(1);
  });

  it('clears another city from its cached tiles without touching the one on screen', () => {
    const s = {
      ...placeItem(owned, 'flower-kiosk', 1, 1)!,
      placedElsewhere: { 'lamp-post': 1 },
      cities: cities.map((c) => (c.id === B ? { ...c, lots: 1 } : c)),
    };
    const cleared = clearCity(s, B, [{ itemId: 'lamp-post', x: 3, y: 3 }]);
    expect(cleared.city).toEqual([{ itemId: 'flower-kiosk', x: 1, y: 1 }]);
    expect(cleared.placedElsewhere).toEqual({});
    expect(cleared.cities.find((c) => c.id === B)?.lots).toBe(0);
    // Tiles not cached on this phone: the counts wait for the server's.
    expect(clearCity(s, B).placedElsewhere).toEqual({ 'lamp-post': 1 });
  });

  it('counts the lots a city covers', () => {
    expect(lotsCovered([{ itemId: 'grand-theater', x: 0, y: 0 }, { itemId: 'lamp-post', x: 5, y: 5 }])).toBe(7);
  });
});

describe('recycling spare cards', () => {
  const owning = (collection: GameData['collection'], more: Partial<GameData> = {}): GameData => ({
    ...initialData(),
    collection,
    ...more,
  });

  it('keeps one card of every item', () => {
    expect(spareCards(owning({}), 'bakery')).toBe(0);
    expect(spareCards(owning({ bakery: { count: 1, foil: 0 } }), 'bakery')).toBe(0);
    expect(spareCards(owning({ bakery: { count: 4, foil: 0 } }), 'bakery')).toBe(3);
  });

  it('keeps every foil', () => {
    expect(spareCards(owning({ bakery: { count: 4, foil: 1 } }), 'bakery')).toBe(3);
    expect(spareCards(owning({ bakery: { count: 4, foil: 3 } }), 'bakery')).toBe(1);
    expect(spareCards(owning({ bakery: { count: 2, foil: 2 } }), 'bakery')).toBe(0);
  });

  it('leaves everything that is built alone, in every city', () => {
    const bakery = { bakery: { count: 5, foil: 0 } };
    // The kept card may be one that stands in a city.
    expect(spareCards(owning(bakery, { city: [{ itemId: 'bakery', x: 0, y: 0 }] }), 'bakery')).toBe(4);
    expect(
      spareCards(owning(bakery, { city: [{ itemId: 'bakery', x: 0, y: 0 }], placedElsewhere: { bakery: 2 } }), 'bakery'),
    ).toBe(2);
    expect(spareCards(owning(bakery, { placedElsewhere: { bakery: 5 } }), 'bakery')).toBe(0);
  });

  it('counts paths in whole cards', () => {
    const street = (count: number, placed = 0) =>
      owning({ 'cobblestone-street': { count, foil: 0 } }, { placedElsewhere: { 'cobblestone-street': placed } });
    expect(spareCards(street(4), 'cobblestone-street')).toBe(0);
    expect(spareCards(street(12), 'cobblestone-street')).toBe(2);
    // 12 tiles, 5 laid: 7 are free, which is one whole card.
    expect(spareCards(street(12, 5), 'cobblestone-street')).toBe(1);
  });

  it('never offers a foil reward', () => {
    expect(spareCards(owning({ 'golden-carousel': { count: 3, foil: 0 } }), 'golden-carousel')).toBe(0);
  });

  it('adds up the spares, and picks only common to rare ones by itself', () => {
    const s = owning({
      'cobblestone-street': { count: 12, foil: 0 },
      bakery: { count: 3, foil: 0 },
      bookshop: { count: 2, foil: 0 },
      'clock-tower': { count: 3, foil: 0 },
      'grand-theater': { count: 2, foil: 0 },
      'lamp-post': { count: 1, foil: 0 },
    });
    expect(spareTotal(s)).toBe(2 + 2 + 1 + 2 + 1);
    expect(quickPicks(s)).toEqual([
      { itemId: 'cobblestone-street', cards: 2 },
      { itemId: 'bakery', cards: 2 },
      { itemId: 'bookshop', cards: 1 },
    ]);
    expect(recycleWood(quickPicks(s))).toBe(2 * 2 + 2 * 5 + 10);
  });

  it('pays the same rates as the server', () => {
    // `rarities.recycle_wood`, migration `recycle_cards`.
    expect(RECYCLE_WOOD).toEqual({ common: 2, uncommon: 5, rare: 10, epic: 30, legendary: 75 });
    expect(recycleWood([])).toBe(0);
    expect(recycleWood([{ itemId: 'clock-tower', cards: 2 }, { itemId: 'grand-theater', cards: 1 }])).toBe(135);
  });
});

describe('loop feedback (badge, pack summary, goal, next pack)', () => {
  it('badges buildings and props that stand in no city, never paths or spare copies', () => {
    const owned = addCards(initialData(), [
      card('cobblestone-street'),
      card('lamp-post'),
      card('bakery'),
      card('bakery'),
      card('flower-kiosk'),
    ]);
    expect(notInTown(owned)).toBe(3); // lamp, bakery, kiosk; the street is a path
    const bakeryBuilt = placeItem(owned, 'bakery', 0, 0)!;
    expect(notInTown(bakeryBuilt)).toBe(2); // the spare bakery doesn't count
    const kioskElsewhere = { ...bakeryBuilt, placedElsewhere: { 'flower-kiosk': 1 } };
    expect(notInTown(kioskElsewhere)).toBe(1);
  });

  it('marks first-time pulls and counts set progress, once per item', () => {
    const set = { items: [{ id: 'bakery' }, { id: 'lamp-post' }, { id: 'bookshop' }] } as never;
    const pity = { before: { sinceLegendary: 3, sinceEpic: 3 }, after: { sinceLegendary: 4, sinceEpic: 4 }, guaranteed: null };
    const before = addCards(initialData(), [card('bakery')]).collection;
    const news = packNews(before, [card('bakery'), card('lamp-post'), card('lamp-post'), card('corner-cafe')], set, pity, noFoil);
    expect([...news.newIds].sort()).toEqual(['corner-cafe', 'lamp-post']);
    expect([news.before, news.after, news.total, news.completed]).toEqual([1, 2, 3, false]);
    // The meter rides along for the summary (#123).
    expect(news.pity).toEqual(pity);
    const done = packNews(addCards(initialData(), [card('bakery'), card('lamp-post')]).collection, [card('bookshop')], set, pity, noFoil);
    expect(done.completed).toBe(true);
    // A set that was already complete isn't "completed" again.
    const again = packNews(
      addCards(initialData(), [card('bakery'), card('lamp-post'), card('bookshop')]).collection,
      [card('bookshop')],
      set,
      pity,
      noFoil,
    );
    expect(again.completed).toBe(false);
  });

  it("counts the pack's new foils once each and carries what they earned", () => {
    const set = { items: [{ id: 'bakery' }, { id: 'lamp-post' }, { id: 'bookshop' }] } as never;
    const pity = { before: NO_PITY, after: NO_PITY, guaranteed: null };
    // Bakery is owned as a foil, the lamp post only as a plain card.
    const before = addCards(initialData(), [card('bakery', true), card('lamp-post')]).collection;
    const reward = { itemId: 'golden-carousel' as const, wood: 1000 };
    const news = packNews(
      before,
      [card('bakery', true), card('lamp-post', true), card('lamp-post', true), card('bookshop'), card('corner-cafe', true)],
      set,
      pity,
      { wood: 60, reward },
    );
    expect(news.foil).toEqual({ before: 1, after: 2, wood: 60, reward });
    expect(packNews(before, [card('bakery')], set, pity, noFoil).foil).toEqual({ before: 1, after: 1, wood: 0, reward: null });
  });

  it('celebrates the daily goal once per day', () => {
    const s = { dateKey: '2026-11-29', stepsToday: 8000, goal: 8000 };
    expect(goalCelebrationDue(s, null)).toBe(true);
    expect(goalCelebrationDue(s, '2026-11-28')).toBe(true);
    expect(goalCelebrationDue(s, '2026-11-29')).toBe(false);
    expect(goalCelebrationDue({ ...s, stepsToday: 7999 }, null)).toBe(false);
    expect(goalCelebrationDue({ ...s, goal: 0 }, null)).toBe(false);
  });

  it('tracks progress toward the next pack', () => {
    expect(packProgress(150, 300)).toEqual({ ready: false, pct: 0.5, stepsToGo: 1500 });
    expect(packProgress(450, 300)).toEqual({ ready: true, pct: 1, stepsToGo: 0 });
  });
});

describe('raisePastDays (steps walked while the app was closed)', () => {
  const s = { ...initialData('2026-11-29'), history: { '2026-11-27': 4000 }, lifetimeSteps: 4000 };

  it('raises finished days, never lowers them, and leaves today alone', () => {
    const { next, raised } = raisePastDays(s, [
      { key: '2026-11-27', steps: 3000 }, // lower: kept at 4,000
      { key: '2026-11-28', steps: 6500.7 },
      { key: '2026-11-29', steps: 900 }, // today: raiseStepsToday's job
    ]);
    expect(next.history).toEqual({ '2026-11-27': 4000, '2026-11-28': 6500 });
    expect(next.lifetimeSteps).toBe(10500);
    expect(next.stepsToday).toBe(0);
    expect(raised).toEqual([{ key: '2026-11-28', steps: 6500 }]);
  });

  it('returns the same state when nothing goes up', () => {
    const { next, raised } = raisePastDays(s, [{ key: '2026-11-27', steps: 4000 }]);
    expect(next).toBe(s);
    expect(raised).toEqual([]);
  });
});

describe('expanded cities (each city its own lawn)', () => {
  const HOME = 'city-home';
  // Bought west, then north: 21×21 from (-5, -5); the old 16×16 lawn is still 0..15.
  const grown = { x: -5, y: -5, w: 21, h: 21 };
  const city = (bounds: { x: number; y: number; w: number; h: number }, expansions = 2) => ({
    id: HOME,
    name: null,
    position: 0,
    lots: 0,
    bounds,
    expansions,
  });
  const owned = {
    ...addCards(initialData(), [card('bakery'), card('bakery'), card('lamp-post'), card('flower-kiosk'), card('cobblestone-street')]),
    cities: [city(grown)],
    activeCityId: HOME,
  };

  it('reads the active city lawn, and a new city lawn before the first sync', () => {
    expect(boundsOf(owned)).toEqual(grown);
    expect(boundsOf(initialData())).toEqual(START_BOUNDS);
    expect(boundsOf({})).toEqual(START_BOUNDS);
    // activeCityId null means the first city.
    expect(boundsOf({ ...owned, activeCityId: null })).toEqual(grown);
  });

  it('indexes lots row by row from the top-left corner, negative or not', () => {
    expect(lotIndex(START_BOUNDS, 3, 2)).toBe(2 * 16 + 3); // same index as before expansion existed
    expect(lotIndex(grown, -5, -5)).toBe(0);
    expect(lotIndex(grown, 0, 0)).toBe(5 * 21 + 5);
    for (const i of [0, 7, 20, 21, 440]) expect(lotIndex(grown, ...lotXY(grown, i))).toBe(i);
    expect(inBounds(grown, -5, 15)).toBe(true);
    expect(inBounds(grown, -6, 0)).toBe(false);
    expect(inBounds(grown, 16, 0)).toBe(false);
    expect(inBounds(grown, -0.5, 0)).toBe(false);
  });

  it('places on new land with negative lots and refuses one lot outside', () => {
    const a = placeItem(owned, 'bakery', -5, -5)!; // covers (-5,-5) and (-4,-5)
    expect(a.city).toEqual([{ itemId: 'bakery', x: -5, y: -5 }]);
    expect(objectAt(a, -4, -5)).toEqual({ itemId: 'bakery', x: -5, y: -5 });
    expect(placeItem(a, 'lamp-post', -4, -5)).toBeNull(); // taken by the bakery's right half
    expect(placeItem(owned, 'lamp-post', -6, 0)).toBeNull();
    expect(placeItem(owned, 'lamp-post', 0, -6)).toBeNull();
    expect(placeItem(owned, 'bakery', 15, 0)).toBeNull(); // east edge didn't move
    expect(placeItem(owned, 'lamp-post', 15, 15)).not.toBeNull();
    // The same lot is off the lawn of a city that hasn't grown.
    expect(placeItem({ ...owned, cities: [city(START_BOUNDS, 0)] }, 'lamp-post', -1, 0)).toBeNull();
  });

  it('moves across the old edge and swaps on negative lots', () => {
    let s = placeItem(owned, 'lamp-post', 2, 2)!;
    s = placeItem(s, 'flower-kiosk', -3, -1)!;
    const moved = moveItem(s, 2, 2, -2, 4)!;
    expect(moved.city[0]).toEqual({ itemId: 'lamp-post', x: -2, y: 4 });
    const swapped = moveItem(moved, -2, 4, -3, -1)!;
    expect(swapped.city).toEqual([
      { itemId: 'lamp-post', x: -3, y: -1 },
      { itemId: 'flower-kiosk', x: -2, y: 4 },
    ]);
    expect(moveItem(moved, -2, 4, -6, 4)).toBeNull();
    // A queued move onto new land replays the same way.
    expect(applyCityOps(s, [{ cityId: HOME, op: 'move', fx: 2, fy: 2, tx: -5, ty: -5 }]).city[0]).toEqual({
      itemId: 'lamp-post',
      x: -5,
      y: -5,
    });
  });

  it('connects paths across negative lots', () => {
    let s = placeItem(owned, 'cobblestone-street', -1, 0)!;
    s = placeItem(s, 'cobblestone-street', 0, 0)!;
    expect(pathMask(s, -1, 0)).toBe(DIR.E);
    expect(pathMask(s, 0, 0)).toBe(DIR.W);
  });

  it('fits a city to the lawn it is given', () => {
    const tiles = [
      { itemId: 'lamp-post' as const, x: -3, y: -2 },
      { itemId: 'bakery' as const, x: 15, y: 0 }, // half off any lawn ending at x = 15
    ];
    expect(fitCity(tiles, grown)).toEqual([tiles[0]]);
    expect(fitCity(tiles)).toEqual([]); // a 16×16 lawn keeps neither
    const occ = occupancy(fitCity(tiles, grown), grown);
    expect(occ).toHaveLength(21 * 21);
    expect(occ[lotIndex(grown, -3, -2)]).toBe(0);
  });

  it('prices strips 500, 1,000, 1,500, 2,000 Wood, like the server', () => {
    expect([0, 1, 2, 3].map((expansions) => expandPrice({ expansions }))).toEqual([500, 1000, 1500, 2000]);
  });

  it('grows north and west into lower lots, south and east further out', () => {
    expect(EXPAND_LOTS).toBe(5); // must match game_config.expand_lots
    const sides: CitySide[] = ['north', 'east', 'south', 'west'];
    expect(sides.map((side) => expandedBounds(START_BOUNDS, side))).toEqual([
      { x: 0, y: -5, w: 16, h: 21 },
      { x: 0, y: 0, w: 21, h: 16 },
      { x: 0, y: 0, w: 16, h: 21 },
      { x: -5, y: 0, w: 21, h: 16 },
    ]);
  });

  it('stops each axis at the cap', () => {
    expect(MAX_CITY_SIZE).toBe(26); // must match game_config.max_city_size
    const wide = city({ x: -5, y: 0, w: 26, h: 16 });
    expect(canExpand(wide, 'east')).toBe(false);
    expect(canExpand(wide, 'west')).toBe(false);
    expect(canExpand(wide, 'north')).toBe(true);
    expect(canExpand(city(grown), 'south')).toBe(true); // 21 + 5 = 26 is still allowed
    expect(canExpand(city({ x: 0, y: -5, w: 16, h: 26 }), 'south')).toBe(false);
  });

  it('lists the sides a city can still grow on', () => {
    expect(expandableSides(city(START_BOUNDS))).toEqual(['north', 'east', 'south', 'west']);
    expect(expandableSides(city({ x: -5, y: 0, w: 26, h: 16 }))).toEqual(['north', 'south']);
    expect(expandableSides(city({ x: -5, y: -5, w: 26, h: 26 }))).toEqual([]);
  });

  it('gives the strip a side adds, outside the old lawn', () => {
    expect(expandStrip(grown, 'north')).toEqual({ x: -5, y: -10, w: 21, h: 5 });
    expect(expandStrip(grown, 'south')).toEqual({ x: -5, y: 16, w: 21, h: 5 });
    expect(expandStrip(grown, 'west')).toEqual({ x: -10, y: -5, w: 5, h: 21 });
    expect(expandStrip(grown, 'east')).toEqual({ x: 16, y: -5, w: 5, h: 21 });
    // The strip and the old lawn together are the grown lawn.
    for (const side of ['north', 'east', 'south', 'west'] as CitySide[]) {
      const s = expandStrip(START_BOUNDS, side);
      expect(s.w * s.h + 16 * 16).toBe(expandedBounds(START_BOUNDS, side).w * expandedBounds(START_BOUNDS, side).h);
    }
  });

  it('orders the rows of a strip from the old edge outwards', () => {
    expect(stripRows(START_BOUNDS, 'north').map((r) => r.y)).toEqual([-1, -2, -3, -4, -5]);
    expect(stripRows(START_BOUNDS, 'south').map((r) => r.y)).toEqual([16, 17, 18, 19, 20]);
    expect(stripRows(START_BOUNDS, 'west').map((r) => r.x)).toEqual([-1, -2, -3, -4, -5]);
    expect(stripRows(START_BOUNDS, 'east')[0]).toEqual({ x: 16, y: 0, w: 1, h: 16 });
  });

  it('tells which side grew between two lawns, if it was one strip', () => {
    expect(grownSide(START_BOUNDS, { x: 0, y: -5, w: 16, h: 21 })).toBe('north');
    expect(grownSide(START_BOUNDS, { x: 0, y: 0, w: 21, h: 16 })).toBe('east');
    expect(grownSide(START_BOUNDS, START_BOUNDS)).toBeNull();
    expect(grownSide(START_BOUNDS, { x: -5, y: -5, w: 21, h: 21 })).toBeNull(); // two strips at once
  });

  it('labels a lawn size, and only shows it once the city has grown', () => {
    expect(sizeLabel({ w: 16, h: 21 })).toBe('16 × 21');
    expect(grownSizeLabel(START_BOUNDS)).toBeNull();
    expect(grownSizeLabel(grown)).toBe('21 × 21');
  });

  it('reads loose lawn values with the server table checks', () => {
    expect(boundsFrom(-5, -10, 21, 26)).toEqual({ x: -5, y: -10, w: 21, h: 26 });
    expect(boundsFrom(undefined, 0, 16, 16)).toEqual(START_BOUNDS);
    expect(boundsFrom(1, 0, 16, 16)).toEqual(START_BOUNDS); // the corner never moves right
    expect(boundsFrom(-33, 0, 40, 16)).toEqual(START_BOUNDS);
    expect(boundsFrom(0, 0, 65, 16)).toEqual(START_BOUNDS);
    expect(boundsFrom(0, 0, 0, 16)).toEqual(START_BOUNDS);
    expect(boundsFrom(0, 0, 16.5, 16)).toEqual(START_BOUNDS);
  });
});

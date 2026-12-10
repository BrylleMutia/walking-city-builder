import { initialData } from './gameLogic';
import { applyServerState, toBuyPity, toPackCards, toPityBySet, type ServerState } from './serverState';

const server: ServerState = {
  profile: {
    display_name: 'Walker',
    step_goal: 9000,
    balance: 1234,
    lifetime_steps: 5678,
    packs_opened: 2,
    is_tester: false,
  },
  steps: { '2026-11-17': 800, '2026-11-16': 4000, '2026-11-10': 0 },
  inventory: {
    'cobblestone-street': { count: 4, foil: 1 },
    bakery: { count: 1, foil: 0 },
    'not-in-this-app-version': { count: 3, foil: 0 },
  },
  city: [
    { x: 1, y: 2, item_id: 'cobblestone-street' },
    { x: 5, y: 5, item_id: 'not-in-this-app-version' },
  ],
};

describe('applyServerState with several cities', () => {
  it('takes the cities, the active one and what stands in the others', () => {
    const multi: ServerState = {
      ...server,
      city: [{ x: 1, y: 2, item_id: 'cobblestone-street' }],
      cities: [
        { id: 'a', name: null, position: 0, lots: 1 },
        { id: 'b', name: 'Harbor Side', position: 1, lots: 2 },
      ],
      city_id: 'b',
      placed: { 'cobblestone-street': 3, bakery: 1, 'not-in-this-app-version': 2 },
    };
    const s = applyServerState(initialData('2026-11-17'), multi, '2026-11-17');
    expect(s.activeCityId).toBe('b');
    expect(s.cities.map((c) => c.name)).toEqual([null, 'Harbor Side']);
    // An older server sends no lawn: every city is 16×16 then.
    expect(s.cities[0]).toMatchObject({ bounds: { x: 0, y: 0, w: 16, h: 16 }, expansions: 0 });
    // 3 cobblestones placed in all, 1 here: 2 elsewhere.
    expect(s.placedElsewhere).toEqual({ 'cobblestone-street': 2, bakery: 1 });
  });

  it("takes each city's own lawn, falling back to 16×16 for values that make no sense", () => {
    const grown: ServerState = {
      ...server,
      cities: [
        { id: 'a', name: null, position: 0, lots: 1, min_x: -5, min_y: -10, width: 21, height: 26, expansions: 3 },
        { id: 'b', name: null, position: 1, lots: 0, min_x: 3, min_y: 0, width: 16, height: 16, expansions: -1 },
        { id: 'c', name: null, position: 2, lots: 0, min_x: -5, min_y: 0, width: null as unknown as number, height: 16 },
      ],
      city_id: 'a',
    };
    const s = applyServerState(initialData('2026-11-17'), grown, '2026-11-17');
    expect(s.cities.map((c) => [c.bounds, c.expansions])).toEqual([
      [{ x: -5, y: -10, w: 21, h: 26 }, 3],
      [{ x: 0, y: 0, w: 16, h: 16 }, 0],
      [{ x: 0, y: 0, w: 16, h: 16 }, 0],
    ]);
  });

  it('keeps a lawn object across refreshes until the lawn really changes', () => {
    const lawn = (h: number): ServerState => ({
      ...server,
      cities: [{ id: 'a', name: null, position: 0, lots: 0, min_x: 0, min_y: 0, width: 16, height: h, expansions: 0 }],
      city_id: 'a',
    });
    const first = applyServerState(initialData('2026-11-17'), lawn(16), '2026-11-17');
    const again = applyServerState(first, lawn(16), '2026-11-17');
    // Same numbers: the very same object, so the City tab sees no change.
    expect(again.cities[0].bounds).toBe(first.cities[0].bounds);
    const grown = applyServerState(again, lawn(21), '2026-11-17');
    expect(grown.cities[0].bounds).not.toBe(first.cities[0].bounds);
    expect(grown.cities[0].bounds).toEqual({ x: 0, y: 0, w: 16, h: 21 });
  });

  it('leaves the city fields alone when an older server sends none', () => {
    const local = { ...initialData('2026-11-17'), cities: [{ id: 'a', name: null, position: 0, lots: 0, bounds: { x: 0, y: 0, w: 16, h: 16 }, expansions: 0 }], activeCityId: 'a' };
    const s = applyServerState(local, server, '2026-11-17');
    expect(s.activeCityId).toBe('a');
    expect(s.cities).toHaveLength(1);
  });
});

describe('applyServerState', () => {
  it('takes balances, steps, inventory and city from the server', () => {
    const local = { ...initialData('2026-11-17'), stepsToday: 99, balance: 1 };
    const s = applyServerState(local, server, '2026-11-17');
    expect(s.balance).toBe(1234);
    expect(s.goal).toBe(9000);
    expect(s.lifetimeSteps).toBe(5678);
    expect(s.packsOpened).toBe(2);
    expect(s.stepsToday).toBe(800);
    expect(s.history).toEqual({ '2026-11-16': 4000 });
    expect(s.collection['cobblestone-street']).toEqual({ count: 4, foil: 1 });
    expect(s.city).toEqual([{ itemId: 'cobblestone-street', x: 1, y: 2 }]);
  });

  it('takes each past day\'s goal; today follows the profile goal', () => {
    const local = { ...initialData('2026-11-17'), historyGoals: { '2026-11-01': 5000 } };
    const withGoals = { ...server, step_goals: { '2026-11-17': 9000, '2026-11-16': 6000, '2026-11-10': 7000 } };
    const s = applyServerState(local, withGoals, '2026-11-17');
    // Only days in the history: not today, not a day without steps; cached ones are replaced.
    expect(s.historyGoals).toEqual({ '2026-11-16': 6000 });
    expect(s.goal).toBe(9000);
  });

  it('keeps the cached day goals when an older server sends none', () => {
    const local = { ...initialData('2026-11-17'), historyGoals: { '2026-11-16': 5000 } };
    expect(applyServerState(local, server, '2026-11-17').historyGoals).toEqual({ '2026-11-16': 5000 });
  });

  it('skips items this app version does not know', () => {
    const s = applyServerState(initialData('2026-11-17'), server, '2026-11-17');
    expect(Object.keys(s.collection)).not.toContain('not-in-this-app-version');
    expect(s.city).toHaveLength(1);
  });

  it('keeps today’s not-yet-synced steps only when asked', () => {
    const local = { ...initialData('2026-11-17'), stepsToday: 1000 };
    const kept = applyServerState(local, server, '2026-11-17', true);
    expect(kept.stepsToday).toBe(1000);
    // Their Wood isn't rolled yet: the balance is the server's.
    expect(kept.balance).toBe(1234);
    expect(kept.lifetimeSteps).toBe(5678 + 200);
    // Server ahead (another device walked more today): the server wins.
    const behind = applyServerState({ ...local, stepsToday: 500 }, server, '2026-11-17', true);
    expect(behind.stepsToday).toBe(800);
    expect(behind.balance).toBe(1234);
    // Steps from a previous day are never carried into today.
    const old = applyServerState({ ...local, dateKey: '2026-11-16' }, server, '2026-11-17', true);
    expect(old.stepsToday).toBe(800);
    expect(applyServerState(local, server, '2026-11-17').stepsToday).toBe(800);
  });

  it('takes the Legendary meter per set, or keeps the cached one from an older server', () => {
    const local = { ...initialData('2026-11-17'), pity: { 'neon-harbor': { sinceLegendary: 2, sinceEpic: 2 } } };
    expect(applyServerState(local, server, '2026-11-17').pity).toEqual(local.pity);
    const withPity = {
      ...server,
      pity: { 'cozy-downtown': { since_legendary: 9, since_epic: 1 }, 'neon-harbor': { since_legendary: 0, since_epic: 0 } },
    };
    expect(applyServerState(local, withPity, '2026-11-17').pity).toEqual({
      'cozy-downtown': { sinceLegendary: 9, sinceEpic: 1 },
      'neon-harbor': { sinceLegendary: 0, sinceEpic: 0 },
    });
  });

  it('keeps local values when the profile is missing', () => {
    const s = applyServerState(initialData('2026-11-17'), { ...server, profile: null }, '2026-11-17');
    expect(s.balance).toBe(initialData().balance);
  });
});

describe('toPityBySet', () => {
  it('reads broken counts as 0, clamps to the caps and drops sets this build does not ship', () => {
    expect(
      toPityBySet({
        'cozy-downtown': { since_legendary: 30, since_epic: -1 },
        'neon-harbor': { since_legendary: '4', since_epic: 2.5 },
        'blossom-gardens': 'lots',
        'future-set': { since_legendary: 3, since_epic: 3 },
      }),
    ).toEqual({
      'cozy-downtown': { sinceLegendary: 12, sinceEpic: 0 },
      'neon-harbor': { sinceLegendary: 0, sinceEpic: 2 },
    });
    expect(toPityBySet(null)).toEqual({});
    expect(toPityBySet([])).toEqual({});
  });
});

describe('toBuyPity', () => {
  it("reads buy_pack's counts after the pack and its guarantee", () => {
    expect(toBuyPity({ since_legendary: 0, since_epic: 0, guaranteed: 'legendary' })).toEqual({
      after: { sinceLegendary: 0, sinceEpic: 0 },
      guaranteed: 'legendary',
    });
    expect(toBuyPity({ since_legendary: 5, since_epic: 9, guaranteed: 'mythic' })).toEqual({
      after: { sinceLegendary: 5, sinceEpic: 5 },
      guaranteed: null,
    });
  });

  it('is null when the answer has no meter (the cards decide then)', () => {
    expect(toBuyPity(undefined)).toBeNull();
    expect(toBuyPity('pity')).toBeNull();
  });
});

describe('toPackCards', () => {
  it('orders cards by position and attaches local item data', () => {
    const cards = toPackCards([
      { position: 1, item_id: 'grand-theater', rarity: 'legendary', foil: true },
      { position: 0, item_id: 'lamp-post', rarity: 'common', foil: false },
    ]);
    expect(cards.map((c) => c.item.id)).toEqual(['lamp-post', 'grand-theater']);
    expect(cards[1]).toMatchObject({ rarity: 'legendary', foil: true, uid: '1-grand-theater' });
  });
});

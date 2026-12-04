import { sanitizePlayerStats, toPlayerStats } from './statsState';

const zeroPulls = { common: 0, uncommon: 0, rare: 0, epic: 0, legendary: 0 };

describe('toPlayerStats', () => {
  it('maps a full answer from get_my_stats', () => {
    const stats = toPlayerStats({
      days_walked: 9,
      best_day: { day: '2025-10-29', steps: 20000 },
      longest_streak: 4,
      months: [
        { month: '2026-11', steps: 60000 },
        { month: '2026-12', steps: 12000 },
      ],
      pulls: { common: 2, uncommon: 0, rare: 1, epic: 1, legendary: 1 },
      foils: 2,
      packs_by_set: { 'cozy-downtown': 2, 'neon-harbor': 1 },
      wood_spent_on_packs: 1100,
    });
    expect(stats).toEqual({
      daysWalked: 9,
      bestDay: { day: '2025-10-29', steps: 20000 },
      longestStreak: 4,
      months: [
        { month: '2026-11', steps: 60000 },
        { month: '2026-12', steps: 12000 },
      ],
      pulls: { common: 2, uncommon: 0, rare: 1, epic: 1, legendary: 1 },
      foils: 2,
      packsBySet: { 'cozy-downtown': 2, 'neon-harbor': 1 },
      woodSpentOnPacks: 1100,
    });
  });

  it("gives a new player's zeros and a null best day", () => {
    expect(
      toPlayerStats({
        days_walked: 0,
        best_day: null,
        longest_streak: 0,
        months: [{ month: '2026-12', steps: 0 }],
        pulls: zeroPulls,
        foils: 0,
        packs_by_set: {},
        wood_spent_on_packs: 0,
      }),
    ).toEqual({
      daysWalked: 0,
      bestDay: null,
      longestStreak: 0,
      months: [{ month: '2026-12', steps: 0 }],
      pulls: zeroPulls,
      foils: 0,
      packsBySet: {},
      woodSpentOnPacks: 0,
    });
  });

  it.each([null, undefined, 'oops', 42, []])('turns a missing or broken answer (%p) into empty stats', (raw) => {
    expect(toPlayerStats(raw)).toEqual({
      daysWalked: 0,
      bestDay: null,
      longestStreak: 0,
      months: [],
      pulls: zeroPulls,
      foils: 0,
      packsBySet: {},
      woodSpentOnPacks: 0,
    });
  });

  it('cleans odd fields instead of passing them on', () => {
    const stats = toPlayerStats({
      days_walked: '12', // a bigint sent as text
      best_day: { day: 'yesterday', steps: 500 },
      longest_streak: -3,
      months: [{ month: '2026-13x', steps: 5 }, { month: '2026-10', steps: 'lots' }, null, { steps: 9 }],
      pulls: { common: 3.7, mythic: 9, rare: Number.NaN },
      foils: Infinity,
      packs_by_set: { 'cozy-downtown': 2, 'future-set': 1, broken: 'x', none: 0 },
      wood_spent_on_packs: 300.9,
    });
    expect(stats).toEqual({
      daysWalked: 12,
      bestDay: null,
      longestStreak: 0,
      months: [{ month: '2026-10', steps: 0 }],
      pulls: { ...zeroPulls, common: 3 },
      foils: 0,
      packsBySet: { 'cozy-downtown': 2, 'future-set': 1 },
      woodSpentOnPacks: 300,
    });
  });

  it('drops a best day without steps', () => {
    expect(toPlayerStats({ best_day: { day: '2026-12-01', steps: 0 } }).bestDay).toBeNull();
  });
});

describe('sanitizePlayerStats', () => {
  const cached = {
    daysWalked: 9,
    bestDay: { day: '2025-10-29', steps: 20000 },
    longestStreak: 4,
    months: [
      { month: '2026-11', steps: 60000 },
      { month: '2026-12', steps: 12000 },
    ],
    pulls: { common: 2, uncommon: 0, rare: 1, epic: 1, legendary: 1 },
    foils: 2,
    packsBySet: { 'cozy-downtown': 2 },
    woodSpentOnPacks: 1100,
  };

  it('keeps a cached result unchanged', () => {
    expect(sanitizePlayerStats(cached)).toEqual(cached);
    expect(sanitizePlayerStats(JSON.parse(JSON.stringify(cached)))).toEqual(cached);
  });

  it('reads anything but an object as never loaded', () => {
    for (const v of [undefined, null, 0, 'x', [], true]) expect(sanitizePlayerStats(v)).toBeNull();
  });

  it('repairs broken fields one by one', () => {
    expect(
      sanitizePlayerStats({
        ...cached,
        daysWalked: -3,
        bestDay: { day: 'yesterday', steps: 5 },
        months: [{ month: '2026-13x', steps: 1 }, { month: '2026-12', steps: 'many' }],
        pulls: { rare: 2, mythic: 9 },
        woodSpentOnPacks: NaN,
      }),
    ).toEqual({
      ...cached,
      daysWalked: 0,
      bestDay: null,
      months: [{ month: '2026-12', steps: 0 }],
      pulls: { ...zeroPulls, rare: 2 },
      woodSpentOnPacks: 0,
    });
  });
});

import { PLAYABLE_SETS } from '../data/sets';
import { cozyDowntown } from '../data/sets/cozyDowntown';
import { initialData, type DayData } from '../state/gameLogic';
import {
  LEVEL_STEPS,
  collectionStats,
  dateOfKey,
  levelOf,
  levelProgress,
  walkingStats,
} from './stats';

// Tests run in Europe/Berlin (jest.global-setup.js), so the DST change on
// 25 Oct 2026 falls inside some windows below.

const days = (today: string, history: Record<string, number>, extra: Partial<DayData> = {}): DayData => ({
  dateKey: today,
  stepsToday: 0,
  history,
  historyGoals: {},
  goal: 5000,
  ...extra,
});

describe('levels', () => {
  it('starts at level 1 and moves every 10,000 lifetime steps', () => {
    expect(levelOf(0)).toBe(1);
    expect(levelOf(9_999)).toBe(1);
    expect(levelOf(10_000)).toBe(2);
    expect(levelOf(-50)).toBe(1);
    expect(levelProgress(0)).toEqual({ level: 1, pct: 0, toNext: LEVEL_STEPS });
    expect(levelProgress(12_500)).toEqual({ level: 2, pct: 0.25, toNext: 7_500 });
  });
});

describe('walkingStats', () => {
  const today = new Date(2026, 10, 20, 15, 0); // 2026-11-20

  it('is all zeros for a new player', () => {
    expect(walkingStats(days('2026-11-20', {}), today)).toEqual({
      days: 30,
      total: 0,
      average: 0,
      activeDays: 0,
      best: 0,
      bestDay: null,
      goalDays: 0,
    });
  });

  it('counts a missing day as zero and averages from the first walked day', () => {
    // Walked 3 days ago, skipped 2 days ago, walked yesterday and today.
    const s = days('2026-11-20', { '2026-11-17': 6000, '2026-11-19': 3000 }, { stepsToday: 1000 });
    const w = walkingStats(s, today);
    expect(w.total).toBe(10_000);
    expect(w.activeDays).toBe(4); // 17, 18 (gap), 19, 20
    expect(w.average).toBe(2_500);
    expect(w.best).toBe(6_000);
    expect(w.bestDay).toBe('2026-11-17');
    expect(w.goalDays).toBe(1);
  });

  it('ignores days older than the window', () => {
    const s = days('2026-11-20', { '2026-10-21': 9000, '2026-10-22': 4000 });
    const w = walkingStats(s, today);
    // The window is 22 Oct … 20 Nov.
    expect(w.total).toBe(4_000);
    expect(w.activeDays).toBe(30);
  });

  it('judges each day by its own goal when the goal changed mid-window', () => {
    const s = days(
      '2026-11-20',
      { '2026-11-10': 6000, '2026-11-11': 6000, '2026-11-18': 6000 },
      // Goal was 5,000 on the 10th, 8,000 from the 11th; the current goal is 8,000.
      { historyGoals: { '2026-11-10': 5000, '2026-11-11': 8000 }, goal: 8000 },
    );
    // 10th met (5,000); 11th missed (8,000); 18th has no stored goal → current 8,000, missed.
    expect(walkingStats(s, today).goalDays).toBe(1);
  });

  it('counts today only once it reaches the goal', () => {
    const base = days('2026-11-20', { '2026-11-19': 5000 });
    expect(walkingStats({ ...base, stepsToday: 4999 }, today).goalDays).toBe(1);
    expect(walkingStats({ ...base, stepsToday: 5000 }, today).goalDays).toBe(2);
  });

  it('gives a tie for the best day to the more recent day', () => {
    const s = days('2026-11-20', { '2026-11-12': 7000, '2026-11-15': 7000 });
    expect(walkingStats(s, today).bestDay).toBe('2026-11-15');
  });

  it('holds exactly 30 calendar days across a DST change', () => {
    // 25 Oct 2026 is 23 h long in Berlin; adding 24 h steps would skip or repeat a day.
    const dstToday = new Date(2026, 10, 5, 0, 30); // 2026-11-05, just after midnight
    const s = days('2026-11-05', { '2026-10-07': 1000, '2026-10-25': 2000, '2026-10-26': 3000, '2026-10-06': 99 });
    const w = walkingStats(s, dstToday);
    expect(w.days).toBe(30);
    expect(w.total).toBe(6_000); // 6 Oct is just outside (7 Oct … 5 Nov)
    expect(w.activeDays).toBe(30);
  });
});

describe('dateOfKey', () => {
  it('names the local day, not UTC midnight', () => {
    const d = dateOfKey('2026-10-25');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 9, 25, 0]);
  });
});

describe('collectionStats', () => {
  it('starts at zero with one city for a new player', () => {
    const c = collectionStats(initialData('2026-11-20'), PLAYABLE_SETS);
    expect(c.collected).toBe(0);
    expect(c.total).toBe(PLAYABLE_SETS.reduce((n, s) => n + s.items.length, 0));
    expect(c.sets.every((p) => p.collected === 0 && !p.complete)).toBe(true);
    expect(c).toMatchObject({ foils: 0, packsOpened: 0, cities: 1, lots: 0 });
  });

  it('reports set progress, foils and packs', () => {
    const s = initialData('2026-11-20');
    s.collection = Object.fromEntries(cozyDowntown.items.map((i) => [i.id, { count: 1, foil: 0 }]));
    s.collection['bakery'] = { count: 3, foil: 2 };
    s.packsOpened = 7;
    const c = collectionStats(s, PLAYABLE_SETS);
    const cozy = c.sets.find((p) => p.id === 'cozy-downtown')!;
    expect(cozy).toMatchObject({ collected: 13, total: 13, complete: true, name: 'Cozy Downtown' });
    expect(c.sets.filter((p) => p.complete)).toHaveLength(1);
    expect(c.foils).toBe(2);
    expect(c.packsOpened).toBe(7);
  });

  it('counts the active city live and the others from the server', () => {
    const s = initialData('2026-11-20');
    // Fountain Plaza is 2×2 (4 lots), the lamp post 1 lot.
    s.city = [
      { itemId: 'fountain-plaza', x: 2, y: 2 },
      { itemId: 'lamp-post', x: 6, y: 6 },
    ];
    // Before the first sync: no city list, only the live one.
    expect(collectionStats(s, PLAYABLE_SETS)).toMatchObject({ cities: 1, lots: 5 });

    s.cities = [
      { id: 'a', name: null, position: 0, lots: 1 }, // stale: the live count wins
      { id: 'b', name: 'Harbor', position: 1, lots: 9 },
    ];
    s.activeCityId = 'a';
    expect(collectionStats(s, PLAYABLE_SETS)).toMatchObject({ cities: 2, lots: 14 });
  });
});

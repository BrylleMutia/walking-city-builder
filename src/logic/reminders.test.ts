// Runs in Europe/Berlin (jest.global-setup.js), so the daylight-saving cases mean something
// on any machine.
import { SET_LISTINGS, type SetListing } from '../data/sets';
import { dayKey } from '../state/gameLogic';
import {
  DEFAULT_NOTIFY,
  PLAN_DAYS,
  REMINDER_PRESETS,
  formatReminderTime,
  outOfQuietHours,
  packStretchOver,
  planReminders,
  presetOf,
  reminderRoute,
  reminderSnapshot,
  type ReminderSettings,
  type ReminderSnapshot,
} from './reminders';

// Tuesday 1 December 2026, 10:00 local.
const NOW = new Date(2026, 11, 1, 10, 0);

function snap(over: Partial<ReminderSnapshot> = {}, now = NOW): ReminderSnapshot {
  return {
    dateKey: dayKey(now),
    stepsToday: 0,
    history: {},
    historyGoals: {},
    streakInfo: null,
    goal: 8000,
    balance: 0,
    packReadyNotifiedFor: null,
    ...over,
  };
}

const ALL_ON: ReminderSettings = { walk: true, packReady: true, expiring: true, time: { h: 18, m: 0 } };
const ONLY = (kind: 'walk' | 'packReady' | 'expiring', time = ALL_ON.time): ReminderSettings => ({
  walk: kind === 'walk',
  packReady: kind === 'packReady',
  expiring: kind === 'expiring',
  time,
});

const hm = (d: Date) => `${d.getHours()}:${`${d.getMinutes()}`.padStart(2, '0')}`;

describe('walk reminders', () => {
  it('plans one a day at the chosen time, up to a week ahead', () => {
    const walks = planReminders(snap(), ONLY('walk'), NOW);
    expect(walks.map((r) => r.id)).toEqual([
      'walk-2026-12-01',
      'walk-2026-12-02',
      'walk-2026-12-03',
      'walk-2026-12-04',
      'walk-2026-12-05',
      'walk-2026-12-06',
      'walk-2026-12-07',
    ]);
    expect(walks.every((r) => hm(r.at) === '18:00' && r.route === '/')).toBe(true);
  });

  it("skips today's once the goal is met", () => {
    const walks = planReminders(snap({ stepsToday: 8000 }), ONLY('walk'), NOW);
    expect(walks[0].id).toBe('walk-2026-12-02');
    expect(walks).toHaveLength(6);
  });

  it("skips today's once its time has passed, and still covers a week", () => {
    const evening = new Date(2026, 11, 1, 19, 0);
    const walks = planReminders(snap({}, evening), ONLY('walk'), evening);
    expect(walks.map((r) => r.id)[0]).toBe('walk-2026-12-02');
    expect(walks.at(-1)?.id).toBe('walk-2026-12-08');
  });

  it('keeps the exact time picked, even inside quiet hours', () => {
    const walks = planReminders(snap(), ONLY('walk', { h: 7, m: 30 }), NOW);
    expect(hm(walks[0].at)).toBe('7:30');
    expect(walks[0].id).toBe('walk-2026-12-02');
  });

  describe('copy', () => {
    const streakOf3 = { '2026-11-28': 8000, '2026-11-29': 9000, '2026-11-30': 8000 };

    it('talks about the streak when it is 2+ days and today is under 25% of the goal', () => {
      const [today] = planReminders(snap({ history: streakOf3, stepsToday: 1999 }), ONLY('walk'), NOW);
      expect(today.title).toBe('Keep your 3-day streak going');
      expect(today.body).toBe('Reach today’s goal to make it 4 days.');
    });

    it('talks about the goal from 25% on, without a step count', () => {
      const [today] = planReminders(snap({ history: streakOf3, stepsToday: 2000 }), ONLY('walk'), NOW);
      expect(today.title).toBe('Time for a walk');
      expect(today.body).toBe('There’s still time to reach your 8,000-step goal today.');
      expect(today.body).not.toContain('2,000');
    });

    it('needs two goal days in a row for the streak copy', () => {
      // One goal day, and a run broken by a day below the goal.
      const histories: Record<string, number>[] = [
        { '2026-11-30': 8000 },
        { '2026-11-28': 8000, '2026-11-29': 7999, '2026-11-30': 8000 },
      ];
      for (const history of histories) {
        const [today] = planReminders(snap({ history }), ONLY('walk'), NOW);
        expect(today.title).toBe('Time for a walk');
      }
    });

    it('uses the plain copy on later days, whose steps are unknown', () => {
      const [, tomorrow, ...rest] = planReminders(snap({ history: streakOf3 }), ONLY('walk'), NOW);
      for (const r of [tomorrow, ...rest]) {
        expect(r.title).toBe('Time for a walk');
        expect(r.body).toBe('Every step can drop Wood for your next pack.');
      }
    });

    it('reads a snapshot from yesterday as yesterday, with no steps yet today', () => {
      const s = snap({ dateKey: '2026-11-30', stepsToday: 9000, history: { '2026-11-29': 8000 } });
      const [today] = planReminders(s, ONLY('walk'), NOW);
      expect(today.id).toBe('walk-2026-12-01');
      expect(today.title).toBe('Keep your 2-day streak going');
    });

    it('judges past days by their own goal, today by the current one', () => {
      // The goal went from 6,000 to 10,000 today: the 3-day run still stands.
      const history = { '2026-11-28': 6500, '2026-11-29': 6000, '2026-11-30': 7000 };
      const historyGoals = { '2026-11-28': 6000, '2026-11-29': 6000, '2026-11-30': 6000 };
      const [today] = planReminders(snap({ history, historyGoals, goal: 10000, stepsToday: 2000 }), ONLY('walk'), NOW);
      expect(today.title).toBe('Keep your 3-day streak going');
    });

    it('freezes the goal of a stale snapshot’s day', () => {
      // Yesterday ended at 9,000 of a 9,000 goal; the same snapshot must not judge it by a later goal.
      const s = snap({ dateKey: '2026-11-30', stepsToday: 9000, goal: 9000, history: { '2026-11-29': 9500 } });
      const [today] = planReminders(s, ONLY('walk'), NOW);
      expect(today.title).toBe('Keep your 2-day streak going');
    });
  });
});

describe('pack-ready reminder', () => {
  const ready = planReminders(snap({ balance: 300 }), ONLY('packReady'), NOW);

  it('names the cheapest live set and opens its page', () => {
    expect(ready).toHaveLength(1);
    expect(ready[0]).toMatchObject({
      id: 'packReady-2026-12-01',
      title: 'A Cozy Downtown pack is ready',
      route: '/set/cozy-downtown',
    });
  });

  it('waits until a pack is affordable', () => {
    expect(planReminders(snap({ balance: 299 }), ONLY('packReady'), NOW)).toEqual([]);
  });

  it('fires once per stretch: the same balance gets no second reminder', () => {
    expect(planReminders(snap({ balance: 300, packReadyNotifiedFor: 300 }), ONLY('packReady'), NOW)).toEqual([]);
    expect(planReminders(snap({ balance: 340, packReadyNotifiedFor: 300 }), ONLY('packReady'), NOW)).toHaveLength(1);
  });

  it('comes 2 h after now, or at the walk time if that is sooner', () => {
    expect(hm(ready[0].at)).toBe('12:00');
    const five = new Date(2026, 11, 1, 17, 0);
    const [atWalk] = planReminders(snap({ balance: 300 }, five), ONLY('packReady'), five);
    expect(hm(atWalk.at)).toBe('18:00');
  });

  it('moves out of quiet hours, across midnight and the new year', () => {
    const cases: [Date, string][] = [
      [new Date(2026, 11, 1, 22, 30), '2026-12-02 9:00'],
      [new Date(2026, 11, 31, 23, 50), '2027-01-01 9:00'],
      [new Date(2026, 11, 1, 6, 0), '2026-12-01 9:00'],
      [new Date(2026, 11, 1, 19, 30), '2026-12-02 9:00'], // 21:30 is quiet
    ];
    for (const [now, want] of cases) {
      const [r] = planReminders(snap({ balance: 300 }, now), ONLY('packReady'), now);
      expect(`${dayKey(r.at)} ${hm(r.at)}`).toBe(want);
    }
  });

  it('prices from live listings only', () => {
    const neon = SET_LISTINGS[1];
    const soon: SetListing = { ...neon, id: 'soon', name: 'Soon', price: 100, set: undefined };
    const listings = [neon, soon];
    expect(planReminders(snap({ balance: 200 }), ONLY('packReady'), NOW, listings)).toEqual([]);
    const [r] = planReminders(snap({ balance: 500 }), ONLY('packReady'), NOW, listings);
    expect(r.title).toBe('A Neon Harbor pack is ready');
    expect(planReminders(snap({ balance: 500 }), ONLY('packReady'), NOW, [soon])).toEqual([]);
  });
});

describe('expiring-steps reminder', () => {
  it("warns 2 days before today's steps stop counting, and opens Home", () => {
    const [r] = planReminders(snap(), ONLY('expiring'), NOW);
    expect(r).toMatchObject({
      id: 'expiring-2026-12-06',
      title: 'Steps from Tuesday stop counting in 2 days',
      body: 'Open Stridewood to turn them into Wood.',
      route: '/',
    });
    expect(hm(r.at)).toBe('10:00');
  });

  it('moves out of quiet hours', () => {
    const late = new Date(2026, 11, 1, 22, 30);
    const [r] = planReminders(snap({}, late), ONLY('expiring'), late);
    expect(`${dayKey(r.at)} ${hm(r.at)}`).toBe('2026-12-07 9:00');
  });
});

describe('the whole plan', () => {
  const s = snap({ balance: 300, stepsToday: 500 });

  it('turns each kind off on its own', () => {
    const kinds = (set: ReminderSettings) => [...new Set(planReminders(s, set, NOW).map((r) => r.kind))].sort();
    expect(kinds(ALL_ON)).toEqual(['expiring', 'packReady', 'walk']);
    expect(kinds({ ...ALL_ON, walk: false })).toEqual(['expiring', 'packReady']);
    expect(kinds({ ...ALL_ON, packReady: false })).toEqual(['expiring', 'walk']);
    expect(kinds({ ...ALL_ON, expiring: false })).toEqual(['packReady', 'walk']);
    expect(planReminders(s, { ...ALL_ON, walk: false, packReady: false, expiring: false }, NOW)).toEqual([]);
  });

  it('is sorted, after now, at most a week ahead, with unique ids', () => {
    const plan = planReminders(s, ALL_ON, NOW);
    const limit = new Date(2026, 11, 1 + PLAN_DAYS, 10, 0).getTime();
    const times = plan.map((r) => r.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times.every((t) => t > NOW.getTime() && t <= limit)).toBe(true);
    expect(new Set(plan.map((r) => r.id)).size).toBe(plan.length);
  });

  it('keeps the same ids when planned again later the same day', () => {
    const later = new Date(2026, 11, 1, 11, 15);
    const ids = (now: Date) => planReminders(snap({ balance: 300, stepsToday: 500 }, now), ALL_ON, now).map((r) => r.id);
    expect(ids(later)).toEqual(ids(NOW));
  });

  it('never states a step count or shouts', () => {
    const plan = planReminders(snap({ balance: 300, stepsToday: 1234, history: { '2026-11-30': 8000 } }), ALL_ON, NOW);
    for (const r of plan) {
      expect(`${r.title} ${r.body}`).not.toMatch(/1,?234|!/);
      expect(r.title[0]).toBe(r.title[0].toUpperCase());
    }
  });
});

describe('daylight saving', () => {
  it('runs in a zone that changes its clocks', () => {
    // Guards the cases below: if TZ didn't take effect they would prove nothing.
    expect(new Date(2026, 9, 24, 12).getTimezoneOffset()).not.toBe(new Date(2026, 9, 26, 12).getTimezoneOffset());
  });

  it.each([
    ['clocks go back (25 Oct)', new Date(2026, 9, 22, 10, 0)],
    ['clocks go forward (29 Mar)', new Date(2026, 2, 26, 10, 0)],
  ])('keeps the walk at the same wall-clock time when %s', (_, now) => {
    const walks = planReminders(snap({}, now), ONLY('walk'), now);
    expect(walks).toHaveLength(7);
    expect(walks.every((r) => hm(r.at) === '18:00')).toBe(true);
    expect(new Set(walks.map((r) => dayKey(r.at))).size).toBe(7);
  });

  it('keeps quiet hours on local time across the change', () => {
    const late = new Date(2026, 9, 24, 22, 30); // the night before clocks go back
    const [r] = planReminders(snap({ balance: 300 }, late), ONLY('packReady'), late);
    expect(`${dayKey(r.at)} ${hm(r.at)}`).toBe('2026-10-25 9:00');
    expect(hm(outOfQuietHours(new Date(2026, 9, 25, 3, 0)))).toBe('9:00');
  });
});

describe('store side', () => {
  it('marks a stretch as notified whatever the balance grew to', () => {
    const base = { dateKey: '2026-12-01', stepsToday: 0, history: {}, historyGoals: {}, streakInfo: null, goal: 8000, balance: 420 };
    expect(reminderSnapshot({ ...base, packReadyNotified: false }).packReadyNotifiedFor).toBeNull();
    const marked = reminderSnapshot({ ...base, packReadyNotified: true });
    expect(marked.packReadyNotifiedFor).toBe(420);
    // So the planner plans no second pack-ready reminder in the same stretch.
    expect(planReminders(marked, ONLY('packReady'), NOW)).toEqual([]);
  });

  it('ends a stretch once no pack is affordable', () => {
    expect(packStretchOver(299)).toBe(true);
    expect(packStretchOver(300)).toBe(false);
    expect(packStretchOver(10_000, [])).toBe(true);
  });

  it('starts with every kind on, in the evening, but switched off', () => {
    expect(DEFAULT_NOTIFY).toMatchObject({ enabled: false, walk: true, packReady: true, expiring: true, preset: 'evening' });
    expect(DEFAULT_NOTIFY.time).toEqual(REMINDER_PRESETS.evening);
    expect(REMINDER_PRESETS).toEqual({ morning: { h: 9, m: 0 }, midday: { h: 12, m: 30 }, evening: { h: 18, m: 0 } });
  });
});

describe('tap routes', () => {
  it('opens the tabs, the bell and playable sets', () => {
    for (const route of ['/', '/city', '/shop', '/profile', '/notifications', '/set/cozy-downtown', '/set/neon-harbor']) {
      expect(reminderRoute({ route })).toBe(route);
    }
  });

  it('drops anything else', () => {
    for (const data of [
      undefined,
      null,
      'route',
      {},
      { route: 42 },
      { route: '/set/unknown-set' },
      { route: '/set/cozy-downtown/../../dev/ui' },
      { route: '/dev/ui' },
      { route: '/open-pack' },
      { route: 'https://example.com' },
      { route: '/shop?x=1' },
    ]) {
      expect(reminderRoute(data)).toBeNull();
    }
  });

  it('opens a pushed news item the same way (push-news sends { route, kind })', () => {
    expect(reminderRoute({ route: '/notifications', kind: 'news' })).toBe('/notifications');
    expect(reminderRoute({ route: '/set/blossom-gardens', kind: 'news' })).toBe('/set/blossom-gardens');
  });

  it('accepts every route the planner produces', () => {
    const plan = planReminders(snap({ balance: 300 }), ALL_ON, NOW);
    expect(plan.every((r) => reminderRoute({ route: r.route }) === r.route)).toBe(true);
  });
});

describe('reminder times', () => {
  it('names the preset a time belongs to', () => {
    expect(presetOf({ h: 9, m: 0 })).toBe('morning');
    expect(presetOf({ h: 12, m: 30 })).toBe('midday');
    expect(presetOf({ h: 18, m: 0 })).toBe('evening');
    expect(presetOf({ h: 18, m: 5 })).toBe('custom');
  });

  it("writes times the way the phone's locale does", () => {
    expect(formatReminderTime({ h: 18, m: 0 }, 'en-US')).toMatch(/^6:00\sPM$/);
    expect(formatReminderTime({ h: 9, m: 5 }, 'en-US')).toMatch(/^9:05\sAM$/);
    expect(formatReminderTime({ h: 18, m: 0 }, 'en-GB')).toBe('18:00');
  });
});

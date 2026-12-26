import { initialData } from '../state/gameLogic';
import {
  adoptStreak,
  makeStreakCard,
  shownWood,
  stopWood,
  streakCard,
  streakCardDue,
  type StreakReward,
  toStreakInfo,
  trailA11yLabel,
  trailAt,
} from './streakRewards';

const TODAY = '2026-12-26';
const reward = (days: number, day = TODAY): StreakReward => ({ days, day, wood: stopWood(days) });
const card = (days: number, rewards: StreakReward[] = []) => makeStreakCard({ day: TODAY, days, walked: true, rewards });

describe('the trail', () => {
  it('pays 50 Wood for 5 days and 5 more for every further 5', () => {
    expect([5, 10, 15, 20, 25, 30, 100].map(stopWood)).toEqual([50, 55, 60, 65, 70, 75, 145]);
  });

  it('shows 5-10-15 up to day 15, then 20-25-30', () => {
    const stops = (days: number) => card(days).stops.map((s) => s.days);
    expect(stops(1)).toEqual([5, 10, 15]);
    expect(stops(15)).toEqual([5, 10, 15]);
    expect(stops(16)).toEqual([20, 25, 30]);
    expect(stops(30)).toEqual([20, 25, 30]);
    expect(stops(31)).toEqual([35, 40, 45]);
  });

  it('moves one day on a normal day, and from the last stop on a reward day', () => {
    expect(card(6)).toMatchObject({ from: 5, to: 6, wood: 0, paidStop: null });
    expect(card(10, [reward(10)])).toMatchObject({ from: 5, to: 10, wood: 55, paidStop: 10 });
    // The first day of a new trail starts at its left end.
    const next = card(16);
    expect([trailAt(next, next.from), trailAt(next, next.to)]).toEqual([0, 1 / 15]);
    const full = card(15, [reward(15)]);
    expect(trailAt(full, full.to)).toBe(1);
  });

  it('stays on the trail of a reward that is first seen a day later', () => {
    expect(card(16, [reward(15, '2026-12-25')])).toMatchObject({ title: '16-day streak!', start: 0, from: 10, to: 15, wood: 60 });
  });

  it('pays several missed rewards in one go', () => {
    expect(card(11, [reward(5), reward(10)])).toMatchObject({ from: 0, to: 11, wood: 105, paidStop: 10 });
  });

  it('says what comes next', () => {
    expect(card(1)).toMatchObject({ title: 'New streak!', next: 'Reach tomorrow’s goal to make it 2.' });
    expect(card(999)).toMatchObject({ title: '999-day streak!', next: 'Reach tomorrow’s goal to make it 1,000.' });
    expect(makeStreakCard({ day: TODAY, days: 5, walked: false }).next).toBe('Reach today’s goal to make it 6.');
    const over = (days: number) => makeStreakCard({ day: TODAY, days, walked: days > 0, rewards: [reward(5)], over: true });
    expect(over(0)).toMatchObject({ title: '5-day streak!', next: 'Reach today’s goal to start a new one.' });
    expect(over(1)).toMatchObject({ title: '5-day streak!', next: 'You’re on day 1 of a new streak.' });
  });

  it('reads the rewards out', () => {
    expect(trailA11yLabel(card(6))).toBe('5 days, 50 Wood, reached. 10 days, 55 Wood. 15 days, 60 Wood.');
  });
});

describe('streakCard', () => {
  /** `days` in a row up to today, whose goal card has been closed. */
  const state = (days: number, patch: object = {}) => ({
    ...initialData(TODAY),
    goal: 6000,
    stepsToday: 6000,
    goalCelebratedDay: TODAY as string | null,
    streakInfo: { days, lastDay: TODAY as string, rewards: [] as StreakReward[] },
    showHaul: false,
    cloud: 'online',
    ...patch,
  });

  it('comes once a day, after the goal card', () => {
    expect(streakCard(state(6))).toMatchObject({ days: 6, walked: true, keys: [] });
    expect(streakCard(state(6, { streakShownDay: TODAY }))).toBeNull();
    expect(streakCard(state(6, { stepsToday: 100 }))).toBeNull();
    expect(streakCardDue(state(6))).toBe(true);
    expect(streakCardDue(state(6, { goalCelebratedDay: null }))).toBe(false);
  });

  it('waits for the Wood popup, and for a connect that may still open it', () => {
    expect(streakCardDue(state(6, { showHaul: true }))).toBe(false);
    expect(streakCardDue(state(6, { cloud: 'connecting' }))).toBe(false);
    expect(streakCardDue(state(6, { cloud: 'offline' }))).toBe(true);
  });

  it('waits on a reward day until the server has paid', () => {
    // Day 5 here; the server has only heard of 4.
    const behind = { days: 4, lastDay: '2026-12-25', rewards: [] };
    expect(streakCard(state(5, { streakInfo: behind }))).toBeNull();
    expect(streakCard(state(5, { streakInfo: { days: 5, lastDay: TODAY, rewards: [reward(5)] } }))).toMatchObject({
      wood: 50,
      keys: [`${TODAY}:5`],
    });
    // Any other day has nothing to wait for.
    expect(streakCard(state(6, { streakInfo: { ...behind, days: 5 } }))).toMatchObject({ days: 6 });
  });

  it('shows a reward walked with the app closed on the next open, and today’s card later', () => {
    const s = state(0, {
      stepsToday: 0,
      goalCelebratedDay: null,
      streakInfo: { days: 5, lastDay: '2026-12-25', rewards: [reward(5, '2026-12-25')] },
    });
    expect(streakCard(s)).toMatchObject({ days: 5, walked: false, next: 'Reach today’s goal to make it 6.' });
    const seen = { streakSeen: ['2026-12-25:5'] };
    expect(streakCard({ ...s, ...seen })).toBeNull();
    expect(streakCard({ ...s, ...seen, stepsToday: 6000, goalCelebratedDay: TODAY })).toMatchObject({ days: 6, wood: 0 });
  });

  it('knows a reward from a streak that has ended since', () => {
    const rewards = [reward(5, '2026-12-23')];
    const ended = { stepsToday: 0, streakInfo: { days: 5, lastDay: '2026-12-23', rewards } };
    expect(streakCard(state(0, ended))).toMatchObject({ days: 5, next: 'Reach today’s goal to start a new one.' });
    expect(streakCard(state(0, { streakInfo: { days: 1, lastDay: TODAY, rewards } }))).toMatchObject({
      days: 5,
      next: 'You’re on day 1 of a new streak.',
    });
  });

  it('shows a reward dated before one it has shown (a late day joined two streaks)', () => {
    const rewards = [reward(5, '2026-12-25'), reward(10, '2026-12-24')];
    const s = state(12, { streakInfo: { days: 12, lastDay: TODAY, rewards }, streakSeen: ['2026-12-25:5'] });
    expect(streakCard(s)).toMatchObject({ wood: 55, paidStop: 10, to: 12 });
  });
});

describe('shownWood', () => {
  const paid = { days: 10, lastDay: TODAY, rewards: [reward(5, '2026-12-21'), reward(10)] };

  it('keeps a reward back until its card has paid it in', () => {
    const s = { balance: 400, streakInfo: paid, streakSeen: ['2026-12-21:5'] };
    expect(shownWood(s)).toBe(345);
    expect(shownWood({ ...s, streakSeen: [...s.streakSeen, `${TODAY}:10`] })).toBe(400);
    expect(shownWood({ ...s, streakInfo: null })).toBe(400);
  });

  it('never goes below zero when the Wood was spent first', () => {
    expect(shownWood({ balance: 20, streakInfo: paid, streakSeen: [] })).toBe(0);
  });
});

describe('the server’s streak', () => {
  it('reads an answer, and nothing from an older server', () => {
    expect(toStreakInfo({ days: 5, last_day: TODAY, rewards: [reward(5), { days: 5 }] })).toEqual({
      days: 5,
      lastDay: TODAY,
      rewards: [reward(5)],
    });
    expect(toStreakInfo({ days: 0, last_day: null, rewards: [] })).toEqual({ days: 0, lastDay: null, rewards: [] });
    expect(toStreakInfo(undefined)).toBeNull();
  });

  it('forgets shown rewards the server no longer sends', () => {
    const s = { streakInfo: null, streakSeen: ['2026-12-10:5', `${TODAY}:5`] };
    const info = { days: 5, lastDay: TODAY, rewards: [reward(5)] };
    expect(adoptStreak(s, info)).toEqual({ streakInfo: info, streakSeen: [`${TODAY}:5`] });
    expect(adoptStreak(s, null)).toEqual(s);
  });
});

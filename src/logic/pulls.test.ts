import type { PulledCard } from '../state/pullsState';
import { clampPage, pullRowLabel, pullWhen, pullsFilterFrom, setName, startsPack } from './pulls';

// Tests run in Europe/Berlin (jest.global-setup.js): local times below are Berlin times.
const NOW = new Date(2026, 11, 9, 10, 0);

function card(over: Partial<PulledCard> = {}): PulledCard {
  return {
    openingId: 'a',
    openedAt: new Date(2026, 11, 6, 14, 32).toISOString(),
    setId: 'neon-harbor',
    itemId: 'ferris-wheel',
    rarity: 'legendary',
    foil: true,
    position: 4,
    ...over,
  };
}

describe('pullWhen', () => {
  it('gives the date and time apart, without the year this year', () => {
    expect(pullWhen(card().openedAt, NOW, 'en-GB')).toEqual({
      date: '6 Dec',
      time: '14:32',
      spoken: '6 December, 14:32',
    });
  });

  it('adds the year to an older pull', () => {
    const w = pullWhen(new Date(2025, 10, 28, 9, 5).toISOString(), NOW, 'en-GB');
    expect(w.date).toBe('28 Nov 2025');
    expect(w.spoken).toBe('28 November 2025, 9:05');
  });

  it('follows the locale for the clock', () => {
    expect(pullWhen(card().openedAt, NOW, 'en-US').time).toBe('2:32 PM');
  });
});

describe('pullRowLabel', () => {
  it('reads a row out as one sentence', () => {
    expect(pullRowLabel(card(), NOW, 'en-GB')).toBe('6 December, 14:32: Ferris Wheel, legendary, foil, Neon Harbor');
  });

  it('leaves out foil on a plain card', () => {
    expect(pullRowLabel(card({ foil: false, setId: 'cozy-downtown', itemId: 'cobblestone-street', rarity: 'common' }), NOW, 'en-GB')).toBe(
      '6 December, 14:32: Cobblestone Street, common, Cozy Downtown',
    );
  });
});

describe('setName', () => {
  it('names a listed set and keeps an unknown id', () => {
    expect(setName('blossom-gardens')).toBe('Blossom Gardens');
    expect(setName('future-set')).toBe('future-set');
  });
});

describe('startsPack', () => {
  const rows = [card({ openingId: 'b' }), card({ openingId: 'b' }), card({ openingId: 'a' }), card({ openingId: 'a' })];

  it('marks the first card of each later pack', () => {
    expect(rows.map((_, i) => startsPack(rows, i))).toEqual([false, false, true, false]);
  });

  it('is false outside the rows', () => {
    expect(startsPack(rows, 4)).toBe(false);
    expect(startsPack([], 0)).toBe(false);
  });
});

describe('pullsFilterFrom', () => {
  it('keeps a playable set id', () => {
    expect(pullsFilterFrom('neon-harbor')).toBe('neon-harbor');
    expect(pullsFilterFrom(['cozy-downtown', 'neon-harbor'])).toBe('cozy-downtown');
  });

  it('falls back to All for anything else', () => {
    expect(pullsFilterFrom(undefined)).toBeNull();
    expect(pullsFilterFrom('')).toBeNull();
    expect(pullsFilterFrom('future-set')).toBeNull();
    expect(pullsFilterFrom(3)).toBeNull();
  });
});

describe('clampPage', () => {
  it('keeps a page that exists', () => {
    expect(clampPage(2, 25, 10)).toBe(2);
  });

  it('moves past the end back to the last page', () => {
    expect(clampPage(5, 25, 10)).toBe(2);
    expect(clampPage(1, 10, 10)).toBe(0);
  });

  it('is page 0 with no cards or a bad page', () => {
    expect(clampPage(3, 0, 10)).toBe(0);
    expect(clampPage(-1, 25, 10)).toBe(0);
    expect(clampPage(1.7, 25, 10)).toBe(1);
  });
});

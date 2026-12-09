import { pageCount, toPullPage } from './pullsState';

const row = (over: Record<string, unknown> = {}) => ({
  opening_id: '00000000-0000-4000-8000-0000000000d1',
  opened_at: '2026-12-08T03:14:55+00:00',
  set_id: 'cozy-downtown',
  item_id: 'bakery',
  rarity: 'uncommon',
  foil: false,
  position: 0,
  ...over,
});

describe('toPullPage', () => {
  it('maps a good answer from get_my_pulls, keeping its order', () => {
    const page = toPullPage({
      total: 65,
      rows: [row(), row({ item_id: 'neon-lamp', set_id: 'neon-harbor', rarity: 'common', foil: true, position: 1 })],
    });
    expect(page).toEqual({
      total: 65,
      rows: [
        {
          openingId: '00000000-0000-4000-8000-0000000000d1',
          openedAt: '2026-12-08T03:14:55+00:00',
          setId: 'cozy-downtown',
          itemId: 'bakery',
          rarity: 'uncommon',
          foil: false,
          position: 0,
        },
        {
          openingId: '00000000-0000-4000-8000-0000000000d1',
          openedAt: '2026-12-08T03:14:55+00:00',
          setId: 'neon-harbor',
          itemId: 'neon-lamp',
          rarity: 'common',
          foil: true,
          position: 1,
        },
      ],
    });
  });

  it('drops rows with a missing or malformed field and keeps the rest', () => {
    const page = toPullPage({
      total: 10,
      rows: [
        row({ opening_id: undefined }),
        row({ opened_at: 'yesterday' }),
        row({ set_id: '' }),
        row({ item_id: 42 }),
        row({ rarity: 'mythic' }),
        row({ foil: 'yes' }),
        row({ position: -1 }),
        row({ position: 1.5 }),
        null,
        'card',
        row({ position: 4 }),
      ],
    });
    expect(page.total).toBe(10);
    expect(page.rows.map((r) => r.position)).toEqual([4]);
  });

  it('drops cards whose item this build does not know (a set shipped later)', () => {
    const page = toPullPage({ total: 2, rows: [row({ item_id: 'space-elevator', set_id: 'moon-base' }), row()] });
    expect(page.total).toBe(2);
    expect(page.rows.map((r) => r.itemId)).toEqual(['bakery']);
  });

  it('reads an empty page (an offset past the end, or an unknown set)', () => {
    expect(toPullPage({ total: 65, rows: [] })).toEqual({ total: 65, rows: [] });
    expect(toPullPage({ total: 0, rows: [] })).toEqual({ total: 0, rows: [] });
  });

  it('never throws on a broken answer', () => {
    for (const raw of [null, undefined, 'oops', 7, [], { total: 'many', rows: 'none' }, { total: -3 }, { total: NaN }]) {
      expect(toPullPage(raw)).toEqual({ total: 0, rows: [] });
    }
    expect(toPullPage({ total: 12.7, rows: null }).total).toBe(12);
  });
});

describe('pageCount', () => {
  it.each([
    [0, 0],
    [10, 1],
    [11, 2],
    [25, 3],
  ])('%i cards at 10 a page → %i pages', (total, pages) => {
    expect(pageCount(total, 10)).toBe(pages);
  });

  it('is 0 for a nonsense size or total', () => {
    expect(pageCount(25, 0)).toBe(0);
    expect(pageCount(-5, 10)).toBe(0);
    expect(pageCount(NaN, 10)).toBe(0);
  });
});

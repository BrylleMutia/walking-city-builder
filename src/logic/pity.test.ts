import {
  NO_PITY,
  PITY,
  advancePity,
  cleanPity,
  inSoftPity,
  isPitySet,
  legendaryCardChance,
  legendaryPackChance,
  epicLine,
  nextPackGuarantee,
  packPity,
  packsToGuarantee,
  pctLabel,
  pityA11yLabel,
  pityHeadline,
  pityOf,
  shopPityTag,
  summaryPity,
} from './pity';

const pct = (p: number) => Math.round(p * 1000) / 10;

describe('PITY', () => {
  it('matches the server defaults (game_config, migration pack_pity)', () => {
    expect(PITY).toEqual({ softStart: 8, hard: 12, softStep: 0.03, epicFloor: 5 });
  });
});

describe('legendaryCardChance', () => {
  it('is the base 2% until the 8th pack', () => {
    for (const since of [0, 1, 6]) expect(legendaryCardChance(since)).toBeCloseTo(0.02, 10);
  });

  it('adds the boost the way the server rolls it: boost + (1 − boost) × 2%', () => {
    expect(legendaryCardChance(7)).toBeCloseTo(0.03 + 0.97 * 0.02, 10); // 8th pack
    expect(legendaryCardChance(10)).toBeCloseTo(0.12 + 0.88 * 0.02, 10); // 11th pack
  });

  it('stops growing at the hard pity (the counts are capped there)', () => {
    expect(legendaryCardChance(11)).toBeCloseTo(0.15 + 0.85 * 0.02, 10);
    expect(legendaryCardChance(12)).toBeCloseTo(legendaryCardChance(11), 10);
    expect(legendaryCardChance(40)).toBeCloseTo(legendaryCardChance(11), 10);
  });
});

describe('legendaryPackChance', () => {
  it('is 1 − 0.98^5 before soft pity', () => {
    expect(legendaryPackChance(0)).toBeCloseTo(1 - 0.98 ** 5, 10);
    expect(pct(legendaryPackChance(6))).toBe(9.6);
  });

  // The plan quoted 22.6 / 34.1 / 44.2 / 53.0%, which adds the boost to 2%; the
  // server lets a card that misses the boost roll normally (decided on #121).
  it('rises through packs 8–11 like the server rolls', () => {
    expect([7, 8, 9, 10].map((since) => pct(legendaryPackChance(since)))).toEqual([22.4, 33.7, 43.6, 52.3]);
  });

  it('is certain in the 12th pack and past the cap', () => {
    expect(legendaryPackChance(11)).toBe(1);
    expect(legendaryPackChance(12)).toBe(1);
  });
});

describe('packsToGuarantee and inSoftPity', () => {
  it.each([
    [0, 12, false],
    [6, 6, false],
    [7, 5, true],
    [8, 4, true],
    [11, 1, true],
    [12, 1, true],
  ])('since %i: guaranteed within %i, boosted %s', (since, packs, soft) => {
    expect(packsToGuarantee(since)).toBe(packs);
    expect(inSoftPity(since)).toBe(soft);
  });
});

describe('nextPackGuarantee', () => {
  it('names the guarantee the next pack is due', () => {
    expect(nextPackGuarantee({ sinceLegendary: 0, sinceEpic: 0 })).toBeNull();
    expect(nextPackGuarantee({ sinceLegendary: 10, sinceEpic: 3 })).toBeNull();
    expect(nextPackGuarantee({ sinceLegendary: 8, sinceEpic: 4 })).toBe('epic');
    expect(nextPackGuarantee({ sinceLegendary: 11, sinceEpic: 0 })).toBe('legendary');
    expect(nextPackGuarantee({ sinceLegendary: 12, sinceEpic: 5 })).toBe('legendary');
  });

  it('prefers the Legendary when both are due (it is also Epic or better)', () => {
    expect(nextPackGuarantee({ sinceLegendary: 11, sinceEpic: 4 })).toBe('legendary');
  });
});

describe('advancePity', () => {
  const at = (sinceLegendary: number, sinceEpic: number) => ({ sinceLegendary, sinceEpic });

  it('counts a pack without either up, to the caps', () => {
    expect(advancePity(at(0, 0), ['common', 'rare'])).toEqual(at(1, 1));
    expect(advancePity(at(12, 5), ['common'])).toEqual(at(12, 5));
  });

  it('resets the Epic count on an Epic, both on a Legendary', () => {
    expect(advancePity(at(9, 4), ['common', 'epic'])).toEqual(at(10, 0));
    expect(advancePity(at(9, 4), ['legendary', 'common'])).toEqual(at(0, 0));
  });
});

describe('packPity', () => {
  const before = { sinceLegendary: 4, sinceEpic: 4 };

  it("takes the server's counts and guarantee", () => {
    const answer = { after: { sinceLegendary: 5, sinceEpic: 0 }, guaranteed: 'epic' as const };
    expect(packPity(before, ['common'], answer)).toEqual({ before, ...answer });
  });

  it('works the counts out from the cards when the answer has none', () => {
    expect(packPity(before, ['common', 'epic'], null)).toEqual({
      before,
      after: { sinceLegendary: 5, sinceEpic: 0 },
      guaranteed: null,
    });
  });
});

describe('cleanPity, pityOf and isPitySet', () => {
  it('reads non-numbers as 0 and clamps to the caps', () => {
    expect(cleanPity(7, 3)).toEqual({ sinceLegendary: 7, sinceEpic: 3 });
    expect(cleanPity('7', null)).toEqual(NO_PITY);
    expect(cleanPity(NaN, Infinity)).toEqual(NO_PITY);
    expect(cleanPity(-2, 9)).toEqual({ sinceLegendary: 0, sinceEpic: 5 });
    expect(cleanPity(30, 2.7)).toEqual({ sinceLegendary: 12, sinceEpic: 2 });
  });

  it('gives zeros for a set never bought', () => {
    expect(pityOf({}, 'neon-harbor')).toEqual(NO_PITY);
    expect(pityOf({ 'neon-harbor': { sinceLegendary: 3, sinceEpic: 1 } }, 'neon-harbor').sinceLegendary).toBe(3);
  });

  it('knows the playable sets only', () => {
    expect(['cozy-downtown', 'neon-harbor', 'blossom-gardens'].every(isPitySet)).toBe(true);
    expect(isPitySet('future-set')).toBe(false);
  });
});

describe('pityA11yLabel', () => {
  const label = (sinceLegendary: number, sinceEpic = 0) => pityA11yLabel({ sinceLegendary, sinceEpic });

  it('reads the meter out', () => {
    expect(label(0)).toBe('Legendary meter: 0 of 12 packs. Guaranteed within 12 packs.');
    expect(label(7)).toBe('Legendary meter: 7 of 12 packs. Odds rising. Guaranteed within 5 packs.');
    expect(label(8)).toBe('Legendary meter: 8 of 12 packs. Odds rising. Guaranteed within 4 packs.');
    expect(label(10)).toBe('Legendary meter: 10 of 12 packs. Odds rising. Guaranteed within 2 packs.');
  });

  it('says when the next pack is sure to hold one', () => {
    expect(label(11)).toBe('Legendary meter: 11 of 12 packs. Legendary guaranteed in the next pack.');
    expect(label(12, 4)).toBe('Legendary meter: 12 of 12 packs. Legendary guaranteed in the next pack.');
    expect(label(2, 4)).toBe(
      'Legendary meter: 2 of 12 packs. Guaranteed within 10 packs. Epic or better guaranteed in the next pack.',
    );
  });
});

describe('pctLabel', () => {
  it('rounds to the digits asked for and drops a trailing .0', () => {
    expect(pctLabel(legendaryPackChance(8))).toBe('34%');
    expect(pctLabel(legendaryPackChance(7), 1)).toBe('22.4%');
    expect(pctLabel(1, 1)).toBe('100%');
    expect(pctLabel(0.2, 1)).toBe('20%');
  });
});

describe('pityHeadline', () => {
  const head = (sinceLegendary: number, owned = false) =>
    pityHeadline({ sinceLegendary, sinceEpic: 0 }, 'Ferris Wheel', owned);

  it('counts down to the Legendary before the odds rise', () => {
    expect(head(0)).toBe('Ferris Wheel within 12 packs');
    expect(head(6)).toBe('Ferris Wheel within 6 packs');
    expect(head(6, true)).toBe('Another Ferris Wheel within 6 packs');
  });

  it('shows the next pack\'s odds in the soft zone', () => {
    expect(head(7)).toBe('Odds rising: 22% next pack');
    expect(head(8)).toBe('Odds rising: 34% next pack');
    expect(head(10, true)).toBe('Odds rising: 52% next pack');
  });

  it('says when the next pack is sure to hold it', () => {
    expect(head(11)).toBe('Guaranteed in your next pack');
    expect(head(12, true)).toBe('Guaranteed in your next pack');
  });
});

describe('epicLine', () => {
  const line = (sinceLegendary: number, sinceEpic: number) => epicLine({ sinceLegendary, sinceEpic });

  it('counts down to the Epic floor', () => {
    expect(line(0, 0)).toBe('Epic or better within 5 packs');
    expect(line(3, 3)).toBe('Epic or better within 2 packs');
  });

  it('is guaranteed when the floor or the Legendary is due', () => {
    expect(line(3, 4)).toBe('Epic or better guaranteed next pack');
    expect(line(11, 0)).toBe('Epic or better guaranteed next pack');
  });
});

describe('shopPityTag', () => {
  const tag = (sinceLegendary: number, sinceEpic = 0) => shopPityTag({ sinceLegendary, sinceEpic });

  it('hints only from the soft zone on', () => {
    expect(tag(0)).toBeNull();
    expect(tag(6, 4)).toBeNull();
    expect(tag(7)).toBe('soon');
    expect(tag(10)).toBe('soon');
    expect(tag(11)).toBe('guaranteed');
    expect(tag(12)).toBe('guaranteed');
  });
});

describe('summaryPity', () => {
  const p = (l: number, e = 0) => ({ sinceLegendary: l, sinceEpic: e });

  it('steps one pip for a pack without a Legendary', () => {
    expect(summaryPity({ before: p(3, 1), after: p(4, 2), guaranteed: null })).toEqual({
      steps: [4],
      drains: false,
      end: 4,
      line: 'Legendary within 8 packs',
      tone: 'soft',
    });
  });

  it('says the odds in the soft zone and the guarantee when it is due next', () => {
    expect(summaryPity({ before: p(6), after: p(7), guaranteed: null }).line).toBe('Odds rising: 22% next pack');
    expect(summaryPity({ before: p(10), after: p(11), guaranteed: null }).line).toBe('Legendary guaranteed next pack');
    expect(summaryPity({ before: p(0), after: p(1), guaranteed: null }).line).toBe('Legendary within 11 packs');
  });

  it('lights the finding pack, then drains, for a lucky Legendary', () => {
    expect(summaryPity({ before: p(4, 2), after: p(0), guaranteed: null })).toEqual({
      steps: [5],
      drains: true,
      end: 0,
      line: 'Lucky! Found in pack 5',
      tone: 'legendary',
    });
    expect(summaryPity({ before: p(0), after: p(0), guaranteed: null }).line).toBe('Lucky! Found in pack 1');
  });

  it('credits the meter when the guarantee paid, lighting the star', () => {
    expect(summaryPity({ before: p(11, 5), after: p(0), guaranteed: 'legendary' })).toMatchObject({
      steps: [12],
      drains: true,
      line: 'Your meter paid off',
    });
  });

  it('gives the Epic floor a quieter line', () => {
    expect(summaryPity({ before: p(5, 4), after: p(6, 0), guaranteed: 'epic' })).toEqual({
      steps: [6],
      drains: false,
      end: 6,
      line: 'Your meter guaranteed an Epic',
      tone: 'epic',
    });
  });

  it('catches up from a stale before, and never steps backwards', () => {
    expect(summaryPity({ before: p(2), after: p(5), guaranteed: null }).steps).toEqual([3, 4, 5]);
    expect(summaryPity({ before: p(6), after: p(3), guaranteed: null })).toMatchObject({ steps: [], end: 3 });
  });
});

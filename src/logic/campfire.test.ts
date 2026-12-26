import { FLAMES, SPARKS, flameOutline, sparkAt } from './campfire';

const TIMES = Array.from({ length: 400 }, (_, i) => i * 0.05);
const ALL = Object.values(FLAMES).flat();

describe('the streak card’s fire', () => {
  it('stays inside its canvas and off the card’s edge', () => {
    for (const t of TIMES) {
      for (const f of ALL) {
        const o = flameOutline(f, t);
        expect(o).toHaveLength(22);
        o.forEach((v, i) => {
          if (i % 2 === 0) expect(Math.abs(v)).toBeLessThan(40);
          else {
            expect(v).toBeLessThanOrEqual(8);
            expect(v).toBeGreaterThan(-75);
          }
        });
      }
      for (let i = 0; i < SPARKS; i++) {
        const s = sparkAt(i, t);
        expect(Math.abs(s.x)).toBeLessThanOrEqual(17);
        expect(s.y).toBeGreaterThanOrEqual(-76);
        expect(s.r).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('burns in front of the logs: every flame starts below their middle', () => {
    for (const f of ALL) expect(f.y).toBeGreaterThan(0);
  });

  it('flickers, each flame in its own time', () => {
    const tip = (i: number, t: number) => flameOutline(FLAMES.outer[i], t)[10] - FLAMES.outer[i].x;
    expect(tip(0, 1)).not.toBeCloseTo(tip(0, 1.2), 1);
    expect(tip(0, 1)).not.toBeCloseTo(tip(1, 1), 1);
  });
});

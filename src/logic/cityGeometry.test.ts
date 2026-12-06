import { START_BOUNDS } from '../state/gameLogic';
import { cityView, keyX, keyY, lotKey } from './cityGeometry';

describe('cityView', () => {
  it('gives a 16×16 lawn the numbers the map used before cities could grow', () => {
    const v = cityView(START_BOUNDS);
    // Lawn centre at (0, N/2) with N = 64; the old fit's world box; no extra top-view scale.
    expect(v.cx).toBeCloseTo(0, 10);
    expect(v.cy).toBe(32);
    expect(v.top).toBe(0);
    expect(v.lawnH).toBe(64);
    expect(v.worldW).toBeCloseTo(2 * 16 * 4 * 0.8660254, 10);
    expect(v.worldH).toBeCloseTo(16 * 4 + 1.6 + 10, 10);
    expect(v.topFit).toBe(1);
    expect(v.maxZoom).toBe(3.5);
  });

  it('centres an expanded lawn on its own middle, negative lots included', () => {
    const v = cityView({ x: -5, y: -5, w: 21, h: 21 });
    expect(v.Xc).toBe(22);
    expect(v.Yc).toBe(22);
    expect(v.cx).toBeCloseTo(0, 10);
    expect(v.top).toBe(-20); // the north corner moved up by 5 lots
    expect(v.cy).toBe(v.top + v.lawnH / 2);
    const east = cityView({ x: 0, y: 0, w: 21, h: 16 });
    expect(east.cx).toBeGreaterThan(0); // more lawn to the right
  });

  it('shrinks the top view of a long lawn so it keeps fitting, never grows it', () => {
    const long = cityView({ x: -5, y: 0, w: 26, h: 16 });
    expect(long.topFit).toBeCloseTo(0.8077, 3);
    // Its top-down width keeps the 16×16 share of the iso box.
    const share = (v: ReturnType<typeof cityView>) => (v.bounds.w * v.topFit) / v.worldW;
    expect(share(long)).toBeCloseTo(share(cityView(START_BOUNDS)), 10);
    expect(cityView({ x: -5, y: -5, w: 26, h: 26 }).topFit).toBeLessThanOrEqual(1);
  });

  it('lets bigger lawns zoom in further, so a lot never ends up larger than today', () => {
    expect(cityView({ x: -5, y: -5, w: 26, h: 26 }).maxZoom).toBeCloseTo(3.5 * 52 / 32, 10);
  });
});

describe('lotKey', () => {
  it('round-trips every lot the server can hold, all ≥ 0', () => {
    for (const [x, y] of [[-32, -32], [-5, 3], [0, 0], [15, 15], [63, 63]]) {
      const k = lotKey(x, y);
      expect(k).toBeGreaterThanOrEqual(0);
      expect([keyX(k), keyY(k)]).toEqual([x, y]);
    }
    expect(lotKey(-1, -1)).not.toBe(lotKey(0, 0));
  });
});

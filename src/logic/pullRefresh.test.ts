import { PULL_MAX, PULL_TRIGGER, isArmed, pullOffset, pullProgress } from './pullRefresh';

describe('pull-to-refresh maths', () => {
  it('moves the content with the finger, stiffer the further it goes', () => {
    expect(pullOffset(0)).toBe(0);
    expect(pullOffset(-20)).toBe(0);
    // Close to 1:1 for a short pull.
    expect(pullOffset(10)).toBeGreaterThan(9.5);
    let prev = 0;
    for (let t = 10; t <= 600; t += 10) {
      const o = pullOffset(t);
      expect(o).toBeGreaterThan(prev);
      expect(o).toBeLessThan(PULL_MAX);
      // Each step moves less than the last: the rubber band stiffens.
      expect(o - prev).toBeLessThanOrEqual(10);
      prev = o;
    }
  });

  it('has moved the content about 90 dp when it arms', () => {
    expect(pullOffset(PULL_TRIGGER)).toBeGreaterThan(85);
    expect(pullOffset(PULL_TRIGGER)).toBeLessThan(95);
  });

  it('arms only after a long pull', () => {
    expect(isArmed(70)).toBe(false); // about the native pull distance
    expect(isArmed(PULL_TRIGGER - 1)).toBe(false);
    expect(isArmed(PULL_TRIGGER)).toBe(true);
  });

  it('fills the ring from 0 to 1 on the way to arming', () => {
    expect(pullProgress(-5)).toBe(0);
    expect(pullProgress(PULL_TRIGGER / 2)).toBeCloseTo(0.5);
    expect(pullProgress(PULL_TRIGGER * 2)).toBe(1);
  });
});

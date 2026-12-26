/**
 * The streak card's fire: flames as pure functions of the time, in the logs' own
 * coordinates (0,0 is where the two logs cross, y grows down).
 */

export interface Flame {
  /** The middle of its foot. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Shifts its flicker, so no two move together. */
  phase: number;
}

/** Back to front. Their feet are below the logs' middle: the fire burns in front of them. */
export const FLAMES: Record<'outer' | 'middle' | 'inner' | 'core', readonly Flame[]> = {
  outer: [
    { x: -15, y: 6, w: 26, h: 42, phase: 2 },
    { x: 16, y: 6, w: 26, h: 37, phase: 4 },
    { x: 0, y: 8, w: 46, h: 74, phase: 0 },
  ],
  middle: [
    { x: -9, y: 6, w: 20, h: 30, phase: 3 },
    { x: 10, y: 6, w: 19, h: 27, phase: 5 },
    { x: 0, y: 8, w: 36, h: 56, phase: 1 },
  ],
  inner: [{ x: 0, y: 8, w: 25, h: 38, phase: 2.5 }],
  core: [{ x: 0, y: 8, w: 13, h: 20, phase: 3.4 }],
};

/** A moment (s) in which the fire looks good standing still, for reduced motion. */
export const STILL_S = 0.6;

/**
 * One flame's outline `t` seconds in: its foot, then a cubic, two quads and a cubic
 * around the tip and back (22 numbers, the arguments of moveTo, cubicTo, quadTo, quadTo, cubicTo).
 */
export function flameOutline({ x, y, w, h, phase }: Flame, t: number): number[] {
  'worklet';
  const lean = Math.sin(t * 4.1 + phase) * w * 0.15 + Math.sin(t * 7.3 + phase * 2) * w * 0.06;
  const tall = h * (1 + Math.sin(t * 5.7 + phase * 1.7) * 0.06);
  const shoulder = lean * 0.3;
  const neck = lean * 0.6;
  return [
    x, y,
    x - w * 0.62, y, x - w * 0.62, y - tall * 0.42, x - w * 0.26 + shoulder, y - tall * 0.62,
    x - w * 0.08 + neck, y - tall * 0.8, x + lean, y - tall,
    x + w * 0.14 + neck, y - tall * 0.74, x + w * 0.34 + shoulder, y - tall * 0.5,
    x + w * 0.62, y - tall * 0.3, x + w * 0.56, y, x, y,
  ];
}

export const SPARKS = 5;

/** Spark `i` `t` seconds in: it leaves the fire, drifts up and shrinks to nothing, again and again. */
export function sparkAt(i: number, t: number): { x: number; y: number; r: number } {
  'worklet';
  const life = (t * 0.55 + i * 0.21) % 1;
  return { x: Math.sin(i * 2.4 + life * 3) * 17, y: -44 - life * 32, r: 1.8 * (1 - life) * Math.min(1, life * 6) };
}

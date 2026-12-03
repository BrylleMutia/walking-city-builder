import { Canvas, Circle, Group, Path, RoundedRect, Skia, type SkPath } from '@shopify/react-native-skia';
import React, { memo, useMemo } from 'react';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';

import { colors } from '../../theme/tokens';

/** `chip` is the plain rounded confetti; the others are Stridewood's own pieces (see the daily goal card). */
export type ChipShape = 'chip' | 'woodChip' | 'leaf' | 'log';
/** A palette entry: a colour (a plain chip) or a shape in a colour. */
export type ChipPiece = string | { shape: ChipShape; color: string };

type Seed = {
  angle: number;
  dist: number;
  spin: number;
  w: number;
  h: number;
  color: string;
  shape: ChipShape;
  /** Outline for the path-drawn shapes, centred on 0,0. */
  path: SkPath | null;
};

const svg = (d: string) => Skia.Path.MakeFromSVGString(d);

/** A thin, skewed sliver, like a shaving off a log. */
function woodChipPath(w: number, h: number) {
  const s = h * 0.6;
  return svg(`M ${-w / 2 + s} ${-h / 2} L ${w / 2} ${-h / 2 + 1} L ${w / 2 - s} ${h / 2} L ${-w / 2} ${h / 2 - 1} Z`);
}

/** Two quadratic curves meeting at the tips: a leaf h thick at its widest (each bulges h/2). */
function leafPath(w: number, h: number) {
  return svg(`M ${-w / 2} 0 Q 0 ${-h} ${w / 2} 0 Q 0 ${h} ${-w / 2} 0 Z`);
}

/** Fixed pseudo-random seeds, so the burst is a pure function of its progress. */
function seeds(count: number, palette: readonly ChipPiece[]): Seed[] {
  return Array.from({ length: count }, (_, i) => {
    const r = (n: number) => {
      const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
      return x - Math.floor(x);
    };
    const entry = palette[i % palette.length];
    const { shape, color } = typeof entry === 'string' ? { shape: 'chip' as const, color: entry } : entry;
    // Plain chips keep their original sizes, so existing bursts draw exactly as before.
    const [w, h] =
      shape === 'leaf'
        ? [11 + r(4) * 4, 5 + r(5) * 1.5]
        : shape === 'log'
          ? [13 + r(4) * 4, 5 + r(5) * 1.5]
          : [7 + r(4) * 6, 4 + r(5) * 3];
    return {
      angle: (i / count) * Math.PI * 2 + (r(1) - 0.5) * 0.5,
      dist: 52 + r(2) * 48,
      spin: (r(3) - 0.5) * 6,
      w,
      h,
      color,
      shape,
      path: shape === 'woodChip' ? woodChipPath(w, h) : shape === 'leaf' ? leafPath(w, h) : null,
    };
  });
}

/** One piece flying out of the centre: position, spin and fade all follow `t`. */
const Chip = memo(function Chip({
  t,
  seed,
  cx,
  cy,
}: {
  t: SharedValue<number>;
  seed: Seed;
  cx: number;
  cy: number;
}) {
  const transform = useDerivedValue(() => {
    const p = t.value;
    // Ease out on the way out, then a little gravity pulls the chip down.
    const out = 1 - (1 - p) * (1 - p);
    const x = cx + Math.cos(seed.angle) * seed.dist * out;
    const y = cy + Math.sin(seed.angle) * seed.dist * out + 26 * p * p;
    return [{ translateX: x }, { translateY: y }, { rotate: seed.spin * p }];
  });
  const opacity = useDerivedValue(() => (t.value <= 0 ? 0 : 1 - Math.max(0, (t.value - 0.55) / 0.45)));
  const { w, h } = seed;
  return (
    <Group transform={transform} opacity={opacity}>
      {seed.path ? (
        <Path path={seed.path} color={seed.color} />
      ) : seed.shape === 'log' ? (
        <>
          <RoundedRect x={-w / 2} y={-h / 2} width={w} height={h} r={h / 2} color={seed.color} />
          {/* End grain on one end, so it reads as a cut log rather than a pill. */}
          <Circle cx={w / 2 - h / 2} cy={0} r={h / 2 - 1} color={colors.wood.light} />
        </>
      ) : (
        <RoundedRect x={-w / 2} y={-h / 2} width={w} height={h} r={2} color={seed.color} />
      )}
    </Group>
  );
});

/**
 * A ring of small pieces bursting out of the centre as `t` runs 0 → 1 (wood
 * chips for the Wood popup, confetti for the pack summary, wood and leaves for
 * the daily goal). Absolutely fills a `width` × `height` box and clips to it;
 * put the hero icon on top of it.
 */
export const ChipBurst = memo(function ChipBurst({
  t,
  width,
  height,
  palette,
  count = 16,
}: {
  t: SharedValue<number>;
  width: number;
  height: number;
  /** Cycled per piece. Use a module-level array: a new one each render rebuilds the seeds. */
  palette: readonly ChipPiece[];
  count?: number;
}) {
  const list = useMemo(() => seeds(count, palette), [count, palette]);
  return (
    <Canvas style={{ position: 'absolute', width, height }}>
      {list.map((s, i) => (
        <Chip key={i} t={t} seed={s} cx={width / 2} cy={height / 2} />
      ))}
    </Canvas>
  );
});

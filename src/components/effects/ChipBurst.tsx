import { Canvas, Group, RoundedRect } from '@shopify/react-native-skia';
import React, { memo, useMemo } from 'react';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';

type Seed = { angle: number; dist: number; spin: number; w: number; h: number; color: string };

/** Fixed pseudo-random seeds, so the burst is a pure function of its progress. */
function seeds(count: number, palette: readonly string[]): Seed[] {
  return Array.from({ length: count }, (_, i) => {
    const r = (n: number) => {
      const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
      return x - Math.floor(x);
    };
    return {
      angle: (i / count) * Math.PI * 2 + (r(1) - 0.5) * 0.5,
      dist: 52 + r(2) * 48,
      spin: (r(3) - 0.5) * 6,
      w: 7 + r(4) * 6,
      h: 4 + r(5) * 3,
      color: palette[i % palette.length],
    };
  });
}

/** One chip flying out of the centre: position, spin and fade all follow `t`. */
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
  return (
    <Group transform={transform} opacity={opacity}>
      <RoundedRect x={-seed.w / 2} y={-seed.h / 2} width={seed.w} height={seed.h} r={2} color={seed.color} />
    </Group>
  );
});

/**
 * A ring of small chips bursting out of the centre as `t` runs 0 → 1 (wood
 * chips for the Wood popup, confetti for the daily goal). Absolutely fills a
 * `width` × `height` box; put the hero icon on top of it.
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
  palette: readonly string[];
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

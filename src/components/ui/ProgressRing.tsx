import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import React, { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { Easing, useSharedValue, withDelay, withTiming, type EasingFunction } from 'react-native-reanimated';

import { colors } from '../../theme/tokens';

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const EASE_OUT = Easing.out(Easing.cubic);

interface Props {
  size: number;
  stroke?: number;
  /** 0..1; values above 1 are shown as a full ring. */
  progress: number;
  /** Where the ring stands on mount (default 0, so it fills from empty). */
  from?: number;
  /** Wait before easing to `progress`, on mount and on every change (default 0). */
  delay?: number;
  /** How long the ring takes to ease to `progress` (default 900 ms). */
  duration?: number;
  easing?: EasingFunction;
  color?: string;
  track?: string;
  children?: React.ReactNode;
}

/** Circular progress that eases to its new value whenever `progress` changes. */
export function ProgressRing({
  size,
  stroke = 10,
  progress,
  from = 0,
  delay = 0,
  duration = 900,
  easing = EASE_OUT,
  color = colors.primary.DEFAULT,
  track = colors.line,
  children,
}: Props) {
  const path = useMemo(() => {
    const r = (size - stroke) / 2;
    const p = Skia.PathBuilder.Make();
    // Start at 12 o'clock and go clockwise.
    p.addArc({ x: stroke / 2, y: stroke / 2, width: r * 2, height: r * 2 }, -90, 359.999);
    return p.build();
  }, [size, stroke]);

  const end = useSharedValue(clamp01(from));
  useEffect(() => {
    const ease = withTiming(clamp01(progress), { duration, easing });
    end.set(delay > 0 ? withDelay(delay, ease) : ease);
  }, [progress, end, delay, duration, easing]);

  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Canvas style={{ position: 'absolute', width: size, height: size }}>
        <Path path={path} style="stroke" strokeWidth={stroke} color={track} />
        <Path path={path} style="stroke" strokeWidth={stroke} strokeCap="round" color={color} start={0} end={end} />
      </Canvas>
      {children}
    </View>
  );
}

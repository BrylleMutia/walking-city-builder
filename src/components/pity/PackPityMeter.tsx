import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { memo, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { RARITY_COLOR } from '../../data/rarity';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import { pityA11yLabel, summaryPity, type PackPity } from '../../logic/pity';
import { REDUCE_MOTION } from '../../theme/motion';
import { AppText } from '../ui/AppText';
import { DRAIN_END, PityMeter } from './PityMeter';

/** Gap between two pips filling (each one springs in over `SPRING.settle`). */
const PIP_MS = 160;
/** The gold sweep's trip across the meter. */
const SWEEP_MS = 650;
const BAND_W = 34;
const GOLD = RARITY_COLOR.legendary;

export interface PackPityMeterProps {
  pity: PackPity;
  /** When to start, from mount: the summary's deal (and a "Set complete!" confetti) go first. */
  delayMs: number;
  testID?: string;
}

/**
 * The pack summary's Legendary meter (#123). It starts at the count before this pack and
 * steps up one pip at a time, each with a haptic tick and a soft tick sound. A Legendary in
 * the pack lights its own pip, then a gold band sweeps across and the meter drains to 0.
 * A line says what happened. Under reduced motion the meter and its line show their end
 * state at once; the ticks still play.
 */
export const PackPityMeter = memo(function PackPityMeter({ pity, delayMs, testID }: PackPityMeterProps) {
  const story = useMemo(() => summaryPity(pity), [pity]);
  const [shown, setShown] = useState(REDUCE_MOTION ? story.end : pity.before.sinceLegendary);
  const drain = useSharedValue(0);
  const line = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const [w, setW] = useState(0);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    story.steps.forEach((n, i) => {
      at(delayMs + i * PIP_MS, () => {
        if (!REDUCE_MOTION) setShown(n);
        haptic.tick();
        sound.pityTick();
      });
    });
    // The last pip's spring has mostly landed before the meter moves on.
    const stepped = delayMs + Math.max(0, story.steps.length - 1) * PIP_MS + (story.steps.length ? 320 : 0);
    if (story.drains) {
      at(stepped, () => {
        haptic.medium();
        if (REDUCE_MOTION) return;
        drain.set(withTiming(DRAIN_END, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad) }));
      });
      at(stepped + (REDUCE_MOTION ? 0 : SWEEP_MS), () => {
        if (!REDUCE_MOTION) setShown(0);
        line.set(withTiming(1, { duration: 220 }));
      });
    } else {
      at(stepped, () => line.set(withTiming(1, { duration: 220 })));
    }
    return () => timers.forEach(clearTimeout);
  }, [story, delayMs, drain, line]);

  const meterPity = useMemo(() => ({ sinceLegendary: shown, sinceEpic: pity.after.sinceEpic }), [shown, pity]);
  const bandStyle = useAnimatedStyle(() => {
    const d = drain.value;
    return {
      opacity: d > 0 && d < DRAIN_END ? 1 : 0,
      transform: [{ translateX: -BAND_W + (d / DRAIN_END) * (w + BAND_W) }, { skewX: '-20deg' }],
    };
  });
  const lineStyle = useAnimatedStyle(() => ({ opacity: line.value }));

  return (
    <View
      className="self-center w-full items-center"
      style={{ maxWidth: 280, gap: 6 }}
      accessible
      accessibilityLabel={`${story.line}. ${pityA11yLabel(pity.after)}`}
      testID={testID}
    >
      {/* On white, like the set page's card: empty pips are `line`, which vanishes on the pack screen's mint. */}
      <View className="self-stretch bg-card rounded-full overflow-hidden px-3 py-2">
        <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
          <PityMeter pity={meterPity} compact animateFill drain={drain} />
          <Animated.View
            pointerEvents="none"
            className="absolute rounded-full"
            style={[{ top: -4, bottom: -4, left: 0, width: BAND_W, backgroundColor: GOLD.main + 'B3' }, bandStyle]}
          />
        </View>
      </View>
      {/* The line keeps its space from the start, so nothing below moves when it fades in. */}
      <Animated.View className="flex-row items-center" style={[{ gap: 4 }, lineStyle]}>
        {story.tone !== 'soft' && (
          <MaterialCommunityIcons
            name="star-four-points"
            size={story.tone === 'legendary' ? 14 : 12}
            color={story.tone === 'legendary' ? GOLD.dark : RARITY_COLOR.epic.dark}
          />
        )}
        <AppText
          weight={story.tone === 'legendary' ? 'heavy' : 'semi'}
          tone={story.tone === 'legendary' ? 'ink' : 'soft'}
          className={story.tone === 'legendary' ? 'text-sm' : 'text-xs'}
        >
          {story.line}
        </AppText>
      </Animated.View>
    </View>
  );
});

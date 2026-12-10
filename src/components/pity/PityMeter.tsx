import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { memo, useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { RARITY_COLOR } from '../../data/rarity';
import { PITY, nextPackGuarantee, pityA11yLabel, type Pity } from '../../logic/pity';
import { REDUCE_MOTION } from '../../theme/motion';
import { colors } from '../../theme/tokens';

const GOLD = RARITY_COLOR.legendary;
/** One breath of the warm glow, in and out, like `GlowTag`'s halo. */
const BREATH_MS = 1400;

const SIZES = {
  full: { h: 8, gap: 4, star: 18, ring: 1.5 },
  compact: { h: 5, gap: 2, star: 12, ring: 1 },
} as const;

export interface PityMeterProps {
  pity: Pity;
  /** The pack summary's slim version (#123). */
  compact?: boolean;
  testID?: string;
}

/**
 * The Legendary meter: one pip per pack since the set's last Legendary, on a `line` track.
 * Pips 1–7 fill `primary`; the soft zone (8–11) waits in pale gold and turns gold with a warm
 * glow once reached; pip 12 is a star that lights up when the next pack is sure to hold one.
 * The next pack's pip gets a ring. Under reduced motion the glow holds still.
 */
export const PityMeter = memo(function PityMeter({ pity, compact = false, testID }: PityMeterProps) {
  const size = SIZES[compact ? 'compact' : 'full'];
  const since = pity.sinceLegendary;
  const due = nextPackGuarantee(pity) === 'legendary';
  const glowing = due || since >= PITY.softStart;
  const breath = useSharedValue(0.5);

  useEffect(() => {
    if (REDUCE_MOTION || !glowing) return;
    breath.set(0);
    breath.set(withRepeat(withTiming(1, { duration: BREATH_MS, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(breath);
  }, [glowing, breath]);

  return (
    <View
      className="flex-row items-center"
      style={{ gap: size.gap }}
      accessible
      accessibilityLabel={pityA11yLabel(pity)}
      testID={testID}
    >
      {Array.from({ length: PITY.hard - 1 }, (_, i) => {
        const n = i + 1;
        const soft = n >= PITY.softStart;
        const reached = n <= since;
        const fill = reached ? (soft ? GOLD.main : colors.primary.DEFAULT) : soft ? GOLD.light : colors.line;
        const next = n === since + 1;
        return (
          <View key={n} className="flex-1" style={{ height: size.h }}>
            {reached && soft && <Glow breath={breath} radius={size.h} />}
            <View
              className="flex-1 rounded-full"
              style={[
                { backgroundColor: fill },
                next && { borderWidth: size.ring, borderColor: soft ? GOLD.dark : colors.primary.DEFAULT },
              ]}
            />
          </View>
        );
      })}
      <View className="items-center justify-center" style={{ width: size.star + 2, height: size.star + 2 }}>
        {due && <Glow breath={breath} radius={size.star} />}
        <MaterialCommunityIcons name={due ? 'star' : 'star-outline'} size={size.star} color={due ? GOLD.main : GOLD.dark} />
      </View>
    </View>
  );
});

/** A warm halo behind a reached pip or the due star, breathing with the meter's one clock. */
function Glow({ breath, radius }: { breath: SharedValue<number>; radius: number }) {
  const style = useAnimatedStyle(() => ({ opacity: 0.18 + breath.value * 0.3 }));
  return (
    <Animated.View
      pointerEvents="none"
      className="absolute"
      style={[{ top: -3, bottom: -3, left: -3, right: -3, borderRadius: radius, backgroundColor: GOLD.main }, style]}
    />
  );
}

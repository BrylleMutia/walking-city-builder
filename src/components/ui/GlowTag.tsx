import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { RARITY_COLOR } from '../../data/rarity';
import { colors } from '../../theme/tokens';
import { AppText } from './AppText';

// Gold takes ink text: white on legendary gold is too faint at this size.
const VARIANTS = {
  new: { label: 'NEW', a11y: 'New', color: colors.accent.DEFAULT, ink: false, icon: null },
  completed: { label: 'COMPLETED', a11y: 'Completed', color: colors.primary.DEFAULT, ink: false, icon: 'check' as const },
  soon: { label: 'LEGENDARY SOON', a11y: 'Legendary soon', color: RARITY_COLOR.legendary.main, ink: true, icon: null },
  guaranteed: {
    label: 'GUARANTEED',
    a11y: 'Legendary guaranteed',
    color: RARITY_COLOR.legendary.main,
    ink: true,
    icon: 'star' as const,
  },
  // A sealed pack whose guarantee is due (the pack screen, #123). Epic takes its dark shade:
  // white on the main purple is too faint at this size.
  'guaranteed-legendary': {
    label: 'GUARANTEED LEGENDARY',
    a11y: 'Guaranteed Legendary in this pack',
    color: RARITY_COLOR.legendary.main,
    ink: true,
    icon: 'star' as const,
  },
  'guaranteed-epic': {
    label: 'GUARANTEED EPIC',
    a11y: 'Guaranteed Epic or better in this pack',
    color: RARITY_COLOR.epic.dark,
    ink: false,
    icon: 'star' as const,
  },
} as const;

/** One breath of the halo, as on the notification bell's dot. */
const GLOW_MS = 1600;
/** The sheen crosses the chip, then rests before the next pass. */
const SHEEN_MS = 750;
const SHEEN_REST_MS = 2600;
const SHEEN_W = 14;
const H = 22;

export interface GlowTagProps {
  variant: keyof typeof VARIANTS;
  testID?: string;
}

/**
 * A small label chip that catches the eye on artwork: a halo in its own colour breathes out
 * of it and a light sheen sweeps across every few seconds. `new` is orange, `completed` green
 * with a tick, `soon` and `guaranteed` (the Legendary meter) gold, and the sealed pack's
 * `guaranteed-legendary` (gold) / `guaranteed-epic` (purple). Reduced motion keeps a still halo and drops the sheen.
 */
export function GlowTag({ variant, testID }: GlowTagProps) {
  const v = VARIANTS[variant];
  const reduceMotion = useReducedMotion();
  const breath = useSharedValue(0);
  const sheen = useSharedValue(0);
  const [w, setW] = useState(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(breath);
      cancelAnimation(sheen);
      return;
    }
    breath.set(withRepeat(withTiming(1, { duration: GLOW_MS, easing: Easing.out(Easing.quad) }), -1, false));
    sheen.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: SHEEN_MS, easing: Easing.inOut(Easing.quad) }),
          withDelay(SHEEN_REST_MS, withTiming(0, { duration: 0 })),
        ),
        -1,
        false,
      ),
    );
    return () => {
      cancelAnimation(breath);
      cancelAnimation(sheen);
    };
  }, [reduceMotion, breath, sheen]);

  const haloStyle = useAnimatedStyle(() =>
    reduceMotion
      ? { opacity: 0.3, transform: [{ scaleX: 1.12 }, { scaleY: 1.3 }] }
      : {
          opacity: 0.55 * (1 - breath.value),
          // A pill grows more in height than width, so the halo reads as an even ring.
          transform: [{ scaleX: 1 + breath.value * 0.25 }, { scaleY: 1 + breath.value * 0.9 }],
        },
  );
  const sheenStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 0 : 1,
    transform: [{ translateX: -SHEEN_W * 2 + sheen.value * (w + SHEEN_W * 3) }, { skewX: '-20deg' }],
  }));

  return (
    <View testID={testID} accessible accessibilityLabel={v.a11y}>
      <Animated.View
        pointerEvents="none"
        className="absolute inset-0 rounded-full"
        style={[{ backgroundColor: v.color }, haloStyle]}
      />
      <View
        className="flex-row items-center rounded-full overflow-hidden px-2.5"
        style={{ height: H, backgroundColor: v.color, gap: 3 }}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
      >
        {v.icon && <Feather name={v.icon} size={11} color={v.ink ? colors.ink.DEFAULT : colors.card} />}
        <AppText weight="heavy" tone={v.ink ? 'ink' : 'white'} className="text-[10px]" style={{ letterSpacing: 0.8 }}>
          {v.label}
        </AppText>
        <Animated.View
          pointerEvents="none"
          className="absolute top-0 bottom-0 left-0"
          style={[{ width: SHEEN_W, backgroundColor: colors.card + '73' }, sheenStyle]}
        />
      </View>
    </View>
  );
}

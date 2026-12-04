import { Feather } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeOut, LayoutAnimationConfig, useReducedMotion } from 'react-native-reanimated';

import { fadeIn, popIn } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';

interface Props {
  /** Today's steps / goal; can pass 1 (shown up to 999%). */
  pct: number;
  /** Today's steps reached the goal. */
  done: boolean;
}

const PCT_OUT = FadeOut.duration(140);

/**
 * What sits inside Home's steps ring: the percentage until the goal is reached,
 * then a check badge. A done ring should look done, not read "112%".
 */
export function GoalRingCenter({ pct, done }: Props) {
  const reduceMotion = useReducedMotion();

  return (
    // Skips the entrance/exit only while this first mounts: opening Home
    // already past the goal shows the check at rest, while crossing the goal
    // with Home open still plays the swap.
    <LayoutAnimationConfig skipEntering skipExiting>
      {done ? (
        <Animated.View
          key="done"
          entering={reduceMotion ? fadeIn() : popIn()}
          style={StyleSheet.absoluteFill}
          className="items-center justify-center"
        >
          <View
            accessible
            accessibilityLabel="Daily goal reached"
            testID="steps-ring-done"
            className="h-[34px] w-[34px] rounded-full bg-primary-soft items-center justify-center"
          >
            <Feather name="check" size={20} color={colors.primary.dark} />
          </View>
        </Animated.View>
      ) : (
        <Animated.View
          key="pct"
          exiting={PCT_OUT}
          style={StyleSheet.absoluteFill}
          className="items-center justify-center"
        >
          <AppText weight="heavy" className="text-xs" testID="steps-ring-pct">
            {Math.min(999, Math.round(pct * 100))}%
          </AppText>
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
}

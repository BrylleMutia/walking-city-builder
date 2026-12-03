import { Feather } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { Modal, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';

import { pickCheer } from '../../data/cheers';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import { goalCelebrationDue, streak } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { SPRING } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { ChipBurst, type ChipPiece } from '../effects/ChipBurst';
import { AppText } from '../ui/AppText';
import { Card, PillButton, formatNumber } from '../ui/kit';
import { ProgressRing } from '../ui/ProgressRing';

const BURST_W = 240;
const BURST_H = 150;

// The ring opens just short of full and closes once the card has settled
// (SPRING.settle, ~420 ms). Everything that celebrates keys off RING_CLOSES_AT,
// so the check, haptic, sound and burst can't drift apart again.
const RING_FROM = 0.9;
const RING_CLOSE_DELAY = 300;
const RING_CLOSE_MS = 420;
const RING_CLOSES_AT = RING_CLOSE_DELAY + RING_CLOSE_MS;
// Speeds up into the close, so the ring snaps shut on the beat instead of crawling the last few degrees.
const RING_EASE = Easing.in(Easing.quad);

/** What the player earned, bursting out of the ring: wood, leaves and the odd orange chip. */
const PIECES: readonly ChipPiece[] = [
  { shape: 'woodChip', color: colors.wood.grain },
  { shape: 'leaf', color: colors.primary.DEFAULT },
  { shape: 'log', color: colors.wood.DEFAULT },
  { shape: 'woodChip', color: colors.wood.DEFAULT },
  { shape: 'leaf', color: colors.primary.dark },
  { shape: 'chip', color: colors.accent.DEFAULT },
];

/**
 * "Daily goal reached!": plays once per day, the first time today's steps
 * reach the goal while the app is open (or on the first open after). Waits
 * for the Wood popup, so two celebrations never stack.
 */
export function GoalReachedModal() {
  const { due, haulUp, markGoalCelebrated } = useGameStore(
    useShallow((s) => ({
      due: goalCelebrationDue(s, s.goalCelebratedDay),
      haulUp: s.showHaul,
      markGoalCelebrated: s.markGoalCelebrated,
    })),
  );
  const visible = due && !haulUp;
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={markGoalCelebrated}>
      <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: colors.scrim }}>
        {visible && <GoalCard onClose={markGoalCelebrated} />}
      </View>
    </Modal>
  );
}

function GoalCard({ onClose }: { onClose: () => void }) {
  // Frozen when it opens, like the Wood popup: the numbers don't tick under the player's eyes.
  const [shown] = React.useState(() => {
    const s = useGameStore.getState();
    return { steps: s.stepsToday, goal: s.goal, streak: streak(s, new Date()) };
  });
  const [cheer] = React.useState(() => pickCheer());
  const reduceMotion = useReducedMotion();
  const closing = useRef(false);
  const card = useSharedValue(reduceMotion ? 1 : 0);
  const check = useSharedValue(reduceMotion ? 1 : 0);
  const burst = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      // Everything is already in place: just the payoff, once.
      haptic.success();
      sound.celebrate();
      return;
    }
    card.set(withSpring(1, SPRING.settle));
    haptic.light();
    const closes = setTimeout(() => {
      // Tapped away before the ring closed: nothing may play after the card is gone.
      if (closing.current) return;
      check.set(withSpring(1, SPRING.pop));
      burst.set(withTiming(1, { duration: 900, easing: Easing.linear }));
      haptic.success();
      sound.celebrate();
    }, RING_CLOSES_AT);
    return () => clearTimeout(closes);
  }, [card, check, burst, reduceMotion]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    card.set(
      withTiming(0, { duration: 160, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(onClose);
      }),
    );
  };

  const cardStyle = useAnimatedStyle(() =>
    reduceMotion
      ? { opacity: Math.min(1, card.value * 1.5) }
      : {
          opacity: Math.min(1, card.value * 1.5),
          transform: [{ scale: 0.85 + 0.15 * card.value }, { translateY: (1 - card.value) * 24 }],
        },
  );
  // From 60% size, never from zero (theme/motion.ts).
  const checkStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, check.value * 2),
    transform: [{ scale: 0.6 + 0.4 * check.value }],
  }));

  return (
    <Animated.View style={[{ width: '100%', maxWidth: 360 }, cardStyle]}>
      <Card className="items-center px-6 pt-4 pb-6" testID="goal-reached">
        <View style={{ width: BURST_W, height: BURST_H }} className="items-center justify-center">
          {!reduceMotion && <ChipBurst t={burst} width={BURST_W} height={BURST_H} palette={PIECES} count={20} />}
          <ProgressRing
            size={96}
            stroke={10}
            progress={1}
            from={reduceMotion ? 1 : RING_FROM}
            delay={RING_CLOSE_DELAY}
            duration={reduceMotion ? 0 : RING_CLOSE_MS}
            easing={RING_EASE}
          >
            <Animated.View style={checkStyle}>
              <Feather name="check" size={40} color={colors.primary.DEFAULT} />
            </Animated.View>
          </ProgressRing>
        </View>

        <AppText weight="heavy" className="text-2xl text-center">
          Daily goal reached!
        </AppText>
        <AppText tone="soft" className="text-base text-center mt-2">
          <AppText weight="strong" className="text-base">
            {formatNumber(shown.steps)} steps
          </AppText>{' '}
          today, your goal was {formatNumber(shown.goal)}.
        </AppText>
        {shown.streak > 1 && (
          <View className="flex-row items-center mt-4 bg-accent-soft rounded-chip px-4 py-2">
            <Feather name="zap" size={16} color={colors.accent.DEFAULT} />
            <AppText weight="strong" className="text-sm ml-2">
              {shown.streak}-day streak, keep it going
            </AppText>
          </View>
        )}

        <PillButton label={cheer} onPress={close} testID="goal-reached-close" style={{ alignSelf: 'stretch', marginTop: 20 }} />
      </Card>
    </Animated.View>
  );
}

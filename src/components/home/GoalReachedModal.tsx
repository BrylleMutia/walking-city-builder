import { Feather } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef } from 'react';
import { Modal, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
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
import { ChipBurst } from '../effects/ChipBurst';
import { AppText } from '../ui/AppText';
import { Card, PillButton, formatNumber } from '../ui/kit';
import { ProgressRing } from '../ui/ProgressRing';

const BURST_W = 240;
const BURST_H = 150;
const CONFETTI = [colors.primary.DEFAULT, colors.accent.DEFAULT, colors.sky.DEFAULT, colors.butter.deep, colors.petal.deep];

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
  const card = useSharedValue(0);
  const ring = useSharedValue(0);
  const burst = useSharedValue(0);

  useEffect(() => {
    card.set(withSpring(1, SPRING.settle));
    ring.set(withDelay(140, withSpring(1, SPRING.pop)));
    if (!reduceMotion) burst.set(withDelay(220, withTiming(1, { duration: 900, easing: Easing.linear })));
    haptic.pattern([
      { at: 0, kind: 'medium' },
      { at: 180, kind: 'success' },
    ]);
    sound.celebrate();
  }, [card, ring, burst, reduceMotion]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    card.set(
      withTiming(0, { duration: 160, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(onClose);
      }),
    );
  };

  const cardStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, card.value * 1.5),
    transform: [{ scale: 0.85 + 0.15 * card.value }, { translateY: (1 - card.value) * 24 }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, ring.value * 2),
    transform: [{ scale: 0.6 + 0.4 * ring.value }],
  }));
  const palette = useMemo(() => CONFETTI, []);

  return (
    <Animated.View style={[{ width: '100%', maxWidth: 360 }, cardStyle]}>
      <Card className="items-center px-6 pt-4 pb-6" testID="goal-reached">
        <View style={{ width: BURST_W, height: BURST_H }} className="items-center justify-center">
          <ChipBurst t={burst} width={BURST_W} height={BURST_H} palette={palette} count={20} />
          <Animated.View style={ringStyle}>
            <ProgressRing size={96} stroke={10} progress={1}>
              <Feather name="check" size={40} color={colors.primary.DEFAULT} />
            </ProgressRing>
          </Animated.View>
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

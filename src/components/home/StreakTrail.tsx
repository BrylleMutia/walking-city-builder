import React, { type ComponentRef, type RefObject } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { trailA11yLabel, trailAt, type Stop, type StreakCard } from '../../logic/streakRewards';
import { REDUCE_MOTION, SPRING } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { ChipBurst, type ChipPiece } from '../effects/ChipBurst';
import { AppText } from '../ui/AppText';
import { Feather } from '../ui/icons';
import { formatNumber } from '../ui/kit';
import { WoodIcon } from '../ui/WoodIcon';

const STOP = 40;
const BAR = 12;
/** A stop's column: its labels are wider than its circle. */
const COLUMN = 72;
const BURST_W = 200;
const BURST_H = 160;
const BURST_MS = 900;

const PIECES: readonly ChipPiece[] = [
  { shape: 'woodChip', color: colors.wood.grain },
  { shape: 'leaf', color: colors.primary.DEFAULT },
  { shape: 'log', color: colors.wood.DEFAULT },
  { shape: 'chip', color: colors.accent.DEFAULT },
];

/** Measured when the Wood leaves it. */
export type ViewRef = ComponentRef<typeof View>;

/** The streak card's bar with its three rewards. A stop gets its check as the bar's end touches it. */
export function StreakTrail({
  card,
  at,
  paidRef,
}: {
  card: StreakCard;
  /** Where the bar ends, 0..1 of the trail. */
  at: SharedValue<number>;
  /** The stop the Wood flies out of. */
  paidRef: RefObject<ViewRef | null>;
}) {
  const fill = useAnimatedStyle(() => ({ transform: [{ translateX: `${(at.value - 1) * 100}%` }] }));
  return (
    // The last stop sits on the bar's end, so its column needs half its width beside it.
    <View
      className="self-stretch mt-6"
      style={{ paddingRight: COLUMN / 2 }}
      accessible
      accessibilityLabel={trailA11yLabel(card)}
      testID="streak-trail"
    >
      <View
        className="absolute left-0 rounded-full bg-line overflow-hidden"
        style={{ top: (STOP - BAR) / 2, right: COLUMN / 2, height: BAR }}
      >
        <Animated.View className="flex-1 rounded-full bg-primary" style={fill} />
      </View>
      <View className="flex-row">
        {card.stops.map((stop) => (
          <View key={stop.days} className="flex-1 items-end">
            <View className="items-center" style={{ width: COLUMN, marginRight: -COLUMN / 2 }}>
              <StopMark
                stop={stop}
                place={trailAt(card, stop.days)}
                at={at}
                startsReached={stop.days <= (REDUCE_MOTION ? card.to : card.from)}
                bursts={stop.days === card.paidStop}
                markRef={stop.days === card.paidStop ? paidRef : undefined}
              />
              <AppText weight="heavy" className="text-base mt-1.5">
                +{formatNumber(stop.wood)}
              </AppText>
              <AppText tone="soft" className="text-xs text-center">
                {formatNumber(stop.days)} days
              </AppText>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function StopMark({
  stop,
  place,
  at,
  startsReached,
  bursts,
  markRef,
}: {
  stop: Stop;
  place: number;
  at: SharedValue<number>;
  startsReached: boolean;
  bursts: boolean;
  markRef?: RefObject<ViewRef | null>;
}) {
  const reached = useSharedValue(startsReached ? 1 : 0);
  const burst = useSharedValue(0);
  useAnimatedReaction(
    () => at.value >= place,
    (now) => {
      if (!now || reached.value > 0) return;
      reached.set(withSpring(1, SPRING.pop));
      if (bursts) burst.set(withTiming(1, { duration: BURST_MS, easing: Easing.linear }));
    },
  );
  // From 60% size, never from zero (theme/motion.ts).
  const check = useAnimatedStyle(() => ({
    opacity: Math.min(1, reached.value * 2),
    transform: [{ scale: 0.6 + 0.4 * reached.value }],
  }));
  return (
    <View ref={markRef} collapsable={false} style={{ width: STOP, height: STOP }} testID={`streak-stop-${stop.days}`}>
      {bursts && !REDUCE_MOTION && (
        <View className="absolute" style={{ left: (STOP - BURST_W) / 2, top: (STOP - BURST_H) / 2 }} pointerEvents="none">
          <ChipBurst t={burst} width={BURST_W} height={BURST_H} palette={PIECES} count={18} />
        </View>
      )}
      <View className="absolute inset-0 rounded-full bg-card border-2 border-line items-center justify-center">
        <WoodIcon size={20} />
      </View>
      <Animated.View className="absolute inset-0 rounded-full bg-primary items-center justify-center" style={check}>
        <Feather name="check" size={22} color={colors.card} />
      </Animated.View>
    </View>
  );
}

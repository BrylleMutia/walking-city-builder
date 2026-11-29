import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptic } from '../../lib/haptics';
import { colors } from '../../theme/tokens';
import { AnimatedCounter } from './AnimatedCounter';

/** Auto-advance: smooth, no overshoot (nobody's finger is on it, so it shouldn't bounce). */
const ADVANCE_SPRING = { stiffness: 120, damping: 26, mass: 1 } as const;
/** Release after a swipe: quick and settled, carrying the finger's speed. */
const SNAP_SPRING = { stiffness: 260, damping: 30, mass: 0.9 } as const;
/** Share of the fling speed (pages/s) added to where the swipe lands before rounding. */
const FLING_PROJECTION = 0.25;

/**
 * Slide offset from the current position, wrapped into [−n/2, n/2): the carousel loops
 * (last → first is one more page forward), and a slide only jumps sides while off-screen.
 */
function wrapOffset(index: number, position: number, count: number): number {
  'worklet';
  const half = count / 2;
  return ((((index - position + half) % count) + count) % count) - half;
}

function wrapIndex(position: number, count: number): number {
  'worklet';
  return ((Math.round(position) % count) + count) % count;
}

export interface CarouselProps {
  count: number;
  width: number;
  height: number;
  renderSlide: (index: number) => React.ReactNode;
  /** Time on each slide before it moves on by itself. */
  interval?: number;
  /** Stops auto-advance (e.g. while the screen isn't focused). Swiping still works. */
  paused?: boolean;
  testID?: string;
}

/**
 * Looping slides that follow the finger 1:1 and spring to the nearest slide on release,
 * moving on by themselves every `interval`. Auto-advance stops while a finger is down, while
 * `paused`, and under reduced motion (so content never changes on its own there). A
 * `CarouselSteps` pill in the corner shows which slide this is and the time to the next.
 */
export function Carousel({ count, width, height, renderSlide, interval = 5000, paused, testID }: CarouselProps) {
  const position = useSharedValue(0);
  const progress = useSharedValue(0);
  const start = useSharedValue(0);
  /** True from a swipe until the next auto-advance: only the player's own page turns tick. */
  const byHand = useSharedValue(false);
  const reduceMotion = useReducedMotion();
  const auto = count > 1 && !paused && !reduceMotion;
  const [index, setIndex] = useState(0);
  // Bumped to start a fresh countdown: after each advance and after each swipe.
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    if (!auto) {
      cancelAnimation(progress);
      progress.set(0);
      return;
    }
    const advance = () => {
      byHand.set(false);
      position.set(withSpring(Math.round(position.get()) + 1, ADVANCE_SPRING));
      setCycle((c) => c + 1);
    };
    progress.set(0);
    progress.set(
      withTiming(1, { duration: interval, easing: Easing.linear }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(advance);
      }),
    );
    return () => cancelAnimation(progress);
  }, [auto, cycle, interval, position, progress, byHand]);

  const restart = () => setCycle((c) => c + 1);

  const pan = usePanGesture({
    enabled: count > 1,
    // Sideways drags page; up/down drags fail fast so the screen still scrolls.
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    onActivate: () => {
      'worklet';
      cancelAnimation(position);
      cancelAnimation(progress);
      byHand.set(true);
      start.set(position.get());
    },
    onUpdate: (e) => {
      'worklet';
      // 1:1 with the finger while dragging; the spring only comes on release.
      position.set(start.get() - e.translationX / width);
    },
    onDeactivate: (e) => {
      'worklet';
      const from = Math.round(start.get());
      const projected = position.get() - (e.velocityX / width) * FLING_PROJECTION;
      // One page per swipe at most, however hard the fling.
      const target = Math.min(from + 1, Math.max(from - 1, Math.round(projected)));
      position.set(withSpring(target, { ...SNAP_SPRING, velocity: -e.velocityX / width }));
      scheduleOnRN(restart);
    },
  });

  useAnimatedReaction(
    () => wrapIndex(position.value, count),
    (now, before) => {
      if (before === null || now === before) return;
      scheduleOnRN(setIndex, now);
      if (byHand.get()) scheduleOnRN(haptic.tick);
    },
  );

  return (
    <GestureDetector gesture={pan}>
      <View testID={testID} style={{ width, height }}>
        {Array.from({ length: count }, (_, i) => (
          <Slide key={i} index={i} count={count} position={position} width={width} hidden={i !== index}>
            {renderSlide(i)}
          </Slide>
        ))}
        {count > 1 && (
          <View className="absolute" style={{ top: 10, right: 10 }} pointerEvents="none">
            <CarouselSteps count={count} index={index} position={position} progress={progress} auto={auto} />
          </View>
        )}
      </View>
    </GestureDetector>
  );
}

function Slide({
  index,
  count,
  position,
  width,
  hidden,
  children,
}: {
  index: number;
  count: number;
  position: SharedValue<number>;
  width: number;
  /** Off-screen slides stay out of the screen reader's way. */
  hidden: boolean;
  children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: wrapOffset(index, position.value, count) * width }],
  }));
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, style]}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={hidden}
    >
      {children}
    </Animated.View>
  );
}

const SEG_W = 12;
const SEG_H = 3;

export interface CarouselStepsProps {
  count: number;
  /** The slide showing now (0-based). */
  index: number;
  /** Fractional slide position (unbounded; wraps). */
  position: SharedValue<number>;
  /** Countdown to the next auto-advance, 0 → 1. */
  progress: SharedValue<number>;
  /** Without auto-advance the current segment just shows full. */
  auto: boolean;
}

/**
 * "2/3" plus one short segment per slide: earlier ones full, the current one filling as the
 * countdown runs, later ones faint. Segments read the shared values on the UI thread.
 */
export function CarouselSteps({ count, index, position, progress, auto }: CarouselStepsProps) {
  return (
    <View
      className="flex-row items-center rounded-full px-2.5"
      style={{ backgroundColor: colors.scrim, height: 22, gap: 7 }}
      accessible
      accessibilityLabel={`Banner ${index + 1} of ${count}`}
    >
      <View className="flex-row items-center" style={{ gap: 3 }}>
        {Array.from({ length: count }, (_, i) => (
          <Segment key={i} index={i} count={count} position={position} progress={progress} auto={auto} />
        ))}
      </View>
      <AnimatedCounter value={index + 1} size={11} weight="strong" tone="white" suffix={`/${count}`} duration={350} />
    </View>
  );
}

function Segment({
  index,
  count,
  position,
  progress,
  auto,
}: {
  index: number;
  count: number;
  position: SharedValue<number>;
  progress: SharedValue<number>;
  auto: boolean;
}) {
  const fill = useAnimatedStyle(() => {
    const current = wrapIndex(position.value, count);
    const f = index < current ? 1 : index > current ? 0 : auto ? progress.value : 1;
    return { transform: [{ scaleX: f }] };
  });
  return (
    <View
      className="overflow-hidden rounded-full"
      style={{ width: SEG_W, height: SEG_H, backgroundColor: colors.card + '59' }}
    >
      <Animated.View
        style={[{ width: SEG_W, height: SEG_H, backgroundColor: colors.card, transformOrigin: 'left' }, fill]}
      />
    </View>
  );
}

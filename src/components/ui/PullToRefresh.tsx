import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, ScrollView as GHScrollView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptic } from '../../lib/haptics';
import { MIN_SPIN_MS, PULL_REST, isArmed, pullOffset, pullProgress } from '../../logic/pullRefresh';
import { SPRING } from '../../theme/motion';
import { cardShadow, colors } from '../../theme/tokens';
import { toast } from './toast';
import { WoodIcon } from './WoodIcon';

const AnimatedScrollView = Animated.createAnimatedComponent(GHScrollView);

const CHIP = 44;
const RING = 3;
/** How far the log leans back at a full pull, before it starts spinning. */
const TILT_DEG = -40;
const SPIN_MS = 900;

/**
 * A scroll view with a deliberately long pull-to-refresh (see
 * logic/pullRefresh.ts). Android scroll views never report a negative offset,
 * so instead of RefreshControl a pan runs alongside the native scroll and only
 * moves the content while the page sits at the top. The content follows the
 * finger (rubber band); springs only on release.
 *
 * `onRefresh` resolves true when the data is fresh, false when offline.
 */
export function PullToRefresh({
  onRefresh,
  topInset,
  contentContainerStyle,
  children,
}: {
  onRefresh: () => Promise<boolean>;
  /** The page's status-bar inset: the indicator appears just below it. */
  topInset: number;
  contentContainerStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const [refreshing, setRefreshing] = useState(false);
  // While pulling, the native scroll stays still, so moving the finger back
  // up shrinks the pull instead of scrolling the page at the same time.
  const [pulling, setPulling] = useState(false);

  const scrollY = useSharedValue(0);
  /** The finger's translation when the pull started; -1 while not pulling. */
  const anchor = useSharedValue(-1);
  const travel = useSharedValue(0);
  /** Content offset (dp). */
  const offset = useSharedValue(0);
  /** 0..1, the indicator's ring. */
  const progress = useSharedValue(0);
  const spin = useSharedValue(0);
  const pop = useSharedValue(1);

  const onRefreshRef = useRef(onRefresh);
  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const run = async () => {
    setRefreshing(true);
    progress.set(1);
    if (!reduceMotion) {
      spin.set(0);
      spin.set(withRepeat(withTiming(360, { duration: SPIN_MS, easing: Easing.linear }), -1));
    }
    const started = Date.now();
    let fresh = false;
    try {
      fresh = await onRefreshRef.current();
    } catch {
      fresh = false;
    }
    const left = MIN_SPIN_MS - (Date.now() - started);
    if (left > 0) await new Promise((r) => setTimeout(r, left));
    if (!mounted.current) return;
    if (fresh) {
      haptic.success();
    } else {
      toast.info('You’re offline', {
        id: 'pull-refresh-offline',
        description: 'Pull again once you’re connected.',
      });
    }
    cancelAnimation(spin);
    spin.set(withTiming(0, { duration: 200 }));
    offset.set(withSpring(0, SPRING.settle));
    progress.set(withTiming(0, { duration: 200 }));
    setRefreshing(false);
  };

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.set(e.contentOffset.y);
  });

  const pan = usePanGesture({
    enabled: !refreshing,
    // Downward only, and never a sideways swipe (Shop carousel and pack row).
    activeOffsetY: 10,
    failOffsetX: [-12, 12],
    onUpdate: (e) => {
      'worklet';
      if (anchor.get() < 0) {
        // Still scrolling the page back up: the pull starts once it's at the top.
        if (scrollY.get() > 0.5) return;
        anchor.set(e.translationY);
        scheduleOnRN(setPulling, true);
      }
      const t = Math.max(0, e.translationY - anchor.get());
      travel.set(t);
      offset.set(pullOffset(t));
      progress.set(pullProgress(t));
    },
    onFinalize: () => {
      'worklet';
      if (anchor.get() < 0) return;
      const armed = isArmed(travel.get());
      anchor.set(-1);
      travel.set(0);
      scheduleOnRN(setPulling, false);
      if (armed) {
        offset.set(withSpring(PULL_REST, SPRING.settle));
        scheduleOnRN(run);
      } else {
        offset.set(withSpring(0, SPRING.release));
        progress.set(withTiming(0, { duration: 180 }));
      }
    },
  });

  // Crossing the threshold: one tick and a small pop, so the player feels it's armed.
  useAnimatedReaction(
    () => anchor.get() >= 0 && isArmed(travel.get()),
    (armed, before) => {
      if (before === null || armed === before || !armed) return;
      scheduleOnRN(haptic.tick);
      if (!reduceMotion) pop.set(withSequence(withTiming(1.12, { duration: 90 }), withSpring(1, SPRING.pop)));
    },
  );

  const contentStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));
  const chipStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, offset.get() / 32),
    // Centred in the gap the content leaves behind.
    transform: [{ translateY: offset.get() / 2 - CHIP / 2 }, { scale: pop.get() }],
  }));
  const logStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${reduceMotion ? 0 : spin.get() + TILT_DEG * progress.get()}deg` }],
  }));

  const ring = useMemo(() => {
    const r = (CHIP - RING) / 2;
    const p = Skia.PathBuilder.Make();
    p.addArc({ x: RING / 2, y: RING / 2, width: r * 2, height: r * 2 }, -90, 359.999);
    return p.build();
  }, []);

  return (
    <GestureDetector gesture={pan}>
      <View className="flex-1">
        <AnimatedScrollView
          className="flex-1"
          contentContainerStyle={contentContainerStyle}
          showsVerticalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          scrollEnabled={!pulling}
          // Only the custom pull moves the content past the top.
          bounces={false}
          overScrollMode="never"
          simultaneousWith={pan}
        >
          <Animated.View style={contentStyle}>{children}</Animated.View>
        </AnimatedScrollView>

        <View
          className="absolute left-0 right-0 items-center"
          style={{ top: topInset }}
          pointerEvents="none"
          testID="pull-refresh"
        >
          <Animated.View
            className="bg-card rounded-full items-center justify-center"
            style={[{ width: CHIP, height: CHIP }, cardShadow, chipStyle]}
          >
            <Canvas style={{ position: 'absolute', width: CHIP, height: CHIP }}>
              <Path path={ring} style="stroke" strokeWidth={RING} color={colors.line} />
              <Path
                path={ring}
                style="stroke"
                strokeWidth={RING}
                strokeCap="round"
                color={colors.primary.DEFAULT}
                start={0}
                end={progress}
              />
            </Canvas>
            <Animated.View style={logStyle}>
              <WoodIcon size={24} />
            </Animated.View>
            {refreshing && <View className="absolute" testID="pull-refresh-active" style={{ width: 1, height: 1 }} />}
          </Animated.View>
        </View>
      </View>
    </GestureDetector>
  );
}

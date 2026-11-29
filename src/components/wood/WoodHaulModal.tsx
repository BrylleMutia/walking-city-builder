import React, { useEffect, useRef, useState } from 'react';
import { Modal, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';

import { pickCheer } from '../../data/cheers';
import { haptic } from '../../lib/haptics';
import { ChipBurst } from '../effects/ChipBurst';
import { useGameStore } from '../../state/useGameStore';
import { SPRING } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { AppText } from '../ui/AppText';
import { Card, PillButton, formatNumber } from '../ui/kit';
import { WoodIcon } from '../ui/WoodIcon';

const BURST_W = 240;
const BURST_H = 150;
const ICON = 92;
const CHIP_COLORS = [colors.wood.DEFAULT, colors.wood.light, colors.wood.grain, colors.wood.dark];

/**
 * "Your walk paid off": shown on an app open once the steps credited since it
 * last showed reach HAUL_MIN_STEPS. Wood is already in the wallet (the server
 * rolled it when the steps synced); this celebrates it, and closing it starts
 * a new haul.
 */
export function WoodHaulModal() {
  const { visible, dismissHaul } = useGameStore(useShallow((s) => ({ visible: s.showHaul, dismissHaul: s.dismissHaul })));
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={dismissHaul}>
      <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: colors.scrim }}>
        {/* Mounted per opening, so every popup starts its animation from scratch. */}
        {visible && <HaulCard onClose={dismissHaul} />}
      </View>
    </Modal>
  );
}

function HaulCard({ onClose }: { onClose: () => void }) {
  const balance = useGameStore((s) => s.balance);
  // Frozen when it opens: steps synced while it's up join the next haul, so the
  // numbers don't change under the player's eyes.
  const [shown] = useState(() => useGameStore.getState().haul);
  // A new cheer each time the popup opens, fixed while it's up.
  const [cheer] = useState(() => pickCheer());
  const [counted, setCounted] = useState(0);
  const closing = useRef(false);

  const card = useSharedValue(0);
  const icon = useSharedValue(0);
  const burst = useSharedValue(0);

  useEffect(() => {
    card.set(withSpring(1, SPRING.settle));
    icon.set(withDelay(160, withSpring(1, SPRING.pop)));
    burst.set(withDelay(220, withTiming(1, { duration: 900, easing: Easing.linear })));
    haptic.success();
    // The odometer rolls up from 0 once the card has landed.
    const t = setTimeout(() => setCounted(shown.wood), 380);
    return () => clearTimeout(t);
  }, [card, icon, burst, shown]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    // Shrink away first, then let the store close the modal (and start a new haul).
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
  const iconStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, icon.value * 2),
    transform: [{ scale: 0.6 + 0.4 * icon.value }, { rotate: `${(1 - icon.value) * -15}deg` }],
  }));

  return (
    <Animated.View style={[{ width: '100%', maxWidth: 360 }, cardStyle]}>
      <Card className="items-center px-6 pt-4 pb-6" testID="wood-haul">
        <View style={{ width: BURST_W, height: BURST_H }} className="items-center justify-center">
          <ChipBurst t={burst} width={BURST_W} height={BURST_H} palette={CHIP_COLORS} />
          <Animated.View style={iconStyle}>
            <WoodIcon size={ICON} />
          </Animated.View>
        </View>

        <AppText weight="heavy" className="text-2xl text-center">
          Your walk paid off!
        </AppText>
        <AppText tone="soft" className="text-base text-center mt-2">
          You walked{' '}
          <AppText weight="strong" className="text-base">
            {formatNumber(shown.steps)} steps
          </AppText>{' '}
          and found
        </AppText>

        {/* Icon and number only: the log already says "Wood" (the label is for screen readers). */}
        <View
          className="flex-row items-center mt-4 bg-accent-soft rounded-chip px-4 py-2"
          accessible
          accessibilityLabel={`${formatNumber(shown.wood)} Wood`}
        >
          <WoodIcon size={28} />
          <View className="ml-2">
            <AnimatedCounter value={counted} size={30} tone="accent" duration={900} testID="wood-haul-amount" />
          </View>
        </View>

        <AppText tone="soft" className="text-sm mt-3">
          Total: {formatNumber(balance)} Wood
        </AppText>

        <PillButton label={cheer} onPress={close} testID="wood-haul-close" style={{ alignSelf: 'stretch', marginTop: 20 }} />
      </Card>
    </Animated.View>
  );
}

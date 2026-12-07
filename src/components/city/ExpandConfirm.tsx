import { Feather } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { AppText } from '../ui/AppText';
import { Card, PillButton, TextButton, formatNumber } from '../ui/kit';
import { Tap } from '../ui/Tap';
import {
  EXPAND_LOTS,
  expandPrice,
  expandedBounds,
  sizeLabel,
  stepsForWood,
  type CitySide,
  type CitySummary,
} from '../../state/gameLogic';
import { REDUCE_MOTION, SPRING } from '../../theme/motion';
import { colors } from '../../theme/tokens';

/** Fixed so the map can frame the lawn above it before the card has laid out. */
export const EXPAND_CARD_HEIGHT = 168;

// On the isometric map, north is the back-right edge, east front-right, south front-left, west back-left.
const SIDES: Record<CitySide, { label: string; icon: React.ComponentProps<typeof Feather>['name'] }> = {
  north: { label: 'North', icon: 'arrow-up-right' },
  east: { label: 'East', icon: 'arrow-down-right' },
  south: { label: 'South', icon: 'arrow-down-left' },
  west: { label: 'West', icon: 'arrow-up-left' },
};

/**
 * Expand mode's card: pick a side (the chips mirror the ghost strips on the
 * map, for screen readers and anyone who'd rather not aim at a strip), see the
 * new size, buy it. The price is the same for every side: it only depends on
 * how many strips this city has bought.
 */
export function ExpandConfirm({
  city,
  sides,
  picked,
  balance,
  busy,
  onPick,
  onBuy,
  onCancel,
}: {
  city: Pick<CitySummary, 'bounds' | 'expansions'>;
  sides: readonly CitySide[];
  picked: CitySide | null;
  balance: number;
  busy: boolean;
  onPick: (side: CitySide) => void;
  onBuy: () => void;
  onCancel: () => void;
}) {
  const price = expandPrice(city);
  const short = price - balance;
  const after = picked ? expandedBounds(city.bounds, picked) : null;

  // Rises in from a mount effect, not an `entering` animation: those run on the
  // UI thread, and when the mount trails them (a busy JS thread, seen on the
  // emulator right after a Wood sync) the card stayed at opacity 0, leaving
  // expand mode without its only Buy and Cancel. A spring started here begins
  // once the card exists, so it always ends visible.
  const shown = useSharedValue(REDUCE_MOTION ? 1 : 0);
  useEffect(() => {
    shown.set(withSpring(1, SPRING.settle));
  }, [shown]);
  const rise = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: (1 - shown.value) * 16 }],
  }));

  return (
    <Animated.View style={rise}>
      <Card className="px-4 pt-3.5" style={{ height: EXPAND_CARD_HEIGHT }} testID="city-expand-confirm">
        <View className="flex-row items-center">
          <AppText weight="strong" className="text-base flex-1">
            Buy land
          </AppText>
          <AppText weight="strong" tone="soft" className="text-xs" testID="city-expand-size">
            {after ? `${sizeLabel(city.bounds)} → ${sizeLabel(after)}` : sizeLabel(city.bounds)}
          </AppText>
        </View>
        <AppText tone="soft" className="text-xs mt-0.5" testID="city-expand-hint">
          {short > 0
            ? `~${formatNumber(stepsForWood(short))} more steps to go`
            : picked
              ? `${SIDES[picked].label} side: ${EXPAND_LOTS} more rows of lawn`
              : 'Tap a strip on the map, or pick a side:'}
        </AppText>

        <View className="flex-row mt-2.5" style={{ gap: 8 }}>
          {sides.map((side) => {
            const on = side === picked;
            return (
              <Tap
                key={side}
                onPress={() => onPick(side)}
                haptics="tick"
                testID={`city-expand-side-${side}`}
                accessibilityLabel={`${SIDES[side].label} side${on ? ', selected' : ''}`}
                className={`flex-row items-center rounded-chip px-3 py-1.5 border-2 ${on ? 'bg-primary-soft border-primary' : 'bg-card border-line'}`}
              >
                <Feather name={SIDES[side].icon} size={13} color={on ? colors.primary.dark : colors.ink.soft} />
                <AppText weight="strong" tone={on ? 'primary' : 'soft'} className="text-xs ml-1">
                  {SIDES[side].label}
                </AppText>
              </Tap>
            );
          })}
        </View>

        <View className="flex-row items-center mt-3">
          <View className="mr-2">
            <TextButton label="Cancel" onPress={onCancel} testID="city-expand-cancel" />
          </View>
          <View className="flex-1">
            <PillButton
              label={busy ? 'Buying…' : 'Expand'}
              price={busy ? undefined : price}
              disabled={busy || short > 0 || !picked}
              onPress={onBuy}
              testID="city-expand-buy"
            />
          </View>
        </View>
      </Card>
    </Animated.View>
  );
}

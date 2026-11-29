import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import type { SetListing } from '../../data/sets';
import { packProgress } from '../../state/gameLogic';
import { colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { Card, formatNumber } from '../ui/kit';
import { Tap } from '../ui/Tap';
import { WoodIcon } from '../ui/WoodIcon';

/**
 * Home's answer to "what now?": how far the next pack is (a Wood bar and
 * "~N steps to go"), and once it's affordable, a tap straight to that set's
 * page. Walking has a visible goal between packs this way.
 */
export function NextPackCard({ balance, listing }: { balance: number; listing: SetListing }) {
  const { ready, pct, stepsToGo } = packProgress(balance, listing.price);
  const reduceMotion = useReducedMotion();

  // The bar eases to its new length, so Wood arriving during a walk is felt.
  const fill = useSharedValue(pct);
  useEffect(() => {
    fill.set(withTiming(pct, { duration: reduceMotion ? 0 : 700, easing: Easing.out(Easing.cubic) }));
  }, [pct, fill, reduceMotion]);
  const barStyle = useAnimatedStyle(() => ({ width: `${Math.max(4, fill.value * 100)}%` }));

  // A ready pack nudges: the arrow breathes until the player goes for it.
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (!ready || reduceMotion) {
      pulse.set(1);
      return;
    }
    pulse.set(
      withRepeat(
        withSequence(withTiming(1.05, { duration: 700 }), withTiming(1, { duration: 700 })),
        -1,
        false,
      ),
    );
  }, [ready, reduceMotion, pulse]);
  const arrowStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));

  if (ready) {
    return (
      <Tap
        onPress={() => router.push({ pathname: '/set/[id]', params: { id: listing.id } })}
        haptics="medium"
        testID="next-pack"
        accessibilityLabel={`A ${listing.name} pack is ready. Open the set`}
        className="mt-4"
      >
        <Card className="p-4 flex-row items-center">
          <View className="w-11 h-11 rounded-full bg-accent-soft items-center justify-center">
            <WoodIcon size={30} />
          </View>
          <View className="flex-1 ml-3">
            <AppText weight="heavy" className="text-base">
              A pack is ready!
            </AppText>
            <AppText tone="soft" className="text-xs" numberOfLines={1}>
              {listing.name} · {formatNumber(listing.price)} Wood
            </AppText>
          </View>
          <Animated.View
            className="w-11 h-11 rounded-full bg-accent items-center justify-center"
            style={arrowStyle}
          >
            <Feather name="arrow-right" size={20} color={colors.card} />
          </Animated.View>
        </Card>
      </Tap>
    );
  }

  return (
    <Card className="mt-4 p-4" testID="next-pack">
      <View className="flex-row items-center">
        <View className="w-9 h-9 rounded-full bg-accent-soft items-center justify-center">
          <WoodIcon size={24} />
        </View>
        <AppText weight="strong" className="text-sm flex-1 ml-3">
          Next pack
        </AppText>
        <AppText weight="strong" tone="soft" className="text-xs" testID="next-pack-wood">
          {formatNumber(balance)} / {formatNumber(listing.price)} Wood
        </AppText>
      </View>
      <View className="h-2.5 rounded-full bg-line mt-3 overflow-hidden">
        <Animated.View className="h-2.5 rounded-full bg-accent" style={barStyle} />
      </View>
      <AppText tone="soft" className="text-xs mt-2">
        About {formatNumber(stepsToGo)} more steps to a {listing.name} pack
      </AppText>
    </Card>
  );
}

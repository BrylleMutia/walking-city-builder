import { Feather } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { View } from 'react-native';

import { RARITY_COLOR, RARITY_LABEL, type Rarity } from '../../data/rarity';
import { pullBars } from '../../logic/stats';
import { colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { Card, formatNumber } from '../ui/kit';

/**
 * Every card ever pulled, one bar per rarity in its own colour (stats page,
 * All time, #64). Bars are scaled to the most-pulled rarity, so the rare ones
 * stay readable next to a pile of commons; a pulled rarity always shows a sliver.
 */
export function PullsByRarity({ pulls, foils }: { pulls: Record<Rarity, number>; foils: number }) {
  const { bars, total } = useMemo(() => pullBars(pulls), [pulls]);
  return (
    <Card className="px-5 py-4" testID="stats-pulls">
      <View className="flex-row items-center justify-between mb-1">
        <AppText weight="strong" className="text-sm">
          Cards pulled
        </AppText>
        <AppText tone="soft" className="text-xs" testID="stats-pulls-total">
          {formatNumber(total)} in all
        </AppText>
      </View>
      {bars.map((b) => {
        const c = RARITY_COLOR[b.rarity];
        // A sliver for any pull at all; an empty track for none.
        const width = b.count > 0 ? (`${Math.max(4, b.share * 100)}%` as const) : 0;
        return (
          <View
            key={b.rarity}
            className="flex-row items-center mt-2.5"
            accessible
            accessibilityLabel={`${RARITY_LABEL[b.rarity]}: ${formatNumber(b.count)}`}
            testID={`stats-pulls-${b.rarity}`}
          >
            <AppText weight="semi" tone="soft" className="text-xs" style={{ width: 76 }} numberOfLines={1}>
              {RARITY_LABEL[b.rarity]}
            </AppText>
            <View className="flex-1 h-2.5 rounded-full bg-line overflow-hidden">
              {/* Rarity colours aren't theme tokens: they're the game's card colours (data/rarity.ts). */}
              <View className="h-2.5 rounded-full" style={{ width, backgroundColor: c.main }} />
            </View>
            <AppText weight="strong" className="text-xs text-right" style={{ width: 44 }} numberOfLines={1}>
              {formatNumber(b.count)}
            </AppText>
          </View>
        );
      })}
      <View className="flex-row items-center mt-3.5 pt-3 border-t border-line" testID="stats-pulls-foils">
        <Feather name="star" size={14} color={colors.sky.dark} />
        <AppText tone="soft" className="text-xs flex-1 ml-2">
          Foils pulled
        </AppText>
        <AppText weight="strong" className="text-xs">
          {formatNumber(foils)}
        </AppText>
      </View>
    </Card>
  );
}

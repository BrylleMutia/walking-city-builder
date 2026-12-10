import React from 'react';
import { View } from 'react-native';

import type { CardSet } from '../../data/sets/types';
import { PITY, epicLine, nextPackGuarantee, pityA11yLabel, pityHeadline, type Pity } from '../../logic/pity';
import type { GameData } from '../../state/gameLogic';
import { AppText } from '../ui/AppText';
import { GlowTag } from '../ui/GlowTag';
import { Card } from '../ui/kit';
import { PityMeter } from './PityMeter';

/** The set page's Legendary meter: how soon the set's showpiece is sure, and the Epic floor. */
export function SetPityCard({ set, pity, collection }: { set: CardSet; pity: Pity; collection: GameData['collection'] }) {
  const legendary = set.items.find((i) => i.rarity === 'legendary');
  if (!legendary) return null;
  const owned = (collection[legendary.id]?.count ?? 0) > 0;
  const due = nextPackGuarantee(pity) === 'legendary';
  return (
    <Card className="px-4 pt-3.5 pb-3 rounded-tile" accessible accessibilityLabel={pityA11yLabel(pity)} testID="pity-meter">
      <View className="flex-row items-center justify-between" style={{ minHeight: 22 }}>
        <AppText weight="strong" className="text-sm flex-1 mr-2" numberOfLines={1}>
          {pityHeadline(pity, legendary.name, owned)}
        </AppText>
        {due ? (
          <GlowTag variant="guaranteed" testID="pity-guaranteed" />
        ) : (
          <AppText tone="soft" className="text-xs">
            {pity.sinceLegendary} of {PITY.hard}
          </AppText>
        )}
      </View>
      <View className="mt-2.5">
        <PityMeter pity={pity} />
      </View>
      <AppText tone="soft" className="text-xs mt-2">
        {epicLine(pity)}
      </AppText>
    </Card>
  );
}

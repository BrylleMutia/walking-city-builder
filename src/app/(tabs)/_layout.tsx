import { Tabs } from 'expo-router/js-tabs';
import React, { useMemo } from 'react';

import { TabBar } from '../../components/ui/TabBar';
import { accountKind } from '../../logic/accountKind';
import { notInTown } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { colors } from '../../theme/tokens';

export default function TabsLayout() {
  const collection = useGameStore((s) => s.collection);
  const city = useGameStore((s) => s.city);
  const placedElsewhere = useGameStore((s) => s.placedElsewhere);
  const kind = useGameStore((s) => accountKind(s.cloud, s.accountEmail));

  // Kinds of buildings and props not in any town yet: a nudge to visit the City tab.
  const unplaced = useMemo(
    () => notInTown({ collection, city, placedElsewhere }),
    [collection, city, placedElsewhere],
  );

  return (
    <Tabs
      tabBar={(props) => (
        // The account kind on the bar (on every tab) is what the e2e guard reads
        // before a flow may touch the account (#132); none while it's unknown.
        <TabBar {...props} badges={{ city: unplaced }} testID={kind ? `account-kind-${kind}` : undefined} />
      )}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.canvas } }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="city" options={{ title: 'City' }} />
      <Tabs.Screen name="shop" options={{ title: 'Shop' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}

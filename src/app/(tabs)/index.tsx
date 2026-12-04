import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { GoalRingCenter } from '../../components/home/GoalRingCenter';
import { NextPackCard } from '../../components/home/NextPackCard';
import { WeekRings } from '../../components/home/WeekSteps';
import { AnimatedCounter } from '../../components/ui/AnimatedCounter';
import { AppText } from '../../components/ui/AppText';
import { Avatar, HERO_ASPECT, HomeHeroArt } from '../../components/ui/illustrations';
import {
  Card,
  SectionHeader,
  StatTile,
  WoodPill,
  type Stat,
  formatNumber,
} from '../../components/ui/kit';
import { ConnectionChip } from '../../components/ui/ConnectionChip';
import { NotificationBell } from '../../components/ui/NotificationBell';
import { ProgressRing } from '../../components/ui/ProgressRing';
import { Screen } from '../../components/ui/Screen';
import { Tap } from '../../components/ui/Tap';
import { SET_LISTINGS, type SetListing } from '../../data/sets';
import { openStepSettings } from '../../lib/healthSteps';
import { recentDays, streak } from '../../state/gameLogic';
import { unreadCount } from '../../state/notifications';
import { useGameStore } from '../../state/useGameStore';
import { colors } from '../../theme/tokens';

// Rough averages, good enough for a friendly dashboard.
const KM_PER_STEP = 0.000762;
const KCAL_PER_STEP = 0.04;
const STEPS_PER_ACTIVE_MIN = 100;
/** Empty band above the builder's hat in the artwork, as a fraction of its height. */
const HERO_ART_TOP_PAD = 0.07;

export default function HomeScreen() {
  const { width } = useWindowDimensions();
  // Only the fields this screen shows: a narrow, shallow-compared slice means
  // a change elsewhere in the store (city, collection, cloud status) doesn't
  // re-render Home.
  const s = useGameStore(
    useShallow((st) => ({
      dateKey: st.dateKey,
      stepsToday: st.stepsToday,
      history: st.history,
      historyGoals: st.historyGoals,
      goal: st.goal,
      balance: st.balance,
      displayName: st.displayName,
      avatarId: st.avatarId,
      sensor: st.sensor,
      stepSourceEmpty: st.stepSourceEmpty,
      unread: unreadCount(st.notifications),
      addSteps: st.addSteps,
      refreshAll: st.refreshAll,
    })),
  );
  const pct = s.goal > 0 ? s.stepsToday / s.goal : 0;
  const toGo = Math.max(0, s.goal - s.stepsToday);
  // The pack Home counts toward: the cheapest set that can be opened.
  const nextListing = SET_LISTINGS.filter((l) => l.set).reduce<SetListing | undefined>(
    (best, l) => (!best || l.price < best.price ? l : best),
    undefined,
  );
  const canBuy = !!nextListing && s.balance >= nextListing.price;

  const today = useMemo(() => new Date(), []);
  const week = useMemo(() => recentDays(s, today), [s, today]);
  const days = streak(s, today);
  const toShop = () => router.navigate('/shop');
  const stats: Stat[] = [
    { icon: 'map-pin', tint: 'primary', value: (s.stepsToday * KM_PER_STEP).toFixed(1), unit: 'km', label: 'Distance' },
    { icon: 'zap', tint: 'accent', value: formatNumber(s.stepsToday * KCAL_PER_STEP), unit: 'kcal', label: 'Energy' },
    { icon: 'clock', tint: 'sky', value: formatNumber(s.stepsToday / STEPS_PER_ACTIVE_MIN), unit: 'min', label: 'Active' },
  ];

  // Measured from the hero row itself: `width - 48` (window minus px-6) came
  // out a few dp narrower than the real content box on Android, which left
  // the full-bleed card art short of the right edge.
  const [heroW, setHeroW] = useState(width - 48);
  const heroH = heroW * HERO_ASPECT;

  return (
    <Screen onRefresh={s.refreshAll}>
      {/* greeting */}
      <View className="flex-row items-center">
        <View className="rounded-full overflow-hidden">
          <Avatar size={52} variant={s.avatarId} />
        </View>
        <View className="flex-1 ml-3">
          <AppText tone="soft" className="text-sm">
            Let’s do this!
          </AppText>
          <AppText weight="heavy" className="text-xl" numberOfLines={1} testID="home-name">
            {s.displayName}
          </AppText>
        </View>
        {/* Wallet: the balance lives in the top bar, like the Shop's header; the bag shows a pack is affordable. */}
        <View className="ml-3">
          <WoodPill
            balance={s.balance}
            compact
            canBuy={canBuy}
            onPress={toShop}
            testID="home-wallet"
            accessibilityLabel={`${formatNumber(s.balance)} Wood${canBuy ? ', enough for a pack' : ''}. Open the shop`}
          />
        </View>
        <View className="ml-2.5">
          <NotificationBell
            count={s.unread}
            variant="dot"
            color="accent"
            glow
            onPress={() => router.push('/notifications')}
            testID="home-notifications"
          />
        </View>
      </View>

      <ConnectionChip className="mt-3" />

      {/* hero */}
      {/* Pull the block up by the artwork's empty top band so the visible
          gap under the greeting stays ~24dp (mt-6). */}
      {/* The artwork is the whole card (its own rounded edges and pop-out top);
          the steps card floats over its bottom. */}
      <View
        style={{ marginTop: 24 - heroH * HERO_ART_TOP_PAD, height: heroH }}
        onLayout={(e) => setHeroW(e.nativeEvent.layout.width)}
      >
        {/* The transparent top band overlaps the greeting row; don't let it eat taps. */}
        <View className="absolute inset-0" pointerEvents="none">
          <HomeHeroArt width={heroW} />
        </View>
        <Card className="absolute left-3 right-3 bottom-3 p-4 rounded-tile flex-row items-center">
          <ProgressRing size={62} stroke={8} progress={pct}>
            {/* Same rule as the subtitle's "goal reached!", so the two never disagree. */}
            <GoalRingCenter pct={pct} done={toGo === 0} />
          </ProgressRing>
          <View className="flex-1 ml-3.5">
            <AnimatedCounter value={s.stepsToday} size={24} testID="steps-today" />
            <AppText tone="soft" className="text-xs">
              {toGo > 0
                ? `steps today · ${formatNumber(toGo)} to your goal`
                : 'steps today · goal reached!'}
            </AppText>
          </View>
        </Card>
      </View>

      {nextListing && <NextPackCard balance={s.balance} listing={nextListing} />}

      {/* Simulated steps (Expo Go on Android has no step sensor) exist only in
          dev builds: in a release they would hand testers free Wood from the
          server and make any pacing feedback meaningless. */}
      {(__DEV__ || s.sensor !== 'live' || s.stepSourceEmpty) && (
        <View className="flex-row items-center justify-between mt-4">
          <SensorNote sensor={s.sensor} sourceEmpty={s.stepSourceEmpty} />
          {__DEV__ && (
            <Tap
              onPress={() => s.addSteps(500)}
              testID="walk-500"
              haptics="medium"
              className="flex-row items-center bg-primary-soft rounded-full px-3.5 py-2"
            >
              <MaterialCommunityIcons name="walk" size={16} color={colors.primary.dark} />
              <AppText weight="strong" tone="primary" className="text-xs ml-1">
                Walk +500
              </AppText>
            </Tap>
          )}
        </View>
      )}

      {/* stats */}
      <View className="flex-row gap-3 mt-4">
        {stats.map((st) => (
          <StatTile key={st.label} {...st} />
        ))}
      </View>

      {/* week: the header carries the streak; the card itself is display-only */}
      <View className="mt-7">
        <SectionHeader title="This week" right={days > 0 ? <StreakChip days={days} /> : undefined} />
      </View>
      <WeekRings week={week} testID="home-week" />
    </Screen>
  );
}

function StreakChip({ days }: { days: number }) {
  return (
    <View
      className="flex-row items-center bg-accent-soft rounded-full px-2.5 py-1"
      accessibilityLabel={`${days}-day streak`}
      testID="home-streak"
    >
      <MaterialCommunityIcons name="fire" size={14} color={colors.accent.DEFAULT} />
      {/* One line: Android sometimes measures "1-day streak" a hair narrower than it draws it,
          then wraps "streak" onto a second line that the chip's height hides. */}
      <AppText weight="strong" className="text-xs ml-1" numberOfLines={1}>
        {days}-day streak
      </AppText>
    </View>
  );
}

/**
 * Where steps come from, when that needs saying: a problem says how to fix it,
 * and a tap opens the settings that fix it.
 */
function SensorNote({ sensor, sourceEmpty }: { sensor: string; sourceEmpty: boolean }) {
  const fixable = sensor === 'denied' || (sensor === 'live' && sourceEmpty);
  const text =
    sensor === 'live'
      ? sourceEmpty
        ? 'No steps recorded this week. Tap to check that Google Fit or your health app records steps.'
        : 'Counting with your phone'
      : sensor === 'checking'
        ? 'Looking for your step counter…'
        : sensor === 'denied'
          ? 'Step counting is off. Tap to allow it.'
          : 'This phone can’t share its steps with the app yet';
  const note = (
    <>
      <View
        className={`w-2 h-2 rounded-full mr-2 ${sensor === 'live' && !sourceEmpty ? 'bg-primary' : fixable ? 'bg-accent' : 'bg-muted'}`}
      />
      <AppText tone="soft" className="text-xs flex-1" numberOfLines={2}>
        {text}
      </AppText>
    </>
  );
  if (!fixable) return <View className="flex-row items-center flex-1 mr-3">{note}</View>;
  return (
    <Tap
      onPress={openStepSettings}
      haptics="tick"
      testID="step-settings"
      accessibilityLabel={text}
      // Tap's `style` sizes its outer box (the flex child); `className` styles the pressable surface inside.
      style={{ flex: 1, marginRight: 12 }}
      className="flex-row items-center py-1"
    >
      {note}
    </Tap>
  );
}

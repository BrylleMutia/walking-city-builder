import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useShallow } from 'zustand/react/shallow';

import { AnimatedCounter } from '../components/ui/AnimatedCounter';
import { AppText } from '../components/ui/AppText';
import { GlowTag } from '../components/ui/GlowTag';
import { StepsChart } from '../components/stats/StepsChart';
import { Card, IconButton, SectionHeader, formatNumber, type FeatherName } from '../components/ui/kit';
import { Screen } from '../components/ui/Screen';
import { Tap } from '../components/ui/Tap';
import { PLAYABLE_SETS } from '../data/sets';
import { collectionStats, dateOfKey, levelProgress, walkingStats } from '../logic/stats';
import { streak } from '../state/gameLogic';
import { useGameStore } from '../state/useGameStore';
import { colors } from '../theme/tokens';
import { riseIn } from '../theme/motion';

const TINT = {
  primary: { bg: 'bg-primary-soft', icon: colors.primary.dark },
  accent: { bg: 'bg-accent-soft', icon: colors.accent.DEFAULT },
  sky: { bg: 'bg-sky-soft', icon: colors.sky.dark },
} as const;

/**
 * Your stats (Profile → "Your stats"): the walking numbers of the last 30 days
 * the phone keeps, plus collection and town progress. Display only, built from
 * the cached state, so it works offline; a pull refreshes it from the server.
 */
export default function StatsScreen() {
  const s = useGameStore(
    useShallow((st) => ({
      dateKey: st.dateKey,
      stepsToday: st.stepsToday,
      history: st.history,
      historyGoals: st.historyGoals,
      goal: st.goal,
      lifetimeSteps: st.lifetimeSteps,
      collection: st.collection,
      packsOpened: st.packsOpened,
      city: st.city,
      cities: st.cities,
      activeCityId: st.activeCityId,
      refreshAll: st.refreshAll,
    })),
  );
  // The store's own day, so the window and `stepsToday` always agree (even before midnight's rollover lands).
  const today = useMemo(() => dateOfKey(s.dateKey), [s.dateKey]);
  const walk = useMemo(() => walkingStats(s, today), [s, today]);
  const days = streak(s, today);
  const level = levelProgress(s.lifetimeSteps);
  const coll = useMemo(() => collectionStats(s, PLAYABLE_SETS), [s]);

  return (
    <Screen onRefresh={s.refreshAll}>
      <View className="flex-row items-center">
        <IconButton icon="chevron-left" onPress={() => router.back()} accessibilityLabel="Back" testID="stats-back" />
        <AppText weight="heavy" className="text-2xl flex-1 ml-3">
          Your stats
        </AppText>
      </View>

      {/* ── Daily steps chart (#63) ────────────────────────── */}
      <Animated.View entering={riseIn()} className="mt-6">
        <StepsChart steps={s} today={today} />
      </Animated.View>

      {/* ── Walking ─────────────────────────────────────────── */}
      <Animated.View entering={riseIn(60)} className="mt-8" testID="stats-walking">
        <SectionHeader title="Walking" />
        <Card className="p-5">
          <View className="flex-row items-start justify-between">
            <View className="flex-1">
              <AppText tone="soft" className="text-xs">
                Lifetime steps
              </AppText>
              <AnimatedCounter value={s.lifetimeSteps} size={30} testID="stats-lifetime" />
            </View>
            <StreakBadge days={days} />
          </View>
          <View className="flex-row items-center justify-between mt-4">
            <AppText weight="strong" className="text-sm" testID="stats-level">
              Level {level.level}
            </AppText>
            <AppText tone="soft" className="text-xs">
              {formatNumber(level.toNext)} steps to level {level.level + 1}
            </AppText>
          </View>
          <ProgressBar pct={level.pct} />
        </Card>

        <AppText weight="strong" tone="soft" className="text-sm mt-5 mb-3">
          Last {walk.days} days
        </AppText>
        <View className="flex-row" style={{ gap: 12 }}>
          <Tile icon="trending-up" tint="primary" label="Total steps" testID="stats-total">
            <AnimatedCounter value={walk.total} size={20} />
          </Tile>
          <Tile icon="bar-chart-2" tint="sky" label="Daily average" testID="stats-average">
            <AnimatedCounter value={walk.average} size={20} />
          </Tile>
        </View>
        <View className="flex-row mt-3" style={{ gap: 12 }}>
          <Tile
            icon="award"
            tint="accent"
            label={walk.bestDay ? `Best day · ${formatDay(walk.bestDay)}` : 'Best day'}
            testID="stats-best"
          >
            <AnimatedCounter value={walk.best} size={20} />
          </Tile>
          <Tile icon="target" tint="primary" label="Goal days" testID="stats-goal-days">
            <AppText weight="heavy" className="text-xl" numberOfLines={1}>
              {walk.goalDays}
              <AppText weight="semi" tone="soft" className="text-xs">
                {` of ${walk.days} days`}
              </AppText>
            </AppText>
          </Tile>
        </View>
        {walk.total === 0 && (
          <EmptyLine
            icon="shoe-print"
            text="No steps here yet. Your first walk fills these in, and every step can drop Wood."
            testID="stats-walk-empty"
          />
        )}
      </Animated.View>

      {/* ── Collection & town ──────────────────────────────── */}
      <Animated.View entering={riseIn(120)} className="mt-8" testID="stats-collection">
        <SectionHeader title="Collection & town" action={`${coll.collected}/${coll.total}`} />
        <Card className="px-5 py-2">
          {coll.sets.map((set, i) => (
            <View
              key={set.id}
              className={`py-3.5 ${i < coll.sets.length - 1 ? 'border-b border-line' : ''}`}
              testID={`stats-set-${set.id}`}
            >
              <View className="flex-row items-center justify-between">
                <AppText weight="strong" className="text-sm flex-shrink" numberOfLines={1}>
                  {set.name}
                </AppText>
                <View className="flex-row items-center ml-2" style={{ gap: 8 }}>
                  {set.complete && <GlowTag variant="completed" testID={`stats-set-complete-${set.id}`} />}
                  <AppText tone="soft" className="text-xs">
                    {set.collected}/{set.total}
                  </AppText>
                </View>
              </View>
              <ProgressBar pct={set.total ? set.collected / set.total : 0} />
            </View>
          ))}
        </Card>

        <View className="flex-row mt-3" style={{ gap: 12 }}>
          <Tile icon="star" tint="sky" label="Foils owned" testID="stats-foils">
            <AnimatedCounter value={coll.foils} size={20} />
          </Tile>
          <Tile icon="package" tint="accent" label="Packs opened" testID="stats-packs">
            <AnimatedCounter value={coll.packsOpened} size={20} />
          </Tile>
        </View>
        <View className="flex-row mt-3" style={{ gap: 12 }}>
          <Tile icon="map" tint="primary" label={coll.cities === 1 ? 'City' : 'Cities'} testID="stats-cities">
            <AnimatedCounter value={coll.cities} size={20} />
          </Tile>
          <Tile icon="grid" tint="primary" label="Lots built" testID="stats-lots">
            <AnimatedCounter value={coll.lots} size={20} />
          </Tile>
        </View>
        {coll.packsOpened === 0 && (
          <EmptyLine
            icon="cards-outline"
            text="Your collection starts with your first pack. Every card is a building for your town."
            action={{ label: 'Find a pack', onPress: () => router.navigate('/shop'), testID: 'stats-to-shop' }}
            testID="stats-collection-empty"
          />
        )}
      </Animated.View>
    </Screen>
  );
}

/** "Nov 28" in the phone's locale. */
function formatDay(key: string) {
  return dateOfKey(key).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** A number on a soft tint with its icon and label; the number is passed in so it can roll. */
function Tile({
  icon,
  tint,
  label,
  testID,
  children,
}: {
  icon: FeatherName;
  tint: keyof typeof TINT;
  label: string;
  testID?: string;
  children: React.ReactNode;
}) {
  const t = TINT[tint];
  // A plain View: tinted tiles take no shadow (DESIGN.md §5).
  return (
    <View className={`flex-1 rounded-tile p-3.5 ${t.bg}`} testID={testID}>
      <View className="w-8 h-8 rounded-full items-center justify-center bg-card mb-2">
        <Feather name={icon} size={15} color={t.icon} />
      </View>
      {children}
      <AppText tone="soft" className="text-xs" numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

function StreakBadge({ days }: { days: number }) {
  return (
    <View
      className="flex-row items-center bg-accent-soft rounded-full px-3 py-1.5"
      accessibilityLabel={days > 0 ? `${days}-day streak` : 'No streak yet'}
      testID="stats-streak"
    >
      <MaterialCommunityIcons name="fire" size={15} color={colors.accent.DEFAULT} />
      <AppText weight="strong" className="text-xs ml-1" numberOfLines={1}>
        {/* A goal day today or yesterday starts one; "0-day streak" would read as a scolding. */}
        {days > 0 ? `${days}-day streak` : 'Start a streak'}
      </AppText>
    </View>
  );
}

function ProgressBar({ pct }: { pct: number }) {
  // A sliver even at 0, so the bar reads as a track waiting to fill, not a missing element.
  const width = `${Math.max(3, Math.min(1, pct) * 100)}%` as const;
  return (
    <View className="h-2 rounded-full bg-line mt-2 overflow-hidden">
      <View className="h-2 rounded-full bg-primary" style={{ width }} />
    </View>
  );
}

/** What a new player sees under zeros: what fills them in, and where to start. */
function EmptyLine({
  icon,
  text,
  action,
  testID,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  text: string;
  action?: { label: string; onPress: () => void; testID: string };
  testID?: string;
}) {
  return (
    <View className="flex-row items-start mt-3 px-1" testID={testID}>
      <MaterialCommunityIcons name={icon} size={18} color={colors.primary.dark} style={{ marginTop: 1 }} />
      <View className="flex-1 ml-2 items-start">
        <AppText tone="soft" className="text-sm">
          {text}
        </AppText>
        {action && (
          <Tap
            onPress={action.onPress}
            haptics="tick"
            testID={action.testID}
            className="flex-row items-center bg-primary-soft rounded-chip px-3 py-1.5 mt-2.5"
          >
            <AppText weight="strong" className="text-xs" numberOfLines={1}>
              {action.label}
            </AppText>
            <Feather name="arrow-right" size={13} color={colors.primary.dark} style={{ marginLeft: 5 }} />
          </Tap>
        )}
      </View>
    </View>
  );
}

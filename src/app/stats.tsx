import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useShallow } from 'zustand/react/shallow';

import { AnimatedCounter } from '../components/ui/AnimatedCounter';
import { AppText } from '../components/ui/AppText';
import { GlowTag } from '../components/ui/GlowTag';
import { MonthsChart, monthsKey } from '../components/stats/MonthsChart';
import { PullsByRarity } from '../components/stats/PullsByRarity';
import { StepsChart } from '../components/stats/StepsChart';
import { Feather, MaterialCommunityIcons } from '../components/ui/icons';
import { Card, IconButton, SectionHeader, formatNumber, type FeatherName } from '../components/ui/kit';
import { ProgressBar } from '../components/ui/ProgressBar';
import { Screen } from '../components/ui/Screen';
import { Tap } from '../components/ui/Tap';
import { useFitsBeside } from '../components/ui/useFitsBeside';
import { WoodIcon } from '../components/ui/WoodIcon';
import { PLAYABLE_SETS } from '../data/sets';
import { collectionStats, dateOfKey, levelProgress, walkingStats } from '../logic/stats';
import { streak } from '../state/gameLogic';
import type { PlayerStats } from '../state/statsState';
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
 * The All time section (#64) comes from `get_my_stats()`, fetched when the
 * page opens and after a pull (never on every connect), and kept in the store
 * so the last numbers show offline.
 */
export default function StatsScreen() {
  const s = useGameStore(
    useShallow((st) => ({
      dateKey: st.dateKey,
      stepsToday: st.stepsToday,
      history: st.history,
      historyGoals: st.historyGoals,
      streakInfo: st.streakInfo,
      goal: st.goal,
      lifetimeSteps: st.lifetimeSteps,
      collection: st.collection,
      packsOpened: st.packsOpened,
      city: st.city,
      cities: st.cities,
      activeCityId: st.activeCityId,
      refreshAll: st.refreshAll,
      allTimeStats: st.allTimeStats,
      loadAllTimeStats: st.loadAllTimeStats,
    })),
  );
  const { refreshAll, loadAllTimeStats } = s;
  const [allTime, setAllTime] = useState<AllTimeStatus>('loading');
  useEffect(() => {
    void loadAllTimeStats().then((ok) => setAllTime(ok ? 'done' : 'failed'));
  }, [loadAllTimeStats]);
  const onRefresh = useCallback(async () => {
    const online = await refreshAll();
    // Offline, don't wait another 15 s for a second request that can't get through.
    const ok = online && (await loadAllTimeStats());
    setAllTime(ok ? 'done' : 'failed');
    return online;
  }, [refreshAll, loadAllTimeStats]);
  // The store's own day, so the window and `stepsToday` always agree (even before midnight's rollover lands).
  const today = useMemo(() => dateOfKey(s.dateKey), [s.dateKey]);
  const walk = useMemo(() => walkingStats(s, today), [s, today]);
  const days = streak(s, today);
  const level = levelProgress(s.lifetimeSteps);
  const beside = useFitsBeside();
  const coll = useMemo(() => collectionStats(s, PLAYABLE_SETS), [s]);

  return (
    <Screen onRefresh={onRefresh}>
      <View className="flex-row items-center">
        <IconButton icon="chevron-left" onPress={() => router.back()} accessibilityLabel="Back" testID="stats-back" />
        <AppText weight="heavy" className="text-2xl flex-1 ml-3" accessibilityRole="header">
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
          <View className={beside ? 'flex-row items-start justify-between' : 'items-start'} style={{ rowGap: 8 }}>
            <View
              className={beside ? 'flex-1' : ''}
              accessible
              accessibilityLabel={`${formatNumber(s.lifetimeSteps)}, Lifetime steps`}
            >
              <AppText tone="soft" className="text-xs">
                Lifetime steps
              </AppText>
              <AnimatedCounter value={s.lifetimeSteps} size={30} accessible={false} testID="stats-lifetime" />
            </View>
            <StreakBadge days={days} />
          </View>
          <View
            accessible
            accessibilityLabel={`Level ${level.level}, ${formatNumber(level.toNext)} steps to level ${level.level + 1}`}
          >
            <View className="flex-row flex-wrap items-center justify-between mt-4" style={{ columnGap: 12 }}>
              <AppText weight="strong" className="text-sm" testID="stats-level">
                Level {level.level}
              </AppText>
              <AppText tone="soft" className="text-xs">
                {formatNumber(level.toNext)} steps to level {level.level + 1}
              </AppText>
            </View>
            <ProgressBar pct={level.pct} className="mt-2" />
          </View>
        </Card>

        <AppText weight="strong" tone="soft" className="text-sm mt-5 mb-3" accessible>
          Last {walk.days} days
        </AppText>
        <TilePair>
          <Tile icon="trending-up" tint="primary" label="Total steps" spoken={formatNumber(walk.total)} testID="stats-total">
            <AnimatedCounter value={walk.total} size={20} accessible={false} />
          </Tile>
          <Tile icon="bar-chart-2" tint="sky" label="Daily average" spoken={formatNumber(walk.average)} testID="stats-average">
            <AnimatedCounter value={walk.average} size={20} accessible={false} />
          </Tile>
        </TilePair>
        <TilePair className="mt-3">
          <Tile
            icon="award"
            tint="accent"
            label={walk.bestDay ? `Best day · ${formatDay(walk.bestDay)}` : 'Best day'}
            spoken={formatNumber(walk.best)}
            spokenLabel={walk.bestDay ? `Best day, ${formatDay(walk.bestDay)}` : undefined}
            testID="stats-best"
          >
            <AnimatedCounter value={walk.best} size={20} accessible={false} />
          </Tile>
          <Tile
            icon="target"
            tint="primary"
            label="Goal days"
            spoken={`${walk.goalDays} of ${walk.days} days`}
            testID="stats-goal-days"
          >
            <AppText weight="heavy" className="text-xl">
              {walk.goalDays}
              <AppText weight="semi" tone="soft" className="text-xs">
                {` of ${walk.days} days`}
              </AppText>
            </AppText>
          </Tile>
        </TilePair>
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
        <SectionHeader
          title="Collection & town"
          right={
            <AppText
              weight="semi"
              tone="soft"
              className="text-sm"
              accessible
              accessibilityLabel={`${coll.collected} of ${coll.total} collected`}
            >
              {coll.collected}/{coll.total}
            </AppText>
          }
        />
        <Card className="px-5 py-2">
          {coll.sets.map((set, i) => (
            <View
              key={set.id}
              className={`py-3.5 ${i < coll.sets.length - 1 ? 'border-b border-line' : ''}`}
              accessible
              accessibilityLabel={`${set.name}, ${set.collected} of ${set.total}${set.complete ? ', completed' : ''}, ${set.foils} of ${set.total} foils`}
              testID={`stats-set-${set.id}`}
            >
              <View className="flex-row items-center justify-between">
                <AppText weight="strong" className="text-sm flex-shrink">
                  {set.name}
                </AppText>
                <View className="flex-row items-center ml-2" style={{ gap: 8 }}>
                  {/* The row's label already says "completed"; the tag is its own stop otherwise. */}
                  {set.badge && (
                    <View importantForAccessibility="no-hide-descendants">
                      <GlowTag variant={set.badge} testID={`stats-set-${set.badge}-${set.id}`} />
                    </View>
                  )}
                  <AppText tone="soft" className="text-xs">
                    {set.collected}/{set.total}
                  </AppText>
                </View>
              </View>
              <ProgressBar pct={set.total ? set.collected / set.total : 0} className="mt-2" />
              <AppText tone="soft" className="text-xs mt-1.5" testID={`stats-set-foils-${set.id}`}>
                Foils {set.foils} of {set.total}
              </AppText>
            </View>
          ))}
        </Card>

        <TilePair className="mt-3">
          <Tile icon="star" tint="sky" label="Foils owned" spoken={formatNumber(coll.foils)} testID="stats-foils">
            <AnimatedCounter value={coll.foils} size={20} accessible={false} />
          </Tile>
          <Tile
            icon="package"
            tint="accent"
            label="Packs opened"
            spoken={formatNumber(coll.packsOpened)}
            testID="stats-packs"
          >
            <AnimatedCounter value={coll.packsOpened} size={20} accessible={false} />
          </Tile>
        </TilePair>
        <TilePair className="mt-3">
          <Tile
            icon="map"
            tint="primary"
            label={coll.cities === 1 ? 'City' : 'Cities'}
            spoken={formatNumber(coll.cities)}
            testID="stats-cities"
          >
            <AnimatedCounter value={coll.cities} size={20} accessible={false} />
          </Tile>
          <Tile icon="grid" tint="primary" label="Lots built" spoken={formatNumber(coll.lots)} testID="stats-lots">
            <AnimatedCounter value={coll.lots} size={20} accessible={false} />
          </Tile>
        </TilePair>
        {coll.packsOpened === 0 && (
          <EmptyLine
            icon="cards-outline"
            text="Your collection starts with your first pack. Every card is a building for your town."
            action={{ label: 'Find a pack', onPress: () => router.navigate('/shop'), testID: 'stats-to-shop' }}
            testID="stats-collection-empty"
          />
        )}
      </Animated.View>

      {/* ── All time (#64) ─────────────────────────────────── */}
      <AllTimeSection stats={s.allTimeStats} status={allTime} />
    </Screen>
  );
}

/** "Nov 28" in the phone's locale. */
function formatDay(key: string) {
  return dateOfKey(key).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** "Nov 28, 2026" in the phone's locale. */
function formatLongDay(key: string) {
  return dateOfKey(key).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Two tiles side by side, or under each other when a half-width tile can't hold its text. */
function TilePair({ className = '', children }: { className?: string; children: React.ReactNode }) {
  const beside = useFitsBeside();
  return (
    <View className={`${beside ? 'flex-row' : ''} ${className}`} style={{ gap: 12 }}>
      {children}
    </View>
  );
}

/**
 * A number on a soft tint with its icon and label; the number is passed in so it can roll.
 * One screen-reader stop that reads `spoken` then the label ("12,345, Total steps"), so a
 * counter inside passes `accessible={false}` and the icon is never read (#162).
 * Under each other (`TilePair`), the icon moves beside the text to keep the page short.
 */
function Tile({
  icon,
  tint,
  label,
  spoken,
  spokenLabel,
  testID,
  children,
}: {
  icon: FeatherName;
  tint: keyof typeof TINT;
  label: string;
  /** The value in words, as the tile shows it. */
  spoken: string;
  /** The label read out, when the shown one doesn't read well ("Best day · Nov 28"). */
  spokenLabel?: string;
  testID?: string;
  children: React.ReactNode;
}) {
  const t = TINT[tint];
  const beside = useFitsBeside();
  // A plain View: tinted tiles take no shadow (DESIGN.md §5).
  return (
    <View
      className={`rounded-tile p-3.5 ${beside ? 'flex-1' : 'flex-row items-center'} ${t.bg}`}
      accessible
      accessibilityLabel={`${spoken}, ${spokenLabel ?? label}`}
      testID={testID}
    >
      <View className={`w-8 h-8 rounded-full items-center justify-center bg-card ${beside ? 'mb-2' : 'mr-3'}`}>
        <Feather name={icon} size={15} color={t.icon} />
      </View>
      <View className={beside ? '' : 'flex-1'}>
        {children}
        <AppText tone="soft" className="text-xs">
          {label}
        </AppText>
      </View>
    </View>
  );
}

function StreakBadge({ days }: { days: number }) {
  return (
    <View
      className="flex-row items-center bg-accent-soft rounded-full px-3 py-1.5"
      accessible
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
      <MaterialCommunityIcons
        name={icon}
        size={18}
        color={colors.primary.dark}
        style={{ marginTop: 1 }}
      />
      <View className="flex-1 ml-2 items-start">
        <AppText tone="soft" className="text-sm" accessible>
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
            <Feather
              name="arrow-right"
              size={13}
              color={colors.primary.dark}
              style={{ marginLeft: 5 }}
            />
          </Tap>
        )}
      </View>
    </View>
  );
}

type AllTimeStatus = 'loading' | 'done' | 'failed';

/**
 * Every day and pack since the start, from the server (`allTimeStats`). The
 * last answer stays in the store, so it shows at once (and offline) while a
 * fresh one loads. Without any: quiet placeholders until the first answer, or
 * one line when it can't be reached. Never a toast: the page opened fine.
 */
function AllTimeSection({ stats, status }: { stats: PlayerStats | null; status: AllTimeStatus }) {
  return (
    <Animated.View entering={riseIn(180)} className="mt-8" testID="stats-alltime">
      <SectionHeader title="All time" />
      {stats ? (
        <>
          {stats.months.length > 0 && <MonthsChart key={monthsKey(stats.months)} months={stats.months} />}
          <TilePair className="mt-3">
            <Tile
              icon="zap"
              tint="accent"
              label="Longest streak"
              spoken={`${stats.longestStreak} ${stats.longestStreak === 1 ? 'day' : 'days'}`}
              testID="stats-longest-streak"
            >
              <AppText weight="heavy" className="text-xl">
                {stats.longestStreak}
                <AppText weight="semi" tone="soft" className="text-xs">
                  {stats.longestStreak === 1 ? ' day' : ' days'}
                </AppText>
              </AppText>
            </Tile>
            <Tile
              icon="award"
              tint="primary"
              label="Best day ever"
              spoken={formatNumber(stats.bestDay?.steps ?? 0)}
              spokenLabel={stats.bestDay ? `Best day ever, ${formatLongDay(stats.bestDay.day)}` : undefined}
              testID="stats-best-ever"
            >
              <AnimatedCounter value={stats.bestDay?.steps ?? 0} size={20} accessible={false} />
              {stats.bestDay && (
                <AppText weight="semi" tone="soft" className="text-xs">
                  {formatLongDay(stats.bestDay.day)}
                </AppText>
              )}
            </Tile>
          </TilePair>
          <TilePair className="mt-3">
            <Tile
              icon="calendar"
              tint="sky"
              label="Days walked"
              spoken={formatNumber(stats.daysWalked)}
              testID="stats-days-walked"
            >
              <AnimatedCounter value={stats.daysWalked} size={20} accessible={false} />
            </Tile>
            <Tile
              icon="shopping-bag"
              tint="accent"
              label="Wood spent on packs"
              spoken={`${formatNumber(stats.woodSpentOnPacks)} Wood`}
              testID="stats-wood-spent"
            >
              <View className="flex-row items-center">
                <WoodIcon size={18} style={{ marginRight: 4 }} />
                <AnimatedCounter value={stats.woodSpentOnPacks} size={20} accessible={false} />
              </View>
            </Tile>
          </TilePair>
          <View className="mt-3">
            <PullsByRarity pulls={stats.pulls} foils={stats.foils} />
          </View>
        </>
      ) : status === 'failed' ? (
        <EmptyLine
          icon="wifi-off"
          text="All-time stats need a connection. Pull down to try again."
          testID="stats-alltime-offline"
        />
      ) : (
        <AllTimePlaceholder />
      )}
    </Animated.View>
  );
}

/** Grey shapes where the chart and tiles will be: no spinner, no text to read. */
function AllTimePlaceholder() {
  return (
    <View accessible accessibilityLabel="Loading all-time stats" testID="stats-alltime-loading">
      <Card className="p-4">
        <View className="h-3 w-24 rounded-full bg-line" />
        <View className="h-6 w-32 rounded-full bg-line mt-2" />
        <View className="flex-row items-end mt-5" style={{ height: 96, gap: 6 }}>
          {PLACEHOLDER_BARS.map((h, i) => (
            <View key={i} className="flex-1 rounded-md bg-line" style={{ height: `${h}%` }} />
          ))}
        </View>
      </Card>
      <View className="flex-row mt-3" style={{ gap: 12 }}>
        <View className="flex-1 h-24 rounded-tile bg-line" />
        <View className="flex-1 h-24 rounded-tile bg-line" />
      </View>
    </View>
  );
}

/** A gentle, fixed skyline for the placeholder chart. */
const PLACEHOLDER_BARS = [30, 45, 38, 55, 48, 62, 40, 58, 50, 66, 52, 35];

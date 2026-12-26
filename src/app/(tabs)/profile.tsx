import { Canvas } from '@shopify/react-native-skia';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, Linking, Switch, View, useWindowDimensions } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { DeleteAccountModal } from '../../components/account/DeleteAccountModal';
import { ItemArt } from '../../components/items/ItemArt';
import { useReminderSwitch } from '../../components/reminders/useReminderSwitch';
import { Beaver } from '../../components/mascot/Beaver';
import { AppText } from '../../components/ui/AppText';
import { Feather, MaterialCommunityIcons } from '../../components/ui/icons';
import { Avatar } from '../../components/ui/illustrations';
import { Card, SectionHeader, formatNumber, type FeatherName } from '../../components/ui/kit';
import { Screen } from '../../components/ui/Screen';
import { StepButton } from '../../components/ui/StepButton';
import { Tap } from '../../components/ui/Tap';
import { toast } from '../../components/ui/toast';
import { LINKS } from '../../data/links';
import { RARITY_COLOR } from '../../data/rarity';
import { PLAYABLE_SETS } from '../../data/sets';
import { haptic } from '../../lib/haptics';
import { formatReminderTime } from '../../logic/reminders';
import { levelProgress } from '../../logic/stats';
import { stepSensorLabel, syncLabel } from '../../logic/statusLabels';
import { foilCount, foilsOwned, isFoilComplete, spareTotal, streak, uniqueOwned } from '../../state/gameLogic';
import { DELETE_ACCOUNT_ERRORS } from '../../state/messages';
import { useGameStore } from '../../state/useGameStore';
import { useScreenStore } from '../../state/useScreenStore';
import { cardShadow, colors } from '../../theme/tokens';

const GRID_COLUMNS = 5;
const GRID_GAP = 8;

/** Same increment as the onboarding goal screen, so the goal moves the same way in both places. */
const GOAL_STEP = 500;

export default function ProfileScreen() {
  // A shallow-compared slice of what Profile shows (pendingCity as a count,
  // so a new queue array with the same length doesn't re-render).
  const s = useScreenStore(
    useShallow((st) => ({
      dateKey: st.dateKey,
      stepsToday: st.stepsToday,
      history: st.history,
      historyGoals: st.historyGoals,
      streakInfo: st.streakInfo,
      lifetimeSteps: st.lifetimeSteps,
      goal: st.goal,
      collection: st.collection,
      packsOpened: st.packsOpened,
      cloud: st.cloud,
      pendingCount: st.pendingCity.length,
      sensor: st.sensor,
      healthAccessOff: st.healthAccessOff,
      hapticsOn: st.hapticsOn,
      soundOn: st.soundOn,
      forceLegendary: st.forceLegendary,
      forceFoil: st.forceFoil,
      addSteps: st.addSteps,
      setGoal: st.setGoal,
      setSetting: st.setSetting,
      reset: st.reset,
      replayOnboarding: st.replayOnboarding,
      displayName: st.displayName,
      avatarId: st.avatarId,
      accountEmail: st.accountEmail,
      refreshAll: st.refreshAll,
    })),
  );
  const spares = useScreenStore(spareTotal);
  const { width, fontScale } = useWindowDimensions();
  const largeText = fontScale > 1;
  // Measured, as on Home: `width - 48` is a few dp narrower than the page's real content, which
  // left the tiles short of the counts' right edge.
  const [gridW, setGridW] = useState(width - 48);
  const tile = Math.floor((gridW - (GRID_COLUMNS - 1) * GRID_GAP) / GRID_COLUMNS);
  const today = useMemo(() => new Date(), []);
  const level = levelProgress(s.lifetimeSteps);
  const owned = uniqueOwned(s);
  const total = PLAYABLE_SETS.reduce((n, set) => n + set.items.length, 0);

  const confirmReset = () =>
    Alert.alert('Reset all data?', 'This clears your steps, Wood, cards and city. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: async () => {
          const result = await s.reset();
          if (result === 'not_guest') {
            toast.error('Couldn’t reset', { description: 'Reset only works on a guest account. Sign out first.' });
          } else if (result === 'offline') {
            toast.error('Couldn’t reset', { description: 'Reset needs a connection to the game server.' });
          } else if (result === 'failed') {
            toast.error('Couldn’t reset', { description: 'The game server didn’t answer. Try again.' });
          }
        },
      },
    ]);

  return (
    <Screen onRefresh={s.refreshAll}>
      <AppText weight="heavy" className="text-2xl" accessibilityRole="header">
        Profile
      </AppText>

      {/* account */}
      <Card className="mt-5 p-4 flex-row items-center">
        <Tap
          onPress={() => router.push('/edit-name')}
          haptics="tick"
          accessibilityLabel="Change avatar"
          testID="edit-avatar"
          className="rounded-full overflow-hidden"
        >
          <Avatar size={64} variant={s.avatarId} />
        </Tap>
        <View className="flex-1 ml-4">
          <Tap
            onPress={() => router.push('/edit-name')}
            haptics="tick"
            testID="edit-name"
            accessibilityLabel={`Name: ${s.displayName}. Change name`}
            className="flex-row items-center self-start"
          >
            <AppText weight="heavy" className="text-lg shrink" numberOfLines={1} testID="profile-name">
              {s.displayName}
            </AppText>
            <Feather name="edit-2" size={13} color={colors.muted} style={{ marginLeft: 6 }} />
          </Tap>
          <AppText tone="soft" className="text-xs">
            Level {level.level} · {formatNumber(level.toNext)} steps to next
          </AppText>
          <View className="h-2 rounded-full bg-line mt-2 overflow-hidden">
            <View className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(3, level.pct * 100)}%` }} />
          </View>
        </View>
      </Card>

      {/* lifetime stats: the headline numbers, and the way into the stats page */}
      <Tap
        onPress={() => router.push('/stats')}
        haptics="tick"
        testID="open-stats"
        accessibilityLabel={`Your stats: ${formatNumber(s.lifetimeSteps)} lifetime steps, ${streak(s, today)}-day streak, ${s.packsOpened} packs opened`}
        style={{ marginTop: 16 }}
        className="bg-card rounded-card px-4 pt-3.5 pb-4"
        surfaceStyle={cardShadow}
      >
        <View className="flex-row items-center justify-between">
          <AppText weight="strong" className="text-base">
            Your stats
          </AppText>
          <Feather name="chevron-right" size={18} color={colors.muted} />
        </View>
        {/* Three across only at the normal font size: a third of the card can't hold a bigger "123,456". */}
        <View className={largeText ? 'mt-1' : 'mt-3 flex-row'}>
          <MiniStat value={formatNumber(s.lifetimeSteps)} label="Lifetime steps" row={largeText} first />
          <MiniStat value={`${streak(s, today)}`} label="Day streak" row={largeText} />
          <MiniStat value={`${s.packsOpened}`} label="Packs opened" row={largeText} />
        </View>
      </Tap>

      {/* collection */}
      <View className="mt-7" onLayout={(e) => setGridW(e.nativeEvent.layout.width)}>
        <SectionHeader title="Collection" right={spares > 0 ? <SparesChip count={spares} /> : undefined} />
        {/* Under the title, not beside it: the header's right side is for the spares. */}
        <AppText weight="semi" tone="soft" className="text-sm -mt-3 mb-3" testID="collection-total">
          {owned}/{total} collected · {foilsOwned(s)} foil
        </AppText>
      </View>
      {PLAYABLE_SETS.map((set, setIndex) => (
        <View key={set.id} className={setIndex > 0 ? 'mt-6' : ''}>
          {/* One grid per set, rarest first, straight on the page: the tiles are the frames (DESIGN.md §4). */}
          {/* Wraps: with large text the counts go under the name instead of breaking it mid-word. */}
          <View className="flex-row flex-wrap items-center justify-between mb-2.5" style={{ columnGap: 8 }}>
            <AppText weight="strong" className="text-sm">
              {set.name}
            </AppText>
            <View className="flex-row items-center" style={{ gap: 10 }}>
              <View
                className="flex-row items-center"
                accessible
                accessibilityLabel={`${foilCount(s, set)} of ${set.items.length} foils`}
              >
                <MaterialCommunityIcons name="star-four-points" size={11} color={colors.sky.dark} />
                <AppText tone="soft" className="text-xs ml-1" testID={`collection-foils-${set.id}`}>
                  {foilCount(s, set)}/{set.items.length} foils
                </AppText>
              </View>
              <AppText tone="soft" className="text-xs" testID={`collection-count-${set.id}`}>
                {set.items.filter((i) => (s.collection[i.id]?.count ?? 0) > 0).length}/{set.items.length}
              </AppText>
            </View>
          </View>
          <View className="flex-row flex-wrap" style={{ gap: GRID_GAP }}>
            {/* The foil reward shows only once it's won: the set page is where it's a mystery to chase. */}
            {isFoilComplete(s, set) && (
              <View
                className="rounded-chip items-center justify-center"
                style={{ width: tile, height: tile, backgroundColor: colors.sky.soft }}
                accessible
                accessibilityLabel={`${set.reward.name}, foil set reward`}
                testID={`collection-reward-${set.id}`}
              >
                <Canvas style={{ width: tile, height: tile }}>
                  <ItemArt id={set.reward.id} x={4} y={4} width={tile - 8} height={tile - 8} />
                </Canvas>
              </View>
            )}
            {[...set.items].reverse().map((item) => {
              const have = s.collection[item.id]?.count ?? 0;
              return (
                <View
                  key={item.id}
                  className={`rounded-chip overflow-hidden items-center justify-center ${have ? 'bg-card' : 'bg-line'}`}
                  style={{ width: tile, height: tile }}
                >
                  {have ? (
                    <>
                      {/* The tint lies on white: straight on the page's mint a common's pale tint can't be seen. */}
                      <View
                        className="absolute inset-0"
                        style={{ backgroundColor: RARITY_COLOR[item.rarity].light + '88' }}
                      />
                      <Canvas style={{ width: tile, height: tile }}>
                        <ItemArt id={item.id} x={4} y={4} width={tile - 8} height={tile - 8} />
                      </Canvas>
                    </>
                  ) : (
                    <Feather name="help-circle" size={20} color={colors.muted} />
                  )}
                </View>
              );
            })}
          </View>
        </View>
      ))}

      {/* settings */}
      <View className="mt-7">
        <SectionHeader title="Settings" />
      </View>
      <Card className="px-4">
        <Row icon="target" label="Daily goal">
          <Stepper
            value={formatNumber(s.goal)}
            onMinus={() => s.setGoal(s.goal - GOAL_STEP)}
            onPlus={() => s.setGoal(s.goal + GOAL_STEP)}
          />
        </Row>
        <Row icon="smartphone" label="Haptic feedback">
          <Switch
            value={s.hapticsOn}
            onValueChange={(v) => s.setSetting('hapticsOn', v)}
            trackColor={{ true: colors.primary.DEFAULT, false: colors.line }}
            thumbColor={colors.card}
          />
        </Row>
        <Row icon="volume-2" label="Sound effects">
          <Switch
            value={s.soundOn}
            onValueChange={(v) => s.setSetting('soundOn', v)}
            trackColor={{ true: colors.primary.DEFAULT, false: colors.line }}
            thumbColor={colors.card}
            testID="sound-toggle"
          />
        </Row>
        <NotificationsRow />
        <Row icon="user" label="Account">
          <Tap
            onPress={() => router.push('/save-progress')}
            testID="open-save-progress"
            haptics="tick"
            className="flex-row items-center bg-primary-soft rounded-chip px-3 py-1.5"
          >
            {s.accountEmail ? (
              <>
                <Feather name="check-circle" size={12} color={colors.primary.dark} style={{ marginRight: 5 }} />
                <AppText weight="strong" tone="primary" className="text-xs" numberOfLines={1} style={{ maxWidth: 170 }}>
                  {s.accountEmail}
                </AppText>
              </>
            ) : (
              <>
                <AppText weight="semi" tone="soft" className="text-xs mr-1.5">
                  Guest ·
                </AppText>
                <AppText weight="strong" tone="primary" className="text-xs shrink">
                  Save progress
                </AppText>
              </>
            )}
          </Tap>
        </Row>
        <Row icon="cloud" label="Sync">
          <AppText weight="semi" tone={s.cloud === 'online' ? 'primary' : 'soft'} className="text-sm" testID="cloud-status">
            {syncLabel(s.cloud, s.pendingCount)}
          </AppText>
        </Row>
        <Row icon="activity" label="Step sensor">
          <AppText weight="semi" tone={s.sensor === 'live' && !s.healthAccessOff ? 'primary' : 'soft'} className="text-sm">
            {stepSensorLabel(s.sensor, s.healthAccessOff)}
          </AppText>
        </Row>
        <Row icon="message-circle" label="Send feedback">
          <Tap
            onPress={() => router.push('/feedback')}
            testID="send-feedback"
            haptics="tick"
            accessibilityLabel="Send feedback"
            className="bg-primary-soft rounded-chip px-3 py-1.5"
          >
            <AppText weight="strong" tone="primary" className="text-xs">
              Write
            </AppText>
          </Tap>
        </Row>
        {LINKS.privacy && (
          <Row icon="shield" label="Privacy policy">
            <LinkChip url={LINKS.privacy} label="Read" testID="privacy-policy" />
          </Row>
        )}
        <DeleteAccountRow email={s.accountEmail} />
      </Card>

      {/* Developer tools: dev builds only. In a release they'd hand testers free
          Wood (the server credits simulated steps) and toggles that do nothing
          without the server's is_tester flag. */}
      {__DEV__ && <TestingSection s={s} confirmReset={confirmReset} />}
    </Screen>
  );
}

/** Cards the player could hand in for Wood (`/recycle`). */
function SparesChip({ count }: { count: number }) {
  return (
    <Tap
      onPress={() => router.push('/recycle')}
      haptics="tick"
      hitSlop={10}
      testID="open-recycle"
      accessibilityLabel={`Recycle, ${count} spare ${count === 1 ? 'card' : 'cards'}`}
      className="flex-row items-center bg-primary-soft rounded-chip px-3 py-1.5"
    >
      <MaterialCommunityIcons name="recycle" size={15} color={colors.primary.dark} />
      <AppText weight="strong" tone="primary" className="text-xs ml-1.5">
        {count} {count === 1 ? 'spare' : 'spares'}
      </AppText>
    </Tap>
  );
}

function TestingSection({
  s,
  confirmReset,
}: {
  s: {
    forceLegendary: boolean;
    forceFoil: boolean;
    addSteps: (n: number) => void;
    setSetting: (key: 'forceLegendary' | 'forceFoil', v: boolean) => void;
    replayOnboarding: () => void;
    accountEmail: string | null;
  };
  confirmReset: () => void;
}) {
  return (
    <>
      <View className="mt-7">
        <SectionHeader title="Testing" />
      </View>
      <Card className="px-4">
        <Row icon="star" label="Guarantee a legendary">
          <Switch
            value={s.forceLegendary}
            onValueChange={(v) => s.setSetting('forceLegendary', v)}
            testID="force-legendary"
            trackColor={{ true: colors.accent.DEFAULT, false: colors.line }}
            thumbColor={colors.card}
          />
        </Row>
        <Row icon="aperture" label="Every card foil">
          <Switch
            value={s.forceFoil}
            onValueChange={(v) => s.setSetting('forceFoil', v)}
            trackColor={{ true: colors.accent.DEFAULT, false: colors.line }}
            thumbColor={colors.card}
          />
        </Row>
        <Row icon="plus-circle" label="Add 5,000 steps">
          <Tap onPress={() => s.addSteps(5000)} testID="add-5000" haptics="medium" className="bg-primary-soft rounded-chip px-3 py-1.5">
            <AppText weight="strong" tone="primary" className="text-xs">
              Add
            </AppText>
          </Tap>
        </Row>
        <Row icon="play-circle" label="Replay onboarding">
          <Tap
            onPress={s.replayOnboarding}
            testID="replay-onboarding"
            haptics="tick"
            className="bg-primary-soft rounded-chip px-3 py-1.5"
          >
            <AppText weight="strong" tone="primary" className="text-xs">
              Replay
            </AppText>
          </Tap>
        </Row>
        <Row icon="grid" label="UI components">
          <Tap
            onPress={() => router.push('/dev/components')}
            testID="open-components"
            haptics="tick"
            className="bg-primary-soft rounded-chip px-3 py-1.5"
          >
            <AppText weight="strong" tone="primary" className="text-xs">
              Open
            </AppText>
          </Tap>
        </Row>
        <Row icon="trash-2" label="Reset all data" last danger>
          {/* Never a one-tap wipe of a real player's account (#132); the server refuses it too. */}
          {s.accountEmail ? (
            <AppText weight="semi" tone="soft" className="text-xs" testID="reset-data-guests-only">
              Guests only
            </AppText>
          ) : (
            <Tap onPress={confirmReset} testID="reset-data" haptics="medium" className="bg-accent-soft rounded-chip px-3 py-1.5">
              <AppText weight="strong" tone="accent" className="text-xs">
                Reset
              </AppText>
            </Tap>
          )}
        </Row>
      </Card>

      {/* Mascot design review (Phase 1): full size and avatar size side by side. */}
      <Card className="mt-3 p-4 flex-row items-end justify-around" testID="mascot-preview">
        <Beaver size={160} />
        <View className="items-center">
          <Beaver size={56} />
          <AppText tone="soft" className="text-xs mt-1">
            Timber
          </AppText>
        </View>
      </Card>
    </>
  );
}

/** Reminders at a glance; the sheet is where they change. */
function NotificationsRow() {
  const { notify, state } = useReminderSwitch();
  const label =
    state === 'on'
      ? `On · ${formatReminderTime(notify.time)}`
      : state === 'blocked'
        ? 'Off in phone settings'
        : state === 'unavailable'
          ? 'Not available'
          : 'Off';
  return (
    <Tap
      onPress={() => router.push('/notification-settings')}
      testID="notify-settings-open"
      haptics="tick"
      accessibilityLabel={`Notifications, ${label}`}
    >
      <Row icon="bell" label="Notifications">
        <AppText weight="semi" tone={state === 'on' ? 'primary' : 'soft'} className="text-sm mr-1 shrink" testID="notify-status">
          {label}
        </AppText>
        <Feather name="chevron-right" size={16} color={colors.muted} />
      </Row>
    </Tap>
  );
}

/** Last in Settings, for guests and email accounts. Once deleted, the route guard brings back the intro slides. */
function DeleteAccountRow({ email }: { email: string | null }) {
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const confirm = async () => {
    setDeleting(true);
    const result = await useGameStore.getState().deleteAccount();
    setDeleting(false);
    setAsking(false);
    if (result === 'ok') {
      haptic.success();
      toast.success('Your account was deleted', { id: 'delete-account' });
    } else {
      const { title, description } = DELETE_ACCOUNT_ERRORS[result];
      haptic.warning();
      toast.warning(title, { id: 'delete-account', description });
    }
  };
  return (
    <Row icon="trash-2" label="Delete account" last danger>
      <Tap
        onPress={() => setAsking(true)}
        testID="delete-account"
        haptics="medium"
        accessibilityLabel="Delete account"
        className="bg-accent-soft rounded-chip px-3 py-1.5"
      >
        <AppText weight="strong" tone="accent" className="text-xs">
          Delete
        </AppText>
      </Tap>
      <DeleteAccountModal
        email={email}
        visible={asking}
        busy={deleting}
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      />
    </Row>
  );
}

function LinkChip({ url, label, testID }: { url: string; label: string; testID: string }) {
  return (
    <Tap
      onPress={() => {
        Linking.openURL(url).catch(() =>
          toast.error('Couldn’t open the link', { description: 'Check that a browser or mail app is installed.' }),
        );
      }}
      testID={testID}
      haptics="tick"
      className="bg-primary-soft rounded-chip px-3 py-1.5"
    >
      <AppText weight="strong" tone="primary" className="text-xs">
        {label}
      </AppText>
    </Tap>
  );
}

/** One number inside the "Your stats" card, set apart by a divider: a card takes no boxes inside (DESIGN.md §4). */
function MiniStat({ value, label, row, first }: { value: string; label: string; row?: boolean; first?: boolean }) {
  if (row) {
    return (
      <View className={`flex-row items-center justify-between py-2.5 ${first ? '' : 'border-t border-line'}`}>
        <AppText tone="soft" className="text-xs shrink mr-3">
          {label}
        </AppText>
        <AppText weight="heavy" className="text-lg">
          {value}
        </AppText>
      </View>
    );
  }
  return (
    <View className={`flex-1 pr-2 ${first ? '' : 'pl-3 border-l border-line'}`}>
      <AppText weight="heavy" className="text-lg" numberOfLines={1}>
        {value}
      </AppText>
      <AppText tone="soft" className="text-xs" numberOfLines={2}>
        {label}
      </AppText>
    </View>
  );
}

function Row({
  icon,
  label,
  last,
  danger,
  children,
}: {
  icon: FeatherName;
  label: string;
  last?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View className={`flex-row items-center py-3.5 ${last ? '' : 'border-b border-line'}`}>
      <View className={`w-9 h-9 rounded-full items-center justify-center ${danger ? 'bg-accent-soft' : 'bg-mint-soft'}`}>
        <Feather name={icon} size={16} color={danger ? colors.accent.DEFAULT : colors.primary.dark} />
      </View>
      {/* Wraps: a value that doesn't fit beside the label goes under it instead of breaking it mid-word. */}
      <View className="flex-1 flex-row flex-wrap items-center ml-3" style={{ columnGap: 8, rowGap: 4 }}>
        <AppText weight="semi" className="text-sm grow">
          {label}
        </AppText>
        <View className="flex-row items-center">{children}</View>
      </View>
    </View>
  );
}

function Stepper({ value, onMinus, onPlus }: { value: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <View className="flex-row items-center">
      <StepButton icon="minus" tint="bg-mint-soft" label="Lower daily goal" onPress={onMinus} testID="goal-minus" />
      {/* Wide enough for "30,000" (the max goal) on one line. */}
      <AppText weight="strong" className="text-sm mx-1 text-center" numberOfLines={1} style={{ minWidth: 56 }}>
        {value}
      </AppText>
      <StepButton icon="plus" tint="bg-mint-soft" label="Raise daily goal" onPress={onPlus} testID="goal-plus" />
    </View>
  );
}

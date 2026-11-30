import { Feather } from '@expo/vector-icons';
import { Canvas } from '@shopify/react-native-skia';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, AppState, Linking, Switch, View, useWindowDimensions } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { ItemArt } from '../../components/items/ItemArt';
import { Beaver } from '../../components/mascot/Beaver';
import { AppText } from '../../components/ui/AppText';
import { Avatar } from '../../components/ui/illustrations';
import { Card, SectionHeader, formatNumber, type FeatherName } from '../../components/ui/kit';
import { Screen } from '../../components/ui/Screen';
import { Tap } from '../../components/ui/Tap';
import { toast } from '../../components/ui/toast';
import { LINKS } from '../../data/links';
import { RARITY_COLOR } from '../../data/rarity';
import { PLAYABLE_SETS } from '../../data/sets';
import { permissionStatus, scheduleTest, type PermissionStatus } from '../../lib/notify';
import { foilsOwned, streak, uniqueOwned } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { colors } from '../../theme/tokens';

const CLOUD_LABEL = {
  connecting: 'Connecting…',
  online: 'Connected',
  offline: 'Offline',
  signin_disabled: 'Unavailable',
} as const;
const GRID_COLUMNS = 5;
const GRID_GAP = 8;

/** Same increment as the onboarding goal screen, so the goal moves the same way in both places. */
const GOAL_STEP = 500;

/** 1 level per 10,000 lifetime steps. */
const levelOf = (steps: number) => Math.floor(steps / 10000) + 1;

export default function ProfileScreen() {
  // A shallow-compared slice of what Profile shows (pendingCity as a count,
  // so a new queue array with the same length doesn't re-render).
  const s = useGameStore(
    useShallow((st) => ({
      dateKey: st.dateKey,
      stepsToday: st.stepsToday,
      history: st.history,
      lifetimeSteps: st.lifetimeSteps,
      goal: st.goal,
      collection: st.collection,
      packsOpened: st.packsOpened,
      cloud: st.cloud,
      pendingCount: st.pendingCity.length,
      sensor: st.sensor,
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
  const { width } = useWindowDimensions();
  // Screen padding 24×2, card padding 12×2, 4 gaps of 8 between 5 columns.
  const tile = Math.floor((width - 48 - 24 - 4 * GRID_GAP) / GRID_COLUMNS);
  const today = useMemo(() => new Date(), []);
  const level = levelOf(s.lifetimeSteps);
  const levelPct = (s.lifetimeSteps % 10000) / 10000;
  const owned = uniqueOwned(s);
  const total = PLAYABLE_SETS.reduce((n, set) => n + set.items.length, 0);

  const confirmReset = () =>
    Alert.alert('Reset all data?', 'This clears your steps, Wood, cards and city. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: async () => {
          if (!(await s.reset())) {
            toast.error('Couldn’t reset', { description: 'Reset needs a connection to the game server.' });
          }
        },
      },
    ]);

  return (
    <Screen onRefresh={s.refreshAll}>
      <AppText weight="heavy" className="text-2xl">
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
            <AppText weight="heavy" className="text-lg" numberOfLines={1} testID="profile-name">
              {s.displayName}
            </AppText>
            <Feather name="edit-2" size={13} color={colors.muted} style={{ marginLeft: 6 }} />
          </Tap>
          <AppText tone="soft" className="text-xs">
            Level {level} · {formatNumber(10000 - (s.lifetimeSteps % 10000))} steps to next
          </AppText>
          <View className="h-2 rounded-full bg-line mt-2 overflow-hidden">
            <View className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(3, levelPct * 100)}%` }} />
          </View>
        </View>
      </Card>

      {/* lifetime stats */}
      <View className="flex-row mt-4" style={{ gap: 12 }}>
        <MiniStat value={formatNumber(s.lifetimeSteps)} label="Lifetime steps" />
        <MiniStat value={`${streak(s, today)}`} label="Day streak" />
        <MiniStat value={`${s.packsOpened}`} label="Packs opened" />
      </View>

      {/* collection */}
      <View className="mt-7">
        <SectionHeader title="Collection" action={`${owned}/${total} · ${foilsOwned(s)} foil`} />
      </View>
      {PLAYABLE_SETS.map((set, setIndex) => (
        <Card key={set.id} className={`p-3 ${setIndex > 0 ? 'mt-3' : ''}`}>
          {/* One grid per set, rarest first */}
          <View className="flex-row items-center justify-between px-1 mb-2.5">
            <AppText weight="strong" className="text-sm">
              {set.name}
            </AppText>
            <AppText tone="soft" className="text-xs" testID={`collection-count-${set.id}`}>
              {set.items.filter((i) => (s.collection[i.id]?.count ?? 0) > 0).length}/{set.items.length}
            </AppText>
          </View>
          <View className="flex-row flex-wrap justify-center" style={{ gap: GRID_GAP }}>
            {[...set.items].reverse().map((item) => {
              const have = s.collection[item.id]?.count ?? 0;
              return (
                <View
                  key={item.id}
                  className="rounded-chip items-center justify-center"
                  style={{
                    width: tile,
                    height: tile,
                    backgroundColor: have ? RARITY_COLOR[item.rarity].light + '88' : colors.line,
                    opacity: have ? 1 : 0.5,
                  }}
                >
                  {have ? (
                    <Canvas style={{ width: tile, height: tile }}>
                      <ItemArt id={item.id} x={4} y={4} width={tile - 8} height={tile - 8} />
                    </Canvas>
                  ) : (
                    <Feather name="help-circle" size={20} color={colors.muted} />
                  )}
                </View>
              );
            })}
          </View>
        </Card>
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
            thumbColor="#FFFFFF"
          />
        </Row>
        <Row icon="volume-2" label="Sound effects">
          <Switch
            value={s.soundOn}
            onValueChange={(v) => s.setSetting('soundOn', v)}
            trackColor={{ true: colors.primary.DEFAULT, false: colors.line }}
            thumbColor="#FFFFFF"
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
                <AppText weight="strong" tone="primary" className="text-xs">
                  Save progress
                </AppText>
              </>
            )}
          </Tap>
        </Row>
        <Row icon="cloud" label="Sync">
          <AppText weight="semi" tone={s.cloud === 'online' ? 'primary' : 'soft'} className="text-sm" testID="cloud-status">
            {CLOUD_LABEL[s.cloud]}
            {s.pendingCount > 0
              ? ` · ${s.pendingCount} change${s.pendingCount === 1 ? '' : 's'} to sync`
              : ''}
          </AppText>
        </Row>
        <Row icon="activity" label="Step sensor" last={!LINKS.feedback && !LINKS.privacy}>
          <AppText weight="semi" tone={s.sensor === 'live' ? 'primary' : 'soft'} className="text-sm">
            {s.sensor === 'live'
              ? 'Connected'
              : s.sensor === 'checking'
                ? 'Checking…'
                : s.sensor === 'denied'
                  ? 'Off in phone settings'
                  : 'Not available'}
          </AppText>
        </Row>
        {LINKS.feedback && (
          <Row icon="message-circle" label="Send feedback" last={!LINKS.privacy}>
            <LinkChip url={LINKS.feedback} label="Write" testID="send-feedback" />
          </Row>
        )}
        {LINKS.privacy && (
          <Row icon="shield" label="Privacy policy" last>
            <LinkChip url={LINKS.privacy} label="Read" testID="privacy-policy" />
          </Row>
        )}
      </Card>

      {/* Developer tools: dev builds only. In a release they'd hand testers free
          Wood (the server credits simulated steps) and toggles that do nothing
          without the server's is_tester flag. */}
      {__DEV__ && <TestingSection s={s} confirmReset={confirmReset} />}
    </Screen>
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
            thumbColor="#FFFFFF"
          />
        </Row>
        <Row icon="aperture" label="Every card foil">
          <Switch
            value={s.forceFoil}
            onValueChange={(v) => s.setSetting('forceFoil', v)}
            trackColor={{ true: colors.accent.DEFAULT, false: colors.line }}
            thumbColor="#FFFFFF"
          />
        </Row>
        <Row icon="plus-circle" label="Add 5,000 steps">
          <Tap onPress={() => s.addSteps(5000)} testID="add-5000" haptics="medium" className="bg-primary-soft rounded-chip px-3 py-1.5">
            <AppText weight="strong" tone="primary" className="text-xs">
              Add
            </AppText>
          </Tap>
        </Row>
        <Row icon="bell" label="Test reminder in 10 s">
          <Tap onPress={sendTestReminder} testID="notify-test" haptics="tick" className="bg-primary-soft rounded-chip px-3 py-1.5">
            <AppText weight="strong" tone="primary" className="text-xs">
              Send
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
          <Tap onPress={confirmReset} testID="reset-data" haptics="medium" className="bg-accent-soft rounded-chip px-3 py-1.5">
            <AppText weight="strong" tone="accent" className="text-xs">
              Reset
            </AppText>
          </Tap>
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

/**
 * Reminders on/off. Turning them on asks the phone in context (never at launch). When
 * the phone says no, the row says where to change that instead of a switch that can't
 * work. The phone's answer is read again on focus and on every return to the app, so
 * allowing it in system settings shows up at once.
 */
function NotificationsRow() {
  const { notify, enableReminders, setNotify } = useGameStore(
    useShallow((st) => ({ notify: st.notify, enableReminders: st.enableReminders, setNotify: st.setNotify })),
  );
  const [permission, setPermission] = useState<PermissionStatus | null>(null);
  const [refused, setRefused] = useState(false);

  // Only someone who turned reminders on needs the phone's answer: the switch is off otherwise.
  const check = useCallback(() => {
    if (notify.enabled || refused) void permissionStatus().then(setPermission);
  }, [notify.enabled, refused]);
  useFocusEffect(check);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => sub.remove();
  }, [check]);

  const asked = notify.enabled || refused;
  const blocked = asked && permission === 'denied';
  const on = notify.enabled && permission === 'granted';

  const toggle = async (value: boolean) => {
    if (!value) {
      setNotify({ enabled: false });
      return;
    }
    const answer = await enableReminders();
    setPermission(answer === 'on' ? 'granted' : answer);
    setRefused(answer !== 'on');
  };

  return (
    <Row icon="bell" label="Notifications">
      {asked && permission === 'unavailable' ? (
        <AppText weight="semi" tone="soft" className="text-sm">
          Not available
        </AppText>
      ) : blocked ? (
        <View className="flex-row items-center">
          <AppText weight="semi" tone="soft" className="text-xs mr-2">
            Off in phone settings
          </AppText>
          <Tap
            onPress={() => Linking.openSettings().catch(() => {})}
            testID="notify-open-settings"
            haptics="tick"
            className="bg-primary-soft rounded-chip px-3 py-1.5"
          >
            <AppText weight="strong" tone="primary" className="text-xs">
              Open
            </AppText>
          </Tap>
        </View>
      ) : (
        <Switch
          value={on}
          onValueChange={(v) => void toggle(v)}
          trackColor={{ true: colors.primary.DEFAULT, false: colors.line }}
          thumbColor="#FFFFFF"
          testID="notify-toggle"
        />
      )}
    </Row>
  );
}

/** Dev builds: a reminder in 10 s that opens the Shop, to check delivery and taps by hand. */
async function sendTestReminder() {
  if ((await permissionStatus()) !== 'granted') {
    toast.error('Notifications are off', { description: 'Turn on Notifications in Settings first.' });
    return;
  }
  if (await scheduleTest(10, '/shop')) {
    toast.success('Reminder in 10 s', { description: 'Leave the app to see it, then tap it.' });
  } else {
    toast.error('Couldn’t schedule it');
  }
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

function MiniStat({ value, label }: { value: string; label: string }) {
  return (
    <Card className="flex-1 p-3.5 rounded-tile">
      <AppText weight="heavy" className="text-lg" numberOfLines={1}>
        {value}
      </AppText>
      <AppText tone="soft" className="text-xs">
        {label}
      </AppText>
    </Card>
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
      <AppText weight="semi" className="text-sm flex-1 ml-3">
        {label}
      </AppText>
      {children}
    </View>
  );
}

function Stepper({ value, onMinus, onPlus }: { value: string; onMinus: () => void; onPlus: () => void }) {
  // 44dp touch targets around a 32dp circle: the visible size stays compact.
  return (
    <View className="flex-row items-center">
      <Tap
        onPress={onMinus}
        haptics="tick"
        accessibilityLabel="Lower daily goal"
        testID="goal-minus"
        className="w-11 h-11 items-center justify-center"
      >
        <View className="w-8 h-8 rounded-full bg-mint-soft items-center justify-center">
          <Feather name="minus" size={15} color={colors.primary.dark} />
        </View>
      </Tap>
      {/* Wide enough for "30,000" (the max goal) on one line. */}
      <AppText weight="strong" className="text-sm mx-1 text-center" numberOfLines={1} style={{ minWidth: 56 }}>
        {value}
      </AppText>
      <Tap
        onPress={onPlus}
        haptics="tick"
        accessibilityLabel="Raise daily goal"
        testID="goal-plus"
        className="w-11 h-11 items-center justify-center"
      >
        <View className="w-8 h-8 rounded-full bg-mint-soft items-center justify-center">
          <Feather name="plus" size={15} color={colors.primary.dark} />
        </View>
      </Tap>
    </View>
  );
}

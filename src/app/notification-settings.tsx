import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Linking, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ReminderTimeChips } from '../components/reminders/ReminderTimeChips';
import { useNewsSwitch } from '../components/reminders/useNewsSwitch';
import { useReminderSwitch } from '../components/reminders/useReminderSwitch';
import { AppText } from '../components/ui/AppText';
import { Card, IconButton, TextButton, type FeatherName } from '../components/ui/kit';
import { Tap } from '../components/ui/Tap';
import { toast } from '../components/ui/toast';
import { permissionStatus, scheduleTest } from '../lib/notify';
import { QUIET_END_HOUR, QUIET_START_HOUR, formatReminderTime, type NotifySettings } from '../logic/reminders';
import { colors } from '../theme/tokens';

const KINDS: { key: 'walk' | 'packReady' | 'expiring'; icon: FeatherName; label: string; hint: string; testID: string }[] = [
  { key: 'walk', icon: 'sun', label: 'Time for a walk', hint: 'Once a day, at the time below', testID: 'notify-walk' },
  { key: 'packReady', icon: 'package', label: 'Pack ready', hint: 'When you can afford a pack', testID: 'notify-pack' },
  { key: 'expiring', icon: 'clock', label: 'Steps about to expire', hint: 'Open the app within a week to keep them', testID: 'notify-expiring' },
];

/**
 * Which reminders come and when (Profile → Settings → Notifications). Every change
 * goes through `setNotify`, which plans the reminders again at once.
 */
export default function NotificationSettings() {
  const insets = useSafeAreaInsets();
  const { notify, state, toggle, setNotify } = useReminderSwitch();
  const on = state === 'on';
  const set = (patch: Partial<NotifySettings>) => setNotify(patch);
  const quiet = `${formatReminderTime({ h: QUIET_END_HOUR, m: 0 })} and ${formatReminderTime({ h: QUIET_START_HOUR, m: 0 })}`;

  return (
    <View className="flex-1 bg-canvas" style={{ paddingBottom: insets.bottom + 12 }} testID="notification-settings">
      <View className="flex-row items-center px-6 pt-6">
        <View className="flex-1">
          <AppText weight="heavy" className="text-2xl">
            Reminders
          </AppText>
          <AppText tone="soft" className="text-sm mt-0.5">
            A nudge to walk, and news worth opening the app for.
          </AppText>
        </View>
        <IconButton icon="x" onPress={() => router.back()} accessibilityLabel="Close" testID="notify-settings-close" />
      </View>

      <ScrollView className="flex-1 mt-4" contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 8 }}>
        <Card className="px-4">
          <View className="flex-row items-center py-3.5">
            <IconDot icon="bell" />
            <AppText weight="strong" className="text-base flex-1 ml-3">
              Reminders
            </AppText>
            {state === 'unavailable' ? (
              <AppText weight="semi" tone="soft" className="text-sm">
                Not available
              </AppText>
            ) : state === 'blocked' ? (
              <OffInPhoneSettings testID="notify-open-settings" />
            ) : (
              <Switch
                value={on}
                onValueChange={(v) => void toggle(v)}
                trackColor={{ true: colors.primary.DEFAULT, false: colors.line }}
                thumbColor="#FFFFFF"
                testID="notify-toggle"
              />
            )}
          </View>
        </Card>

        {/* The choices stay visible while off (so the player sees what they'd get), just inactive. */}
        <View style={{ opacity: on ? 1 : 0.45 }} pointerEvents={on ? 'auto' : 'none'} accessibilityState={{ disabled: !on }}>
          <Card className="px-4">
            {KINDS.map((k, i) => (
              <View key={k.key} className={`flex-row items-center py-3.5 ${i < KINDS.length - 1 ? 'border-b border-line' : ''}`}>
                <IconDot icon={k.icon} />
                <View className="flex-1 ml-3">
                  <AppText weight="semi" className="text-sm">
                    {k.label}
                  </AppText>
                  <AppText tone="soft" className="text-xs mt-0.5">
                    {k.hint}
                  </AppText>
                </View>
                <Switch
                  value={notify[k.key]}
                  disabled={!on}
                  onValueChange={(v) => set({ [k.key]: v })}
                  trackColor={{ true: colors.primary.DEFAULT, false: colors.line }}
                  thumbColor="#FFFFFF"
                  testID={k.testID}
                />
              </View>
            ))}
          </Card>

          <Card className="p-4 mt-3">
            <AppText weight="strong" className="text-sm mb-3">
              When
            </AppText>
            <ReminderTimeChips time={notify.time} preset={notify.preset} onChange={set} />
            <View className="flex-row items-start mt-3">
              <Feather name="moon" size={12} color={colors.muted} style={{ marginTop: 2 }} />
              <AppText tone="soft" className="text-xs ml-1.5 flex-1">
                Pack ready and expiring steps only come between {quiet}.
              </AppText>
            </View>
          </Card>
        </View>

        <NewsCard />

        {/* Dev builds: check delivery and tap routing by hand (taps need the dev build, see AGENTS.md). */}
        {__DEV__ ? <TextButton label="Send a test reminder" onPress={sendTestReminder} testID="notify-test" /> : null}
      </ScrollView>
    </View>
  );
}

/**
 * News as a push (#16), apart from the reminders: it comes from the server, so it
 * needs the app build (Expo Go can't receive push) but not the Reminders switch.
 */
function NewsCard() {
  const { state, toggle } = useNewsSwitch();
  const unsupported = state === 'unsupported';
  return (
    <Card className="px-4">
      <View className="flex-row items-center py-3.5">
        <View className="w-9 h-9 rounded-full items-center justify-center bg-mint-soft">
          <MaterialCommunityIcons name="bullhorn-outline" size={17} color={colors.primary.dark} />
        </View>
        <View className="flex-1 ml-3 mr-2">
          <AppText weight="strong" className="text-base">
            News & updates
          </AppText>
          <AppText tone="soft" className="text-xs mt-0.5">
            {unsupported ? 'Needs the Stridewood app build' : 'New sets and features, now and then'}
          </AppText>
        </View>
        {state === 'blocked' ? (
          <OffInPhoneSettings testID="notify-news-open-settings" />
        ) : (
          <Switch
            value={state === 'on'}
            disabled={unsupported}
            style={{ opacity: unsupported ? 0.45 : 1 }}
            onValueChange={(v) => void toggle(v)}
            trackColor={{ true: colors.primary.DEFAULT, false: colors.line }}
            thumbColor="#FFFFFF"
            accessibilityLabel="News & updates"
            testID="notify-news"
          />
        )}
      </View>
    </Card>
  );
}

/** Only the phone's settings can allow notifications again once refused. */
function OffInPhoneSettings({ testID }: { testID: string }) {
  return (
    <View className="flex-row items-center">
      <AppText weight="semi" tone="soft" className="text-xs mr-2">
        Off in phone settings
      </AppText>
      <Tap
        onPress={() => Linking.openSettings().catch(() => {})}
        testID={testID}
        haptics="tick"
        className="bg-primary-soft rounded-chip px-3 py-1.5"
      >
        <AppText weight="strong" tone="primary" className="text-xs">
          Open
        </AppText>
      </Tap>
    </View>
  );
}

function IconDot({ icon }: { icon: FeatherName }) {
  return (
    <View className="w-9 h-9 rounded-full items-center justify-center bg-mint-soft">
      <Feather name={icon} size={16} color={colors.primary.dark} />
    </View>
  );
}

async function sendTestReminder() {
  if ((await permissionStatus()) !== 'granted') {
    toast.error('Reminders are off', { description: 'Turn on Reminders above first.' });
    return;
  }
  if (await scheduleTest(5, '/shop')) {
    toast.success('Reminder in 5 s', { description: 'Leave the app to see it.' });
  } else {
    toast.error('Couldn’t schedule it');
  }
}

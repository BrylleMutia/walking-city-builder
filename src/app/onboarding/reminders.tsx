import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { SetupScreen } from '../../components/onboarding/SetupScreen';
import { ReminderTimeChips } from '../../components/reminders/ReminderTimeChips';
import { PillButton, TextButton } from '../../components/ui/kit';
import { toast } from '../../components/ui/toast';
import { REMINDER_PRESETS, type ReminderPreset } from '../../logic/reminders';
import { useGameStore } from '../../state/useGameStore';

/**
 * Offers reminders before the account step, with the phone's permission prompt right
 * here (in context, never at launch). Nothing is scheduled until onboarding is done:
 * the scheduler waits for `onboarded`.
 */
export default function OnboardingReminders() {
  const s = useGameStore(
    useShallow((st) => ({
      setNotify: st.setNotify,
      enableReminders: st.enableReminders,
      declineReminders: st.declineReminders,
    })),
  );
  const [choice, setChoice] = useState<{ time: { h: number; m: number }; preset: ReminderPreset }>({
    time: REMINDER_PRESETS.evening,
    preset: 'evening',
  });
  const [asking, setAsking] = useState(false);
  const next = () => router.push('/save-progress');

  const remind = async () => {
    setAsking(true);
    s.setNotify(choice);
    const answer = await s.enableReminders();
    setAsking(false);
    if (answer !== 'on') {
      toast('Reminders are off', { description: 'Turn them on anytime in Profile → Settings.' });
    }
    next();
  };

  return (
    <SetupScreen
      scene="reminders"
      title="Want a nudge to walk?"
      body="One reminder a day at a time you pick, plus a heads-up when a pack is ready or your steps are about to expire."
      testID="onboarding-reminders"
      footer={
        <View>
          <PillButton label="Remind me" icon="bell" onPress={() => void remind()} disabled={asking} testID="reminders-allow" />
          <TextButton
            label="Not now"
            onPress={() => {
              s.declineReminders();
              next();
            }}
            testID="reminders-not-now"
          />
        </View>
      }
    >
      <ReminderTimeChips time={choice.time} preset={choice.preset} onChange={setChoice} />
    </SetupScreen>
  );
}

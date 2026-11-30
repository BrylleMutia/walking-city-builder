import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { permissionStatus, type PermissionStatus } from '../../lib/notify';
import { useGameStore } from '../../state/useGameStore';

/**
 * - 'on': switched on and the phone allows it.
 * - 'off': switched off (or not decided yet).
 * - 'blocked': the player wants reminders but the phone says no (only the phone's settings can fix it).
 * - 'unavailable': this phone can't show notifications at all.
 */
export type ReminderState = 'on' | 'off' | 'blocked' | 'unavailable';

/**
 * The reminders master switch and what the phone allows, shared by Profile's status row
 * and the settings sheet. The phone's answer is read on focus and on every return to the
 * app, so allowing it in system settings shows up at once; it's only read once the
 * player has asked for reminders, so the module doesn't load for anyone else.
 */
export function useReminderSwitch() {
  const { notify, enableReminders, setNotify } = useGameStore(
    useShallow((st) => ({ notify: st.notify, enableReminders: st.enableReminders, setNotify: st.setNotify })),
  );
  const [permission, setPermission] = useState<PermissionStatus | null>(null);
  const [refused, setRefused] = useState(false);
  const asked = notify.enabled || refused;

  const check = useCallback(() => {
    if (asked) void permissionStatus().then(setPermission);
  }, [asked]);
  useFocusEffect(check);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, [check]);

  const state: ReminderState = !asked
    ? 'off'
    : permission === 'unavailable'
      ? 'unavailable'
      : permission === 'denied'
        ? 'blocked'
        : notify.enabled && permission === 'granted'
          ? 'on'
          : 'off';

  /** Turning on asks the phone in context; turning off just stops scheduling. */
  const toggle = async (value: boolean) => {
    if (!value) {
      setRefused(false);
      setNotify({ enabled: false });
      return;
    }
    const answer = await enableReminders();
    setPermission(answer === 'on' ? 'granted' : answer);
    setRefused(answer !== 'on');
  };

  return { notify, state, toggle, setNotify };
}

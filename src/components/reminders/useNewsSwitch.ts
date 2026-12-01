import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { askPermission, permissionStatus, pushSupported, type PermissionStatus } from '../../lib/notify';
import { newsState } from '../../logic/push';
import { useGameStore } from '../../state/useGameStore';

/**
 * The News & updates switch (push news, #16). Like `useReminderSwitch`, the phone's
 * answer is read on focus and on every return to the app. In Expo Go push can't work,
 * so the notifications module isn't even asked: the switch shows as unsupported.
 */
export function useNewsSwitch() {
  const { pushNews, setPushNews } = useGameStore(
    useShallow((st) => ({ pushNews: st.pushNews, setPushNews: st.setPushNews })),
  );
  const supported = pushSupported();
  const [permission, setPermission] = useState<PermissionStatus | null>(null);

  const check = useCallback(() => {
    if (supported) void permissionStatus().then(setPermission);
  }, [supported]);
  useFocusEffect(check);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, [check]);

  /** Turning on asks the phone in context when it hasn't said yes yet; off just tells the server. */
  const toggle = async (value: boolean) => {
    if (value && permission !== 'granted') setPermission(await askPermission());
    setPushNews(value);
  };

  return { state: newsState(supported, pushNews, permission), toggle };
}

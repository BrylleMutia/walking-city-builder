import { router, useRootNavigationState, type Href } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { onTap, takeLaunchTap } from '../lib/notify';
import { reminderRoute } from '../logic/reminders';
import { rescheduleReminders } from './reminderScheduler';
import { setReminderSync } from './reminderSync';
import { useGameStore } from './useGameStore';

const TABS = new Set(['/', '/city', '/shop', '/profile']);

/**
 * Keeps the phone's reminders in step with the game (mounted once, in the root layout),
 * and opens the screen a tapped reminder points to, whether it woke the app from cold
 * or arrived while it was running.
 */
export function useReminders() {
  const hydrated = useGameStore((s) => s.hydrated);
  const onboarded = useGameStore((s) => s.onboarded);
  // The root navigator exists (navigating before it mounts throws).
  const navReady = !!useRootNavigationState()?.key;

  useEffect(() => {
    setReminderSync(rescheduleReminders);
    // Plan from the latest state before the app can be killed in the background.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') void rescheduleReminders();
    });
    return () => {
      setReminderSync(null);
      sub.remove();
    };
  }, []);

  // Onboarding finished, or signed out back to it: schedule, or cancel.
  useEffect(() => {
    if (hydrated) void rescheduleReminders();
  }, [hydrated, onboarded]);

  useEffect(() => {
    // Before onboarding a tap just opens the app: the game screens aren't there yet.
    if (!navReady || !onboarded) return;
    const open = (data: unknown) => {
      const route = reminderRoute(data);
      if (!route) return;
      // Tabs switch in place; the bell and set pages open on top of them.
      if (TABS.has(route)) router.navigate(route as Href);
      else router.push(route as Href);
    };
    open(takeLaunchTap());
    return onTap(open);
  }, [navReady, onboarded]);
}

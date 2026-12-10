import '../../global.css';

import {
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { GoalReachedModal } from '../components/home/GoalReachedModal';
import { Toaster } from '../components/ui/Toaster';
import { WoodHaulModal } from '../components/wood/WoodHaulModal';
import { useGameStore } from '../state/useGameStore';
import { useCloudSync } from '../state/useCloudSync';
import { useReminders } from '../state/useReminders';
import { useStepTracker } from '../state/useStepTracker';
import { colors } from '../theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

/** A screen that throws while rendering shows a "Try again" screen instead of closing the app. */
export { CrashScreen as ErrorBoundary } from '../components/ui/CrashScreen';

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const hydrated = useGameStore((s) => s.hydrated);
  const onboarded = useGameStore((s) => s.onboarded);
  const ready = (fontsLoaded || !!fontError) && hydrated;

  useStepTracker();
  useCloudSync();
  useReminders();

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.canvas },
          animation: 'slide_from_right',
        }}
      >
        {/*
          Route guards (Stack.Protected): until the first-run flow is done only
          onboarding is reachable, afterwards only the game. Flipping
          `onboarded` moves the player across by itself and drops the other
          side's history. Onboarding comes first so it is the screen a blocked
          "/" falls back to.
        */}
        <Stack.Protected guard={!onboarded}>
          <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        </Stack.Protected>
        <Stack.Protected guard={onboarded}>
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          <Stack.Screen name="set/[id]" />
          <Stack.Screen
            name="open-pack"
            options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }}
          />
          <Stack.Screen name="edit-name" options={{ contentStyle: { backgroundColor: colors.card } }} />
          {/* The bell on Home. */}
          <Stack.Screen name="notifications" />
          {/* Profile → "Your stats". */}
          <Stack.Screen name="stats" />
          {/* Shop → Booster packs → "Pull history". */}
          <Stack.Screen name="pulls" />
          {/* City switcher, from the town name on the City tab. */}
          <Stack.Screen
            name="cities"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              sheetCornerRadius: 28,
              contentStyle: { backgroundColor: colors.canvas },
            }}
          />
          {/* Which reminders come and when (Profile → Settings → Notifications).
              No full-height detent: up there its ✕ sits under the top-pinned toasts,
              which take the tap (#110). Nothing in it types, and its list scrolls. */}
          <Stack.Screen
            name="notification-settings"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.85],
              sheetGrabberVisible: true,
              sheetCornerRadius: 28,
              contentStyle: { backgroundColor: colors.canvas },
            }}
          />
        </Stack.Protected>
        {/* Developer screens (Profile → Testing): dev builds only. */}
        <Stack.Protected guard={onboarded && __DEV__}>
          <Stack.Screen name="dev/components" />
          <Stack.Screen name="dev/signup/[variant]" options={{ contentStyle: { backgroundColor: colors.card } }} />
        </Stack.Protected>
        {/* Last step of onboarding, and reachable from Profile later. */}
        <Stack.Screen name="save-progress" options={{ contentStyle: { backgroundColor: colors.card } }} />
        <Stack.Screen name="account/email" options={{ contentStyle: { backgroundColor: colors.card } }} />
        <Stack.Screen name="account/code" options={{ contentStyle: { backgroundColor: colors.card } }} />
        {/* Returning players: from the intro slides, a taken email, or Profile. */}
        <Stack.Screen name="account/sign-in" options={{ contentStyle: { backgroundColor: colors.card } }} />
      </Stack>
      {/* "Your walk paid off": raised by an app open (useCloudSync → connect). */}
      {onboarded && <WoodHaulModal />}
      {/* "Daily goal reached!": once per day, after the Wood popup if both are due. */}
      {onboarded && <GoalReachedModal />}
      {/* Global toasts, above every screen of the stack. */}
      <Toaster />
    </GestureHandlerRootView>
  );
}

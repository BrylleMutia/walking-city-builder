import { Feather } from '@expo/vector-icons';
import type { ErrorBoundaryProps } from 'expo-router';
import React from 'react';
import { Linking, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LINKS } from '../../data/links';
import { colors } from '../../theme/tokens';
import { AppText } from './AppText';
import { PillButton, TextButton } from './kit';

/**
 * Shown by the root layout's `ErrorBoundary` when a screen throws while
 * rendering, instead of the app closing. Progress is safe: the server holds
 * it, and the local cache is untouched. It renders outside the root layout,
 * so it brings its own gesture root (Tap needs one).
 */
export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  const report = LINKS.feedback;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <SafeAreaView style={{ flex: 1 }}>
        <View className="flex-1 px-6 items-center justify-center" testID="crash-screen">
          <View className="w-16 h-16 rounded-full bg-accent-soft items-center justify-center">
            <Feather name="alert-triangle" size={28} color={colors.accent.DEFAULT} />
          </View>
          <AppText weight="heavy" className="text-xl mt-5 text-center">
            Something went wrong
          </AppText>
          <AppText tone="soft" className="text-sm mt-2 text-center">
            Your town and cards are safe. Try again, and if it keeps happening, tell us what you were doing.
          </AppText>
          {__DEV__ && (
            <AppText tone="soft" className="text-xs mt-4 text-center" numberOfLines={4}>
              {error.message}
            </AppText>
          )}
        </View>
        <View className="px-6 pb-4">
          <PillButton label="Try again" icon="refresh-cw" onPress={() => void retry()} testID="crash-retry" />
          {report && (
            <TextButton
              label="Tell us what happened"
              onPress={() => {
                Linking.openURL(report).catch(() => {});
              }}
              testID="crash-report"
            />
          )}
        </View>
      </SafeAreaView>
    </GestureHandlerRootView>
  );
}

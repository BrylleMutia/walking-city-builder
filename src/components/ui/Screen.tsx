import React from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PullToRefresh } from './PullToRefresh';

/**
 * Scrollable page body with the app background and safe-area top padding.
 * With `onRefresh`, a long pull down from the top refreshes (PullToRefresh).
 */
export function Screen({
  children,
  scroll = true,
  padded = true,
  onRefresh,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
  /** Resolves true when the data is fresh, false when offline. */
  onRefresh?: () => Promise<boolean>;
}) {
  const insets = useSafeAreaInsets();
  const pad = padded ? 'px-6' : '';
  if (!scroll) {
    return (
      <View className={`flex-1 bg-canvas ${pad}`} style={{ paddingTop: insets.top + 12 }}>
        {children}
      </View>
    );
  }
  const contentContainerStyle = { paddingTop: insets.top + 12, paddingBottom: 32 };
  return (
    <View className="flex-1 bg-canvas">
      {onRefresh ? (
        <PullToRefresh onRefresh={onRefresh} topInset={insets.top} contentContainerStyle={contentContainerStyle}>
          <View className={pad}>{children}</View>
        </PullToRefresh>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={contentContainerStyle} showsVerticalScrollIndicator={false}>
          <View className={pad}>{children}</View>
        </ScrollView>
      )}
      {/* Opaque strip behind the status bar so scrolled content doesn't collide with the clock. */}
      <View className="absolute top-0 left-0 right-0 bg-canvas" style={{ height: insets.top }} pointerEvents="none" />
    </View>
  );
}

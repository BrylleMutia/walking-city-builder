import React from 'react';
import { View } from 'react-native';

/** A thin `primary` bar on a `line` track, for "how far along" numbers (levels, sets collected). */
export function ProgressBar({ pct, className = '' }: { pct: number; className?: string }) {
  // A sliver even at 0, so the bar reads as a track waiting to fill, not a missing element.
  const width = `${Math.max(3, Math.min(1, pct) * 100)}%` as const;
  return (
    <View className={`h-2 rounded-full bg-line overflow-hidden ${className}`}>
      <View className="h-2 rounded-full bg-primary" style={{ width }} />
    </View>
  );
}

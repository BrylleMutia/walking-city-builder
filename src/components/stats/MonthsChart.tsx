import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptic } from '../../lib/haptics';
import { dateOfMonth, dayAtX, monthBars, monthsSummary, type MonthBar } from '../../logic/stats';
import { SPRING } from '../../theme/motion';
import { cardShadow, colors } from '../../theme/tokens';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { AppText } from '../ui/AppText';

const CHART_H = 112;
/** Months without steps still show a stub, so they read as "nothing walked", not as missing. */
const MIN_BAR = 3;
const GAP = 6;
const DIM = 0.4;

interface Props {
  /**
   * `allTimeStats.months`: the last 12 calendar months, oldest first. Key the
   * chart by its window (see `monthsKey`): a new month remounts it, so a
   * selection never points at a month that moved.
   */
  months: { month: string; steps: number }[];
}

/**
 * Steps per month for the last year (stats page, All time, #64). Same feel as
 * the daily steps chart (#63): tap or drag sideways across the bars to read a
 * month out, tap it again for the year's total; the selection follows the
 * finger on the UI thread and only crosses to React when the month changes.
 * Hand-built from Views: AGENTS.md picks no chart library.
 */
export function MonthsChart({ months }: Props) {
  const [selected, setSelected] = useState(-1);
  const reduceMotion = useReducedMotion();

  const bars = useMemo(() => monthBars(months), [months]);
  const total = useMemo(() => months.reduce((n, m) => n + m.steps, 0), [months]);

  const [width, setWidth] = useState(0);
  const widthSV = useSharedValue(0);
  const countSV = useSharedValue(bars.length);
  const selectedSV = useSharedValue(-1);
  const grow = useSharedValue(reduceMotion ? 1 : 0);

  // Bars rise once when the section first shows; a refresh that changes the
  // numbers just moves them (the heights are plain props).
  useEffect(() => {
    grow.set(reduceMotion ? 1 : withSpring(1, SPRING.settle));
  }, [reduceMotion, grow]);

  const pick = useCallback((i: number) => {
    haptic.tick();
    setSelected(i);
  }, []);

  const tap = useTapGesture({
    onActivate: (e) => {
      'worklet';
      const i = dayAtX(e.x, widthSV.value, countSV.value);
      if (i < 0) return;
      // Tapping the selected month again goes back to the year's total.
      const next = i === selectedSV.value ? -1 : i;
      selectedSV.value = next;
      scheduleOnRN(pick, next);
    },
  });

  const scrub = (x: number) => {
    'worklet';
    const i = dayAtX(x, widthSV.value, countSV.value);
    if (i < 0 || i === selectedSV.value) return;
    selectedSV.value = i;
    scheduleOnRN(pick, i);
  };

  const pan = usePanGesture({
    // Sideways only: a vertical drag that starts on the chart still scrolls the page.
    activeOffsetX: [-8, 8],
    failOffsetY: [-12, 12],
    onActivate: (e) => {
      'worklet';
      scrub(e.x);
    },
    onUpdate: (e) => {
      'worklet';
      scrub(e.x);
    },
  });

  const gesture = useSimultaneousGestures(tap, pan);

  const sel = selected >= 0 ? bars[selected] : undefined;
  const slot = width && bars.length ? width / bars.length : 0;

  return (
    <View className="bg-card rounded-card p-4" style={cardShadow} testID="stats-months">
      <AppText tone="soft" className="text-xs" numberOfLines={1} testID="stats-months-label">
        {sel ? monthTitle(sel) : `Last ${bars.length} months`}
      </AppText>
      <AnimatedCounter value={sel ? sel.steps : total} size={24} testID="stats-months-value" />
      <AppText tone="soft" className="text-xs" numberOfLines={1}>
        {sel ? (sel.current ? 'Steps so far this month' : 'Steps that month') : 'Tap a month to see its steps'}
      </AppText>

      <GestureDetector gesture={gesture}>
        <View
          className="mt-4"
          style={{ height: CHART_H }}
          accessible
          accessibilityLabel={monthsSummary(months)}
          testID="stats-months-bars"
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            setWidth(w);
            widthSV.set(w);
          }}
        >
          {slot > 0 &&
            bars.map((b, i) => (
              <Bar
                key={b.month}
                bar={b}
                index={i}
                left={i * slot + GAP / 2}
                width={slot - GAP}
                grow={grow}
                selected={selectedSV}
              />
            ))}
        </View>
      </GestureDetector>

      {slot > 0 ? (
        <View className="flex-row mt-2">
          {bars.map((b) => (
            <View key={b.month} className="items-center" style={{ width: slot }}>
              <AppText weight={b.current ? 'heavy' : 'semi'} tone={b.current ? 'ink' : 'soft'} className="text-xs">
                {monthInitial(b.month)}
              </AppText>
            </View>
          ))}
        </View>
      ) : (
        <View className="h-6" />
      )}
    </View>
  );
}

/** Changes when the chart's window does (a new month, a different count). */
export const monthsKey = (months: { month: string }[]) => `${months.length}-${months[months.length - 1]?.month ?? ''}`;

/** "November 2026" in the phone's locale. */
function monthTitle(b: MonthBar) {
  return dateOfMonth(b.month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** "N", in the phone's locale. */
function monthInitial(month: string) {
  return dateOfMonth(month).toLocaleDateString(undefined, { month: 'narrow' });
}

const Bar = memo(function Bar({
  bar,
  index,
  left,
  width,
  grow,
  selected,
}: {
  bar: MonthBar;
  index: number;
  left: number;
  width: number;
  grow: SharedValue<number>;
  selected: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => ({
    height: Math.max(MIN_BAR, bar.height * CHART_H * grow.value),
    // While a month is picked the others step back; no animation, it follows the finger.
    opacity: selected.value < 0 || selected.value === index ? 1 : DIM,
  }));
  // Every walked month in full green, the current one too: for a new player it's the only
  // bar, and a paler one read as "inactive". Its bold initial marks it instead.
  const color = bar.steps === 0 ? colors.line : colors.primary.DEFAULT;
  const radius = Math.min(6, width / 2);
  return (
    <Animated.View
      style={[
        style,
        {
          position: 'absolute',
          bottom: 0,
          left,
          width,
          backgroundColor: color,
          borderTopLeftRadius: radius,
          borderTopRightRadius: radius,
          borderBottomLeftRadius: 2,
          borderBottomRightRadius: 2,
        },
      ]}
    />
  );
});

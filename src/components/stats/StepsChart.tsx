import { Feather } from '@expo/vector-icons';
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
import {
  CHART_RANGES,
  chartBars,
  chartSummary,
  dateOfKey,
  dayAtX,
  type ChartBar,
  type ChartRange,
} from '../../logic/stats';
import { recentDays, weekSummary, type DayData } from '../../state/gameLogic';
import { SPRING } from '../../theme/motion';
import { cardShadow, colors } from '../../theme/tokens';
import { dayLetter } from '../home/weekChart';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { AppText } from '../ui/AppText';
import { formatNumber } from '../ui/kit';
import { Tap } from '../ui/Tap';

const CHART_H = 132;
/** Room above the tallest bar or goal, so a tick never sits on the chart's top edge. */
const PLOT_H = CHART_H - 10;
/** Zero days still show a stub, so the day reads as "nothing walked", not as missing. */
const MIN_BAR = 3;
const GAP: Record<ChartRange, number> = { 7: 12, 30: 3 };
const DIM = 0.4;
/** How far a goal tick reaches past its bar on each side; 30D gaps are too narrow for any. */
const TICK_OVER: Record<ChartRange, number> = { 7: 2, 30: 0 };
const TICK_OPACITY = 0.45;

interface Props {
  steps: DayData;
  /** The store's day (`dateOfKey(dateKey)`), so the window and `stepsToday` agree. */
  today: Date;
}

/**
 * Daily steps for the last 7 or 30 days: one bar per day, each day's own goal
 * as a tick (goals can differ day to day, #24). Tap or drag across the bars to
 * read a day out; the selection follows the finger 1:1 on the UI thread and
 * only crosses to React when the day changes (readout text + haptic tick).
 * Hand-built from Views: AGENTS.md picks no chart library.
 */
export function StepsChart({ steps, today }: Props) {
  const [range, setRange] = useState<ChartRange>(7);
  const [selected, setSelected] = useState(-1);
  const reduceMotion = useReducedMotion();

  const days = useMemo(() => recentDays(steps, today, range), [steps, today, range]);
  const bars = useMemo(() => chartBars(days), [days]);
  const sum = weekSummary(days);

  const [width, setWidth] = useState(0);
  const widthSV = useSharedValue(0);
  const countSV = useSharedValue<number>(range);
  const selectedSV = useSharedValue(-1);
  const grow = useSharedValue(reduceMotion ? 1 : 0);

  // A new range: bars rise from the baseline toward their goal ticks (which
  // stay put), so the eye reads each day against its goal as it lands.
  useEffect(() => {
    countSV.set(range);
    if (reduceMotion) {
      grow.set(1);
    } else {
      grow.set(0);
      grow.set(withSpring(1, SPRING.settle));
    }
  }, [range, reduceMotion, countSV, grow]);

  const changeRange = (r: ChartRange) => {
    if (r === range) return;
    selectedSV.set(-1);
    setSelected(-1);
    setRange(r);
  };

  const pick = useCallback((i: number) => {
    haptic.tick();
    setSelected(i);
  }, []);

  const tap = useTapGesture({
    onActivate: (e) => {
      'worklet';
      const i = dayAtX(e.x, widthSV.value, countSV.value);
      if (i < 0) return;
      // Tapping the selected day again goes back to the range total.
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
    // Sideways only: a vertical drag that starts on the chart still scrolls the
    // page and pulls to refresh (same split as the Shop carousel).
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
  const slot = width ? width / bars.length : 0;
  const gap = GAP[range];

  return (
    <View className="bg-card rounded-card p-4" style={cardShadow} testID="stats-chart">
      <View className="flex-row items-start justify-between">
        <View className="flex-1 mr-3">
          <AppText tone="soft" className="text-xs" numberOfLines={1} testID="stats-chart-label">
            {sel ? dayTitle(sel) : `Last ${range} days`}
          </AppText>
          <AnimatedCounter value={sel ? sel.steps : sum.total} size={24} testID="stats-chart-value" />
          <View className="flex-row items-center">
            {sel?.met && (
              <Feather name="check-circle" size={12} color={colors.primary.dark} style={{ marginRight: 4 }} />
            )}
            <AppText tone="soft" className="text-xs" numberOfLines={1}>
              {sel ? goalLine(sel) : `Goal met on ${sum.goalsHit} of ${range} days`}
            </AppText>
          </View>
        </View>
        <RangeToggle value={range} onChange={changeRange} />
      </View>

      <GestureDetector gesture={gesture}>
        <View
          className="mt-4"
          style={{ height: CHART_H }}
          accessible
          accessibilityLabel={chartSummary(days)}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            setWidth(w);
            widthSV.set(w);
          }}
        >
          {slot > 0 &&
            bars.map((b, i) => (
              <Bar
                key={`${range}-${b.key}`}
                bar={b}
                index={i}
                left={i * slot + gap / 2}
                width={slot - gap}
                over={TICK_OVER[range]}
                grow={grow}
                selected={selectedSV}
              />
            ))}
        </View>
      </GestureDetector>

      <DayLabels bars={bars} range={range} slot={slot} />
    </View>
  );
}

/** "Today", or "Tue, Nov 28" in the phone's locale. */
function dayTitle(b: ChartBar) {
  if (b.today) return 'Today';
  return dateOfKey(b.key).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function goalLine(b: ChartBar) {
  const goal = formatNumber(b.goal);
  if (b.met) return `Goal of ${goal} reached`;
  if (b.today) return `${formatNumber(b.goal - b.steps)} to go to ${goal}`;
  return `Goal was ${goal}`;
}

const Bar = memo(function Bar({
  bar,
  index,
  left,
  width,
  over,
  grow,
  selected,
}: {
  bar: ChartBar;
  index: number;
  left: number;
  width: number;
  over: number;
  grow: SharedValue<number>;
  selected: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => ({
    height: Math.max(MIN_BAR, bar.height * PLOT_H * grow.value),
    // While a day is picked the others step back; no animation, it follows the finger.
    opacity: selected.value < 0 || selected.value === index ? 1 : DIM,
  }));
  const tick = useAnimatedStyle(() => ({
    opacity: TICK_OPACITY * (selected.value < 0 || selected.value === index ? 1 : DIM),
  }));
  const color = bar.steps === 0 ? colors.line : bar.met ? colors.primary.DEFAULT : colors.mint.deep;
  const radius = Math.min(6, width / 2);
  return (
    <>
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
      {/* This day's own goal: a short line across the bar (a little wider in 7D). */}
      <Animated.View
        style={[
          tick,
          {
            position: 'absolute',
            bottom: bar.goalAt * PLOT_H - 1,
            left: left - over,
            width: width + over * 2,
            height: 2,
            borderRadius: 1,
            backgroundColor: colors.ink.soft,
          },
        ]}
      />
    </>
  );
});

/** 7D: a weekday letter under every bar. 30D: too many for letters, so the first day and "Today". */
function DayLabels({ bars, range, slot }: { bars: ChartBar[]; range: ChartRange; slot: number }) {
  if (!slot) return <View className="h-6" />;
  if (range === 30) {
    const first = dateOfKey(bars[0].key).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return (
      <View className="flex-row justify-between mt-2">
        <AppText tone="soft" className="text-xs">
          {first}
        </AppText>
        <AppText weight="heavy" className="text-xs">
          Today
        </AppText>
      </View>
    );
  }
  return (
    <View className="flex-row mt-2">
      {bars.map((b) => (
        <View key={b.key} className="items-center" style={{ width: slot }}>
          <AppText weight={b.today ? 'heavy' : 'semi'} tone={b.today ? 'ink' : 'soft'} className="text-xs">
            {dayLetter(b.key)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const TOGGLE_PAD = 3;

/** 7D / 30D: a white thumb that slides between two options on a soft track. */
function RangeToggle({ value, onChange }: { value: ChartRange; onChange: (r: ChartRange) => void }) {
  const reduceMotion = useReducedMotion();
  const [w, setW] = useState(0);
  const index = CHART_RANGES.indexOf(value);
  const pos = useSharedValue(index);
  const half = w ? (w - TOGGLE_PAD * 2) / 2 : 0;

  useEffect(() => {
    pos.set(reduceMotion ? index : withSpring(index, SPRING.settle));
  }, [index, reduceMotion, pos]);

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: pos.value * half }] }));

  return (
    <View
      className="flex-row bg-line rounded-full"
      style={{ padding: TOGGLE_PAD }}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
    >
      {half > 0 && (
        <Animated.View
          className="bg-card rounded-full"
          style={[thumb, { position: 'absolute', top: TOGGLE_PAD, bottom: TOGGLE_PAD, left: TOGGLE_PAD, width: half }]}
        />
      )}
      {CHART_RANGES.map((r) => (
        <Tap
          key={r}
          onPress={() => onChange(r)}
          haptics="tick"
          scaleTo={0.97}
          accessibilityLabel={`Show the last ${r} days`}
          testID={`stats-range-${r}`}
          className="items-center px-3.5 py-1.5 rounded-full"
          style={{ minWidth: 52 }}
        >
          <AppText weight="strong" tone={r === value ? 'ink' : 'soft'} className="text-xs">
            {r}D
          </AppText>
        </Tap>
      ))}
    </View>
  );
}

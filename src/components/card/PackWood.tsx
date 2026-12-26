import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { Rarity } from '../../data/rarity';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import { landedBy, payoutPlan, type Point } from '../../logic/foilPayout';
import { colors } from '../../theme/tokens';
import { ChipBurst, type ChipPiece } from '../effects/ChipBurst';
import { WoodFlight, type Flight } from '../effects/WoodFlight';
import { WoodPill } from '../ui/kit';
import type { WalletLook } from '../ui/WalletSpot';

/** One foil's Wood on its way to the pill. A new object per payout. */
export interface Payout {
  rarity: Rarity;
  wood: number;
  /** Where the logs leave from (the card's Wood chip), in the same coordinates as `origin`. */
  from: Point;
  index: number;
  /** The card on top right now: once it isn't `index`, the player has moved on. */
  top: SharedValue<number>;
}

const BURST = 240;
const BURST_MS = 900;
/** The pill eases out to this size while Wood pays in, then back. */
const GROW = 1.15;
const GROW_MS = 260;
const SHRINK_MS = 300;
/** Back to size this fast when the player moves on. */
const CUT_MS = 120;
/** A prize's pill fading in with its first Wood. */
const SEEN_MS = 120;
const EASE_OUT = Easing.out(Easing.cubic);
/** Short enough for the digits to keep up with the ticks. */
const ROLL_MS = 260;
const JACKPOT: readonly ChipPiece[] = [
  { shape: 'log', color: colors.wood.DEFAULT },
  { shape: 'chip', color: colors.rarity.legendary.DEFAULT },
  { shape: 'woodChip', color: colors.wood.grain },
  { shape: 'chip', color: colors.accent.DEFAULT },
];

/**
 * The pack screen's Wood pill, which plays a foil's payout (and a finished foil set's,
 * in `FoilSetUnlockedModal`): it grows, logs fly in from the card's chip, each landing
 * ticks the number up, and an ending sized to the prize closes it (`logic/foilPayout.ts`).
 *
 * The UI thread's clock decides when a log has landed; the haptic and the number
 * follow from that, and the sound is one track with the same timing. The count
 * is kept here, so up to 14 changes never re-render the pack scene.
 *
 * A flick takes the logs away and shrinks the pill on the UI thread, in the same frame:
 * the JS thread can hear of it much later. `payout` then goes null (also for the
 * summary and closing), which cuts the sound, and `balance` already includes the
 * whole amount.
 */
export const PackWood = memo(function PackWood({
  balance,
  prize,
  payout,
  hasFoil,
  origin,
  width,
  height,
  compact = true,
  canBuy,
}: WalletLook & {
  /** The number without what `payout` is still paying. */
  balance: number;
  /**
   * The number is what was won, not the balance: "+1,000". The pill is laid out from the
   * start (the logs aim at it) but unseen until the first one lands, so it never says "+0".
   */
  prize?: boolean;
  payout: Payout | null;
  /** The pack can pay out: its canvases are mounted ahead. */
  hasFoil: boolean;
  /** Top-left of the row this pill sits in, in the box the logs fly in (the screen, or the modal's). */
  origin: Point;
  /** That box's size, from its top-left; the logs stay in it. */
  width: number;
  height: number;
}) {
  const reduceMotion = useReducedMotion();
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [landed, setLanded] = useState<{ payout: Payout; wood: number } | null>(null);
  const clock = useSharedValue(0);
  const flight = useSharedValue<Flight | null>(null);
  /** 0..1: how far the pill has grown. */
  const grow = useSharedValue(0);
  const burst = useSharedValue(0);
  const seen = useSharedValue(prize && !balance ? 0 : 1);
  const grown = useAnimatedStyle(() => ({
    opacity: seen.value,
    transform: [{ scale: 1 + grow.value * (GROW - 1) }],
  }));
  /** The payout being played; a landing scheduled for an earlier one is ignored. */
  const playing = useRef<Payout | null>(null);

  const left = origin.x + (box?.x ?? 0);
  const top = origin.y + (box?.y ?? 0);
  // Read when a payout starts, not a reason to start one again.
  const boxRef = useRef({ left, top, h: 0 });
  useEffect(() => {
    boxRef.current = { left, top, h: box?.h ?? 0 };
  }, [left, top, box]);

  const plan = useMemo(() => (payout ? payoutPlan(payout.rarity, payout.wood) : null), [payout]);

  const onLand = useCallback(
    (count: number) => {
      const p = playing.current;
      if (!p || !plan || p !== payout || count <= 0) return;
      setLanded({ payout: p, wood: plan.paid[count - 1] });
      if (count < plan.logs) haptic.light();
      else haptic.success();
    },
    [payout, plan],
  );

  useAnimatedReaction(
    () => (flight.value ? landedBy(flight.value.landAt, clock.value) : 0),
    (count, before) => {
      if (count === 0 || count === before) return;
      scheduleOnRN(onLand, count);
    },
    [onLand],
  );

  useAnimatedReaction(
    () => !!payout && payout.top.value !== payout.index,
    (gone, before) => {
      if (!gone || before) return;
      flight.set(null);
      cancelAnimation(burst);
      burst.set(0);
      grow.set(withTiming(0, { duration: CUT_MS, easing: EASE_OUT }));
    },
    [payout],
  );

  useEffect(() => {
    // Already flicked away, only the news of it is still on its way.
    if (!payout || !plan || plan.logs === 0 || payout.top.get() !== payout.index) return;
    playing.current = payout;
    const { left: x, top: y, h } = boxRef.current;
    let done: ReturnType<typeof setTimeout> | undefined;
    if (reduceMotion) {
      sound.payout(payout.rarity, plan.lengthMs);
      // One change with its ending; a timer, so the effect itself doesn't set state.
      done = setTimeout(() => onLand(plan.logs), 0);
    } else {
      // Into the middle of the pill's log icon.
      flight.set({ landAt: plan.landAt, from: payout.from, to: { x: x + 24, y: y + h / 2 } });
      clock.set(0);
      sound.payout(payout.rarity);
      clock.set(withTiming(plan.lengthMs, { duration: plan.lengthMs, easing: Easing.linear }));
      grow.set(
        withSequence(
          withTiming(1, { duration: GROW_MS, easing: EASE_OUT }),
          withDelay(
            plan.lengthMs + plan.holdMs - GROW_MS,
            withTiming(0, { duration: SHRINK_MS, easing: EASE_OUT }),
          ),
        ),
      );
      if (plan.burst) {
        burst.set(0);
        burst.set(withDelay(plan.lengthMs, withTiming(1, { duration: BURST_MS, easing: Easing.linear })));
      }
    }
    return () => {
      playing.current = null;
      clearTimeout(done);
      sound.stopPayout();
      cancelAnimation(clock);
      cancelAnimation(burst);
      flight.set(null);
      clock.set(0);
      burst.set(0);
      grow.set(withTiming(0, { duration: CUT_MS, easing: EASE_OUT }));
    };
  }, [payout, plan, onLand, reduceMotion, clock, flight, grow, burst]);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { x, y, width: w, height: h } = e.nativeEvent.layout;
    setBox({ x, y, w, h });
  }, []);

  const arrived = payout && landed?.payout === payout ? landed.wood : 0;
  const empty = !!prize && balance + arrived === 0;
  useEffect(() => {
    seen.set(withTiming(empty ? 0 : 1, { duration: SEEN_MS }));
  }, [empty, seen]);

  return (
    <View onLayout={onLayout}>
      {/* Under the pill, so the logs slip in behind it. */}
      {box && hasFoil && !reduceMotion && (
        <>
          <WoodFlight
            flight={flight}
            clock={clock}
            style={[styles.over, { left: -left, top: -top, width, height }]}
          />
          <View
            style={[styles.over, { left: box.w / 2 - BURST / 2, top: box.h / 2 - BURST / 2, width: BURST, height: BURST }]}
            pointerEvents="none"
          >
            <ChipBurst t={burst} width={BURST} height={BURST} palette={JACKPOT} count={24} />
          </View>
        </>
      )}
      <Animated.View style={grown} importantForAccessibility={empty ? 'no-hide-descendants' : 'auto'}>
        <WoodPill
          balance={balance + arrived}
          prefix={prize ? '+' : undefined}
          compact={compact}
          canBuy={canBuy}
          rollMs={payout && !reduceMotion ? ROLL_MS : undefined}
        />
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  over: { position: 'absolute' },
});

import { Feather } from '@expo/vector-icons';
import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  Keyframe,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { CARD_ASPECT } from '../components/card/Card';
import {
  CardStack,
  PHASE_DONE,
  PHASE_PACK,
  PHASE_REVEAL,
  type StackLayout,
  type StackValues,
} from '../components/card/CardStack';
import { DEAL_CARD_MS, DEAL_STAGGER_MS, dealDurationMs } from '../components/card/summaryDeal';
import { ChipBurst } from '../components/effects/ChipBurst';
import { Glitter } from '../components/effects/Glitter';
import { RevealBackdrop, RevealOverlay, type RevealFxValues } from '../components/effects/RevealFx';
import { MAX_TILT_DEG } from '../components/effects/tilt';
import { BoosterPack } from '../components/pack/BoosterPack';
import { PackPityMeter } from '../components/pity/PackPityMeter';
import { flapTopY, makePackGeometry } from '../components/pack/packGeometry';
import { RARITY_COLOR, RARITY_LABEL, rarityTier } from '../data/rarity';
import type { CardSet } from '../data/sets/types';
import { AppText } from '../components/ui/AppText';
import { GlowTag } from '../components/ui/GlowTag';
import { PillButton, formatNumber } from '../components/ui/kit';
import { haptic } from '../lib/haptics';
import { sound } from '../lib/sound';
import { rarityFlags, type PackCard } from '../logic/openPack';
import { nextPackGuarantee } from '../logic/pity';
import { REVEAL_FX, teaseFor, trembleAt } from '../logic/revealFx';
import type { PackNews } from '../state/gameLogic';
import { entrance, fadeIn, popIn } from '../theme/motion';
import { cardShadow, colors, fonts } from '../theme/tokens';

interface Props {
  set: CardSet;
  cards: PackCard[];
  width: number;
  height: number;
  /** Space to keep clear at the bottom (safe area). */
  bottomInset?: number;
  /** Space taken by the screen's header; the torn flap must stay below it. */
  topInset?: number;
  onDone: () => void;
  /** Omitted when the player can't afford another pack. */
  onOpenAnother?: () => void;
  /** Wood cost of another pack, shown on its button. */
  anotherPrice?: number;
  /** When another pack isn't affordable: roughly how many steps until it is. */
  nextPackSteps?: number;
  /** What this pack changed in its set (NEW chips, progress, set complete). */
  news?: PackNews;
  /** Every phase change, so the screen knows whether closing skips the reveal. */
  onPhase?: (phase: Phase) => void;
}

export type Phase = 'sealed' | 'opened' | 'reveal' | 'done';

// Plain function references for worklets to schedule back on the JS thread.
const hapticTick = haptic.tick;
const soundTearGrain = sound.tearGrain;
/** The last card's flick-out (360 ms in CardStack) finishes before the grid deals in. */
const DEAL_DELAY_MS = 380;
/**
 * Rare and up: the rarity word pops in (a touch past full size, then settles).
 * Part of the reveal ladder, so it keeps its own, bigger pop (see theme/motion).
 */
const LABEL_POP = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.85 }] },
  55: { opacity: 1, transform: [{ scale: 1.06 }], easing: Easing.out(Easing.cubic) },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: Easing.inOut(Easing.quad) },
}).duration(260);
const LABEL_FADE = FadeIn.duration(180);

/** The "Set complete!" confetti's run; the Legendary meter waits for it (#123). */
const COMPLETE_MS = 1000;

/** Space kept clear at the bottom for the hint text / buttons. */
const HUD_SPACE = 110;
/** A sealed pack nobody has tried to tear for this long shows the swipe guide. */
const TEAR_HINT_DELAY_MS = 5000;
const CONFETTI = [colors.primary.DEFAULT, colors.accent.DEFAULT, colors.sky.DEFAULT, colors.butter.deep, colors.petal.deep];

function useLayout(width: number, height: number, count: number) {
  return useMemo(() => {
    const cy = height / 2;
    // Big pack (~70% of the width), centred while sealed. Room for the torn flap
    // is made by sliding the pack down as it tears (see `drop` below), not by
    // shrinking it.
    const packW = Math.round(Math.min(width * 0.7, 360));
    const geo = makePackGeometry(packW);
    const packTop = cy - geo.height / 2;

    const cardW = Math.floor(Math.min(width * 0.74, 300, (height * 0.6) / CARD_ASPECT));
    const cardH = cardW * CARD_ASPECT;
    const packScale = (packW * 0.86) / cardW;
    const hiddenTop = packTop + geo.tearY + 10;

    const miniScale = Math.min(0.42, (width - 60) / (3 * cardW));
    const mw = cardW * miniScale;
    const mh = cardH * miniScale;
    const gap = 10;
    const perRow = 3;
    const slots = Array.from({ length: count }, (_, i) => {
      const row = Math.floor(i / perRow);
      const inRow = Math.min(perRow, count - row * perRow);
      const col = i - row * perRow;
      const rows = Math.ceil(count / perRow);
      return {
        x: (col - (inRow - 1) / 2) * (mw + gap),
        y: (row - (rows - 1) / 2) * (mh + gap) - height * 0.03,
      };
    });

    const stack: StackLayout = {
      screenW: width,
      screenH: height,
      cardW,
      packScale,
      hiddenDy: hiddenTop + (cardH * packScale) / 2 - cy,
      peekRise: cardH * packScale * 0.42,
      stackDy: -height * 0.02,
      miniScale,
      slots,
    };
    return { geo, packTop, stack };
  }, [width, height, count]);
}

/**
 * One pack, from sealed to summary. Mounted with a fresh `key` per pack, so
 * every shared value below starts from its initial state without manual resets.
 */
export const PackSession = memo(function PackSession({
  set,
  cards,
  width,
  height,
  bottomInset = 0,
  topInset = 0,
  onDone,
  onOpenAnother,
  anotherPrice,
  nextPackSteps,
  news,
  onPhase,
}: Props) {
  const { geo, packTop, stack } = useLayout(width, height, cards.length);
  const [phase, setPhase] = useState<Phase>('sealed');
  const [topIndex, setTopIndex] = useState(0);
  useEffect(() => onPhase?.(phase), [phase, onPhase]);
  /** The pack finished its set: confetti behind "Set complete!" once the deal is over. */
  const [completeBurst, setCompleteBurst] = useState(false);
  const completeClock = useSharedValue(0);
  // First-time pulls get a NEW chip in the summary; a second copy in the same pack doesn't.
  const newSlots = useMemo(() => {
    if (!news) return [];
    const seen = new Set<string>();
    const out: number[] = [];
    cards.forEach((c, i) => {
      if (news.newIds.has(c.item.id) && !seen.has(c.item.id)) {
        seen.add(c.item.id);
        out.push(i);
      }
    });
    return out;
  }, [cards, news]);

  // ── animation state (UI thread) ──────────────────────────────────────────
  const progress = useSharedValue(0);
  const reveal = useSharedValue(0);
  const summary = useSharedValue(0);
  const phaseSV = useSharedValue(PHASE_PACK);
  const top = useSharedValue(0);
  const topAnim = useSharedValue(0);
  const tiltX = useSharedValue(0);
  const tiltY = useSharedValue(0);
  const tearing = useSharedValue(false);
  const packEnabled = useSharedValue(true);
  const enter = useSharedValue(0);
  const float = useSharedValue(0);
  const settled = useSharedValue(0);
  const flash = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const dealMs = dealDurationMs(cards.length);
  // Rarity celebration (RevealFx) and the tease before an epic/legendary.
  const burst = useSharedValue(0);
  const burstTier = useSharedValue(0);
  const persist = useSharedValue(0);
  const tease = useSharedValue(0);
  const teaseTier = useSharedValue(0);
  const trembleAmt = useSharedValue(0);
  const tremble = useSharedValue(0);
  const fxClock = useSharedValue(0);

  const packTilt = useMemo(() => ({ x: tiltX, y: tiltY }), [tiltX, tiltY]);
  const values: StackValues = useMemo(
    () => ({ progress, reveal, summary, phase: phaseSV, top, topAnim, packTilt, reduceMotion, burst, tremble }),
    [progress, reveal, summary, phaseSV, top, topAnim, packTilt, reduceMotion, burst, tremble],
  );
  const fxValues: RevealFxValues = useMemo(
    () => ({ burst, tier: burstTier, persist, tease, teaseTier, clock: fxClock }),
    [burst, burstTier, persist, tease, teaseTier, fxClock],
  );

  // The chimes load with the pack screen, so the first reveal plays on time.
  useEffect(() => {
    sound.preload();
  }, []);

  // The reveal effects' clock (only while something moves on its own: see
  // RevealFx) and the stack's faint wobble while a legendary waits underneath.
  useFrameCallback((frame) => {
    'worklet';
    if (tease.value > 0 || persist.value > 0) fxClock.set(frame.timeSinceFirstFrame);
    const amt = trembleAmt.value;
    if (amt === 0) {
      if (tremble.value !== 0) tremble.set(0);
      return;
    }
    tremble.set(amt * trembleAt(frame.timeSinceFirstFrame / 1000));
  });

  /**
   * Card `index` just came to the top: play its rarity's moment (REVEAL_FX:
   * haptic rhythm, chime, glow/rays/sparkles) and tease the next card if it's
   * an epic or legendary.
   */
  const celebrate = useCallback(
    (index: number) => {
      const rarity = cards[index].rarity;
      const fx = REVEAL_FX[rarity];
      burstTier.set(rarityTier(rarity));
      burst.set(0);
      burst.set(withTiming(1, { duration: fx.burstMs, easing: Easing.linear }));
      persist.set(withTiming(fx.persistGlow > 0 || fx.persistRays ? 1 : 0, { duration: 400 }));
      haptic.reveal(rarity);
      sound.reveal(rarity);

      const next = teaseFor(rarity, cards[index + 1]?.rarity);
      if (next) teaseTier.set(rarityTier(next));
      // Comes in after the burst has had its moment; drops at once on the flick.
      tease.set(
        next ? withDelay(fx.burstMs * 0.6, withTiming(1, { duration: 700 })) : withTiming(0, { duration: 150 }),
      );
      trembleAmt.set(
        next === 'legendary' && !reduceMotion
          ? withDelay(fx.burstMs * 0.6 + 300, withTiming(1, { duration: 900 }))
          : withTiming(0, { duration: 120 }),
      );
    },
    [cards, burst, burstTier, persist, tease, teaseTier, trembleAmt, reduceMotion],
  );

  // The wrapper art is a Skia canvas whose drawing can reach the screen a second or
  // more after mount (Skia sends it from the busy JS thread), while the pack's labels
  // and the cards' text are native and show at once (#115). So the pack and its
  // cards stay hidden until the art is up, and then it drops in.
  const drawn = useSharedValue(0);
  const [packShown, setPackShown] = useState(false);
  useAnimatedReaction(
    () => drawn.value,
    (now, before) => {
      if (now !== 1 || before === 1) return;
      // Pack physics keep their own springs (theme/motion exception): the drop-in and reveal are the show.
      enter.value = withSpring(1, { stiffness: 120, damping: 13, mass: 0.9 });
      scheduleOnRN(setPackShown, true);
    },
  );

  useEffect(() => {
    float.value = withRepeat(
      withTiming(1, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [float]);

  // ── JS-side reactions to animation milestones ────────────────────────────
  const handleOpened = useCallback(() => {
    haptic.heavy();
    sound.tearOpen();
    setPhase((p) => (p === 'sealed' ? 'opened' : p));
  }, []);
  const handleClosed = useCallback(() => {
    haptic.light();
    setPhase((p) => (p === 'opened' ? 'sealed' : p));
  }, []);

  const pullOut = useCallback(() => {
    if (phaseSV.value !== PHASE_PACK) return;
    phaseSV.set(PHASE_REVEAL);
    packEnabled.set(false);
    reveal.set(withSpring(1, { stiffness: 130, damping: 15, mass: 0.9 }));
    setPhase('reveal');
    celebrate(0);
  }, [celebrate, packEnabled, phaseSV, reveal]);

  const handleDismiss = useCallback(
    (index: number) => {
      const next = index + 1;
      setTopIndex(next);
      if (next >= cards.length) {
        phaseSV.set(PHASE_DONE);
        // A linear clock; each card eases its own landing on it (summaryDeal.ts).
        // No spring: an overshoot here used to throw cards past their slots.
        summary.set(
          withDelay(
            DEAL_DELAY_MS,
            withTiming(1, { duration: reduceMotion ? 0 : dealMs, easing: Easing.linear }),
          ),
        );
        setPhase('done');
        if (news?.completed) {
          // The set's last missing item just landed: its own beat once the deal is over.
          setTimeout(() => {
            haptic.pattern([
              { at: 0, kind: 'heavy' },
              { at: 160, kind: 'success' },
            ]);
            sound.celebrate();
            setCompleteBurst(true);
            if (!reduceMotion) completeClock.set(withTiming(1, { duration: COMPLETE_MS, easing: Easing.linear }));
          }, DEAL_DELAY_MS + (reduceMotion ? 0 : dealMs));
        }
        persist.set(withTiming(0, { duration: 250 }));
        tease.set(0);
        trembleAmt.set(0);
      } else {
        celebrate(next);
      }
    },
    [cards, phaseSV, summary, reduceMotion, dealMs, celebrate, persist, tease, trembleAmt, news, completeClock],
  );

  /** A soft tick per card landing in the grid; the best (last) one gets its rarity's haptic. */
  const handleLand = useCallback(
    (index: number) => {
      if (index === cards.length - 1) haptic.reveal(cards[index].rarity);
      else haptic.tick();
    },
    [cards],
  );

  // Haptic "teeth" while tearing: one tick per ~8% of travel.
  useAnimatedReaction(
    () => Math.floor(progress.value * 12),
    (step, prev) => {
      if (prev !== null && step !== prev && tearing.value) scheduleOnRN(hapticTick);
    },
  );

  // The rip's sound: a grain each time the tear line moves on under the finger (twice
  // as fine as the haptic teeth), so it follows the drag's speed and direction.
  useAnimatedReaction(
    () => Math.floor(progress.value * 24),
    (step, prev) => {
      if (prev !== null && step !== prev && tearing.value) scheduleOnRN(soundTearGrain);
    },
  );

  // Open/closed with hysteresis so the state doesn't flap around the threshold.
  useAnimatedReaction(
    () => (progress.value >= 0.995 ? 2 : progress.value <= 0.5 ? 0 : 1),
    (zone, prev) => {
      if (prev === null || zone === prev) return;
      if (zone === 2) {
        flash.value = withSequence(
          withTiming(1, { duration: 110 }),
          withTiming(0, { duration: 750, easing: Easing.out(Easing.quad) }),
        );
        settled.value = withDelay(500, withTiming(1, { duration: 1500 }));
        scheduleOnRN(handleOpened);
      } else if (prev === 2) {
        settled.value = withTiming(0, { duration: 150 });
      }
      if (zone === 0 && prev !== null) scheduleOnRN(handleClosed);
    },
  );

  // Glitter gushes while tearing, eases to a trickle once open, stops on reveal.
  const glitterPower = useDerivedValue(() =>
    Math.max(0, (1 - reveal.value * 1.6) * (1 - 0.62 * settled.value)),
  );

  // How far the pack slides down so the rising flap never pokes into the header.
  // A pure function of tear progress: it tracks the finger 1:1, springs back with
  // the flap on reseal, and holds once open. Capped so the pack's bottom stays
  // above the hint text.
  const safeTop = topInset + 12;
  const maxDrop = Math.max(0, height - bottomInset - HUD_SPACE - (packTop + geo.height));
  const drop = useDerivedValue(() => {
    const flapTop = packTop + flapTopY(progress.value, geo.width, geo.tearY);
    return Math.min(maxDrop, Math.max(0, safeTop - flapTop));
  });

  // ── transforms shared by the pack and the cards inside it ────────────────
  const packStyle = useAnimatedStyle(() => {
    const r = Math.min(1, Math.max(0, reveal.value));
    const hold = 1 - r;
    const fall = (1 - enter.value) * -height * 0.8 + r * height * 0.95;
    return {
      opacity: drawn.value,
      transform: [
        { translateY: fall + drop.value + (float.value - 0.5) * 9 * hold },
        { perspective: 800 },
        { rotateX: `${-tiltY.value * MAX_TILT_DEG * hold}deg` },
        { rotateY: `${tiltX.value * MAX_TILT_DEG * hold}deg` },
        { rotateZ: `${(1 - enter.value) * -10 + r * 7}deg` },
      ],
    };
  });

  const cardsStyle = useAnimatedStyle(() => {
    const r = Math.min(1, Math.max(0, reveal.value));
    const hold = 1 - r;
    return {
      opacity: drawn.value,
      transform: [
        {
          translateY:
            ((1 - enter.value) * -height * 0.8 + drop.value + (float.value - 0.5) * 9) * hold,
        },
        { perspective: 800 },
        { rotateX: `${-tiltY.value * MAX_TILT_DEG * hold}deg` },
        { rotateY: `${tiltX.value * MAX_TILT_DEG * hold}deg` },
        { rotateZ: `${(1 - enter.value) * -10 * hold}deg` },
      ],
    };
  });

  // The pack's back wall, visible through the opening behind the cards.
  const backStyle = useAnimatedStyle(() => {
    const r = Math.min(1, Math.max(0, reveal.value));
    return {
      opacity: progress.value > 0.01 ? 1 : 0,
      transform: [{ translateY: r * height * 0.95 }, { rotateZ: `${r * 7}deg` }],
    };
  });

  const packLeft = (width - geo.width) / 2;
  // This pack was bought with its set's guarantee due: the sealed pack says so.
  const guarantee = news ? nextPackGuarantee(news.pity.before) : null;
  // The meter fills once the deal is over, and after "Set complete!"'s confetti when there is one.
  const pityDelayMs = DEAL_DELAY_MS + (reduceMotion ? 0 : dealMs + (news?.completed ? COMPLETE_MS : 0));
  const best = cards[cards.length - 1].rarity;
  const hasFoil = cards.some((c) => c.foil);
  const current = cards[Math.min(topIndex, cards.length - 1)];
  // Where the top card of the revealed stack sits (CardStack centres cards on the screen).
  const fxLayout = {
    width,
    height,
    cx: width / 2,
    cy: height / 2 + stack.stackDy,
    cardW: stack.cardW,
    cardH: stack.cardW * CARD_ASPECT,
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      {(phase === 'reveal' || phase === 'done') && (
        <RevealBackdrop values={fxValues} {...fxLayout} reduceMotion={reduceMotion} />
      )}
      {/* cards (and the pack's back wall) sit behind the wrapper front */}
      <Animated.View style={[StyleSheet.absoluteFill, cardsStyle]} pointerEvents="box-none">
        <Animated.View
          pointerEvents="none"
          style={[
            styles.packBack,
            {
              left: packLeft + 2,
              top: packTop + geo.tearY - 5,
              width: geo.width - 4,
              height: geo.height - geo.tearY + 3,
            },
            backStyle,
          ]}
        />
        <CardStack
          cards={cards}
          layout={stack}
          values={values}
          onPullOut={pullOut}
          onDismiss={handleDismiss}
          onLand={handleLand}
        />
      </Animated.View>
      {(phase === 'reveal' || phase === 'done') && (
        <RevealOverlay values={fxValues} {...fxLayout} reduceMotion={reduceMotion} />
      )}

      <Animated.View style={[StyleSheet.absoluteFill, packStyle]} pointerEvents="box-none">
        <View style={{ position: 'absolute', left: packLeft, top: packTop }}>
          <BoosterPack
            geo={geo}
            set={set}
            progress={progress}
            tilt={packTilt}
            tearing={tearing}
            enabled={packEnabled}
            onTakeCards={pullOut}
            drawn={drawn}
          />
          {phase === 'sealed' && packShown && <TearGuide width={geo.width} y={geo.tearY} progress={progress} />}
          {phase === 'sealed' && packShown && guarantee && (
            <GuaranteedChip guarantee={guarantee} width={geo.width} progress={progress} />
          )}
        </View>
      </Animated.View>

      <Glitter
        originX={packLeft}
        originY={packTop + geo.tearY}
        originDy={drop}
        span={geo.width}
        progress={progress}
        power={glitterPower}
        rarities={rarityFlags(cards)}
        hasFoil={hasFoil}
        flash={flash}
        flashColor={RARITY_COLOR[best].main}
      />

      {phase === 'done' &&
        newSlots.map((i) => {
          const slot = stack.slots[i];
          const mw = stack.cardW * stack.miniScale;
          const mh = stack.cardW * CARD_ASPECT * stack.miniScale;
          return (
            <Animated.View
              key={i}
              pointerEvents="none"
              entering={
                reduceMotion
                  ? fadeIn(DEAL_DELAY_MS)
                  : popIn(DEAL_DELAY_MS + i * DEAL_STAGGER_MS + DEAL_CARD_MS * 0.7)
              }
              style={[
                styles.newChip,
                { left: width / 2 + slot.x + mw / 2 - 34, top: height / 2 + slot.y - mh / 2 - 10 },
              ]}
              testID={`new-card-${i}`}
            >
              <AppText weight="heavy" tone="white" className="text-[10px]">
                NEW
              </AppText>
            </Animated.View>
          );
        })}

      <View style={[styles.hud, { bottom: bottomInset + 28 }]} pointerEvents="box-none">
        {phase === 'sealed' && packShown && (
          <Animated.View entering={fadeIn()}>
            <AppText tone="soft" className="text-sm text-center" style={styles.hintLines}>
              <AppText weight="strong" className="text-sm">
                Swipe along the top edge, left to right,
              </AppText>{' '}
              to tear it open.{'\n'}Press and drag the pack to tilt it.
            </AppText>
          </Animated.View>
        )}
        {phase === 'opened' && (
          <AppText tone="soft" className="text-sm text-center" style={styles.hintLines}>
            <AppText weight="strong" className="text-sm">
              Tap the pack
            </AppText>{' '}
            to take the cards out.{'\n'}Swipe the top edge back to reseal.
          </AppText>
        )}
        {phase === 'reveal' && (
          <>
            <Animated.Text
              key={topIndex}
              entering={entrance(REVEAL_FX[current.rarity].pop && !reduceMotion ? LABEL_POP : LABEL_FADE)}
              style={[styles.rarity, { color: RARITY_COLOR[current.rarity].dark }]}
            >
              {RARITY_LABEL[current.rarity].toUpperCase()}
              {current.foil ? '  ✦ FOIL' : ''}
            </Animated.Text>
            <AppText tone="soft" className="text-sm text-center" style={styles.hintLines}>
              Card {Math.min(topIndex + 1, cards.length)} of {cards.length} · drag to tilt · flick
              or tap for next
            </AppText>
          </>
        )}
        {phase === 'done' && (
          // Fades in as the last card lands, so the buttons don't compete with the deal.
          <Animated.View
            style={styles.actions}
            entering={entrance(FadeIn.delay(reduceMotion ? 0 : DEAL_DELAY_MS + dealMs - 120).duration(200))}
          >
            {news && (
              <View style={styles.progress} testID="pack-set-progress">
                {completeBurst && (
                  <View style={styles.progressBurst} pointerEvents="none">
                    <ChipBurst t={completeClock} width={260} height={120} palette={CONFETTI} count={22} />
                  </View>
                )}
                <AppText weight="heavy" tone={news.completed ? 'accent' : 'ink'} className="text-base">
                  {news.completed ? `${set.name} complete!` : set.name}
                </AppText>
                <AppText tone="soft" className="text-sm">
                  {news.after}/{news.total} collected
                  {news.after > news.before ? ` · +${news.after - news.before} new` : ''}
                </AppText>
              </View>
            )}
            {news && <PackPityMeter pity={news.pity} delayMs={pityDelayMs} testID="pack-pity-meter" />}
            {!onOpenAnother && nextPackSteps !== undefined && nextPackSteps > 0 && (
              <AppText tone="soft" className="text-sm text-center" testID="pack-next-steps">
                About {formatNumber(nextPackSteps)} more steps to your next pack
              </AppText>
            )}
            {onOpenAnother && (
              // Secondary on purpose: placing the pulls is the main next step, spending again is optional.
              <PillButton
                label="Open another"
                variant="outline"
                price={anotherPrice}
                icon="refresh-cw"
                onPress={onOpenAnother}
                testID="open-another"
              />
            )}
            <PillButton label="Go to my city" icon="check" onPress={onDone} testID="pack-done" />
          </Animated.View>
        )}
      </View>
    </View>
  );
});

/**
 * A finger-sized guide that glides along the tear line, left to right, when a
 * sealed pack sits untouched for a few seconds: the tear is a gesture with no
 * button, so a new player needs to see where and which way. Gone as soon as a
 * tear starts.
 */
function TearGuide({ width, y, progress }: { width: number; y: number; progress: SharedValue<number> }) {
  const reduceMotion = useReducedMotion();
  const shown = useSharedValue(0);
  const t = useSharedValue(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      shown.set(withTiming(1, { duration: 300 }));
      if (!reduceMotion) {
        t.set(
          withRepeat(
            withSequence(
              withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.cubic) }),
              withDelay(450, withTiming(0, { duration: 0 })),
            ),
            -1,
            false,
          ),
        );
      }
    }, TEAR_HINT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [shown, t, reduceMotion]);
  const style = useAnimatedStyle(() => {
    const travel = reduceMotion ? 0.5 : t.value;
    // Fades in and out at the ends of each glide; hidden once the player starts tearing.
    const ends = reduceMotion ? 1 : Math.min(1, Math.sin(Math.PI * travel) * 2.2);
    return {
      opacity: shown.value * ends * (progress.value > 0.02 ? 0 : 1),
      transform: [{ translateX: 8 + travel * (width - 60) }, { translateY: y - 22 }],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.tearGuide, style]} testID="tear-guide">
      <Feather name="arrow-right" size={20} color={colors.accent.DEFAULT} />
    </Animated.View>
  );
}

/**
 * Above a sealed pack whose guarantee is due: what this pack is sure to hold. It rides with the
 * pack (so it waits for the wrapper art with it, #115) and steps aside once a tear starts.
 */
function GuaranteedChip({
  guarantee,
  width,
  progress,
}: {
  guarantee: 'legendary' | 'epic';
  width: number;
  progress: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: withTiming(progress.value > 0.02 ? 0 : 1, { duration: 150 }),
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.guaranteed, { width }, style]}>
      <GlowTag variant={`guaranteed-${guarantee}`} testID="pack-guaranteed" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  packBack: {
    position: 'absolute',
    backgroundColor: '#B9C9C2',
    borderTopWidth: 2,
    borderColor: '#E3EFEA',
    borderRadius: 4,
  },
  hud: {
    position: 'absolute',
    left: 24,
    right: 24,
    alignItems: 'center',
    minHeight: 64,
    justifyContent: 'flex-end',
  },
  hintLines: {
    lineHeight: 21,
  },
  newChip: {
    position: 'absolute',
    backgroundColor: colors.accent.DEFAULT,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 2,
    borderColor: colors.card,
  },
  progress: {
    alignItems: 'center',
    marginBottom: 4,
  },
  progressBurst: {
    position: 'absolute',
    top: -40,
    width: 260,
    height: 120,
    alignSelf: 'center',
  },
  guaranteed: {
    position: 'absolute',
    top: -36,
    left: 0,
    alignItems: 'center',
  },
  tearGuide: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    ...cardShadow,
  },
  rarity: {
    fontFamily: fonts.heavy,
    fontSize: 16,
    letterSpacing: 2,
    marginBottom: 4,
  },
  actions: {
    alignSelf: 'stretch',
    gap: 10,
  },
});

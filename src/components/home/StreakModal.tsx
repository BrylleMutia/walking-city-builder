import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, ScrollView, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';

import { pickCheer } from '../../data/cheers';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import { STOPS, STREAK, streakCard, streakCardDue, trailAt, type StreakCard } from '../../logic/streakRewards';
import { walletPlace } from '../../logic/walletPlace';
import { goalCelebrationDue } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { REDUCE_MOTION, SPRING } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { PackWood, type Payout } from '../card/PackWood';
import { AppText } from '../ui/AppText';
import { CardForest, REWARD_CARD } from '../ui/CardForest';
import { Card, PillButton, formatNumber } from '../ui/kit';
import { measureWallet, type WalletLook } from '../ui/WalletSpot';
import { Campfire } from './Campfire';
import { StreakTrail, type ViewRef } from './StreakTrail';

/** The card has settled (SPRING.settle) and the bar has been seen where it was. */
const FILL_DELAY_MS = 450;
const RISE_MS = 300;
/** One day further, or all the way from the last reward to this one. */
const DAY_MS = 500;
const REWARD_MS = 1000;
/** From the stop's check to its Wood: the chime has mostly rung out. */
const PAYOUT_WAIT_MS = 900;
const CLOSE_MS = 160;

/** Every third stop ends a trail: a bigger win. */
const payoutRarity = (card: StreakCard) => ((card.paidStop ?? 0) % (STREAK.every * STOPS) === 0 ? 'epic' : 'rare');

/**
 * The streak and its next rewards: once a day after "Daily goal reached!", and whenever the
 * server paid a reward this phone hasn't shown. When it's due: `logic/streakRewards.ts`.
 */
export function StreakModal() {
  const { due, covered, markStreakShown } = useGameStore(
    useShallow((s) => ({
      due: streakCardDue(s),
      covered: s.showHaul || goalCelebrationDue(s, s.goalCelebratedDay),
      markStreakShown: s.markStreakShown,
    })),
  );
  // Kept from the moment it opens: coming back to the app reconnects, which would hide
  // the card and play it again.
  const [shown, setShown] = useState<{ card: StreakCard; balance: number } | null>(null);
  if (due && !shown) {
    const s = useGameStore.getState();
    const card = streakCard(s);
    if (card) setShown({ card, balance: s.balance });
  }
  const close = () => {
    if (shown) markStreakShown(shown.card);
    setShown(null);
  };
  return (
    <StreakPopup
      shown={covered ? null : shown}
      // From here on the screen's own pill shows the Wood too, behind the one being paid into.
      onPay={() => shown && markStreakShown(shown.card)}
      onClose={close}
    />
  );
}

/** The popup itself; `shown` null is closed. Also opened by the UI components page. */
export function StreakPopup({
  shown,
  onPay,
  onClose,
}: {
  /** `balance` already holds the card's Wood. */
  shown: { card: StreakCard; balance: number } | null;
  /** The Wood leaves for the pill. */
  onPay?: () => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={!!shown} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      {shown && <StreakBody {...shown} onPay={onPay} onClose={onClose} />}
    </Modal>
  );
}

function StreakBody({
  card,
  balance,
  onPay,
  onClose,
}: {
  card: StreakCard;
  balance: number;
  onPay?: () => void;
  onClose: () => void;
}) {
  const [cheer] = useState(() => pickCheer());
  const closing = useRef(false);
  // Dims the screen together with the card, so a slow start doesn't leave it dark and empty.
  // Here, not beside the Modal: kept there, it would still be dark when the next card opens.
  const scrim = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const enter = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const forest = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const forestDrawn = useSharedValue(0);
  const fireDrawn = useSharedValue(0);
  const at = useSharedValue(trailAt(card, REDUCE_MOTION ? card.to : card.from));
  const earned = useSharedValue(REDUCE_MOTION ? 1 : 0);
  const [entered, setEntered] = useState(REDUCE_MOTION);
  const [filled, setFilled] = useState(REDUCE_MOTION);
  /** The whole window: the logs fly in it, over the card, to where the Wood pill sits in it. */
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [wallet, setWallet] = useState<{ top: number; right: number; look: WalletLook } | null>(null);
  const boxRef = useRef<ViewRef>(null);
  const paidRef = useRef<ViewRef>(null);
  const [payout, setPayout] = useState<Payout | null>(null);
  /** PackWood stops a payout once this isn't the payout's index: closing cuts it in the same frame. */
  const top = useSharedValue(0);
  const [paidOut, setPaidOut] = useState(false);
  const { width: windowWidth } = useWindowDimensions();
  const { top: statusBar } = useSafeAreaInsets();

  const pays = card.wood > 0;
  useEffect(() => {
    if (!pays) return;
    let gone = false;
    measureWallet((pill, look) => {
      if (gone) return;
      const { onScreen, ...place } = walletPlace(pill, windowWidth, statusBar);
      setWallet({ ...place, look: onScreen ? look : { compact: true } });
    });
    return () => {
      gone = true;
    };
  }, [pays, windowWidth, statusBar]);

  const onBoxLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox({ width, height });
  }, []);
  const onPillLayout = useCallback((e: LayoutChangeEvent) => {
    const { x, y } = e.nativeEvent.layout;
    setOrigin({ x, y });
  }, []);

  // On Android the forest and the fire can reach the screen well after the card (#115).
  useAnimatedReaction(
    () => forestDrawn.value === 1 && fireDrawn.value === 1,
    (now, before) => {
      if (now && !before) scheduleOnRN(setEntered, true);
    },
  );

  useEffect(() => {
    if (REDUCE_MOTION) return;
    if (!entered) return;
    scrim.set(withTiming(1, { duration: 200 }));
    enter.set(withSpring(1, SPRING.settle));
    forest.set(withTiming(1, { duration: RISE_MS, easing: Easing.out(Easing.cubic) }));
    haptic.light();
    at.set(
      withDelay(
        FILL_DELAY_MS,
        withTiming(
          trailAt(card, card.to),
          { duration: card.wood ? REWARD_MS : DAY_MS, easing: Easing.inOut(Easing.quad) },
          (done) => {
            if (!done) return;
            earned.set(withTiming(1, { duration: 200 }));
            scheduleOnRN(setFilled, true);
          },
        ),
      ),
    );
    return () => cancelAnimation(at);
  }, [entered, card, scrim, enter, forest, at, earned]);

  // A sound's first load holds the JS thread: done while the bar still fills, not on the beat.
  useEffect(() => {
    if (entered && card.wood) return sound.preparePack(['reveal-epic', `payout-${payoutRarity(card)}`]);
  }, [entered, card]);

  const onPayRef = useRef(onPay);
  useEffect(() => {
    onPayRef.current = onPay;
  }, [onPay]);

  useEffect(() => {
    if (!filled || closing.current) return;
    if (!card.wood) {
      haptic.tick();
      sound.pityTick();
      return;
    }
    haptic.success();
    sound.celebrate();
    AccessibilityInfo.announceForAccessibility(`You earned ${formatNumber(card.wood)} Wood`);
    const leaves = setTimeout(() => {
      // Measured now: large text can have scrolled the stop away from where it was laid out.
      boxRef.current?.measureInWindow((boxX, boxY) => {
        paidRef.current?.measureInWindow((x, y, w, h) => {
          if (closing.current) return;
          onPayRef.current?.();
          setPayout({
            rarity: payoutRarity(card),
            wood: card.wood,
            from: { x: x - boxX + w / 2, y: y - boxY + h / 2 },
            index: 0,
            top,
          });
        });
      });
    }, PAYOUT_WAIT_MS);
    return () => clearTimeout(leaves);
  }, [filled, card, top]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    top.set(-1);
    sound.stopPayout();
    // The pill leaves with the whole amount, also when the logs were still flying.
    setPayout(null);
    setPaidOut(true);
    scrim.set(withTiming(0, { duration: CLOSE_MS }));
    enter.set(
      withTiming(0, { duration: CLOSE_MS, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(onClose);
      }),
    );
  };

  const cardStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, enter.value * 1.5),
    transform: REDUCE_MOTION ? [] : [{ scale: 0.85 + 0.15 * enter.value }, { translateY: (1 - enter.value) * 24 }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));
  const earnedStyle = useAnimatedStyle(() => ({ opacity: earned.value }));

  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrimStyle]} />
      <View className="flex-1 items-center justify-center py-10" style={{ paddingHorizontal: REWARD_CARD.screenPad }}>
        {/* Android still taps a view at opacity 0: a stray tap would close the popup before it was seen. */}
        <Animated.View
          pointerEvents={entered ? 'auto' : 'none'}
          style={[{ width: '100%', maxWidth: REWARD_CARD.maxWidth, maxHeight: '100%' }, cardStyle]}
        >
          <Card
            className="items-center px-6 pb-6"
            style={{ paddingTop: REWARD_CARD.padTop, maxHeight: '100%' }}
            testID="streak-card"
          >
            <CardForest rise={forest} drawn={forestDrawn} />
            <Campfire width={REWARD_CARD.headerW} height={REWARD_CARD.headerH} drawn={fireDrawn} />
            {/* Scrolls only when large text makes the card taller than the screen: the button always stays in view. */}
            <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
              <AppText weight="heavy" className="text-2xl text-center" accessible accessibilityRole="header">
                {card.title}
              </AppText>
              <AppText tone="soft" className="text-base text-center mt-1" accessible>
                {card.next}
              </AppText>
              {pays && (
                <Animated.View style={earnedStyle}>
                  <AppText weight="strong" tone="primary" className="text-base text-center mt-3" accessible={filled}>
                    You earned {formatNumber(card.wood)} Wood.
                  </AppText>
                </Animated.View>
              )}
              <StreakTrail card={card} at={at} paidRef={paidRef} />
            </ScrollView>
            <PillButton label={cheer} onPress={close} testID="streak-close" style={{ alignSelf: 'stretch' }} />
          </Card>
        </Animated.View>
      </View>
      {/* The screen's own Wood pill is under the dimming, so this one lies exactly on top of it.
          Silent: "You earned 55 Wood" has been announced. */}
      {pays && (
        <Animated.View
          ref={boxRef}
          collapsable={false}
          style={[StyleSheet.absoluteFill, scrimStyle]}
          onLayout={onBoxLayout}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {wallet && (
            <View className="absolute" style={{ top: wallet.top, right: wallet.right }} onLayout={onPillLayout}>
              <PackWood
                balance={paidOut ? balance : Math.max(0, balance - card.wood)}
                payout={payout}
                hasFoil
                origin={origin}
                width={box.width}
                height={box.height}
                {...wallet.look}
              />
            </View>
          )}
        </Animated.View>
      )}
    </>
  );
}

/** The card's own padding (`px-6`). */
const CARD_PAD = 21;

const styles = StyleSheet.create({
  // As wide as the card: a scroll view cuts off what leaves it, and the last stop's chips fly past the text's edge.
  scroll: { alignSelf: 'stretch', flexGrow: 0, flexShrink: 1, marginHorizontal: -CARD_PAD },
  content: { alignItems: 'center', paddingHorizontal: CARD_PAD, paddingBottom: 20 },
});

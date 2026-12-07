import {
  Easing,
  FadeIn,
  FadeInDown,
  Keyframe,
  LinearTransition,
  useReducedMotion,
} from 'react-native-reanimated';

/**
 * How things move, in one place (like tokens.ts for colour). The rule: a hint
 * of life, never a wobble. Springs are given as `{ dampingRatio, duration }`,
 * so the number says how bouncy it is: 1 = no overshoot, 0.7 ≈ one ~5%
 * overshoot that settles in a single move. (Before this, components picked
 * their own stiffness/damping and many overshot 20–45%.)
 *
 * Exceptions, on purpose: the pack opening's physics (BoosterPack, CardStack,
 * effects/tilt, the reveal ladder) and the city camera, which follow the
 * finger and fling velocity; and motion that *means* something (the bell's
 * ring, the OTP error shake).
 */
export const SPRING = {
  /** Finger down on anything tappable: quick, no overshoot. */
  press: { dampingRatio: 0.85, duration: 200 },
  /** Finger up: back to size with one small settle. */
  release: { dampingRatio: 0.7, duration: 380 },
  /** Something appears or gets selected: badges, chips, a building growing, a popup's icon. */
  pop: { dampingRatio: 0.7, duration: 420 },
  /** Panels, lifts, sliders and layout: no visible overshoot. */
  settle: { dampingRatio: 0.9, duration: 420 },
} as const;

const EASE_OUT = Easing.out(Easing.cubic);

// Reanimated reads the system setting once, when JS starts, and
// `useReducedMotion` only returns that constant (no state, no subscription),
// so reading it outside a component is safe and gives the same answer.
// eslint-disable-next-line react-hooks/rules-of-hooks
export const REDUCE_MOTION = useReducedMotion();

/**
 * Wrap every `entering` animation in this (the builders below already are).
 * With reduced motion on it gives no entering animation at all, so the view
 * mounts in its final state.
 *
 * Why not let Reanimated handle it: under reduced motion an entrance ends in
 * its first frame, and the view was inserted at opacity 0 to wait for it. On
 * Android that one frame is dropped when it lands before the view is mounted
 * (the JS-thread mount can trail the UI thread), and nothing writes the final
 * style afterwards, so the view stays invisible (#76: a blank welcome card, no
 * City hint). With motion on, later frames repair a dropped first one.
 */
export const entrance = <T>(animation: T): T | undefined =>
  REDUCE_MOTION ? undefined : animation;

// Entrances are factories, not shared constants: Reanimated's builder methods
// (.delay, .duration) change the instance they're called on, so a shared
// `POP_IN.delay(…)` in one component would delay every other one too.

/**
 * A small thing arrives (a chip, an icon, a toast): fades in from 90% size with
 * a 3% swell. Never from zero: a zoom from nothing reads as a bounce even when
 * the spring is calm.
 */
export const popIn = (delay = 0) =>
  entrance(
    new Keyframe({
      0: { opacity: 0, transform: [{ scale: 0.9 }] },
      60: { opacity: 1, transform: [{ scale: 1.03 }], easing: EASE_OUT },
      100: { opacity: 1, transform: [{ scale: 1 }], easing: Easing.inOut(Easing.quad) },
    })
      .duration(260)
      .delay(delay),
  );

/** A card or hint bubble rises into place. */
export const riseIn = (delay = 0) =>
  entrance(FadeInDown.duration(240).easing(EASE_OUT).delay(delay));

/** A plain fade, for things that shouldn't move or scale. */
export const fadeIn = (delay = 0) => entrance(FadeIn.duration(180).delay(delay));

/** Size and position changes of laid-out views (cards growing, rows reflowing). Never call its builder methods. */
export const LAYOUT = LinearTransition.duration(220).easing(EASE_OUT);

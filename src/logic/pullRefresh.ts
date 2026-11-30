/**
 * Pull-to-refresh maths (components/ui/PullToRefresh), as pure worklet-safe
 * functions of the finger's travel so they can run on the UI thread and be
 * unit-tested.
 *
 * The pull is deliberately long: about twice the native RefreshControl's, so a
 * normal scroll or a flick at the top of a page never refreshes by accident.
 */

/** Finger travel (dp) past the top that arms a refresh. */
export const PULL_TRIGGER = 140;
/** How far the content can ever move: the rubber band approaches this, never reaches it. */
export const PULL_MAX = 150;
/** Where the content rests while the refresh runs (room for the indicator). */
export const PULL_REST = 64;
/** The log spins at least this long, so a fast refresh doesn't just flash. */
export const MIN_SPIN_MS = 600;

/**
 * Content offset for a finger travel: 1:1 at first, then stiffer the further
 * it goes (rubber band). At the trigger it has moved ~90 dp.
 */
export function pullOffset(travel: number): number {
  'worklet';
  if (travel <= 0) return 0;
  return PULL_MAX * (1 - Math.exp(-travel / PULL_MAX));
}

/** 0..1 toward arming; drives the indicator's ring. */
export function pullProgress(travel: number): number {
  'worklet';
  return Math.min(1, Math.max(0, travel / PULL_TRIGGER));
}

/** Far enough that letting go refreshes. */
export function isArmed(travel: number): boolean {
  'worklet';
  return travel >= PULL_TRIGGER;
}

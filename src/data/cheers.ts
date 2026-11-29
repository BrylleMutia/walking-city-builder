/**
 * Labels for the button that closes a reward popup (Wood found, daily goal).
 * One is picked per opening, so the same moment doesn't read the same way every
 * day. Each one is short, upbeat and says "carry on", never "close".
 */
export const CHEERS = [
  'Awesome!',
  'Let’s go!',
  'Keep it up!',
  'Sweet!',
  'Woohoo!',
  'Great walk!',
  'On to the next!',
  'Love it!',
  'Keep walking!',
  'Way to go!',
] as const;

/** A random cheer; pass `random` in tests for a fixed pick. */
export function pickCheer(random: () => number = Math.random): string {
  return CHEERS[Math.min(CHEERS.length - 1, Math.floor(random() * CHEERS.length))];
}

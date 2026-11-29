import tokens from './tokens.json';

/**
 * Design tokens for code that can't use Tailwind class names (Skia drawings,
 * navigation options, animated styles). `tailwind.config.js` reads the same
 * JSON file, so a colour is only ever defined once.
 */
export const colors = tokens.colors;
export const radius = tokens.radius;
export const fonts = tokens.fonts;

/**
 * The default shadow for every floating white surface (cards, pills, inputs, popovers, toasts).
 * Subtle on purpose: a light green-tinted lift, not a grey halo. See DESIGN.md → Elevation.
 *
 * `boxShadow` only: it blurs and tints the same on Android and iOS. Don't add
 * `elevation` / `shadowOpacity`: Android ignores opacity and radius and draws a fixed,
 * much heavier grey shadow from `elevation`.
 */
export const cardShadow = {
  boxShadow: '0px 3px 12px rgba(27, 122, 90, 0.08)',
} as const;

/** `cardShadow` for surfaces pinned to the bottom edge (the tab bar): it casts upwards. */
export const barShadow = {
  boxShadow: '0px -3px 12px rgba(27, 122, 90, 0.06)',
} as const;

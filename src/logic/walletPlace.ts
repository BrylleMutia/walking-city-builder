export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** `px-6` and the 12 dp every screen leaves above its header. */
const SIDE = 21;
const ABOVE = 12;

/**
 * Where the Wood pill sits in the top right corner, from the window's top and right edge
 * (the pill grows to the left with its number). `pill` is the open screen's own one, or
 * null; one that has scrolled under the status bar doesn't count.
 */
export function walletPlace(
  pill: Box | null,
  windowWidth: number,
  statusBar: number,
): { top: number; right: number; onScreen: boolean } {
  if (pill && pill.w > 0 && pill.h > 0 && pill.y >= statusBar) {
    return { top: pill.y, right: windowWidth - pill.x - pill.w, onScreen: true };
  }
  return { top: statusBar + ABOVE, right: SIDE, onScreen: false };
}

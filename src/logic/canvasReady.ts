/**
 * When a Skia canvas counts as drawn (#115). Two things must have happened, and
 * native views mount before either:
 * - its drawing reached the native view: Skia records it on the JS thread, which
 *   on a busy new screen (the pack screen) can take ~1.5 s after mount;
 * - its Android surface exists: the native view reports a size of 0×0 until then.
 * The next draw then lands within a frame or two.
 */

/** Frames to wait once both are there, so the first frame is on screen. */
export const CANVAS_READY_FRAMES = 2;
/** Shown anyway after this long, so a canvas that never reports ready can't hide its screen. */
export const CANVAS_READY_FALLBACK_MS = 4000;

/**
 * One frame's check. `sizedFrames` counts the frames in a row the canvas has
 * been recorded and had a surface (pass the previous result back in, starting at 0).
 */
export function canvasReadyStep(
  sizedFrames: number,
  recorded: boolean,
  surfaceWidth: number,
  elapsedMs: number,
): { sizedFrames: number; ready: boolean } {
  'worklet';
  const frames = recorded && surfaceWidth > 0 ? sizedFrames + 1 : 0;
  return { sizedFrames: frames, ready: frames > CANVAS_READY_FRAMES || elapsedMs >= CANVAS_READY_FALLBACK_MS };
}

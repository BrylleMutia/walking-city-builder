import type { CanvasRef } from '@shopify/react-native-skia';
import { useCallback, useEffect, useLayoutEffect, type RefObject } from 'react';
import { useAnimatedReaction, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { canvasReadyStep } from '../../logic/canvasReady';

/** Skia's view API, installed on the global object by its native module (not exported by the package). */
interface SkiaViewSize {
  size: (nativeId: number) => { width: number; height: number };
}
const viewApi = (globalThis as unknown as { SkiaViewApi?: SkiaViewSize }).SkiaViewApi;

/**
 * Sets `drawn` to 1 once the canvas behind `ref` has its first frame on screen
 * (see logic/canvasReady), so native views that belong with its art can wait
 * for it instead of showing on their own (#115). Render the returned
 * `recorded` value's `<CanvasRecorded>` inside that canvas. Checks once per
 * frame on the UI thread, then stops.
 */
export function useCanvasReady(ref: RefObject<CanvasRef | null>, drawn: SharedValue<number>) {
  const nativeId = useSharedValue(-1);
  const recorded = useSharedValue(0);
  const sizedFrames = useSharedValue(0);

  const check = useFrameCallback((frame) => {
    'worklet';
    if (drawn.value === 1) return;
    const id = nativeId.value;
    const width = id >= 0 && viewApi ? viewApi.size(id).width : 0;
    const step = canvasReadyStep(sizedFrames.value, recorded.value === 1, width, frame.timeSinceFirstFrame);
    sizedFrames.set(step.sizedFrames);
    if (step.ready) drawn.set(1);
  });
  const stop = useCallback(() => check.setActive(false), [check]);
  useAnimatedReaction(
    () => drawn.value,
    (now, before) => {
      if (now === 1 && before !== 1) scheduleOnRN(stop);
    },
  );

  useEffect(() => {
    nativeId.set(ref.current?.getNativeId() ?? -1);
  }, [ref, nativeId]);

  return recorded;
}

/**
 * Goes inside a Skia `<Canvas>` and draws nothing. Skia sends a canvas's drawing
 * to the native view when its own React tree commits, just before that tree's
 * layout effects run, so this one firing means the drawing has been handed over.
 */
export function CanvasRecorded({ recorded }: { recorded: SharedValue<number> }) {
  useLayoutEffect(() => {
    recorded.set(1);
  }, [recorded]);
  return null;
}

import { Canvas, type CanvasRef } from '@shopify/react-native-skia';
import React, { memo, useMemo, useRef } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { colors } from '../../theme/tokens';
import { CanvasRecorded, useCanvasReady } from '../effects/useCanvasReady';
import { PineBackdrop, pineRows } from './PineScene';

/** The box a walking reward (the Wood popup, the daily goal, the streak) lays its card out in, in dp. */
export const REWARD_CARD = {
  maxWidth: 360,
  /** Room beside the card on a narrow phone. The same as `px-6`: NativeWind's rem is 14, not 16. */
  screenPad: 21,
  padTop: 14,
  /** What the card celebrates, above its title: the burst, with the log or the ring in its middle. */
  headerW: 240,
  headerH: 150,
} as const;

/** The forest ends where the title begins, so no text stands on trees. The log or ring sits on its moon. */
const SCENE_H = REWARD_CARD.padTop + REWARD_CARD.headerH;
const MOON_Y = REWARD_CARD.padTop + REWARD_CARD.headerH / 2;

/**
 * The pine forest at the top of a card that rewards walking, laid out with `REWARD_CARD`.
 * Never on a question or a warning (DESIGN.md §8 "Woodland").
 */
export const CardForest = memo(function CardForest({
  rise,
  drawn,
}: {
  /** 0..1: the trees rise into place. */
  rise: SharedValue<number>;
  /** Set to 1 once the scene is on screen: on Android that can be well after the card is (#115). */
  drawn: SharedValue<number>;
}) {
  const canvas = useRef<CanvasRef>(null);
  // From the screen, not `onLayout`: measuring first would mount the canvas a render late.
  const width = Math.min(REWARD_CARD.maxWidth, useWindowDimensions().width - REWARD_CARD.screenPad * 2);
  const rows = useMemo(() => pineRows(width), [width]);
  const recorded = useCanvasReady(canvas, drawn);
  return (
    <View
      className="absolute left-0 right-0 top-0 rounded-t-card overflow-hidden"
      style={{ height: SCENE_H }}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Canvas ref={canvas} style={StyleSheet.absoluteFill}>
        <PineBackdrop
          width={width}
          height={SCENE_H}
          rows={rows}
          moonY={MOON_Y}
          moonR={62}
          clearR={47}
          dy={16}
          rise={rise}
          fadeTo={colors.card}
        />
        <CanvasRecorded recorded={recorded} />
      </Canvas>
    </View>
  );
});

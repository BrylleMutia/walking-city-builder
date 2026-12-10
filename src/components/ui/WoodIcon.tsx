import { Canvas, Group, ImageSVG, Skia, useCanvasRef, type SkSVG } from '@shopify/react-native-skia';
import React, { memo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { CanvasRecorded, useCanvasReady } from '../effects/useCanvasReady';
import { LOG_SVG_MARKUP, LOG_SVG_SIZE } from './logSvg';

let logSvg: SkSVG | null | undefined;

/** Parsed once per app run and shared by every icon, so the first recording already has the log (#117). */
function getLogSvg() {
  if (logSvg === undefined) logSvg = Skia.SVG.MakeFromString(LOG_SVG_MARKUP);
  return logSvg;
}

/** The log, for inside a Canvas. ImageSVG doesn't rescale the file's viewBox (see HomeHeroArt), so it's drawn at native size inside a scaled Group. */
function LogDrawing({ size }: { size: number }) {
  const svg = getLogSvg();
  if (!svg) return null;
  return (
    <Group transform={[{ scale: size / LOG_SVG_SIZE }]}>
      <ImageSVG svg={svg} x={0} y={0} width={LOG_SVG_SIZE} height={LOG_SVG_SIZE} />
    </Group>
  );
}

/** The Wood currency icon, drawn by Skia. */
export const WoodIcon = memo(function WoodIcon({ size = 24, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Canvas style={[{ width: size, height: size }, style]}>
      <LogDrawing size={size} />
    </Canvas>
  );
});

const CHIP_BG = { soft: 'bg-accent-soft', card: 'bg-card' } as const;

/**
 * The log on its round 24 dp chip (balance pill, prices). The chip is a native
 * view and would show at once, empty, while Skia's drawing of the log is still
 * on its way (AGENTS.md §8), so both stay at opacity 0 until the canvas has
 * drawn. The box is laid out from the first frame: nothing next to it moves.
 * Opacity just switches, no entering animation, so reduced motion can't leave
 * it hidden (#76).
 */
export const WoodChip = memo(function WoodChip({
  tone = 'soft',
  size = 20,
  className = '',
}: {
  /** `soft`: peach, on white. `card`: white, on orange (PriceTag). */
  tone?: keyof typeof CHIP_BG;
  size?: number;
  /** Spacing only (e.g. `mr-1.5`); the chip's size and colour are fixed. */
  className?: string;
}) {
  const canvas = useCanvasRef();
  const drawn = useSharedValue(0);
  const recorded = useCanvasReady(canvas, drawn);
  const shown = useAnimatedStyle(() => ({ opacity: drawn.value }));
  return (
    <Animated.View style={shown}>
      <View className={`w-6 h-6 rounded-full items-center justify-center ${CHIP_BG[tone]} ${className}`}>
        <Canvas ref={canvas} style={{ width: size, height: size }}>
          <LogDrawing size={size} />
          <CanvasRecorded recorded={recorded} />
        </Canvas>
      </View>
    </Animated.View>
  );
});

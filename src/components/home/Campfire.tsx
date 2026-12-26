import { Canvas, Circle, Group, Path, RoundedRect, useClock, usePathValue, type CanvasRef } from '@shopify/react-native-skia';
import React, { memo, useRef } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import { FLAMES, SPARKS, STILL_S, flameOutline, sparkAt, type Flame } from '../../logic/campfire';
import { REDUCE_MOTION } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { CanvasRecorded, useCanvasReady } from '../effects/useCanvasReady';

const LOG = { length: 74, thick: 14, tilt: 0.26 };
/** Where the logs cross, in the canvas: the fire's middle then sits on the card's moon. */
const CROSS_Y = 105;

/** Two crossed Wood logs with a fire on top and in front of them: the streak that keeps burning. */
export const Campfire = memo(function Campfire({
  width,
  height,
  drawn,
}: {
  width: number;
  height: number;
  /** Set to 1 once the fire is on screen. */
  drawn: SharedValue<number>;
}) {
  const canvas = useRef<CanvasRef>(null);
  const recorded = useCanvasReady(canvas, drawn);
  // Ticks only while the card is open: it unmounts with it.
  const clock = useClock();
  return (
    <Canvas ref={canvas} style={{ width, height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Group transform={[{ translateX: width / 2 }, { translateY: CROSS_Y }]}>
        <Log flip />
        <Log />
        <Flames flames={FLAMES.outer} color={colors.accent.dark} clock={clock} />
        <Flames flames={FLAMES.middle} color={colors.accent.DEFAULT} clock={clock} />
        <Flames flames={FLAMES.inner} color={colors.sun} clock={clock} />
        <Flames flames={FLAMES.core} color={colors.butter.DEFAULT} clock={clock} />
        <Sparks clock={clock} />
      </Group>
      <CanvasRecorded recorded={recorded} />
    </Canvas>
  );
});

/** Lies slanted, its cut end up in front; `flip` mirrors it. */
function Log({ flip }: { flip?: boolean }) {
  const { length, thick, tilt } = LOG;
  const cut = length / 2 - thick / 2;
  return (
    <Group transform={[{ scaleX: flip ? -1 : 1 }, { rotate: tilt }]}>
      <RoundedRect x={-length / 2} y={-thick / 2} width={length} height={thick} r={thick / 2} color={colors.wood.DEFAULT} />
      <RoundedRect
        x={-length / 2}
        y={-thick / 2}
        width={length}
        height={thick}
        r={thick / 2}
        color={colors.wood.dark}
        style="stroke"
        strokeWidth={1.6}
      />
      <RoundedRect x={-30} y={-2} width={9} height={1.8} r={0.9} color={colors.wood.grain} />
      <Circle cx={cut} cy={0} r={5.2} color={colors.wood.light} />
      <Circle cx={cut} cy={0} r={2.2} color={colors.wood.grain} style="stroke" strokeWidth={1.1} />
    </Group>
  );
}

/** All flames of one colour as one path. */
function Flames({ flames, color, clock }: { flames: readonly Flame[]; color: string; clock: SharedValue<number> }) {
  const path = usePathValue((b) => {
    'worklet';
    const t = REDUCE_MOTION ? STILL_S : clock.value / 1000;
    for (const f of flames) {
      const o = flameOutline(f, t);
      b.moveTo(o[0], o[1]);
      b.cubicTo(o[2], o[3], o[4], o[5], o[6], o[7]);
      b.quadTo(o[8], o[9], o[10], o[11]);
      b.quadTo(o[12], o[13], o[14], o[15]);
      b.cubicTo(o[16], o[17], o[18], o[19], o[20], o[21]);
      b.close();
    }
  });
  return <Path path={path} color={color} />;
}

function Sparks({ clock }: { clock: SharedValue<number> }) {
  const path = usePathValue((b) => {
    'worklet';
    const t = REDUCE_MOTION ? STILL_S : clock.value / 1000;
    for (let i = 0; i < SPARKS; i++) {
      const s = sparkAt(i, t);
      if (s.r > 0.2) b.addCircle(s.x, s.y, s.r);
    }
  });
  return <Path path={path} color={colors.accent.DEFAULT} />;
}

import { Canvas, Path, Skia, type SkPath, type SkPathBuilder } from '@shopify/react-native-skia';
import React, { memo, useMemo } from 'react';

import { cellsOf, getItem } from '../../data/items';
import { RARITY_COLOR } from '../../data/rarity';
import type { Bounds, Placed } from '../../state/gameLogic';
import { colors } from '../../theme/tokens';

interface Props {
  /** null while the city's tiles aren't known on this phone: the lawn alone. */
  placed: readonly Placed[] | null;
  /** The city's lawn: a bigger one draws smaller lots in the same box. */
  bounds: Bounds;
  width: number;
  height: number;
}

/**
 * A city at a glance for the switcher: the lawn as a flat iso diamond, every
 * covered lot one colour (paths sandy, everything else by rarity). Lots are
 * merged into one Skia path per colour, so a full city is ~6 draw calls with no
 * item art: cheap enough for a whole list of cities.
 */
export const MiniMap = memo(function MiniMap({ placed, bounds: b, width, height }: Props) {
  const { lawn, layers } = useMemo(() => {
    // 2:1 iso: a w×h lawn is w + h half-tiles wide and (w + h) / 2 tall,
    // centred on its own middle (it may reach into negative lots).
    const span = b.w + b.h;
    const tw = Math.min(width / span, height / (span / 2));
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const ox = width / 2 - (cx - cy) * tw;
    const oy = (height - (span / 2) * tw) / 2 - ((b.x + b.y) * tw) / 2;
    const pt = (x: number, y: number) => [ox + (x - y) * tw, oy + ((x + y) * tw) / 2] as const;
    const diamond = (b: SkPathBuilder, x: number, y: number, w = 1, d = 1) => {
      b.moveTo(...pt(x, y)).lineTo(...pt(x + w, y)).lineTo(...pt(x + w, y + d)).lineTo(...pt(x, y + d)).close();
    };

    const lawnPath = Skia.PathBuilder.Make();
    diamond(lawnPath, b.x, b.y, b.w, b.h);

    const byColor = new Map<string, SkPathBuilder>();
    for (const p of placed ?? []) {
      const item = getItem(p.itemId);
      if (!item) continue;
      const color = item.kind === 'path' ? colors.butter.deep : RARITY_COLOR[item.rarity].main;
      let b = byColor.get(color);
      if (!b) byColor.set(color, (b = Skia.PathBuilder.Make()));
      for (const [dx, dy] of cellsOf(p.itemId)) diamond(b, p.x + dx, p.y + dy);
    }
    return {
      lawn: lawnPath.detach(),
      layers: [...byColor].map(([color, b]): [string, SkPath] => [color, b.detach()]),
    };
  }, [placed, b, width, height]);

  return (
    <Canvas style={{ width, height }}>
      <Path path={lawn} color={placed ? colors.mint.deep : colors.line} />
      {layers.map(([color, path]) => (
        <Path key={color} path={path} color={color} />
      ))}
    </Canvas>
  );
});

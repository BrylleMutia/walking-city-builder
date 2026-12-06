import React from 'react';
import { Modal, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import type { Bounds, Placed } from '../../state/gameLogic';
import { fadeIn, popIn } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { Card, PillButton, TextButton } from '../ui/kit';
import { MiniMap } from './MiniMap';

const MAP_W = 200;
const MAP_H = 118;

export interface ClearCityTarget {
  name: string;
  /** Lots its objects cover, for the message. */
  lots: number;
  /** Its tiles for the preview; null while this phone hasn't seen them. */
  tiles: readonly Placed[] | null;
  /** Its lawn, for the preview. */
  bounds: Bounds;
}

/**
 * "Clear <city>?": asks before taking everything off a city at once. A dialog
 * rather than the in-place DeleteButton because it undoes a whole town, and the
 * preview shows exactly which one. One filled button: the (red) confirm.
 */
export function ClearCityModal({
  target,
  busy,
  onConfirm,
  onCancel,
}: {
  target: ClearCityTarget | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const reduceMotion = useReducedMotion();
  // While the request runs, back and "Keep it" do nothing: the clear may already have landed.
  const cancel = () => {
    if (!busy) onCancel();
  };
  return (
    <Modal visible={target !== null} transparent animationType="fade" statusBarTranslucent onRequestClose={cancel}>
      <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: colors.scrim }}>
        {target && (
          <Animated.View entering={reduceMotion ? fadeIn() : popIn()} style={{ width: '100%', maxWidth: 360 }}>
            <Card className="items-center px-6 pt-6 pb-2" testID="clear-city-modal">
              <View
                className="rounded-tile bg-mint-soft items-center justify-center"
                style={{ width: MAP_W + 16, height: MAP_H + 16 }}
              >
                <MiniMap placed={target.tiles} bounds={target.bounds} width={MAP_W} height={MAP_H} />
              </View>
              <AppText weight="heavy" className="text-2xl text-center mt-5" numberOfLines={2}>
                {`Clear ${target.name}?`}
              </AppText>
              <AppText tone="soft" className="text-base text-center mt-2">
                {`Everything on its ${target.lots} built ${target.lots === 1 ? 'lot' : 'lots'} goes back to your inventory. Your cards stay yours, and you can build here again right away.`}
              </AppText>
              <PillButton
                label={busy ? 'Clearing…' : 'Clear city'}
                icon="rotate-ccw"
                variant="danger"
                disabled={busy}
                onPress={onConfirm}
                testID="clear-city-confirm"
                style={{ alignSelf: 'stretch', marginTop: 20 }}
              />
              <TextButton label="Keep it" onPress={cancel} testID="clear-city-cancel" />
            </Card>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

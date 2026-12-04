import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { useGameStore } from '../../state/useGameStore';
import { entrance } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { AppText } from './AppText';
import { Tap } from './Tap';

/** A normal launch connects in about a second: only a slow connect is worth mentioning. */
const CONNECTING_GRACE_MS = 1500;

/**
 * Says when the game server can't be reached, on the screens where it matters
 * (balances and buying). Hidden while online. Offline it explains what still
 * works, and a tap retries.
 */
export function ConnectionChip({ className = '' }: { className?: string }) {
  const cloud = useGameStore((s) => s.cloud);
  const connect = useGameStore((s) => s.connect);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (cloud !== 'connecting') return;
    const t = setTimeout(() => setSlow(true), CONNECTING_GRACE_MS);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [cloud]);

  if (cloud === 'online' || (cloud === 'connecting' && !slow)) return null;

  const offline = cloud !== 'connecting';
  const label =
    cloud === 'connecting'
      ? 'Connecting to your town…'
      : cloud === 'signin_disabled'
        ? 'Saving is unavailable right now. Steps still count.'
        : 'Offline. Steps still count; tap to retry.';

  return (
    <Animated.View entering={entrance(FadeIn.duration(200))} exiting={FadeOut.duration(150)} className={className}>
      <Tap
        onPress={offline ? () => void connect() : undefined}
        disabled={!offline}
        haptics="tick"
        testID="connection-chip"
        accessibilityLabel={label}
        className="flex-row items-center self-start bg-card rounded-full px-3 py-1.5 border border-line"
      >
        <Feather name={offline ? 'wifi-off' : 'loader'} size={13} color={colors.ink.soft} />
        <AppText weight="semi" tone="soft" className="text-xs ml-1.5">
          {label}
        </AppText>
      </Tap>
    </Animated.View>
  );
}

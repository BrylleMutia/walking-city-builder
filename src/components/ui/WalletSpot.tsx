import { useIsFocused } from 'expo-router';
import React, { useEffect, useRef, type ComponentRef } from 'react';
import { View } from 'react-native';

import type { Box } from '../../logic/walletPlace';

/** How the pill inside is drawn, for the copy the streak card puts on top of it. */
export interface WalletLook {
  compact?: boolean;
  canBuy?: boolean;
}

type Spot = { view: ComponentRef<typeof View> | null; look: WalletLook };
/** The open screen's pill; none on a screen without one. */
let open: Spot | null = null;

/**
 * Goes around the `WoodPill` in a screen's header, so the streak card can pay into it:
 * the card is a window of its own above the screen, and needs to know where the pill is.
 */
export function WalletSpot({ compact = false, canBuy = false, children }: WalletLook & { children: React.ReactNode }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const spot: Spot = { view: ref.current, look: { compact, canBuy } };
    open = spot;
    return () => {
      if (open === spot) open = null;
    };
  }, [focused, compact, canBuy]);
  return (
    <View ref={ref} collapsable={false}>
      {children}
    </View>
  );
}

/** Where the open screen's pill is on the screen, or null. */
export function measureWallet(found: (box: Box | null, look: WalletLook) => void) {
  const spot = open;
  if (!spot?.view) return found(null, { compact: true });
  // Not `measureInWindow`: on Android that counts from below the status bar.
  spot.view.measure((_x, _y, w, h, x, y) => found({ x, y, w, h }, spot.look));
}

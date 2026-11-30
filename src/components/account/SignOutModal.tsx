import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Modal, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { fadeIn, popIn } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { Card, PillButton, TextButton } from '../ui/kit';

/**
 * "Sign out?": asks before this phone forgets the account. A dialog, not the
 * in-place DeleteButton: nothing is deleted (the city stays saved to the
 * email), so a bin would say the wrong thing. One filled button: the confirm.
 */
export function SignOutModal({
  email,
  visible,
  busy,
  onConfirm,
  onCancel,
}: {
  email: string;
  visible: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const reduceMotion = useReducedMotion();
  // While it runs (sending queued changes first), back and Cancel do nothing.
  const cancel = () => {
    if (!busy) onCancel();
  };
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={cancel}>
      <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: colors.scrim }}>
        {visible && (
          <Animated.View entering={reduceMotion ? fadeIn() : popIn()} style={{ width: '100%', maxWidth: 360 }}>
            <Card className="items-center px-6 pt-6 pb-2" testID="sign-out-modal">
              <View className="w-14 h-14 rounded-full bg-mint-soft items-center justify-center">
                <Feather name="log-out" size={24} color={colors.primary.dark} />
              </View>
              <AppText weight="heavy" className="text-2xl text-center mt-4">
                Sign out?
              </AppText>
              <AppText tone="soft" className="text-base text-center mt-2">
                Your city stays saved to
              </AppText>
              {/* Its own line: inside the sentence a long address broke mid-word. */}
              <AppText weight="strong" className="text-base text-center" numberOfLines={1} ellipsizeMode="middle">
                {email}
              </AppText>
              <AppText tone="soft" className="text-base text-center mt-1">
                Sign in with it any time to pick up where you left off.
              </AppText>
              <PillButton
                label={busy ? 'Signing out…' : 'Sign out'}
                icon="log-out"
                disabled={busy}
                onPress={onConfirm}
                testID="sign-out-confirm"
                style={{ alignSelf: 'stretch', marginTop: 20 }}
              />
              <TextButton label="Cancel" onPress={cancel} testID="sign-out-cancel" />
            </Card>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

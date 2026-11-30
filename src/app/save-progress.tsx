import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';

import { SignOutModal } from '../components/account/SignOutModal';
import { SetupScreen } from '../components/onboarding/SetupScreen';
import { AppText } from '../components/ui/AppText';
import { TextButton, type FeatherName } from '../components/ui/kit';
import { Tap } from '../components/ui/Tap';
import { toast } from '../components/ui/toast';
import { haptic } from '../lib/haptics';
import { useGameStore } from '../state/useGameStore';
import { colors } from '../theme/tokens';

/**
 * Last onboarding step, and the "save your progress" reminder opened from
 * Profile. Email (6-digit code) is live; Apple and Google are still "Soon".
 * Skipping keeps the anonymous account the app already created. Guests can
 * also sign in to an account saved elsewhere (/account/sign-in).
 */
export default function SaveProgress() {
  const onboarded = useGameStore((s) => s.onboarded);
  const completeOnboarding = useGameStore((s) => s.completeOnboarding);
  const accountEmail = useGameStore((s) => s.accountEmail);
  // Opened from Profile (already playing) vs. as the last onboarding step.
  const [fromProfile] = useState(onboarded);
  const [finishing, setFinishing] = useState(false);
  const [askSignOut, setAskSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  // Finishing flips the route guards; go Home once the game routes exist again.
  useEffect(() => {
    if (finishing && onboarded) router.replace('/');
  }, [finishing, onboarded]);

  // Signing out turns `onboarded` off, which removes the game routes, but this
  // screen isn't guarded and would stay on top: go to the intro slides.
  useEffect(() => {
    if (!signedOut || onboarded) return;
    if (router.canDismiss()) router.dismissAll();
    router.replace('/onboarding');
  }, [signedOut, onboarded]);

  const signOut = async () => {
    setSigningOut(true);
    const result = await useGameStore.getState().signOut();
    setSigningOut(false);
    if (result === 'ok') {
      haptic.success();
      setAskSignOut(false);
      setSignedOut(true);
    } else if (result === 'unsynced') {
      haptic.warning();
      toast.warning('Some changes haven’t synced yet', {
        id: 'sign-out-unsynced',
        description: 'Connect to the internet, then sign out.',
      });
    } else {
      setAskSignOut(false);
    }
  };

  const finish = () => {
    if (fromProfile) {
      router.back();
      return;
    }
    setFinishing(true);
    completeOnboarding();
  };

  return (
    <SetupScreen
      scene="save"
      title={accountEmail ? 'Your city is safe' : 'Keep your city safe'}
      body={
        accountEmail
          ? 'Your steps, cards and city are saved to your email. Sign in with it on any phone to pick up where you left off.'
          : 'You’re playing as a guest, so your progress lives only on this phone. Save it to your email to keep it safe.'
      }
      testID="save-progress"
      backIcon={fromProfile ? 'x' : 'arrow-left'}
      // A text button, so the only filled button on the screen is "Continue with email".
      footer={<TextButton label={fromProfile ? 'Close' : 'Skip for now'} onPress={finish} testID="save-skip" />}
    >
      <Benefit icon="shield" text="Your steps, cards and city are saved to your email as well as this phone" />
      <Benefit icon="mail" text="We email you a code, so there’s no password to remember" />
      <Benefit icon="smartphone" text="Sign in on another phone with the same email" />

      <View className="mt-3">
        {accountEmail ? (
          <>
            <SavedEmail email={accountEmail} />
            {/* Email accounts only: a guest signed out could never get their city back. */}
            {fromProfile && (
              <View className="items-center mt-2">
                <TextButton label="Sign out" onPress={() => setAskSignOut(true)} testID="sign-out" />
              </View>
            )}
          </>
        ) : (
          <Tap
            onPress={() => router.push('/account/email')}
            haptics="tick"
            testID="continue-with-email"
            className="h-12 rounded-tile bg-primary flex-row items-center px-4"
          >
            <Feather name="mail" size={17} color="#FFFFFF" />
            <AppText weight="strong" tone="white" className="text-sm flex-1 ml-3">
              Continue with email
            </AppText>
            <Feather name="chevron-right" size={18} color="#FFFFFF" />
          </Tap>
        )}
      </View>
      {!accountEmail && (
        <View className="flex-row justify-center mt-4">
          <AppText tone="soft" className="text-sm">
            Saved a city on another phone?{' '}
          </AppText>
          <Tap onPress={() => router.push('/account/sign-in')} haptics="tick" hitSlop={10} testID="save-sign-in">
            <AppText weight="strong" tone="primary" className="text-sm">
              Sign in
            </AppText>
          </Tap>
        </View>
      )}
      {/* Not built yet: one quiet line instead of two disabled buttons above the real one. */}
      <AppText tone="soft" className="text-xs text-center mt-4" testID="providers-soon">
        Apple and Google sign-in are coming soon.
      </AppText>
      {!fromProfile && (
        <AppText tone="soft" className="text-xs text-center mt-4 mb-2">
          You can save your progress anytime from Profile.
        </AppText>
      )}
      {accountEmail && (
        <SignOutModal
          email={accountEmail}
          visible={askSignOut}
          busy={signingOut}
          onConfirm={signOut}
          onCancel={() => setAskSignOut(false)}
        />
      )}
    </SetupScreen>
  );
}

/** One benefit row. `soon` marks a promise that isn't built yet (same tag as the providers). */
function Benefit({ icon, text, soon }: { icon: FeatherName; text: string; soon?: boolean }) {
  return (
    <View className="flex-row items-center mb-3 px-2">
      <View className="w-8 h-8 rounded-full bg-mint-soft items-center justify-center mr-3">
        <Feather name={icon} size={15} color={soon ? colors.muted : colors.primary.dark} />
      </View>
      <AppText tone={soon ? 'muted' : 'soft'} className="text-sm flex-1">
        {text}
      </AppText>
      {soon && <SoonTag />}
    </View>
  );
}

function SoonTag() {
  return (
    <View className="rounded-full px-2.5 py-0.5" style={{ backgroundColor: colors.butter.DEFAULT }}>
      <AppText weight="strong" tone="soft" className="text-xs">
        Soon
      </AppText>
    </View>
  );
}

/** Shown instead of the email button once the progress is saved to an email. */
function SavedEmail({ email }: { email: string }) {
  return (
    <View className="h-12 rounded-tile flex-row items-center px-4 bg-primary-soft" testID="saved-email">
      <Feather name="check-circle" size={17} color={colors.primary.dark} />
      <AppText weight="semi" tone="primary" className="text-sm flex-1 ml-3" numberOfLines={1}>
        Saved as {email}
      </AppText>
    </View>
  );
}

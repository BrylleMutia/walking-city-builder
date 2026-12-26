import { Canvas } from '@shopify/react-native-skia';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { CityMap } from '../../components/city/CityMap';
import { FoilSetCard } from '../../components/foil/FoilSetCard';
import { FoilSetUnlockedModal } from '../../components/foil/FoilSetUnlockedModal';
import { StreakPopup } from '../../components/home/StreakModal';
import { ItemArt } from '../../components/items/ItemArt';
import { PityMeter } from '../../components/pity/PityMeter';
import { AnimatedCounter } from '../../components/ui/AnimatedCounter';
import { AppText } from '../../components/ui/AppText';
import { DeleteButton } from '../../components/ui/DeleteButton';
import { GlowTag } from '../../components/ui/GlowTag';
import { Card, IconButton, SectionHeader } from '../../components/ui/kit';
import { NotificationBell } from '../../components/ui/NotificationBell';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { Screen } from '../../components/ui/Screen';
import { Tap } from '../../components/ui/Tap';
import { toast } from '../../components/ui/toast';
import { footprintLabel } from '../../data/items';
import { FOIL_SET_WOOD } from '../../data/rarity';
import { PLAYABLE_SETS } from '../../data/sets';
import type { CardSet } from '../../data/sets/types';
import { STREAK, makeStreakCard, stopWood } from '../../logic/streakRewards';
import { dayKey, type GameData, type Placed } from '../../state/gameLogic';
import { colors } from '../../theme/tokens';

/** The Legendary meter's states, drawn from fixed counts so none of them needs real packs. */
const PITY_STATES = [
  { label: 'Epic within 5 packs', sinceLegendary: 2, sinceEpic: 0 },
  { label: 'Epic due', sinceLegendary: 4, sinceEpic: 4 },
  { label: 'Odds rising, Epic within 2 packs', sinceLegendary: 8, sinceEpic: 3 },
  { label: 'Odds rising, Epic due', sinceLegendary: 9, sinceEpic: 4 },
  { label: 'Legendary due', sinceLegendary: 11, sinceEpic: 4 },
] as const;

/** The sets' foil rewards: earning one takes about 46 packs, so this page is where to check them. */
const REWARDS = PLAYABLE_SETS.map((set) => set.reward);
const REWARD_ART = 140;
/** A made-up lawn with all three on it, next to a lamp post for scale. */
const REWARD_LAWN = { x: 0, y: 0, w: 8, h: 8 };
const REWARD_CITY: Placed[] = [
  { itemId: 'golden-carousel', x: 1, y: 1 },
  { itemId: 'starlight-steamer', x: 4, y: 1 },
  { itemId: 'lantern-lake', x: 3, y: 5 },
  { itemId: 'lamp-post', x: 1, y: 5 },
];
/** The set page's foil card, from made-up collections: a real one takes dozens of packs to fill. */
const FOIL_SET = PLAYABLE_SETS[0];
const withFoils = (n: number): GameData['collection'] =>
  Object.fromEntries(FOIL_SET.items.slice(0, n).map((i) => [i.id, { count: 1, foil: 1 }]));
const FOIL_CARDS: { key: string; collection: GameData['collection'] }[] = [
  { key: 'locked', collection: withFoils(4) },
  { key: 'nearly', collection: withFoils(12) },
  { key: 'earned', collection: { ...withFoils(13), [FOIL_SET.reward.id]: { count: 1, foil: 0 } } },
];
/** The first day, a normal one, a reward, a full trail and the next trail. */
const STREAK_DAYS = [1, 6, 10, 15, 16];
const ignore = () => {};

/** Testing gallery for the shared UI components (reached from Profile → Testing). */
export default function ComponentGallery() {
  const [value, setValue] = useState(12480);
  const [unread, setUnread] = useState(3);
  const [deleted, setDeleted] = useState(0);
  const [cityView, setCityView] = useState<'iso' | 'top'>('iso');

  return (
    <Screen>
      <View className="flex-row items-center mb-6">
        <IconButton icon="arrow-left" onPress={() => router.back()} testID="gallery-back" accessibilityLabel="Back" />
        <AppText weight="heavy" className="text-2xl ml-4">
          Components
        </AppText>
      </View>

      <SectionHeader title="Animated counter" />
      <Card className="p-5 items-center">
        <AnimatedCounter value={value} size={44} testID="gallery-counter" />
        <AnimatedCounter value={value / 100} size={18} decimals={2} prefix="$" tone="primary" />
        <View className="flex-row flex-wrap justify-center mt-4" style={{ gap: 8 }}>
          {[1, 137, 5000, -50, -9999].map((d) => (
            <Chip key={d} label={d > 0 ? `+${d}` : `${d}`} onPress={() => setValue((v) => Math.max(0, v + d))} />
          ))}
        </View>
      </Card>

      <View className="mt-7">
        <SectionHeader title="Toast" />
      </View>
      <Card className="p-4 flex-row flex-wrap" style={{ gap: 8 }}>
        <Chip label="Default" onPress={() => toast('Pack saved to your collection')} testID="gallery-toast" />
        <Chip
          label="Success"
          onPress={() => toast.success('Cozy Bakery placed', { description: 'Your city grew by one building.' })}
        />
        <Chip label="Error" onPress={() => toast.error('Couldn’t buy pack', { description: 'Not enough Wood.' })} />
        <Chip label="Warning" onPress={() => toast.warning('Offline: changes will sync later')} />
        <Chip label="Info" onPress={() => toast.info('New set coming soon')} />
        <Chip
          label="Promise"
          onPress={() =>
            toast
              .promise(new Promise((res, rej) => setTimeout(Math.random() > 0.3 ? res : rej, 1600)), {
                loading: 'Opening pack…',
                success: '5 new cards!',
                error: 'Connection lost',
              })
              .catch(() => {})
          }
        />
        <Chip
          label="Stack ×3"
          testID="gallery-toast-stack"
          // Long-lived, so the stack can be inspected (and e2e-tested) at leisure.
          onPress={() => {
            toast('Pack saved to your collection', { duration: 15000 });
            toast.success('Cozy Bakery placed', { description: 'Your city grew by one building.', duration: 15000 });
            toast.error('Couldn’t buy pack', { description: 'Not enough Wood.', duration: 15000 });
          }}
        />
        <Chip
          label="Action"
          testID="gallery-toast-action"
          // Long-lived for the same reason.
          onPress={() =>
            toast('Bench removed', {
              action: { label: 'Undo', onPress: () => toast.success('Bench restored', { duration: 15000 }) },
              duration: 15000,
            })
          }
        />
      </Card>

      <View className="mt-7">
        <SectionHeader title="Notification bell" />
      </View>
      <Card className="p-5 flex-row items-center justify-around">
        <Chip label="−" onPress={() => setUnread((n) => Math.max(0, n - 1))} testID="gallery-bell-minus" />
        <NotificationBell count={unread} testID="gallery-bell" />
        <NotificationBell count={unread} variant="dot" color="primary" />
        <NotificationBell count={unread * 37} size={52} color="danger" />
        <Chip label="+" onPress={() => setUnread((n) => n + 1)} testID="gallery-bell-plus" />
      </Card>

      <View className="mt-7">
        <SectionHeader title="Delete button" />
      </View>
      <Card className="p-5 flex-row items-center justify-between">
        <AppText tone="soft" className="text-sm">
          Deleted {deleted} {deleted === 1 ? 'time' : 'times'}
        </AppText>
        <DeleteButton onConfirm={() => setDeleted((n) => n + 1)} testID="gallery-delete" />
      </Card>

      <View className="mt-7">
        <SectionHeader title="Flat controls" />
      </View>
      <Card className="p-5 flex-row items-center">
        <AppText tone="soft" className="text-sm flex-1">
          On a card
        </AppText>
        <IconButton icon="edit-2" flat onPress={ignore} accessibilityLabel="Rename" testID="gallery-icon-flat" />
        <View className="ml-1.5">
          <DeleteButton flat onConfirm={ignore} testID="gallery-delete-flat" />
        </View>
      </Card>

      <View className="mt-7">
        <SectionHeader title="Legendary meter" />
      </View>
      <Card className="p-5" style={{ gap: 16 }} testID="gallery-pity">
        {PITY_STATES.map(({ label, ...pity }) => (
          <View key={label} style={{ gap: 8 }}>
            <AppText tone="soft" className="text-xs">
              {label}
            </AppText>
            <PityMeter pity={pity} />
            <PityMeter pity={pity} compact />
          </View>
        ))}
      </Card>

      <View className="mt-7">
        <SectionHeader title="Foil set card" />
      </View>
      <View style={{ gap: 12 }} testID="gallery-foil-sets">
        {FOIL_CARDS.map((c) => (
          <FoilSetCard key={c.key} set={FOIL_SET} collection={c.collection} testID={`gallery-foil-${c.key}`} />
        ))}
        <View className="flex-row" style={{ gap: 10 }}>
          <GlowTag variant="completed" />
          <GlowTag variant="foil-complete" />
        </View>
        <FoilUnlocks />
      </View>

      <View className="mt-7">
        <SectionHeader title="Foil rewards" />
      </View>
      <Card className="p-4" style={{ gap: 16 }} testID="gallery-rewards">
        {REWARDS.map((item) => (
          <View key={item.id}>
            <AppText weight="strong">{item.name}</AppText>
            <AppText tone="soft" className="text-xs">
              {footprintLabel(item.id)} · {item.flavor}
            </AppText>
            <Canvas style={{ width: REWARD_ART * 2, height: REWARD_ART, alignSelf: 'center', marginTop: 8 }}>
              <ItemArt id={item.id} x={0} y={0} width={REWARD_ART} height={REWARD_ART} />
              <ItemArt id={item.id} x={REWARD_ART} y={0} width={REWARD_ART} height={REWARD_ART} silhouette={colors.muted} />
            </Canvas>
          </View>
        ))}
        {/* No touches: the map's pan would catch the page's scroll. */}
        <View className="rounded-card overflow-hidden" style={{ height: 320 }} pointerEvents="none">
          <CityMap
            placed={REWARD_CITY}
            bounds={REWARD_LAWN}
            selected={null}
            view={cityView}
            onTileTap={ignore}
            onMove={ignore}
          />
        </View>
        <View className="flex-row justify-center">
          <Chip
            label={cityView === 'iso' ? 'Top view' : '3D view'}
            onPress={() => setCityView((v) => (v === 'iso' ? 'top' : 'iso'))}
            testID="gallery-rewards-view"
          />
        </View>
      </Card>

      <View className="mt-7">
        <SectionHeader title="Streak card" />
      </View>
      <StreakCards />

      <View className="mt-7">
        <SectionHeader title="Sign-up mockups" />
      </View>
      <Card className="p-4 flex-row flex-wrap" style={{ gap: 8 }}>
        <Chip label="1 · Magic link" onPress={() => router.push('/dev/signup/link')} testID="mockup-link" />
        <Chip label="2 · Password" onPress={() => router.push('/dev/signup/password')} testID="mockup-password" />
        <Chip label="3 · Code" onPress={() => router.push('/dev/signup/code')} testID="mockup-code" />
      </Card>

      <View className="mt-7">
        <SectionHeader title="Password input" />
      </View>
      <PasswordInput strength placeholder="Create a password" testID="gallery-password" textContentType="newPassword" />
      <View className="h-3" />
      <PasswordInput placeholder="Disabled" disabled defaultValue="secret" />
    </Screen>
  );
}

/**
 * Plays the end of the pack that finds a set's 13th foil. Its own component, so opening it
 * doesn't re-render this whole page and hold the animation back.
 */
function FoilUnlocks() {
  const [unlock, setUnlock] = useState<{ set: CardSet; open: boolean }>({ set: FOIL_SET, open: false });
  const close = () => setUnlock((u) => ({ ...u, open: false }));
  return (
    <>
      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        {PLAYABLE_SETS.map((set) => (
          <Chip
            key={set.id}
            label={`Unlock: ${set.name}`}
            onPress={() => setUnlock({ set, open: true })}
            testID={`gallery-unlock-${set.id}`}
          />
        ))}
      </View>
      <FoilSetUnlockedModal
        visible={unlock.open}
        set={unlock.set}
        wood={FOIL_SET_WOOD}
        onPlace={close}
        onClose={close}
      />
    </>
  );
}

/** Opens the streak card as it looks on a given day, without walking for days. */
function StreakCards() {
  const [days, setDays] = useState<number | null>(null);
  const shown = useMemo(() => {
    if (days === null) return null;
    const day = dayKey();
    const rewards = days % STREAK.every === 0 ? [{ days, day, wood: stopWood(days) }] : [];
    return { card: makeStreakCard({ day, days, walked: true, rewards }), balance: 1240 };
  }, [days]);
  return (
    <>
      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        {STREAK_DAYS.map((d) => (
          <Chip key={d} label={`Day ${d}`} onPress={() => setDays(d)} testID={`gallery-streak-${d}`} />
        ))}
      </View>
      <StreakPopup shown={shown} onClose={() => setDays(null)} />
    </>
  );
}

function Chip({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Tap onPress={onPress} testID={testID} haptics="tick" className="bg-primary-soft rounded-chip px-3.5 py-2">
      <AppText weight="strong" tone="primary" className="text-sm">
        {label}
      </AppText>
    </Tap>
  );
}

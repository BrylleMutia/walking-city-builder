import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { ClearCityModal, type ClearCityTarget } from '../components/city/ClearCityModal';
import { MiniMap } from '../components/city/MiniMap';
import { AppText } from '../components/ui/AppText';
import { DeleteButton } from '../components/ui/DeleteButton';
import { Card, IconButton, PillButton, formatNumber } from '../components/ui/kit';
import { Tap } from '../components/ui/Tap';
import { toast } from '../components/ui/toast';
import { haptic } from '../lib/haptics';
import { cityErrorMessage } from '../state/messages';
import {
  CITY_NAME_MAX,
  MAX_CITIES,
  activeCityOf,
  cityDisplayName,
  cityPrice,
  grownSizeLabel,
  lotsCovered,
  stepsForWood,
  type CitySummary,
} from '../state/gameLogic';
import { useGameStore } from '../state/useGameStore';
import { LAYOUT, entrance } from '../theme/motion';
import { colors, fonts } from '../theme/tokens';

const MAP_W = 88;
const MAP_H = 52;

/**
 * The city switcher (opened from the town name on the City tab): every city with
 * a mini-map, rename and delete, and "New city" for Wood. Only the active city
 * is ever drawn in full; the others are mini-maps from cached tiles.
 */
export default function CitiesSheet() {
  const insets = useSafeAreaInsets();
  const s = useGameStore(
    useShallow((st) => ({
      cities: st.cities,
      active: activeCityOf(st),
      city: st.city,
      cityTiles: st.cityTiles,
      balance: st.balance,
      displayName: st.displayName,
    })),
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [clearing, setClearing] = useState<(ClearCityTarget & { id: string }) | null>(null);
  const [clearBusy, setClearBusy] = useState(false);

  // Previews of cities this phone hasn't seen yet, fetched in parallel.
  useEffect(() => {
    const st = useGameStore.getState();
    for (const c of st.cities) {
      if (c.id !== activeCityOf(st) && !st.cityTiles[c.id] && c.lots > 0) void st.loadCityTiles(c.id);
    }
  }, []);

  // Confirmations wait until the sheet closes (#103): toasts sit at the top of
  // the screen, and once the rename keyboard has pushed the sheet to full height
  // that is exactly where ✕ is, so a toast would take the tap meant for it.
  // Errors still toast at once: the player needs to know it didn't work.
  const confirmations = useRef<{ title: string; description: string }[]>([]);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    const queued = confirmations.current;
    return () => {
      closed.current = true;
      for (const c of queued.splice(0)) toast.success(c.title, { description: c.description });
    };
  }, []);
  const confirm = (title: string, description: string) => {
    if (closed.current) toast.success(title, { description });
    else confirmations.current.push({ title, description });
  };

  const price = cityPrice(Math.max(1, s.cities.length));
  const atCap = s.cities.length >= MAX_CITIES;
  const short = price - s.balance;

  const pick = (id: string) => {
    if (editing) return;
    if (id !== s.active) {
      haptic.medium();
      useGameStore.getState().switchCity(id);
    }
    router.back();
  };

  const create = async () => {
    setCreating(true);
    const res = await useGameStore.getState().createCity(null);
    setCreating(false);
    if (!res.ok) {
      haptic.warning();
      toast.error('Couldn’t build a new city', { description: cityErrorMessage(res.reason) });
      return;
    }
    haptic.success();
    toast.success('A fresh lawn is ready', { description: 'Your cards are shared between all your cities.' });
    router.back();
  };

  const rename = async (id: string, text: string) => {
    setEditing(null);
    const res = await useGameStore.getState().renameCity(id, text);
    if (!res.ok) toast.error('Couldn’t rename the city', { description: cityErrorMessage(res.reason) });
  };
  // What's typed in the open name field; null until it changes. Done and
  // tapping away both save it (tapping away used to throw the new name away).
  const draft = useRef<string | null>(null);
  const commit = (id: string) => {
    const text = draft.current;
    draft.current = null;
    if (text === null) setEditing(null);
    else void rename(id, text);
  };

  const remove = async (c: CitySummary, name: string) => {
    const res = await useGameStore.getState().deleteCity(c.id);
    if (!res.ok) {
      toast.error('Couldn’t remove the city', { description: cityErrorMessage(res.reason) });
      return;
    }
    confirm(`${name} is gone`, 'Its buildings are back in your inventory.');
  };

  const clear = async () => {
    if (!clearing || clearBusy) return;
    setClearBusy(true);
    const res = await useGameStore.getState().clearCity(clearing.id);
    setClearBusy(false);
    if (!res.ok) {
      // The dialog stays open: try again, or back out with "Keep it".
      haptic.warning();
      toast.error('Couldn’t clear the city', { description: cityErrorMessage(res.reason) });
      return;
    }
    haptic.success();
    confirm(`${clearing.name} is a fresh lawn`, 'Everything is back in your inventory.');
    setClearing(null);
  };

  return (
    <View className="flex-1 bg-canvas" style={{ paddingBottom: insets.bottom + 12 }}>
      <View className="flex-row items-center px-6 pt-6">
        <View className="flex-1">
          <AppText weight="heavy" className="text-2xl">
            Your cities
          </AppText>
          <AppText tone="soft" className="text-sm mt-0.5">
            Every city builds from the same cards.
          </AppText>
        </View>
        <IconButton icon="x" onPress={() => router.back()} accessibilityLabel="Close" testID="cities-close" />
      </View>

      <ScrollView className="flex-1 mt-4" contentContainerStyle={{ paddingHorizontal: 16, gap: 10, paddingBottom: 8 }}>
        {s.cities.map((c, i) => {
          const name = cityDisplayName(s.cities, c.id, s.displayName);
          const isActive = c.id === s.active;
          const lots = isActive ? lotsCovered(s.city) : c.lots;
          const tiles = isActive ? s.city : (s.cityTiles[c.id] ?? (c.lots === 0 ? [] : null));
          return (
            <Animated.View key={c.id} entering={entrance(FadeIn.duration(200))} layout={LAYOUT}>
              <Tap onPress={() => pick(c.id)} testID={`city-row-${i}`} haptics="tick" accessibilityLabel={`${name}, ${lots} lots built`}>
                <Card className={`p-2.5 flex-row items-center border-2 ${isActive ? 'border-primary' : 'border-card'}`}>
                  <View className="rounded-tile bg-mint-soft items-center justify-center" style={{ width: MAP_W + 8, height: MAP_H + 8 }}>
                    <MiniMap placed={tiles} bounds={c.bounds} width={MAP_W} height={MAP_H} />
                  </View>
                  <View className="flex-1 ml-3">
                    {editing === c.id ? (
                      <TextInput
                        testID={`city-name-input-${i}`}
                        autoFocus
                        defaultValue={c.name ?? ''}
                        placeholder={cityDisplayName([{ ...c, name: null }], c.id, s.displayName)}
                        placeholderTextColor={colors.muted}
                        maxLength={CITY_NAME_MAX}
                        autoCapitalize="words"
                        autoCorrect={false}
                        returnKeyType="done"
                        onChangeText={(t) => {
                          draft.current = t;
                        }}
                        onSubmitEditing={() => commit(c.id)}
                        onBlur={() => commit(c.id)}
                        style={{ fontFamily: fonts.strong, fontSize: 16, color: colors.ink.DEFAULT, paddingVertical: 2 }}
                      />
                    ) : (
                      <AppText weight="strong" className="text-base" numberOfLines={1} testID={`city-row-name-${i}`}>
                        {name}
                      </AppText>
                    )}
                    <AppText tone="soft" className="text-xs mt-0.5">
                      {`${lots} of ${c.bounds.w * c.bounds.h} lots built${grownSizeLabel(c.bounds) ? ` · ${grownSizeLabel(c.bounds)}` : ''}`}
                    </AppText>
                    {(isActive || (lots > 0 && !editing)) && (
                      <View className="flex-row items-center mt-1">
                        {isActive && (
                          <>
                            <Feather name="check-circle" size={12} color={colors.primary.dark} />
                            <AppText weight="semi" tone="primary" className="text-xs ml-1 mr-2">
                              You’re here
                            </AppText>
                          </>
                        )}
                        {/* A chip, not a third 44 dp icon (the name would have no room left), on the
                            bottom line so a tap on the middle of the row still switches city. */}
                        {lots > 0 && !editing && (
                          <Tap
                            onPress={() => setClearing({ id: c.id, name, lots, tiles, bounds: c.bounds })}
                            haptics="tick"
                            hitSlop={6}
                            accessibilityLabel={`Clear ${name}`}
                            testID={`city-clear-${i}`}
                            className="flex-row items-center bg-canvas rounded-chip px-2 py-0.5"
                          >
                            <Feather name="rotate-ccw" size={11} color={colors.ink.soft} />
                            <AppText weight="semi" tone="soft" className="text-xs ml-1">
                              Clear
                            </AppText>
                          </Tap>
                        )}
                      </View>
                    )}
                  </View>
                  <IconButton
                    icon="edit-2"
                    size={44}
                    onPress={() => {
                      draft.current = null;
                      setEditing(editing === c.id ? null : c.id);
                    }}
                    accessibilityLabel={`Rename ${name}`}
                    testID={`city-rename-${i}`}
                  />
                  {s.cities.length > 1 && (
                    <View className="ml-1.5">
                      <DeleteButton
                        size={44}
                        onConfirm={() => void remove(c, name)}
                        accessibilityLabel={`Remove ${name}`}
                        testID={`city-delete-${i}`}
                      />
                    </View>
                  )}
                </Card>
              </Tap>
            </Animated.View>
          );
        })}

        {/* Right after the list rather than pinned to the bottom: a form sheet
            lays its content out at full-screen height and shows only its detent
            (75%), so a bottom-pinned button would sit off-screen on Android. */}
        <View className="px-2 pt-3">
          <PillButton
            label={creating ? 'Building…' : 'New city'}
            icon="plus"
            price={atCap || creating ? undefined : price}
            disabled={atCap || creating || short > 0}
            onPress={() => void create()}
            testID="city-create"
          />
          <AppText tone="soft" className="text-xs text-center mt-2" testID="city-create-hint">
            {atCap
              ? `You have all ${MAX_CITIES} cities you can build.`
              : short > 0
                ? `~${formatNumber(stepsForWood(short))} more steps to go`
                : 'Each new city costs 1,000 Wood more than the last.'}
          </AppText>
        </View>
      </ScrollView>

      <ClearCityModal
        target={clearing}
        busy={clearBusy}
        onConfirm={() => void clear()}
        onCancel={() => setClearing(null)}
      />
    </View>
  );
}

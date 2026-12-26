import { Canvas } from '@shopify/react-native-skia';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import Animated, { FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { CityMap, type CityMapHandle, type MapPoint, type PlaceGhost } from '../../components/city/CityMap';
import { ExpandConfirm } from '../../components/city/ExpandConfirm';
import { FootprintShape } from '../../components/city/FootprintShape';
import { ItemArt } from '../../components/items/ItemArt';
import { AppText } from '../../components/ui/AppText';
import { Feather, MaterialCommunityIcons } from '../../components/ui/icons';
import { Card, Meta, WoodPill } from '../../components/ui/kit';
import { Tap } from '../../components/ui/Tap';
import { WalletSpot } from '../../components/ui/WalletSpot';
import { dismissToast, toast } from '../../components/ui/toast';
import { ALL_ITEMS, footprintLabel } from '../../data/items';
import { RARITY_COLOR, RARITY_LABEL } from '../../data/rarity';
import type { ItemDef, ItemId } from '../../data/sets/types';
import { haptic } from '../../lib/haptics';
import { sound } from '../../lib/sound';
import { cardRowRestarts } from '../../logic/cardRow';
import { expandCardHeight } from '../../logic/expandCard';
import {
  confirmLabel,
  ghostHint,
  pathTap,
  placeTap,
  planBuilding,
  planLine,
  undoLots,
  type Built,
  type GhostPlan,
  type Lot,
  type PathLine,
} from '../../logic/placePreview';
import {
  activeCityOf,
  available,
  boundsOf,
  cityDisplayName,
  expandableSides,
  grownSizeLabel,
  inventoryA11yLabel,
  lotsCovered,
  objectAt,
  spareCards,
  tileAt,
  type CitySide,
} from '../../state/gameLogic';
import { expandErrorMessage } from '../../state/messages';
import { useGameStore } from '../../state/useGameStore';
import { useScreenStore } from '../../state/useScreenStore';
import { LAYOUT, riseIn } from '../../theme/motion';
import { cardShadow, colors } from '../../theme/tokens';

const ITEMS: Record<ItemId, ItemDef> = Object.fromEntries(ALL_ITEMS.map((i) => [i.id, i])) as Record<ItemId, ItemDef>;
const RARITY_RANK: Record<ItemDef['rarity'], number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };
/** One inventory tile (58 art + padding + border) plus the gap after it. */
const INVENTORY_STRIDE = 76;
/** How long the Wood pill stays after buying land, so the balance is seen counting down. */
const WOOD_AFTER_BUY_MS = 1600;

/** Says why a multi-lot building didn't go down (one toast, updated in place). */
const noRoom = (itemId: ItemId) => {
  const size = footprintLabel(itemId);
  toast.warning('Doesn’t fit here', {
    id: 'city-fit',
    description: size
      ? `${ITEMS[itemId].name} needs ${size} of free lawn from that lot.`
      : 'That lot is taken.',
  });
};

/** One toast, replaced by the next building: Undo is for the last one built. */
const BUILT_TOAST = 'city-built';

function builtToast(built: Built, title: string, description?: string) {
  toast.success(title, {
    id: BUILT_TOAST,
    description,
    action: {
      label: 'Undo',
      onPress: () => {
        const s = useGameStore.getState();
        let undone = false;
        for (const { x, y } of undoLots(s, built)) undone = s.removeAt(x, y) || undone;
        if (undone) haptic.light();
      },
    },
  });
}

/** A path line was built: how many tiles, and how many it was short. */
function lineToast(built: Built, short: number) {
  const n = built.lots.length;
  const name = ITEMS[built.itemId].name;
  builtToast(
    built,
    n === 1 ? `${name} built` : `${n} ${name} tiles built`,
    short > 0 ? `Out of tiles: ${short === 1 ? '1 lot' : `${short} lots`} left empty` : undefined,
  );
}

type Selection =
  /**
   * A card picked to build. `at`: its ghost stands on this lot, and a second
   * tap there builds it. A path's `at` is where its line starts, `end` where it ends.
   */
  | { kind: 'item'; itemId: ItemId; at?: Lot; end?: Lot }
  | { kind: 'tile'; x: number; y: number }
  /** "Move" was tapped for the object on this lot: the next lot tap moves (or swaps) it. */
  | { kind: 'moving'; x: number; y: number }
  | null;

/** Takes the ghost off the lawn; the card stays picked. */
const withoutGhost = (sel: Selection): Selection => (sel?.kind === 'item' && sel.at ? { kind: 'item', itemId: sel.itemId } : sel);

const isPath = (itemId: ItemId) => ITEMS[itemId].kind === 'path';
const kindOf = (itemId: ItemId) => (isPath(itemId) ? 'path' : 'building');

/** The ghost a selection shows, from the store's current city and inventory. */
const ghostOf = (s: Parameters<typeof planLine>[0], sel: Selection): GhostPlan | null => {
  if (sel?.kind !== 'item' || !sel.at) return null;
  return isPath(sel.itemId) ? planLine(s, sel.itemId, { start: sel.at, end: sel.end }) : planBuilding(s, sel.itemId, sel.at);
};

export default function CityScreen() {
  const insets = useSafeAreaInsets();
  const map = useRef<CityMapHandle>(null);
  // City and inventory only: step syncs and other store changes don't touch
  // this screen (the Skia map is its most expensive render).
  const state = useScreenStore(
    useShallow((s) => ({ city: s.city, collection: s.collection, placedElsewhere: s.placedElsewhere })),
  );
  const cityName = useScreenStore((s) => cityDisplayName(s.cities, activeCityOf(s), s.displayName));
  const activeCity = useScreenStore(activeCityOf);
  // The same object until the lawn changes (it lives on the city summary).
  const bounds = useScreenStore(boundsOf);
  const removeAt = useScreenStore((s) => s.removeAt);
  const hintSeen = useScreenStore((s) => s.cityHintSeen);
  const markCityHintSeen = useScreenStore((s) => s.markCityHintSeen);
  const [sel, setSel] = useState<Selection>(null);
  const [view, setView] = useState<'iso' | 'top'>('iso');
  // Read live: another phone may build there, or tiles may arrive, while the
  // ghost is up. As a string, so the selector's result compares by value.
  const placingKey = useScreenStore((s) => JSON.stringify(ghostOf(s, sel)));
  const placing = useMemo((): PlaceGhost | null => {
    const plan = JSON.parse(placingKey) as GhostPlan | null;
    if (!plan || sel?.kind !== 'item' || !sel.at) return null;
    return { ...plan, itemId: sel.itemId, at: sel.at, confirmLabel: confirmLabel(ITEMS[sel.itemId].name, kindOf(sel.itemId), plan) };
  }, [placingKey, sel]);
  const hint = placing && sel?.kind === 'item' ? ghostHint(kindOf(sel.itemId), placing, !!sel.end) : null;
  /** The detail card's height: the ghost's buttons stay above it. */
  const [cardHeight, setCardHeight] = useState(0);
  /**
   * Expand mode: buying a strip of land (`picked`: the side chosen so far). It
   * belongs to the lawn it was opened on: once that lawn changes (bought here,
   * on another phone, or a refresh after `max_size`), it's over.
   */
  const [expandOn, setExpand] = useState<{ picked: CitySide | null; lawn: typeof bounds } | null>(null);
  const expand = expandOn && expandOn.lawn === bounds ? expandOn : null;
  const [buyingLand, setBuyingLand] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const [woodShown, setWoodShown] = useState(false);
  const sides = useMemo(() => expandableSides({ bounds }), [bounds]);
  const expansions = useScreenStore((s) => s.cities.find((c) => c.id === activeCityOf(s))?.expansions ?? 0);
  // Only while expanding: the balance changes on every step sync.
  const balance = useScreenStore((s) => (expand || woodShown ? s.balance : 0));
  const inventoryScroll = useRef<ScrollViewInstance>(null);
  /** From "Go to my city" after a pack: the pack's best building, ready to place. */
  const { focus } = useLocalSearchParams<{ focus?: string }>();

  const inventory = useMemo(
    () =>
      // Every set's items: paths first (what you place most), then buildings and props, rarest first.
      [...ALL_ITEMS]
        .sort(
          (a, b) =>
            Number(b.kind === 'path') - Number(a.kind === 'path') || RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity],
        )
        .filter((i) => (state.collection[i.id]?.count ?? 0) > 0)
        .map((i) => ({ item: i, free: available(state, i.id) })),
    [state],
  );

  // Android keeps a horizontal row's offset when its content gets shorter, which
  // left it blank past its last card. Before the pack's scroll below, which wins.
  const shownCards = useRef(inventory.length);
  useEffect(() => {
    if (cardRowRestarts(shownCards.current, inventory.length)) {
      inventoryScroll.current?.scrollTo({ x: 0, animated: false });
    }
    shownCards.current = inventory.length;
  }, [inventory.length]);

  // Arriving from a pack: select its best building and bring it into view in
  // the inventory, so placing the new pull is one tap on the lawn away. The
  // selection is set while rendering (once per arrival), the scroll after it.
  const focusIndex = focus ? inventory.findIndex((e) => e.item.id === focus && e.free > 0) : -1;
  const [handledFocus, setHandledFocus] = useState<string | undefined>(undefined);
  if (focus !== handledFocus) {
    setHandledFocus(focus);
    if (focusIndex >= 0) setSel({ kind: 'item', itemId: inventory[focusIndex].item.id });
  }
  useEffect(() => {
    if (!focus) return;
    // Consumed: coming back to the tab later must not select it again.
    router.setParams({ focus: undefined });
    if (focusIndex < 0) return;
    // Keep the previous tile peeking in from the left.
    requestAnimationFrame(() =>
      inventoryScroll.current?.scrollTo({ x: Math.max(0, focusIndex * INVENTORY_STRIDE - 40), animated: true }),
    );
  }, [focus, focusIndex]);

  // A card picked (from the inventory or a pack): load the build sounds now, so
  // the first one doesn't wait for its player on the JS thread.
  const cardPicked = sel?.kind === 'item';
  useEffect(() => {
    if (cardPicked) sound.prepareBuild();
  }, [cardPicked]);

  // Big buildings cover several lots each.
  const lotsBuilt = useMemo(() => lotsCovered(state.city), [state.city]);

  // A new city: drop any selection from the old one and show the whole lawn.
  // (The map stays mounted and only its objects change, so switching is one
  // re-render, not a new Skia canvas.)
  const shownCity = useRef(activeCity);
  useEffect(() => {
    if (shownCity.current === activeCity) return;
    shownCity.current = activeCity;
    setSel(null);
    setExpand(null);
    dismissToast(BUILT_TOAST);
    map.current?.recenter();
  }, [activeCity]);

  // Leaving the tab ends expand mode and takes the ghost away (the card stays picked,
  // unless its last free copies were recycled meanwhile).
  useFocusEffect(
    useCallback(() => {
      setSel((cur) => (cur?.kind === 'item' && available(useGameStore.getState(), cur.itemId) <= 0 ? null : cur));
      return () => {
        setExpand(null);
        setSel(withoutGhost);
      };
    }, []),
  );
  useEffect(() => {
    if (!woodShown) return;
    const t = setTimeout(() => setWoodShown(false), WOOD_AFTER_BUY_MS);
    return () => clearTimeout(t);
  }, [woodShown]);

  const selectedTile = sel?.kind === 'tile' || sel?.kind === 'moving' ? { x: sel.x, y: sel.y } : null;
  const tileBuilding = selectedTile ? tileAt(state, selectedTile.x, selectedTile.y) : undefined;

  /** Builds what a path's ghost shows: its line, or the start lot alone. */
  const buildPath = useCallback((itemId: ItemId, line: PathLine) => {
    const s = useGameStore.getState();
    const plan = planLine(s, itemId, line);
    const placed = s.placeItems(itemId, plan.build);
    if (placed.length === 0) {
      haptic.warning();
      return;
    }
    if (!s.cityHintSeen) s.markCityHintSeen();
    sound.tiles(placed.length);
    // One tile is the quick stamp it always was: light, no toast.
    if (!line.end) haptic.light();
    else {
      haptic.medium();
      lineToast(
        { cityId: activeCityOf(s), itemId, lots: placed },
        plan.missing.length + plan.build.length - placed.length,
      );
    }
    // Keep the path picked while tiles remain, for the next stretch.
    setSel(available(useGameStore.getState(), itemId) > 0 ? { kind: 'item', itemId } : null);
  }, []);

  /** Builds a building or prop on the lot its ghost stands on. */
  const buildAt = useCallback((itemId: ItemId, lot: Lot) => {
    const s = useGameStore.getState();
    if (!s.placeItem(itemId, lot.x, lot.y)) {
      haptic.warning();
      if (available(s, itemId) > 0) noRoom(itemId);
      return;
    }
    if (!s.cityHintSeen) s.markCityHintSeen();
    haptic.medium();
    sound.build();
    builtToast({ cityId: activeCityOf(s), itemId, lots: [lot] }, `${ITEMS[itemId].name} built`);
    // Keep the same building selected while copies remain, for quick stamping.
    setSel(available(useGameStore.getState(), itemId) > 0 ? { kind: 'item', itemId } : null);
  }, []);

  const confirmGhost = useCallback(() => {
    if (sel?.kind !== 'item' || !sel.at) return;
    if (isPath(sel.itemId)) buildPath(sel.itemId, { start: sel.at, end: sel.end });
    else buildAt(sel.itemId, sel.at);
  }, [sel, buildPath, buildAt]);
  const removeGhost = useCallback(() => setSel(withoutGhost), []);

  /** Puts a building's ghost on a lot, and says whether it fits there. */
  const showGhost = useCallback((itemId: ItemId, lot: Lot) => {
    const plan = planBuilding(useGameStore.getState(), itemId, lot);
    if (plan.missing.length === 0) haptic.tick();
    else haptic.warning();
    AccessibilityInfo.announceForAccessibility(ghostHint('building', plan, false));
    setSel({ kind: 'item', itemId, at: lot });
  }, []);
  const onPlaceCarry = useCallback(
    (lot: Lot) => {
      if (sel?.kind === 'item') showGhost(sel.itemId, lot);
    },
    [sel, showGhost],
  );

  /** A path card's tap on the lawn: start or end a line, or build what it shows. */
  const layPath = useCallback(
    (itemId: ItemId, shown: PathLine | null, step: ReturnType<typeof pathTap>, lot: Lot) => {
      const s = useGameStore.getState();
      if (step === 'start' || step === 'end') {
        const line: PathLine = step === 'end' && shown ? { start: shown.start, end: lot } : { start: lot };
        const plan = planLine(s, itemId, line);
        if (plan.build.length > 0) haptic.tick();
        else haptic.warning();
        AccessibilityInfo.announceForAccessibility(ghostHint('path', plan, !!line.end));
        setSel({ kind: 'item', itemId, at: line.start, end: line.end });
        return;
      }
      if (shown) buildPath(itemId, shown);
    },
    [buildPath],
  );

  const onTileTap = useCallback(
    (lot: Lot | null, at: MapPoint) => {
      if (!lot) {
        setSel(null);
        return;
      }
      const { x, y } = lot;
      const s = useGameStore.getState();
      if (sel?.kind === 'moving') {
        if (x === sel.x && y === sel.y) {
          setSel({ kind: 'tile', x, y });
          return;
        }
        // The tapped lot is where the moving object's anchor (its back corner) goes.
        if (s.moveItem(sel.x, sel.y, x, y)) {
          haptic.medium();
          dismissToast(BUILT_TOAST);
          setSel({ kind: 'tile', x, y });
        } else {
          haptic.warning();
          const moving = tileAt(s, sel.x, sel.y);
          if (moving) noRoom(moving.itemId);
        }
        return;
      }
      // Before anything standing there: a ghost that doesn't fit may share its lots.
      if (sel?.kind === 'item' && !isPath(sel.itemId) && placeTap(sel.at ?? null, lot) === 'build') {
        buildAt(sel.itemId, lot);
        return;
      }
      const occupant = objectAt(s, x, y);
      if (sel?.kind === 'item' && isPath(sel.itemId)) {
        const shown: PathLine | null = sel.at ? { start: sel.at, end: sel.end } : null;
        const step = pathTap(shown, lot);
        // The end of a line may be a taken lot (a street up to a building), and
        // any lot on a shown line builds it; only a new start selects an object.
        if (step !== 'start' || !occupant) {
          layPath(sel.itemId, shown, step, lot);
          return;
        }
      }
      // Any lot of a building selects the whole building (stored at its anchor).
      if (occupant) {
        haptic.tick();
        setSel({ kind: 'tile', x: occupant.x, y: occupant.y });
        return;
      }
      if (sel?.kind === 'item') {
        if (!sel.at) map.current?.zoomToBuild(at);
        showGhost(sel.itemId, lot);
        return;
      }
      setSel(null);
    },
    [sel, layPath, buildAt, showGhost],
  );

  /** Drag-and-drop in the top view (a taken lot swaps the two objects). */
  const onMove = useCallback((fx: number, fy: number, tx: number, ty: number) => {
    const s = useGameStore.getState();
    if (!s.moveItem(fx, fy, tx, ty)) {
      haptic.warning();
      const moving = tileAt(s, fx, fy);
      if (moving) noRoom(moving.itemId);
      return;
    }
    haptic.medium();
    dismissToast(BUILT_TOAST);
    // Keep a selected object selected where it landed.
    setSel((cur) => (cur?.kind === 'tile' && cur.x === fx && cur.y === fy ? { kind: 'tile', x: tx, y: ty } : cur));
  }, []);

  const toggleView = () => {
    haptic.medium();
    setExpand(null);
    setSel(withoutGhost);
    setView((v) => (v === 'iso' ? 'top' : 'iso'));
  };

  const startExpand = () => {
    setSel(null);
    // The ghost strips and their taps are drawn in the 3D view.
    setView('iso');
    map.current?.recenter();
    sound.prepareExpand();
    setExpand({ picked: null, lawn: bounds });
  };

  const pickSide = useCallback(
    (side: CitySide | null) => {
      if (!side) return;
      haptic.tick();
      setExpand({ picked: side, lawn: bounds });
    },
    [bounds],
  );

  const buyLand = async () => {
    const side = expand?.picked;
    if (!side || buyingLand) return;
    setBuyingLand(true);
    const res = await useGameStore.getState().expandCity(side);
    setBuyingLand(false);
    if (res.ok) {
      haptic.success();
      sound.expand();
      setWoodShown(true);
      setExpand(null);
      map.current?.recenter();
      // Same id: it replaces the warning an earlier try may have left up.
      if (res.late) {
        toast.success('Land bought', { id: 'city-expand', description: 'The connection dropped, but your new lots are here.' });
      }
    } else {
      haptic.warning();
      toast.warning(expandErrorMessage(res.reason), { id: 'city-expand' });
    }
  };

  const removeSelected = () => {
    if (!selectedTile) return;
    if (removeAt(selectedTile.x, selectedTile.y)) {
      haptic.light();
      dismissToast(BUILT_TOAST);
      setSel(null);
    }
  };

  const focusItem: ItemDef | undefined =
    sel?.kind === 'item' ? ITEMS[sel.itemId] : tileBuilding ? ITEMS[tileBuilding.itemId] : undefined;
  const moving = sel?.kind === 'moving';

  return (
    <View className="flex-1 bg-canvas">
      {/* header, like "My Route · Eco Camping · Patagonia" */}
      <View className="flex-row items-center px-6" style={{ paddingTop: insets.top + 12 }}>
        <View className="w-12 h-12 rounded-full bg-accent-soft items-center justify-center">
          <Feather name="map-pin" size={20} color={colors.accent.DEFAULT} />
        </View>
        <View className="flex-1 ml-3">
          {/* The heading is the caption: the town name below is the switcher button, and can't be both. */}
          <AppText tone="soft" className="text-xs" accessibilityRole="header">
            My city
          </AppText>
          {/* The town name is the switcher: every city, new ones, rename, delete. */}
          <Tap
            onPress={() => router.push('/cities')}
            testID="city-switcher"
            accessibilityLabel={`${cityName}, switch city`}
            haptics="tick"
            className="flex-row items-center self-start"
          >
            <AppText weight="heavy" className="text-xl shrink" numberOfLines={1} testID="city-name">
              {cityName}
            </AppText>
            <View className="ml-1.5 w-6 h-6 rounded-full bg-primary-soft items-center justify-center">
              <Feather name="chevron-down" size={16} color={colors.primary.dark} />
            </View>
          </Tap>
          <Meta
            icon="grid"
            label={`${lotsBuilt} of ${bounds.w * bounds.h} lots built${grownSizeLabel(bounds) ? ` · ${grownSizeLabel(bounds)}` : ''}`}
            testID="city-size"
          />
        </View>
        {(expand || woodShown) && (
          <Animated.View entering={riseIn()} exiting={FadeOutDown.duration(150)}>
            <WalletSpot compact>
              <WoodPill balance={balance} compact />
            </WalletSpot>
          </Animated.View>
        )}
      </View>

      {/* map */}
      <View className="flex-1 mt-4 mx-3 rounded-card overflow-hidden bg-mint-soft">
        <CityMap
          ref={map}
          placed={state.city}
          bounds={bounds}
          selected={selectedTile}
          view={view}
          onTileTap={onTileTap}
          onMove={onMove}
          placing={placing}
          onPlaceRemove={removeGhost}
          onPlaceConfirm={confirmGhost}
          onPlaceCarry={onPlaceCarry}
          coverBottom={cardHeight + 12}
          cityId={activeCity}
          ghosts={expand ? sides : undefined}
          picked={expand?.picked ?? null}
          onGhostTap={pickSide}
          insetBottom={expandCardHeight(width, fontScale, sides.length) + 12}
        />

        {/* zoom control */}
        <View
          className="absolute right-3 top-3 bg-card rounded-chip overflow-hidden"
          style={cardShadow}
        >
          <Tap
            onPress={toggleView}
            testID="city-view-toggle"
            accessibilityLabel={view === 'iso' ? 'Top-down view' : '3D view'}
            className="w-12 h-12 items-center justify-center"
          >
            <MaterialCommunityIcons
              name={view === 'iso' ? 'view-grid-outline' : 'cube-outline'}
              size={21}
              color={colors.primary.dark}
            />
          </Tap>
          <View className="h-px bg-line mx-2" />
          <Tap
            onPress={() => map.current?.zoomBy(1.3)}
            testID="city-zoom-in"
            accessibilityLabel="Zoom in"
            haptics="tick"
            className="w-12 h-12 items-center justify-center"
          >
            <Feather name="plus" size={20} color={colors.ink.DEFAULT} />
          </Tap>
          <View className="h-px bg-line mx-2" />
          <Tap
            onPress={() => map.current?.zoomBy(1 / 1.3)}
            testID="city-zoom-out"
            accessibilityLabel="Zoom out"
            haptics="tick"
            className="w-12 h-12 items-center justify-center"
          >
            <Feather name="minus" size={20} color={colors.ink.DEFAULT} />
          </Tap>
        </View>

        {/* recenter: back to the whole lawn, centred, at the default zoom (map-app style) */}
        <Tap
          onPress={() => map.current?.recenter()}
          testID="city-recenter"
          accessibilityLabel="Recenter the city"
          haptics="tick"
          // Below the control column: 12 inset + 3 buttons × 48 + 2 dividers, then a 10 gap.
          style={{ position: 'absolute', right: 12, top: 12 + 3 * 48 + 2 + 10 }}
          className="bg-card rounded-full w-12 h-12 items-center justify-center"
          surfaceStyle={cardShadow}
        >
          <Feather name="crosshair" size={20} color={colors.primary.dark} />
        </Tap>

        {/* Expand: buy a strip of land, while any side can still grow. */}
        {sides.length > 0 && !expand && (
          <Tap
            onPress={startExpand}
            testID="city-expand"
            accessibilityLabel="Expand the city"
            haptics="medium"
            // Under Recenter, with the same gap.
            style={{ position: 'absolute', right: 12, top: 12 + 3 * 48 + 2 + 10 + 48 + 10 }}
            className="bg-card rounded-full w-12 h-12 items-center justify-center"
            surfaceStyle={cardShadow}
          >
            <MaterialCommunityIcons name="arrow-expand-all" size={20} color={colors.primary.dark} />
          </Tap>
        )}

        {/* First visit with something to build: how placing works, until the first placement or "Got it". */}
        {!hintSeen && !sel && !expand && view === 'iso' && inventory.length > 0 && (
          <Animated.View
            entering={riseIn()}
            exiting={FadeOutDown.duration(150)}
            className="absolute left-3 top-3 bg-card rounded-chip pl-3 pr-1 py-1 flex-row items-center"
            style={[cardShadow, { maxWidth: '78%' }]}
            testID="city-first-hint"
          >
            <AppText weight="semi" className="text-xs flex-1">
              Tap a building below, then tap the lawn to build it
            </AppText>
            <Tap onPress={markCityHintSeen} haptics="tick" testID="city-hint-close" className="px-2.5 py-2">
              <AppText weight="strong" tone="primary" className="text-xs">
                Got it
              </AppText>
            </Tap>
          </Animated.View>
        )}

        {expand && (
          <Animated.View
            entering={riseIn()}
            exiting={FadeOutDown.duration(150)}
            className="absolute left-3 top-3 bg-card rounded-chip px-3 py-2"
            style={[cardShadow, { maxWidth: '78%' }]}
            testID="city-expand-hint-bubble"
          >
            <AppText weight="semi" className="text-xs">
              Tap a strip to add 5 rows of land
            </AppText>
          </Animated.View>
        )}

        {/* "You" style hint bubble */}
        {!expand && (sel?.kind === 'item' || sel?.kind === 'moving' || (view === 'top' && !sel)) && (
          <Animated.View
            entering={riseIn()}
            exiting={FadeOutDown.duration(150)}
            className="absolute left-3 top-3 bg-card rounded-chip px-3 py-2"
            style={[cardShadow, { maxWidth: '78%' }]}
          >
            <AppText weight="semi" className="text-xs">
              {hint
                ? hint
                : sel?.kind === 'item'
                  ? isPath(sel.itemId)
                    ? 'Tap the lawn to build a path: its start, then its end'
                    : footprintLabel(sel.itemId)
                    ? `Tap the lawn to build · needs ${footprintLabel(sel.itemId)} free lots`
                    : 'Tap an empty lot to build'
                  : sel?.kind === 'moving'
                    ? 'Tap where it should go'
                    : 'Hold and drag to move · same-size buildings swap'}
            </AppText>
          </Animated.View>
        )}

        {/* floating detail card, like the "Eco Camping" card */}
        <View
          className="absolute left-3 right-3 bottom-3"
          onLayout={(e) => setCardHeight(Math.round(e.nativeEvent.layout.height))}
        >
          {expand ? (
            <ExpandConfirm
              city={{ bounds, expansions }}
              sides={sides}
              picked={expand.picked}
              balance={balance}
              busy={buyingLand}
              onPick={pickSide}
              onBuy={() => void buyLand()}
              onCancel={() => setExpand(null)}
            />
          ) : focusItem ? (
            <Animated.View
              key={sel?.kind === 'tile' || sel?.kind === 'moving' ? `t${sel.x}-${sel.y}` : `i${focusItem.id}`}
              entering={riseIn()}
              layout={LAYOUT}
            >
              <Card className="p-2.5 flex-row items-center">
                <View
                  className="rounded-tile overflow-hidden"
                  style={{ width: 84, height: 84, backgroundColor: RARITY_COLOR[focusItem.rarity].light + '88' }}
                >
                  <Canvas style={{ width: 84, height: 84 }}>
                    <ItemArt id={focusItem.id} x={4} y={4} width={76} height={76} />
                  </Canvas>
                </View>
                <View className="flex-1 ml-3">
                  <AppText weight="strong" className="text-base" numberOfLines={1}>
                    {focusItem.name}
                  </AppText>
                  <AppText tone="soft" className="text-xs mt-0.5" numberOfLines={2}>
                    {RARITY_LABEL[focusItem.rarity]} · {focusItem.flavor}
                  </AppText>
                  <View className="flex-row flex-wrap mt-2" style={{ gap: 8 }}>
                    {moving ? (
                      <Chip icon="x" label="Cancel move" onPress={() => selectedTile && setSel({ kind: 'tile', ...selectedTile })} testID="cancel-move" />
                    ) : tileBuilding ? (
                      <>
                        <Chip
                          icon="move"
                          label="Move"
                          onPress={() => selectedTile && setSel({ kind: 'moving', ...selectedTile })}
                          testID="move-building"
                        />
                        <Chip icon="corner-up-left" label="Put away" onPress={removeSelected} testID="remove-building" />
                      </>
                    ) : (
                      <>
                        <Chip
                          icon="map-pin"
                          label={`${available(state, focusItem.id)}${focusItem.kind === 'path' ? ' tiles' : ''} left to place`}
                          onPress={() => setSel(null)}
                        />
                        {spareCards(state, focusItem.id) > 0 && (
                          <Chip
                            icon="refresh-cw"
                            label="Recycle"
                            onPress={() => router.push(`/recycle?item=${focusItem.id}`)}
                            testID="city-recycle"
                          />
                        )}
                      </>
                    )}
                  </View>
                </View>
              </Card>
            </Animated.View>
          ) : inventory.length === 0 ? (
            <Card className="p-4 flex-row items-center">
              <View className="flex-1">
                <AppText weight="strong" className="text-base">
                  An empty lawn, for now
                </AppText>
                <AppText tone="soft" className="text-xs mt-0.5">
                  Open a booster pack to get your first buildings.
                </AppText>
              </View>
              <Chip icon="shopping-bag" label="Shop" onPress={() => router.navigate('/shop')} />
            </Card>
          ) : null}
        </View>
      </View>

      {/* inventory */}
      {inventory.length > 0 && (
        <ScrollView
          ref={inventoryScroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 12, gap: 10 }}
        >
          {inventory.map(({ item, free }) => {
            const active = sel?.kind === 'item' && sel.itemId === item.id;
            return (
              <Tap
                key={item.id}
                testID={`inventory-${item.id}`}
                accessibilityLabel={inventoryA11yLabel(item, free)}
                haptics="tick"
                disabled={free <= 0}
                selected={active}
                onPress={() => {
                  setExpand(null);
                  setSel(active ? null : { kind: 'item', itemId: item.id });
                }}
                className={`rounded-tile bg-card p-1 border-2 ${active ? 'border-primary' : 'border-card'}`}
                surfaceStyle={[cardShadow, { opacity: free > 0 ? 1 : 0.45 }]}
              >
                <Canvas style={{ width: 58, height: 58 }}>
                  <ItemArt id={item.id} x={2} y={2} width={54} height={54} />
                </Canvas>
                <View
                  className="absolute -top-1 -right-1 rounded-full px-1.5 border-2 border-card"
                  style={{ backgroundColor: free > 0 ? RARITY_COLOR[item.rarity].dark : colors.muted }}
                >
                  <AppText weight="heavy" tone="white" className="text-xs">
                    {free}
                  </AppText>
                </View>
                {footprintLabel(item.id) && (
                  <View className="absolute bottom-1 left-1">
                    <FootprintShape itemId={item.id} />
                  </View>
                )}
              </Tap>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

/** Orange outline chip from the reference ("◎ Set Location"). */
function Chip({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  onPress?: () => void;
  testID?: string;
}) {
  return (
    <Tap
      onPress={onPress}
      testID={testID}
      haptics="tick"
      className="flex-row items-center bg-accent-soft rounded-chip px-3 py-1.5"
    >
      <Feather name={icon} size={13} color={colors.accent.DEFAULT} />
      <AppText weight="strong" className="text-xs ml-1.5">
        {label}
      </AppText>
    </Tap>
  );
}

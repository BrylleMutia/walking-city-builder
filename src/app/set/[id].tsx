import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Canvas, Circle, Group, LinearGradient, Oval, Path, Rect, vec } from '@shopify/react-native-skia';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Image, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ItemArt } from '../../components/items/ItemArt';
import { SetPityCard } from '../../components/pity/SetPityCard';
import { AppText } from '../../components/ui/AppText';
import { GlowTag } from '../../components/ui/GlowTag';
import { PackThumb } from '../../components/ui/illustrations';
import {
  Card,
  IconButton,
  Meta,
  PillButton,
  PriceTag,
  SquareButton,
  formatNumber,
} from '../../components/ui/kit';
import { Popover } from '../../components/ui/Popover';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Tap } from '../../components/ui/Tap';
import { toast } from '../../components/ui/toast';
import { RARITY_COLOR, RARITY_LABEL, RARITY_ORDER, RARITY_WEIGHTS, FOIL_CHANCE } from '../../data/rarity';
import { getListing, type SetListing } from '../../data/sets';
import { PITY, legendaryPackChance, pctLabel, pityOf, type Pity } from '../../logic/pity';
import type { ItemDef } from '../../data/sets/types';
import { buyErrorMessage } from '../../state/messages';
import {
  collectedCount,
  isSetComplete,
  ownedA11yLabel,
  ownedLabel,
  stepsForWood,
  type Owned,
} from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { cardShadow, colors } from '../../theme/tokens';

export default function SetDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const listing = getListing(id);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const balance = useGameStore((s) => s.balance);
  const collection = useGameStore((s) => s.collection);
  const collected = listing?.set ? collectedCount({ collection }, listing.set) : 0;
  const pity = pityOf(useGameStore((s) => s.pity), id);
  const buyPack = useGameStore((s) => s.buyPack);
  const cloud = useGameStore((s) => s.cloud);
  const [buying, setBuying] = useState(false);
  const [showOdds, setShowOdds] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Stable, so the popover's back-button listener isn't re-added on every render.
  const closeOdds = useCallback(() => setShowOdds(false), []);
  // Where the % button really is (in the bar, which spans the screen), so the
  // tooltip's caret points at its centre.
  const [oddsAnchor, setOddsAnchor] = useState({ x: 24, width: 56, height: 56 });

  if (!listing) {
    return (
      <View className="flex-1 bg-canvas items-center justify-center px-10">
        <AppText weight="strong" className="text-base text-center">
          This set isn’t in the shop any more
        </AppText>
        <PillButton
          label="Back to the shop"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/shop'))}
          style={{ marginTop: 16, alignSelf: 'stretch' }}
        />
      </View>
    );
  }

  const live = !!listing.set;
  const barPad = Math.max(insets.bottom, 14) + 6;
  const short = Math.max(0, listing.price - balance);
  const heroH = Math.round(width * 0.92);

  const buy = async () => {
    if (!live || buying) return;
    setBuying(true);
    // The server takes the Wood and rolls the cards, so this needs a connection.
    const result = await buyPack(listing.id);
    setBuying(false);
    if (result.ok) {
      router.push('/open-pack');
    } else if (result.reason === 'delivered_late') {
      toast.success('Pack bought', { id: 'buy-error', description: buyErrorMessage(result.reason) });
    } else {
      // Same id: tapping Buy again updates the toast instead of stacking copies.
      toast.error('Couldn’t buy pack', { id: 'buy-error', description: buyErrorMessage(result.reason) });
    }
  };
  const offline = cloud === 'offline' || cloud === 'signin_disabled';

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 130 }}>
        {/* illustrated header */}
        <View className="mx-3 rounded-card overflow-hidden" style={{ marginTop: insets.top + 4, height: heroH }}>
          <SetScene listing={listing} width={width - 24} height={heroH} />
          <View className="absolute left-4" style={{ top: 14 }}>
            <IconButton icon="chevron-left" onPress={() => router.back()} accessibilityLabel="Back" testID="set-back" />
          </View>
          {listing.set && isSetComplete({ collection }, listing.set) && (
            // Level with the back button's centre (44 tall at top 14; the tag is 22).
            <View className="absolute right-4" style={{ top: 25 }}>
              <GlowTag variant="completed" testID="set-completed" />
            </View>
          )}
        </View>

        {/* name card overlapping the picture, price tag on the right */}
        <View className="flex-row items-start px-6 -mt-14">
          <Card className="flex-1 px-5 py-4 mr-3 rounded-tile">
            <AppText weight="heavy" className="text-xl">
              {listing.name}
            </AppText>
            <View className="flex-row mt-1.5" style={{ gap: 14 }}>
              <Meta icon="layers" label={listing.tagline} />
            </View>
          </Card>
          <View className="pt-6">
            <PriceTag label={live ? formatNumber(listing.price) : 'Soon'} wood={live} />
          </View>
        </View>

        <View className="px-6 mt-6">
          <AppText weight="heavy" className="text-base">
            About this set
          </AppText>
          <AppText tone="soft" className="text-sm mt-2 leading-6" numberOfLines={expanded ? undefined : 3}>
            {listing.blurb}{' '}
            {live
              ? 'Each pack holds 5 cards. Every card is a street, prop or building for your city, and any card has a 10% chance to be foil.'
              : 'This set is still being built. Keep walking and save up Wood for it.'}
          </AppText>
          <Tap onPress={() => setExpanded((v) => !v)} haptics="tick" style={{ alignSelf: 'flex-start' }}>
            <AppText weight="strong" tone="primary" className="text-sm mt-1">
              {expanded ? 'Show less' : 'Show more'}
            </AppText>
          </Tap>
        </View>

        {live && listing.set && (
          <View className="px-6 mt-6">
            <SetPityCard set={listing.set} pity={pity} collection={collection} />
          </View>
        )}

        {live && listing.set && (
          <View className="mt-6">
            <View className="px-6 mb-3">
              <View className="flex-row items-center justify-between">
                <AppText weight="heavy" className="text-base">
                  In this set
                </AppText>
                <AppText tone="soft" className="text-xs" testID="set-collected-count">
                  {collected} of {listing.set.items.length} collected
                </AppText>
              </View>
              <ProgressBar pct={collected / listing.set.items.length} className="mt-2" />
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 16, gap: 12 }}
            >
              {[...listing.set.items].reverse().map((item) => (
                <ItemTile
                  key={item.id}
                  item={item}
                  owned={collection[item.id]}
                  poolSize={listing.set!.items.filter((i) => i.rarity === item.rarity).length}
                />
              ))}
            </ScrollView>
          </View>
        )}
      </ScrollView>


      {/* sticky actions, like "🔖 Book Now" */}
      <View
        className="absolute left-0 right-0 bottom-0 px-6 pt-3 bg-canvas flex-row items-center"
        style={{ paddingBottom: barPad, gap: 12 }}
      >
        <View onLayout={(e) => setOddsAnchor(e.nativeEvent.layout)}>
          <SquareButton
            icon="percent"
            outline
            active={showOdds}
            testID="toggle-odds"
            onPress={() => setShowOdds((v) => !v)}
            accessibilityLabel={showOdds ? 'Hide drop rates' : 'Show drop rates'}
          />
        </View>
        <View className="flex-1">
          {live ? (
            <PillButton
              label={
                short > 0
                  ? `~${formatNumber(stepsForWood(short))} more steps to go`
                  : buying
                    ? 'Buying…'
                    : offline
                      ? 'Offline · tap to retry'
                      : 'Buy pack'
              }
              icon={short > 0 ? 'lock' : offline ? 'wifi-off' : 'shopping-bag'}
              // The cost sits on the button only while it actually says "Buy pack".
              price={short > 0 || buying || offline ? undefined : listing.price}
              disabled={short > 0 || buying}
              onPress={buy}
              testID="buy-pack"
            />
          ) : (
            <PillButton label="Coming soon" disabled />
          )}
        </View>
      </View>

      {/* Drop rates: a tooltip above the % button, its caret on the button's centre. */}
      <Popover
        open={live && showOdds}
        onClose={closeOdds}
        style={{ left: oddsAnchor.x, bottom: barPad + oddsAnchor.height + 12, width: 260 }}
        caretX={oddsAnchor.width / 2}
        testID="odds-popover"
      >
        <OddsTable pity={pity} />
      </Popover>
    </View>
  );
}


function OddsTable({ pity }: { pity: Pity }) {
  return (
    <View>
      <AppText weight="strong" className="text-sm mb-2">
        Drop rates per card
      </AppText>
      {RARITY_ORDER.map((r) => (
        <View key={r} className="flex-row items-center py-1">
          <View className="w-2.5 h-2.5 rounded-full mr-2" style={{ backgroundColor: RARITY_COLOR[r].main }} />
          <AppText className="text-sm flex-1">{RARITY_LABEL[r]}</AppText>
          <AppText weight="strong" className="text-sm">
            {Math.round(RARITY_WEIGHTS[r] * 100)}%
          </AppText>
        </View>
      ))}
      <View className="flex-row items-center pt-2 mt-1 border-t border-line">
        <AppText className="text-sm flex-1">Foil (any card)</AppText>
        <AppText weight="strong" className="text-sm">
          {Math.round(FOIL_CHANCE * 100)}%
        </AppText>
      </View>
      {/* This player's odds and the rules behind them, before and after they kick in. */}
      <AppText weight="strong" className="text-sm mt-3 mb-1">
        Guarantees
      </AppText>
      <View className="flex-row items-center py-1" testID="odds-next-pack">
        <View className="w-2.5 h-2.5 rounded-full mr-2" style={{ backgroundColor: RARITY_COLOR.legendary.main }} />
        <AppText className="text-sm flex-1">Your next pack</AppText>
        <AppText weight="strong" className="text-sm">
          {pctLabel(legendaryPackChance(pity.sinceLegendary), 1)} Legendary
        </AppText>
      </View>
      {[
        `Legendary odds rise from the ${PITY.softStart}th pack`,
        `Legendary guaranteed by the ${PITY.hard}th pack`,
        `Epic or better every ${PITY.epicFloor} packs`,
      ].map((rule) => (
        <AppText key={rule} tone="soft" className="text-xs leading-5">
          {rule}
        </AppText>
      ))}
    </View>
  );
}

function ItemTile({ item, owned, poolSize }: { item: ItemDef; owned: Owned | undefined; poolSize: number }) {
  const c = RARITY_COLOR[item.rarity];
  const chance = (RARITY_WEIGHTS[item.rarity] / poolSize) * 100;
  const badge = ownedLabel(owned);
  const foils = owned?.foil ?? 0;
  return (
    <View
      className="bg-card rounded-tile p-2"
      style={[cardShadow, { width: 128 }]}
      accessible
      accessibilityLabel={ownedA11yLabel(item, owned)}
      testID={`set-item-${item.id}`}
    >
      {/* A missing item keeps its art in view (it's what the next pack could bring) but faded on plain
          grey, so the gaps stand out from the tinted, owned tiles at a glance. */}
      <View
        className="rounded-chip overflow-hidden"
        style={{ height: 104, backgroundColor: badge ? c.light + '66' : colors.line }}
      >
        <Canvas style={{ width: 112, height: 104, opacity: badge ? 1 : 0.4 }}>
          <ItemArt id={item.id} x={6} y={6} width={100} height={92} />
        </Canvas>
        {badge ? (
          <View className="absolute top-1.5 right-1.5 bg-primary rounded-full pl-1 pr-1.5 py-0.5 flex-row items-center">
            <Feather name="check" size={10} color={colors.card} style={{ marginRight: 2 }} />
            <AppText weight="heavy" tone="white" className="text-[10px]">
              {badge}
            </AppText>
          </View>
        ) : (
          <View className="absolute top-1.5 right-1.5 bg-card rounded-full px-1.5 py-0.5">
            <AppText weight="strong" tone="soft" className="text-[10px]">
              Not yet
            </AppText>
          </View>
        )}
        {foils > 0 && (
          <View className="absolute top-1.5 left-1.5 bg-card rounded-full w-5 h-5 items-center justify-center">
            <MaterialCommunityIcons name="star-four-points" size={11} color={colors.sky.dark} />
          </View>
        )}
      </View>
      <AppText weight="strong" className="text-xs mt-2" numberOfLines={1}>
        {item.name}
      </AppText>
      <View className="flex-row items-center mt-0.5">
        <View className="w-2 h-2 rounded-full mr-1" style={{ backgroundColor: c.main }} />
        <AppText tone="soft" className="text-[10px]">
          {RARITY_LABEL[item.rarity]} · {chance < 1 ? chance.toFixed(1) : Math.round(chance)}%
        </AppText>
      </View>
    </View>
  );
}

/**
 * Header picture. A set with banner art shows that (it's a whole scene, so no pack on top: it would
 * cover the scene's focal point). Otherwise: sky, hills and a few of the set's buildings, with the pack in front.
 */
function SetScene({ listing, width, height }: { listing: SetListing; width: number; height: number }) {
  if (listing.banner) {
    // Explicit height: a required image otherwise defaults to its file's pixel size. Width is 100% of
    // the hero box: the window width can be a few dp off the laid-out box, which left a gap on the right.
    // The name card overlaps the bottom ~56 dp, which is plain ground in the art.
    return (
      <Image source={listing.banner} resizeMode="cover" style={{ width: '100%', height }} accessibilityIgnoresInvertColors />
    );
  }
  return <DrawnScene listing={listing} width={width} height={height} />;
}

function DrawnScene({ listing, width, height }: { listing: SetListing; width: number; height: number }) {
  const showcase = useMemo(() => {
    const items = listing.set?.items ?? [];
    const pick = (id: string) => items.find((i) => i.id === id);
    return [pick('bakery'), pick('clock-tower'), pick('grand-theater')].filter(Boolean) as ItemDef[];
  }, [listing]);
  const w = width;
  const h = height;
  const ground = h * 0.66;
  return (
    <View style={{ width, height }}>
      <Canvas style={{ width, height }}>
        <Rect x={0} y={0} width={w} height={h}>
          <LinearGradient start={vec(0, 0)} end={vec(0, h)} colors={['#58B9F2', '#BDE8FF', '#E6F8F0']} />
        </Rect>
        <Circle cx={w * 0.8} cy={h * 0.18} r={w * 0.07} color={colors.sun} />
        {[
          [0.12, 0.2, 1],
          [0.62, 0.3, 0.8],
        ].map(([x, y, s], i) => (
          <Group key={i} transform={[{ translateX: w * x }, { translateY: h * y }, { scale: s }]}>
            <Oval x={0} y={10} width={70} height={22} color="#FFFFFF" />
            <Circle cx={24} cy={12} r={14} color="#FFFFFF" />
            <Circle cx={44} cy={8} r={17} color="#FFFFFF" />
          </Group>
        ))}
        <Path
          path={`M0 ${ground} Q${w * 0.3} ${ground - h * 0.16} ${w * 0.55} ${ground - h * 0.05} Q${w * 0.8} ${ground - h * 0.14} ${w} ${ground - h * 0.04} L${w} ${h} L0 ${h} Z`}
          color="#8CCB6A"
        />
        {showcase.map((item, i) => {
          const bw = w * (i === 1 ? 0.34 : 0.3);
          const bh = h * (i === 1 ? 0.5 : 0.36);
          const x = [w * 0.02, w * 0.33, w * 0.66][i];
          const y = ground - bh * 0.78 - (i === 1 ? h * 0.06 : 0);
          return <ItemArt key={item.id} id={item.id} x={x} y={y} width={bw} height={bh} />;
        })}
        <Path
          path={`M0 ${h * 0.86} Q${w * 0.5} ${h * 0.76} ${w} ${h * 0.86} L${w} ${h} L0 ${h} Z`}
          color="#62B86B"
        />
      </Canvas>
      <View
        className="absolute"
        style={{ left: w * 0.5 - w * 0.12, top: h * 0.5, transform: [{ rotate: '-7deg' }] }}
      >
        <PackThumb listing={listing} width={w * 0.24} />
      </View>
    </View>
  );
}

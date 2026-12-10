import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useIsFocused } from 'expo-router';
import React, { useState } from 'react';
import { Image, ScrollView, View, useWindowDimensions } from 'react-native';

import { AppText } from '../../components/ui/AppText';
import { Carousel } from '../../components/ui/Carousel';
import { GlowTag } from '../../components/ui/GlowTag';
import { PackThumb } from '../../components/ui/illustrations';
import { Card, Meta, SectionHeader, WoodPill, formatNumber } from '../../components/ui/kit';
import { ConnectionChip } from '../../components/ui/ConnectionChip';
import { Screen } from '../../components/ui/Screen';
import { Tap } from '../../components/ui/Tap';
import { WoodIcon } from '../../components/ui/WoodIcon';
import {
  SET_LISTINGS,
  bannerSubtitle,
  featuredListings,
  listingDiscount,
  setCountLabel,
  type SetListing,
} from '../../data/sets';
import { pityOf, shopPityTag, type PityBySet } from '../../logic/pity';
import { collectedCount, isSetComplete } from '../../state/gameLogic';
import { useGameStore } from '../../state/useGameStore';
import { cardShadow, colors } from '../../theme/tokens';

export default function ShopScreen() {
  const { width } = useWindowDimensions();
  const balance = useGameStore((s) => s.balance);
  const collection = useGameStore((s) => s.collection);
  const pity = useGameStore((s) => s.pity);
  const refreshAll = useGameStore((s) => s.refreshAll);
  const cardW = Math.min(190, width * 0.46);

  return (
    <Screen onRefresh={refreshAll}>
      <View className="flex-row items-center justify-between">
        <View>
          <AppText tone="soft" className="text-sm">
            Spend your Wood
          </AppText>
          <AppText weight="heavy" className="text-2xl">
            Pack shop
          </AppText>
        </View>
        <WoodPill balance={balance} />
      </View>
      <ConnectionChip className="mt-3" />

      {/* Screen pads the page with px-6 (24 on each side): a first guess until it's measured. */}
      <FeaturedCarousel estimatedWidth={width - 48} />

      <View className="mt-7">
        <SectionHeader title="Booster packs" right={<PullHistoryChip />} />
        {/* Under the title, not beside it: next to the chip the header overflows at 360 dp. */}
        <AppText weight="semi" tone="soft" className="text-sm -mt-3 mb-3" testID="shop-set-count">
          {setCountLabel()}
        </AppText>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="-mx-6"
        contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 20, gap: 14 }}
      >
        {SET_LISTINGS.map((l) => (
          <SetCard
            key={l.id}
            listing={l}
            width={cardW}
            collected={l.set ? collectedCount({ collection }, l.set) : 0}
            pity={pity}
          />
        ))}
      </ScrollView>

      <Card className="mt-2 p-4 rounded-tile">
        <AppText weight="strong" className="text-sm">
          How it works
        </AppText>
        <AppText tone="soft" className="text-xs mt-1 leading-5">
          Each step you walk has a 1 in 10 chance to turn up 1 Wood. Spend Wood on booster packs,
          then place what you pull in your city.
        </AppText>
      </Card>
    </Screen>
  );
}

/** Every card this player has pulled, a page at a time (`/pulls`): next to the packs that made them. */
function PullHistoryChip() {
  return (
    <Tap
      onPress={() => router.push('/pulls')}
      haptics="tick"
      hitSlop={10}
      testID="shop-open-pulls"
      accessibilityLabel="Pull history"
      className="flex-row items-center bg-primary-soft rounded-chip px-3 py-1.5"
    >
      <MaterialCommunityIcons name="history" size={15} color={colors.primary.dark} />
      <AppText weight="strong" tone="primary" className="text-xs ml-1.5" numberOfLines={1}>
        Pull history
      </AppText>
    </Tap>
  );
}

/** Pixel size of the shop banner art: the box keeps this ratio so the scene is never cropped. */
const SHOP_BANNER_RATIO = 1011 / 645;
const FEATURED = featuredListings();

/** Every live set's banner, in Shop order, swiping and moving on by itself. */
function FeaturedCarousel({ estimatedWidth }: { estimatedWidth: number }) {
  // Slides move by exactly the carousel's width, so it has to be the laid-out width: the
  // window-based guess can be a few dp off, which would show a sliver of the next slide.
  const [width, setWidth] = useState(estimatedWidth);
  const focused = useIsFocused();
  const collection = useGameStore((s) => s.collection);
  const height = Math.round(width / SHOP_BANNER_RATIO);

  return (
    <View
      className="bg-mint rounded-card mt-6 overflow-hidden"
      style={{ height }}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
    >
      <Carousel
        count={FEATURED.length}
        width={width}
        height={height}
        paused={!focused}
        testID="featured-carousel"
        renderSlide={(i) => (
          <FeaturedSlide
            listing={FEATURED[i]}
            height={height}
            complete={!!FEATURED[i].set && isSetComplete({ collection }, FEATURED[i].set)}
            // "New" to this player: nothing pulled from the set yet. A tag on every
            // slide forever stopped meaning anything.
            fresh={!!FEATURED[i].set && collectedCount({ collection }, FEATURED[i].set) === 0}
          />
        )}
      />
    </View>
  );
}

function FeaturedSlide({
  listing,
  height,
  complete,
  fresh,
}: {
  listing: SetListing;
  height: number;
  complete: boolean;
  fresh: boolean;
}) {
  return (
    <Tap
      onPress={() => router.push(`/set/${listing.id}`)}
      scaleTo={0.98}
      testID={`featured-${listing.id}`}
      accessibilityLabel={`Open ${listing.name}`}
    >
      {/* Explicit height: a required image otherwise renders at its file's pixel size. */}
      <Image source={listing.shopBanner} resizeMode="cover" style={{ width: '100%', height }} accessibilityIgnoresInvertColors />
      {(complete || fresh) && (
        <View className="absolute" style={{ top: 10, left: 10 }}>
          <GlowTag variant={complete ? 'completed' : 'new'} testID={`featured-${listing.id}-${complete ? 'completed' : 'new'}`} />
        </View>
      )}
      {/* A slim, see-through bar over the plain ground at the bottom of each scene. */}
      <View
        className="absolute flex-row items-center rounded-tile pl-3 pr-2 py-2"
        style={{ left: 10, right: 10, bottom: 10, backgroundColor: colors.card + 'E6' }}
      >
        <View className="flex-1 mr-2">
          <AppText weight="strong" className="text-sm" numberOfLines={1}>
            {listing.shopTitle}
          </AppText>
          <AppText tone="soft" className="text-[11px]" numberOfLines={1}>
            {bannerSubtitle(listing)}
          </AppText>
        </View>
        <View className="bg-mint rounded-full items-center justify-center" style={{ width: 28, height: 28 }}>
          <Feather name="chevron-right" size={16} color={colors.ink.DEFAULT} />
        </View>
      </View>
    </Tap>
  );
}

function SetCard({
  listing,
  width,
  collected,
  pity,
}: {
  listing: SetListing;
  width: number;
  collected: number;
  pity: PityBySet;
}) {
  const live = !!listing.set;
  const pityTag = live ? shopPityTag(pityOf(pity, listing.id)) : null;
  const total = listing.set?.items.length ?? 0;
  const deal = listingDiscount(listing);
  const picH = width * 0.82;
  const label = live
    ? [
        listing.name,
        `${formatNumber(listing.price)} Wood`,
        deal && `${deal.percent}% off`,
        `${collected} of ${total} collected`,
        pityTag && (pityTag === 'guaranteed' ? 'Legendary guaranteed next pack' : 'Legendary soon'),
      ]
        .filter(Boolean)
        .join(', ')
    : `${listing.name}, coming soon`;
  return (
    <Tap
      onPress={() => router.push(`/set/${listing.id}`)}
      testID={`set-card-${listing.id}`}
      accessibilityLabel={label}
      className="bg-card rounded-card p-2.5"
      surfaceStyle={cardShadow}
    >
      <View
        className="rounded-tile items-center justify-center overflow-hidden"
        style={{ width, height: picH, backgroundColor: listing.wrapper.gradient[0] + '40' }}
      >
        <View style={{ transform: [{ rotate: '-6deg' }], opacity: live ? 1 : 0.55 }}>
          <PackThumb listing={listing} width={picH * 0.52} />
        </View>
        {deal && (
          <View
            className="absolute bg-accent rounded-chip px-2 py-1"
            style={{ top: 10, left: 10 }}
            testID={`set-card-${listing.id}-discount`}
          >
            <AppText weight="heavy" tone="white" className="text-xs">
              -{deal.percent}%
            </AppText>
          </View>
        )}
        {pityTag && (
          <View className="absolute" style={{ bottom: 10, left: 10 }}>
            <GlowTag variant={pityTag} testID={`shop-pity-${listing.id}`} />
          </View>
        )}
        <View className="absolute top-2.5 right-2.5">
          {live ? (
            // Inline padding: the digits need room past the pill's rounded ends.
            <View
              className="flex-row items-center bg-card rounded-chip"
              style={{ gap: 5, paddingLeft: 9, paddingRight: 12, paddingVertical: 5 }}
            >
              {deal && (
                // The regular price, struck through: the deal at a glance.
                <AppText tone="soft" className="text-[11px]" style={{ textDecorationLine: 'line-through' }}>
                  {formatNumber(deal.regular)}
                </AppText>
              )}
              <WoodIcon size={14} />
              <AppText weight="heavy" tone="accent" className="text-xs">
                {formatNumber(listing.price)}
              </AppText>
            </View>
          ) : (
            <View className="bg-ink rounded-chip px-2.5 py-1">
              <AppText weight="strong" tone="white" className="text-[10px]">
                Coming soon
              </AppText>
            </View>
          )}
        </View>
      </View>
      <View className="px-1.5 pt-2.5 pb-1" style={{ width }}>
        <AppText weight="strong" className="text-base" numberOfLines={1}>
          {listing.name}
        </AppText>
        <View className="flex-row items-center justify-between mt-1">
          <Meta icon="layers" label={listing.tagline.split(' · ')[0]} />
          {/* Distinct items owned, the same count as the set page and the Completed tag. */}
          {live && <Meta icon="grid" label={`${collected}/${total}`} color={colors.muted} />}
        </View>
      </View>
    </Tap>
  );
}

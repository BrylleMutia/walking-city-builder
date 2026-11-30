import { cozyDowntown } from './cozyDowntown';
import { neonHarbor } from './neonHarbor';
import { blossomGardens } from './blossomGardens';
import type { ImageSourcePropType } from 'react-native';

import type { CardSet } from './types';

export interface SetListing {
  id: string;
  name: string;
  tagline: string;
  blurb: string;
  /** Price of one booster pack, in Wood. Must match the server's `card_sets.price`. */
  price: number;
  wrapper: CardSet['wrapper'];
  /**
   * Scene art for the top of the set's page. Without it the page draws its Skia scene
   * (sky, hills, three of the set's buildings and the pack).
   */
  banner?: ImageSourcePropType;
  /**
   * Full-card art (1011×645) for the Shop's featured carousel; the title card sits over its
   * bottom edge. Live listings without it stay out of the carousel.
   */
  shopBanner?: ImageSourcePropType;
  /** Headline on the set's carousel slide. */
  shopTitle: string;
  /** Present only for sets that can actually be opened. */
  set?: CardSet;
}

export const SET_LISTINGS: SetListing[] = [
  {
    id: cozyDowntown.id,
    name: cozyDowntown.name,
    tagline: cozyDowntown.tagline,
    blurb:
      'A warm little main street of cafés and brick townhouses. The rarest packs hold a clock tower and a grand theater.',
    price: 300,
    wrapper: cozyDowntown.wrapper,
    shopTitle: 'Start your town here',
    banner: require('../../../assets/booster/cozy-downtown-main-street-sunset-mockup.webp'),
    shopBanner: require('../../../assets/booster/cozy-downtown-shop-banner-full-card.webp'),
    set: cozyDowntown,
  },
  {
    id: neonHarbor.id,
    name: neonHarbor.name,
    tagline: neonHarbor.tagline,
    blurb:
      'A night-time port of boardwalks and fish stalls, lit by a retro arcade. Lucky pulls bring a lighthouse or a ferris wheel.',
    price: 500,
    wrapper: neonHarbor.wrapper,
    shopTitle: 'Light up the harbor',
    banner: require('../../../assets/booster/neon-harbor-lighthouse-watch.webp'),
    shopBanner: require('../../../assets/booster/neon-harbor-shop-banner-full-card.webp'),
    set: neonHarbor,
  },
  {
    id: blossomGardens.id,
    name: blossomGardens.name,
    tagline: blossomGardens.tagline,
    blurb:
      'Koi ponds, stepping stones and a moon bridge for a quieter corner of the city. The rarest packs hold a pagoda and a great cherry tree.',
    price: 500,
    wrapper: blossomGardens.wrapper,
    shopTitle: 'Rest under the cherry tree',
    banner: require('../../../assets/booster/blossom-gardens-under-the-great-cherry.webp'),
    shopBanner: require('../../../assets/booster/blossom-gardens-shop-banner-full-card.webp'),
    set: blossomGardens,
  },
];

export const getListing = (id: string | undefined) => SET_LISTINGS.find((s) => s.id === id);

/** Live listings with carousel art, in Shop order: the slides of the Shop's featured carousel. */
export function featuredListings(listings: SetListing[] = SET_LISTINGS): SetListing[] {
  return listings.filter((l) => l.set && l.shopBanner);
}

/**
 * The carousel slide's second line: "Neon Harbor · 13 to collect", and for the cheapest
 * live set "Cozy Downtown · cheapest packs, 13 to collect". Worked out from the listings
 * so it can't drift when prices or items change.
 */
export function bannerSubtitle(listing: SetListing, listings: SetListing[] = SET_LISTINGS): string {
  const total = listing.set?.items.length ?? 0;
  const live = listings.filter((l) => l.set);
  const cheapest = live.length > 1 && live.every((l) => l.id === listing.id || l.price > listing.price);
  return `${listing.name} · ${cheapest ? 'cheapest packs, ' : ''}${total} to collect`;
}

/**
 * A cheaper set shown as a deal against the regular pack price (the highest live one):
 * Cozy Downtown at 300 vs 500 → { percent: 40, regular: 500 }. Display only, the server
 * charges `price`; worked out from the listings so it follows any price change.
 */
export function listingDiscount(
  listing: SetListing,
  listings: SetListing[] = SET_LISTINGS,
): { percent: number; regular: number } | null {
  if (!listing.set) return null;
  const regular = Math.max(...listings.filter((l) => l.set).map((l) => l.price));
  const percent = Math.round((1 - listing.price / regular) * 100);
  return percent > 0 ? { percent, regular } : null;
}

/**
 * The live set whose pack costs least (the first one in Shop order on a tie): the pack a
 * player can afford soonest. Coming-soon listings have no pack to buy, so they're skipped.
 */
export function cheapestListing(listings: SetListing[] = SET_LISTINGS): SetListing | undefined {
  return listings.reduce<SetListing | undefined>(
    (best, l) => (l.set && (!best || l.price < best.price) ? l : best),
    undefined,
  );
}

/** "2 out · 1 soon" for the Shop's section header; just "N sets" once every set is out. */
export function setCountLabel(listings: SetListing[] = SET_LISTINGS): string {
  const out = listings.filter((l) => l.set).length;
  const soon = listings.length - out;
  return soon === 0 ? `${out} sets` : `${out} out · ${soon} soon`;
}

/** Every set that can be opened, in Shop order. Their items make up the whole catalogue. */
export const PLAYABLE_SETS: CardSet[] = SET_LISTINGS.flatMap((l) => (l.set ? [l.set] : []));

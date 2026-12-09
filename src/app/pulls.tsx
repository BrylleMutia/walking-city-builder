import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '../components/ui/AppText';
import { Card, IconButton, PillButton, TextButton } from '../components/ui/kit';
import { Screen } from '../components/ui/Screen';
import { Tap } from '../components/ui/Tap';
import { getItem } from '../data/items';
import { RARITY_COLOR, RARITY_LABEL } from '../data/rarity';
import { PLAYABLE_SETS } from '../data/sets';
import { clampPage, pullRowLabel, pullWhen, pullsFilterFrom, setName, startsPack } from '../logic/pulls';
import { PULLS_PAGE_SIZE, getMyPulls } from '../state/backend';
import { pageCount, type PullPage, type PulledCard } from '../state/pullsState';
import { colors } from '../theme/tokens';
import { fadeIn, riseIn } from '../theme/motion';

/**
 * Column widths, shared by the header and the rows so they line up. Sized for
 * a 360 dp screen: the item column takes what's left (~77 dp there), the date
 * and set cells may wrap to two lines, and the header labels fit unclipped.
 */
const COL = { date: 54, rarity: 76, set: 66, gap: 8 } as const;

const pageKey = (filter: string | null, page: number) => `${filter ?? 'all'}:${page}`;

/**
 * Pull history (Profile → Collection → "Pull history", #95): every card the
 * player pulled, newest pack first, 10 a page from `get_my_pulls` (#94), with a
 * set filter. Loaded pages stay in memory while the page is open, so paging
 * back is instant; nothing is persisted. Pages are counted from the server's
 * `total`, never from the rows that arrived: `toPullPage` drops cards this
 * build doesn't ship, so a page can hold fewer than 10.
 */
export default function PullsScreen() {
  const params = useLocalSearchParams<{ set?: string }>();
  const paramFilter = pullsFilterFrom(params.set);
  const [filter, setFilter] = useState(paramFilter);
  const [page, setPage] = useState(0);
  // A link to /pulls?set=… while the page is already open changes only the
  // param: follow it, as React's "adjust state when a prop changes" pattern does.
  const [linkedFilter, setLinkedFilter] = useState(paramFilter);
  if (paramFilter !== linkedFilter) {
    setLinkedFilter(paramFilter);
    setFilter(paramFilter);
    setPage(0);
  }
  const [pages, setPages] = useState<Record<string, PullPage>>({});
  const [failedKey, setFailedKey] = useState<string | null>(null);
  // Requests already on their way, so a re-render doesn't send a second one;
  // `gen` drops answers from before a refresh.
  const inflight = useRef(new Map<string, Promise<boolean>>());
  const gen = useRef(0);

  const key = pageKey(filter, page);
  const data = pages[key];

  const load = useCallback((f: string | null, p: number, replace: boolean) => {
    const k = pageKey(f, p);
    const pending = inflight.current.get(k);
    if (pending) return pending;
    const g = gen.current;
    const req = getMyPulls({ setId: f, page: p }).then(
      (res) => {
        if (g !== gen.current) return true;
        // A refresh starts over: newer packs shift every page after this one.
        setPages((prev) => (replace ? { [k]: res } : { ...prev, [k]: res }));
        setFailedKey((cur) => (cur === k ? null : cur));
        // The total can shrink between visits (a reset on another phone): move to a page that exists.
        const fit = clampPage(p, res.total, PULLS_PAGE_SIZE);
        if (fit !== p) setPage((cur) => (cur === p ? fit : cur));
        return true;
      },
      () => {
        if (g === gen.current) setFailedKey(k);
        return false;
      },
    );
    const tracked = req.finally(() => {
      if (inflight.current.get(k) === tracked) inflight.current.delete(k);
    });
    inflight.current.set(k, tracked);
    return tracked;
  }, []);

  useEffect(() => {
    if (!data && failedKey !== key) void load(filter, page, false);
  }, [data, failedKey, key, filter, page, load]);

  const onRefresh = useCallback(() => {
    gen.current += 1;
    inflight.current.clear();
    setFailedKey(null);
    // Keeps what's on screen until the fresh page arrives (or offline, for good).
    return load(filter, page, true);
  }, [load, filter, page]);

  const choose = (f: string | null) => {
    setFilter(f);
    setPage(0);
    setFailedKey(null);
  };

  // While the next page loads, its count comes from any page of the same filter already here.
  const total = data?.total ?? Object.entries(pages).find(([k]) => k.startsWith(`${filter ?? 'all'}:`))?.[1].total;
  const pagesTotal = total === undefined ? 0 : pageCount(total, PULLS_PAGE_SIZE);
  const offline = !data && failedKey === key;

  return (
    <Screen onRefresh={onRefresh}>
      <View className="flex-row items-center">
        <IconButton icon="chevron-left" onPress={() => router.back()} accessibilityLabel="Back" testID="pulls-back" />
        <AppText weight="heavy" className="text-2xl flex-1 ml-3">
          Pull history
        </AppText>
      </View>

      <Animated.View entering={fadeIn()} className="mt-5 -mx-6">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 24, gap: 8 }}
        >
          <FilterChip label="All" on={filter === null} onPress={() => choose(null)} testID="pulls-filter-all" />
          {PLAYABLE_SETS.map((set) => (
            <FilterChip
              key={set.id}
              label={set.name}
              on={filter === set.id}
              onPress={() => choose(set.id)}
              testID={`pulls-filter-${set.id}`}
            />
          ))}
        </ScrollView>
      </Animated.View>

      <Animated.View entering={riseIn(60)} className="mt-4">
        {data && data.total === 0 ? (
          <EmptyState filter={filter} />
        ) : offline ? (
          <Note
            icon="wifi-off"
            text="Your pull history needs a connection. Pull down to try again."
            testID="pulls-offline"
          />
        ) : (
          <Card className="px-3 pt-3 pb-1.5">
            <HeaderRow />
            {data ? <Rows key={key} rows={data.rows} /> : <LoadingRows />}
          </Card>
        )}
      </Animated.View>

      {pagesTotal > 0 && !offline && (
        <View className="mt-5">
          <AppText weight="strong" tone="soft" className="text-sm text-center" testID="pulls-page">
            Page {page + 1} of {pagesTotal}
          </AppText>
          {pagesTotal > 1 && (
            <View className="flex-row mt-3" style={{ gap: 12 }}>
              <PillButton
                variant="outline"
                label="Previous"
                disabled={page === 0}
                onPress={() => setPage((p) => Math.max(0, p - 1))}
                style={{ flex: 1 }}
                testID="pulls-prev"
              />
              <PillButton
                variant="outline"
                label="Next"
                disabled={page >= pagesTotal - 1}
                onPress={() => setPage((p) => p + 1)}
                style={{ flex: 1 }}
                testID="pulls-next"
              />
            </View>
          )}
        </View>
      )}
    </Screen>
  );
}

function FilterChip({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID: string }) {
  // Selected is a soft tint with a green edge, not a filled button: the page has none.
  return (
    <Tap
      onPress={onPress}
      haptics="tick"
      testID={testID}
      accessibilityLabel={`${label}${on ? ', selected' : ''}`}
      className={`rounded-full px-4 py-2 border-2 ${on ? 'bg-primary-soft border-primary' : 'bg-card border-line'}`}
    >
      <AppText weight="strong" tone={on ? 'primary' : 'soft'} className="text-sm" numberOfLines={1}>
        {label}
      </AppText>
    </Tap>
  );
}

function HeaderRow() {
  // Each row reads out as one sentence, so screen readers skip the column names.
  return (
    <View
      className="flex-row items-end pb-2 border-b border-line"
      style={{ gap: COL.gap }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <HeaderCell label="Date & time" width={COL.date} />
      <HeaderCell label="Rarity" width={COL.rarity} />
      <HeaderCell label="Item" />
      <HeaderCell label="Set" width={COL.set} />
    </View>
  );
}

function HeaderCell({ label, width }: { label: string; width?: number }) {
  return (
    <AppText weight="semi" tone="soft" className="text-xs" style={width ? { width } : { flex: 1 }} numberOfLines={2}>
      {label}
    </AppText>
  );
}

function Rows({ rows }: { rows: PulledCard[] }) {
  const now = new Date();
  if (rows.length === 0) {
    return (
      <AppText tone="soft" className="text-sm py-3" testID="pulls-unknown">
        These cards are from sets this version doesn&apos;t have yet. Update the app to see them.
      </AppText>
    );
  }
  return rows.map((row, i) => <Row key={`${row.openingId}-${row.position}`} row={row} index={i} now={now} divider={startsPack(rows, i)} />);
}

function Row({ row, index, now, divider }: { row: PulledCard; index: number; now: Date; divider: boolean }) {
  const when = pullWhen(row.openedAt, now);
  const color = RARITY_COLOR[row.rarity];
  return (
    <Animated.View
      entering={fadeIn(index * 25)}
      accessible
      accessibilityLabel={pullRowLabel(row, now)}
      testID={`pull-row-${index}`}
      className={`flex-row items-center ${divider ? 'border-t border-line mt-1.5 pt-3.5 pb-2' : 'py-2'}`}
      style={{ gap: COL.gap }}
    >
      <View style={{ width: COL.date }}>
        <AppText weight="semi" className="text-xs" numberOfLines={2}>
          {when.date}
        </AppText>
        <AppText tone="soft" className="text-xs" numberOfLines={1}>
          {when.time}
        </AppText>
      </View>
      <View className="flex-row items-center" style={{ width: COL.rarity, gap: 5 }}>
        <View className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color.main, borderWidth: 1, borderColor: color.dark }} />
        <AppText weight="semi" className="text-xs flex-shrink" numberOfLines={1}>
          {RARITY_LABEL[row.rarity]}
        </AppText>
      </View>
      <View className="flex-1 flex-row items-center" style={{ gap: 4 }}>
        <AppText weight="strong" className="text-xs flex-shrink" numberOfLines={1}>
          {getItem(row.itemId)?.name ?? row.itemId}
        </AppText>
        {row.foil && <MaterialCommunityIcons name="star-four-points" size={11} color={colors.sky.dark} />}
      </View>
      <AppText tone="soft" className="text-xs" style={{ width: COL.set }} numberOfLines={2}>
        {setName(row.setId)}
      </AppText>
    </Animated.View>
  );
}

/** Grey bars where the rows will be: no spinner, no text to read. */
function LoadingRows() {
  return (
    <View accessible accessibilityLabel="Loading your pulls" testID="pulls-loading">
      {Array.from({ length: 5 }, (_, i) => (
        <View key={i} className="flex-row items-center py-3" style={{ gap: COL.gap }}>
          <View className="h-3 rounded-full bg-line" style={{ width: COL.date - 8 }} />
          <View className="h-3 rounded-full bg-line" style={{ width: COL.rarity - 16 }} />
          <View className="h-3 rounded-full bg-line flex-1" />
          <View className="h-3 rounded-full bg-line" style={{ width: COL.set - 12 }} />
        </View>
      ))}
    </View>
  );
}

/** No pulls at all, or none of the chosen set: say so and point to where they come from. */
function EmptyState({ filter }: { filter: string | null }) {
  const name = filter ? setName(filter) : null;
  return (
    <Card className="px-5 pt-6 pb-2 items-center" testID="pulls-empty">
      <View className="w-12 h-12 rounded-full bg-accent-soft items-center justify-center">
        <MaterialCommunityIcons name="cards-outline" size={24} color={colors.accent.DEFAULT} />
      </View>
      <AppText weight="heavy" className="text-lg mt-3 text-center">
        {name ? `No ${name} pulls yet` : 'No packs opened yet'}
      </AppText>
      <AppText tone="soft" className="text-sm mt-1 text-center">
        {name
          ? 'Open one of its packs and every card you pull shows up here.'
          : 'Every card you pull from a pack shows up here, newest first.'}
      </AppText>
      {filter ? (
        <TextButton label={`See ${name}`} onPress={() => router.push(`/set/${filter}`)} testID="pulls-to-set" />
      ) : (
        <TextButton label="Find a pack" onPress={() => router.navigate('/shop')} testID="pulls-to-shop" />
      )}
    </Card>
  );
}

function Note({ icon, text, testID }: { icon: React.ComponentProps<typeof Feather>['name']; text: string; testID: string }) {
  return (
    <View className="flex-row items-start px-1" testID={testID}>
      <Feather name={icon} size={17} color={colors.primary.dark} style={{ marginTop: 1 }} />
      <AppText tone="soft" className="text-sm flex-1 ml-2">
        {text}
      </AppText>
    </View>
  );
}

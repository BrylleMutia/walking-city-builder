import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { Platform } from 'react-native';
import { createJSONStorage, persist } from 'zustand/middleware';

import { tilesPerCard } from '../data/items';
import { toast } from '../components/ui/toast';
import { isAvatarId, type AvatarId } from '../data/avatars';
import { getListing } from '../data/sets';
import type { ItemId } from '../data/sets/types';
import { setHapticsEnabled } from '../lib/haptics';
import { askPermission, permissionStatus, pushSupported, pushToken } from '../lib/notify';
import { setSoundEnabled } from '../lib/sound';
import type { PackCard } from '../logic/openPack';
import { packPity, pityOf } from '../logic/pity';
import { pushPending, pushWanted, type PushSent } from '../logic/push';
import { DEFAULT_NOTIFY, type NotifySettings } from '../logic/reminders';
import * as api from './backend';
import { BackendError, type BackendReason } from './backend';
import { CACHE_VERSION, migrateCache, sanitizeCache, toCache } from './cache';
import * as G from './gameLogic';
import { markRead, mergeServerNotices, type Notice } from './notifications';
import { applyServerState, toBuyPity, toCitySummary, toPackCards, toPlaced, type ServerState } from './serverState';
import { requestReschedule } from './reminderSync';
import { resyncSteps } from './stepResync';
import type { PlayerStats } from './statsState';

/**
 * Step sensor: `unavailable` = this phone/build can't count steps (Expo Go on
 * Android); `denied` = it could, but the player said no to the permission.
 */
export type SensorStatus = 'checking' | 'live' | 'unavailable' | 'denied';

/**
 * Connection to the game server (Supabase):
 * - connecting: signing in / loading
 * - online: signed in, local state reflects the server
 * - offline: no network or server unreachable (steps keep counting locally and
 *   are credited on the next connect; buying packs is unavailable)
 * - signin_disabled: the project doesn't allow anonymous sign-ins yet
 */
export type CloudStatus = 'connecting' | 'online' | 'offline' | 'signin_disabled';
export type ResetResult = 'done' | 'offline' | 'not_guest' | 'failed';

export interface Settings {
  hapticsOn: boolean;
  /** Pack-reveal chimes. */
  soundOn: boolean;
  /** Testing aids for pack rolls; the server honours them only for tester accounts. */
  forceLegendary: boolean;
  forceFoil: boolean;
}

export interface PendingPack {
  setId: string;
  cards: PackCard[];
  /** Changes with every purchase, so the opening screen can remount per pack. */
  nonce: number;
  /** What the pack changed in its set: first-time pulls, progress, set complete. */
  news: G.PackNews;
}

export type BuyResult = { ok: true } | { ok: false; reason: BackendReason };
/**
 * A pack purchase. `delivered_late`: the answer was lost, but the server did
 * charge it; the cards are already in the collection (no reveal to show).
 */
export type PackResult = { ok: true } | { ok: false; reason: BackendReason | 'delivered_late' };
/**
 * `guest`: no email to sign back in with, so nothing happened. `unsynced`:
 * changes on this phone couldn't reach the server (offline), so nothing happened.
 */
export type SignOutResult = 'ok' | 'guest' | 'unsynced';

interface GameStore extends G.GameData, Settings {
  /** Not persisted. */
  hydrated: boolean;
  sensor: SensorStatus;
  cloud: CloudStatus;
  /** The pack bought most recently, waiting to be opened on the pack screen. */
  pendingPack: PendingPack | null;
  /**
   * City changes made while offline (or whose request was cut off), in order.
   * Persisted, replayed on the next connect before the server state is loaded.
   */
  pendingCity: G.CityOp[];
  /** Persisted: the first-run onboarding is done on this install. */
  onboarded: boolean;
  /** Not persisted (the auth session is the source): the saved email, or null for a guest. */
  accountEmail: string | null;
  /** Persisted: name, goal or avatar changed here and the server doesn't have them yet. */
  profilePending: boolean;
  /**
   * Not persisted. The player pressed "count my steps" during onboarding, so
   * the tracker may start (and show the permission prompt) before `onboarded`.
   */
  stepTrackingRequested: boolean;
  /** Persisted: steps and Wood credited since the "your walk paid off" popup last showed. */
  haul: G.Haul;
  /** Not persisted: the popup is up (set by an app open once the haul is big enough). */
  showHaul: boolean;
  /** Persisted: last known tiles of the cities that aren't active (see cache.ts). */
  cityTiles: Record<string, G.Placed[]>;
  /** Persisted: the newest notifications (the bell on Home), newest first. */
  notifications: Notice[];
  /** Persisted: read on this phone, not yet confirmed by the server (re-sent on connect). */
  notificationsReadPending: string[];
  /** Persisted: the day the "daily goal reached" moment last played. */
  goalCelebratedDay: string | null;
  /** Persisted: the first-visit City hint is done. */
  cityHintSeen: boolean;
  /** Persisted: the player's reminder settings (`enabled` is the master switch). */
  notify: NotifySettings;
  /** Persisted: the player was asked about reminders (the prompt or "not now"). */
  notifyAsked: boolean;
  /**
   * Persisted: a pack-ready reminder was scheduled in this stretch, so no other comes
   * until the player buys a pack or can't afford one any more.
   */
  packReadyNotified: boolean;
  /** Persisted: the player wants news as a push (the phone's setting, like `notify`). */
  pushNews: boolean;
  /**
   * Persisted: the push token and news choice the server confirmed for this account.
   * Differs from what's wanted → registered again on the next connect (like `profilePending`).
   */
  pushSent: PushSent | null;
  /**
   * Persisted: the last all-time stats from the server (stats page, All time);
   * null until the page first loads them. Shown offline as last known.
   */
  allTimeStats: PlayerStats | null;
  /**
   * Fetches `allTimeStats` (`get_my_stats`). Only the stats page calls it (on
   * open and after a pull), never `connect()`: it scans every day and pack.
   * False when it couldn't (offline); no toast, the page says so itself.
   */
  loadAllTimeStats: () => Promise<boolean>;

  /** Signs in (anonymously), uploads steps walked offline, then loads the server state. */
  connect: () => Promise<void>;
  /**
   * A pull to refresh: re-reads the phone's steps, then connects (like
   * reopening the app). True when it ended online.
   */
  refreshAll: () => Promise<boolean>;
  addSteps: (n: number) => void;
  /** Raises today's steps to a total read from the phone; never lowers them. */
  raiseStepsToday: (total: number) => void;
  /** Same for finished days (walked while the app was closed); sends the raised days to the server. */
  raisePastDays: (days: { key: string; steps: number }[]) => void;
  /**
   * Not persisted. The phone's step service answered, but with no steps all
   * week: most likely nothing on the phone records steps (Android: no Google
   * Fit / Samsung Health), so the app says how to fix it.
   */
  stepSourceEmpty: boolean;
  setStepSourceEmpty: (empty: boolean) => void;
  syncDay: () => void;
  /** Kept locally and re-sent on the next connect if the server can't be reached. */
  setGoal: (goal: number) => void;
  /** Same queueing as the goal. Returns false (and changes nothing) for an unusable name. */
  setDisplayName: (name: string) => boolean;
  /** Same queueing as the name and goal. */
  setAvatar: (id: AvatarId) => void;
  /** Re-reads the saved email from the auth session (after the email code is confirmed). */
  refreshAccount: () => Promise<void>;
  /**
   * Signs this phone in to an existing email account with the emailed code,
   * replacing the guest's local data with the account's. Throws BackendError
   * (the guest stays signed in) when the code is refused.
   */
  signIn: (email: string, code: string) => Promise<void>;
  /**
   * Signs this phone out of its email account (its other phones stay signed
   * in). Sends anything still queued first and refuses if it can't. Then the
   * local data is cleared, the intro slides show again and a new guest is
   * created behind them, as on a first launch.
   */
  signOut: () => Promise<SignOutResult>;
  requestStepTracking: () => void;
  completeOnboarding: () => void;
  /** Testing: shows the first-run flow again. */
  replayOnboarding: () => void;
  /** Buys a pack on the server (which pays, rolls and grants the cards). */
  buyPack: (setId: string) => Promise<PackResult>;
  /** Optimistic: updates the city at once, then confirms with the server. */
  placeItem: (itemId: ItemId, x: number, y: number) => boolean;
  removeAt: (x: number, y: number) => boolean;
  /** Optimistic: moves an object (or swaps two) at once, then confirms with the server. */
  moveItem: (fx: number, fy: number, tx: number, ty: number) => boolean;
  /**
   * Shows another city at once (from its cached tiles, or empty), then loads it
   * from the server. Only the active city is ever kept in `city` and drawn.
   */
  switchCity: (id: string) => void;
  /** Buys a new, empty city on the server and switches to it. */
  createCity: (name: string | null) => Promise<BuyResult>;
  /** An empty name restores the default one. Needs a connection. */
  renameCity: (id: string, name: string) => Promise<BuyResult>;
  /** Its buildings go back to the inventory. Needs a connection; the last city can't go. */
  deleteCity: (id: string) => Promise<BuyResult>;
  /** Takes everything off a city in one go; it all returns to the inventory. Needs a connection. */
  clearCity: (id: string) => Promise<BuyResult>;
  /**
   * Buys a strip of land on one side of the active city. Waits for the server
   * (it costs Wood, like a pack): nothing changes on this phone until it answers.
   */
  expandCity: (side: G.CitySide) => Promise<BuyResult>;
  /** Fetches a city's tiles for its preview when this phone hasn't seen them. */
  loadCityTiles: (id: string) => Promise<void>;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  setSensor: (status: SensorStatus) => void;
  /**
   * Wipes this account's progress (dev-only Testing button, e2e fresh player).
   * Only a guest can be reset: the server refuses an email account (#132), and
   * so does this, before asking it.
   */
  reset: () => Promise<ResetResult>;
  /** Stops live updates while the app is in the background (connect() resumes them). */
  pauseLive: () => void;
  /** Closes the popup and starts a new haul. */
  dismissHaul: () => void;
  /** The "daily goal reached" moment played today. */
  markGoalCelebrated: () => void;
  /** The first-visit City hint was acted on or closed. */
  markCityHintSeen: () => void;
  /** Changes reminder settings and plans the reminders again. */
  setNotify: (patch: Partial<NotifySettings>) => void;
  /**
   * The player turned reminders on: asks the phone for permission (in context, never
   * at launch), and on yes switches them on with every kind. Otherwise they stay off
   * and the phone's answer comes back ('unavailable': notifications can't run here).
   */
  enableReminders: () => Promise<'on' | 'denied' | 'unavailable'>;
  /** "Not now" on the onboarding offer: asked, nothing scheduled. */
  declineReminders: () => void;
  setPackReadyNotified: (value: boolean) => void;
  /** The News & updates switch: registers this phone's push token with news on/off (queued while offline). */
  setPushNews: (on: boolean) => void;
  /** Optimistic: marks one notification read at once, then tells the server (queued while offline). */
  markNotificationRead: (id: string) => void;
}

const STEP_SYNC_DELAY = 1200;
let stepSyncTimer: ReturnType<typeof setTimeout> | null = null;
let connecting: Promise<void> | null = null;

/** Live sync (changes from the player's other devices). */
const LIVE_REFRESH_DELAY = 400;
let stopLive: (() => void) | null = null;
let liveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
/** A step sync is being sent right now (see applyServerState's keepUnsyncedSteps). */
let flushingSteps = false;
/** City changes sent to the server but not answered yet. */
let inflightCity: G.CityOp[] = [];
/** The "saved for later" toast shows once per offline stretch, not on every placement. */
let offlineNoticeShown = false;
/** Purchases in progress: a refresh then could undo the cards being granted. */
let buying = 0;
/** Bumped by every local change a refresh started earlier wouldn't include. */
let localGen = 0;
/** Push registration in flight, and whether the wish changed while it was out. */
let pushing: Promise<void> | null = null;
let pushAgain = false;
/** Bumped when the phone's account changes, so a late push answer can't be credited to the new one. */
let accountGen = 0;
/** Bumped when the stats are wiped (account switch, reset), so an answer already on its way can't bring them back. */
let statsGen = 0;

/** The server's profile is truth, except while a local change is still waiting to be sent. */
const keepLocalProfile = <T extends G.GameData>(
  cur: { goal: number; displayName: string; avatarId: AvatarId; profilePending: boolean },
  next: T,
): T =>
  cur.profilePending ? { ...next, goal: cur.goal, displayName: cur.displayName, avatarId: cur.avatarId } : next;

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => {
      /**
       * Takes the server's state as truth, then puts any still-queued local city
       * changes back on top so they never visibly disappear.
       */
      const adoptServer = (server: ServerState) =>
        set((cur) => {
          const unsynced = stepSyncTimer !== null || flushingSteps;
          return adopt(cur, server, G.dayKey(), unsynced, [...cur.pendingCity, ...inflightCity]);
        });

      /**
       * The server's state on top of the local one. When the answer is for a city
       * the player has switched away from in the meantime, everything but the city
       * is taken and the active city is fetched again.
       */
      const adopt = (
        cur: GameStore,
        server: ServerState,
        today: string,
        unsynced: boolean,
        ops: readonly G.CityOp[],
      ): Partial<GameStore> => {
        let next = keepLocalProfile(cur, applyServerState(cur, server, today, unsynced));
        const stale =
          !!server.city_id &&
          !!cur.activeCityId &&
          server.city_id !== cur.activeCityId &&
          (server.cities ?? []).some((c) => c.id === cur.activeCityId);
        if (stale) {
          next = { ...next, city: cur.city, activeCityId: cur.activeCityId, placedElsewhere: cur.placedElsewhere };
          scheduleRefresh();
        }
        const active = G.activeCityOf(next);
        // Cached tiles only for cities that still exist and aren't the one on screen.
        const cityTiles =
          next.cities.length === 0
            ? cur.cityTiles
            : Object.fromEntries(
                Object.entries(cur.cityTiles).filter(([id]) => id !== active && next.cities.some((c) => c.id === id)),
              );
        // Older servers don't send notifications: keep the cached ones.
        const notifications = server.notifications
          ? mergeServerNotices(server.notifications, cur.notificationsReadPending, new Date().toISOString())
          : cur.notifications;
        return { ...G.applyCityOps(next, ops), cityTiles, notifications };
      };

      /**
       * Sends the notifications read on this phone. Confirmed ids leave the
       * queue (reads made meanwhile stay); offline keeps them for the next
       * connect; any other refusal drops them (the server's read state wins).
       */
      const pushReads = async () => {
        const ids = get().notificationsReadPending;
        if (ids.length === 0) return;
        const drop = () =>
          set((cur) => ({ notificationsReadPending: cur.notificationsReadPending.filter((i) => !ids.includes(i)) }));
        try {
          await api.markNotificationsRead(ids);
          drop();
        } catch (e) {
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
          else drop();
        }
      };

      /**
       * Registers this phone's push token with the news choice when the server doesn't
       * have exactly that yet. One at a time; a change made meanwhile runs once more.
       * Offline (or any refusal) leaves it pending for the next connect. Nothing at all
       * in Expo Go, where there's no token.
       */
      const syncPush = (): Promise<void> => {
        if (pushing) {
          pushAgain = true;
          return pushing;
        }
        pushing = (async () => {
          do {
            pushAgain = false;
            await registerPush();
          } while (pushAgain);
        })().finally(() => {
          pushing = null;
        });
        return pushing;
      };

      const registerPush = async () => {
        if (!pushSupported()) return;
        const token = await pushToken();
        if (!token) return;
        const wanted = pushWanted(token, get().pushNews, await permissionStatus());
        if (!pushPending(get().pushSent, wanted)) return;
        const gen = accountGen;
        try {
          await api.registerPushToken(wanted.token, Platform.OS, wanted.news);
          if (gen === accountGen) set({ pushSent: wanted });
        } catch (e) {
          if (__DEV__) console.warn('[push] register_push_token failed:', e instanceof BackendError ? e.reason : e);
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
        }
      };

      /** Sends locally changed name/goal/avatar; pending until the server has those exact values. */
      const pushProfile = async () => {
        const { goal, displayName, avatarId } = get();
        try {
          // Today's local day, taken when it goes out: a goal changed offline yesterday applies from today.
          await api.updateProfile({ displayName, goal, avatarId, day: G.dayKey() });
          // Changed again while this was out: the newer values are still pending.
          const now = get();
          if (now.goal === goal && now.displayName === displayName && now.avatarId === avatarId) {
            set({ profilePending: false });
          }
        } catch (e) {
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
          // Refused for another reason: stop retrying, the server's profile wins.
          else set({ profilePending: false });
        }
      };

      /** Batches rapid step updates into one server call. */
      const scheduleStepSync = () => {
        if (stepSyncTimer) clearTimeout(stepSyncTimer);
        stepSyncTimer = setTimeout(() => {
          stepSyncTimer = null;
          void flushSteps();
        }, STEP_SYNC_DELAY);
      };

      /** Reloads everything from the server (after a rejected change or a live nudge). */
      const refresh = async () => {
        const gen = localGen;
        try {
          const server = await api.fetchState(G.activeCityOf(get()));
          // A purchase finished while we were fetching: this answer may predate
          // it, so fetch again rather than show the old inventory.
          if (gen !== localGen) {
            scheduleRefresh();
            return;
          }
          adoptServer(server);
        } catch (e) {
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
        }
      };

      /**
       * Debounced refresh for live nudges: one action on another device sends
       * several (profile + tiles), and our own changes echo back too.
       */
      const scheduleRefresh = () => {
        if (liveRefreshTimer) clearTimeout(liveRefreshTimer);
        liveRefreshTimer = setTimeout(() => {
          liveRefreshTimer = null;
          if (get().cloud !== 'online') return;
          if (buying > 0) scheduleRefresh();
          else void refresh();
        }, LIVE_REFRESH_DELAY);
      };

      const startLive = async (userId: string) => {
        if (stopLive) return;
        try {
          const stop = await api.subscribePlayer(userId, scheduleRefresh);
          // Paused (app backgrounded) while subscribing.
          if (get().cloud !== 'online' || stopLive) stop();
          else stopLive = stop;
        } catch {
          // Live updates are a bonus: foreground connects still keep devices in sync.
        }
      };

      const enqueue = (op: G.CityOp) => {
        set((s) => ({ pendingCity: [...s.pendingCity, op] }));
        // While still connecting the queue replays in a moment: nothing to tell.
        if (offlineNoticeShown || get().cloud === 'connecting') return;
        offlineNoticeShown = true;
        toast.info('Offline: city saved on this phone', {
          id: 'city-offline',
          description: 'Your changes will sync when you’re back online.',
        });
      };

      /** The server call for one city change. */
      const sendOp = (op: G.CityOp): Promise<unknown> =>
        op.op === 'place'
          ? api.placeItem(op.cityId, op.itemId, op.x, op.y)
          : op.op === 'remove'
            ? api.removeItem(op.cityId, op.x, op.y)
            : api.moveItem(op.cityId, op.fx, op.fy, op.tx, op.ty);

      /** Waits for a connection; false when there's none (city purchases and edits need the server). */
      const ensureOnline = async () => {
        if (get().cloud !== 'online') await get().connect();
        return get().cloud === 'online';
      };

      /** Sends today's latest steps first: their Wood may be what makes a purchase affordable. */
      const flushPendingSteps = async () => {
        if (!stepSyncTimer) return;
        clearTimeout(stepSyncTimer);
        stepSyncTimer = null;
        await flushSteps();
      };

      const failure = (e: unknown): BuyResult => {
        const reason = e instanceof BackendError ? e.reason : 'unknown';
        if (reason === 'offline') set({ cloud: 'offline' });
        else void refresh();
        return { ok: false, reason };
      };

      /** Sends one city change; queues it if the connection fails, re-syncs if rejected. */
      const sendCityOp = (op: G.CityOp) => {
        if (get().cloud !== 'online') {
          enqueue(op);
          return;
        }
        const call = sendOp(op);
        // Until the server answers, refreshes re-apply it so it doesn't flicker away.
        inflightCity = [...inflightCity, op];
        const settle = () => {
          inflightCity = inflightCity.filter((o) => o !== op);
        };
        call.then(settle, (e) => {
          settle();
          if (e instanceof BackendError && e.reason === 'offline') {
            set({ cloud: 'offline' });
            enqueue(op);
          } else {
            toast.warning('Couldn’t save that change', {
              id: 'city-rejected',
              description: 'Your city was reloaded from the server.',
            });
            void refresh();
          }
        });
      };

      /**
       * Replays queued city changes in order. A change the server rejects (tile
       * taken, item no longer owned) is dropped: the server state wins. Stops at
       * the first network failure and keeps the rest queued.
       */
      const replayCityQueue = async () => {
        while (get().pendingCity.length > 0) {
          const op = get().pendingCity[0];
          try {
            await sendOp(op);
          } catch (e) {
            if (e instanceof BackendError && e.reason === 'offline') throw e;
          }
          set((s) => ({ pendingCity: s.pendingCity.slice(1) }));
        }
      };

      /** One day's total to the server; whatever it credits joins the haul. */
      const syncDayTotal = async (day: string, steps: number) => {
        const res = await api.syncSteps(day, steps);
        set((cur) => ({ balance: res.balance, haul: G.addToHaul(cur.haul, res.credited, res.wood) }));
      };

      const flushSteps = async () => {
        const s = get();
        if (s.cloud !== 'online') return;
        flushingSteps = true;
        try {
          await syncDayTotal(s.dateKey, s.stepsToday);
        } catch (e) {
          if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
        } finally {
          flushingSteps = false;
        }
      };

      /**
       * Stops everything that talks to the server for the current account, before
       * its session is swapped (sign-in) or dropped (sign-out): otherwise a step
       * sync, live refresh or queued change could land in the wrong account.
       */
      const quietSync = async () => {
        await connecting?.catch(() => {});
        await pushing?.catch(() => {});
        get().pauseLive();
        if (stepSyncTimer) clearTimeout(stepSyncTimer);
        stepSyncTimer = null;
      };

      /**
       * Forgets the account's data on this phone (sign-in and sign-out). Settings,
       * tester flags and the sensor aren't account data: they stay unless `extra`
       * says otherwise. Any new module-level sync state must be cleared here too.
       */
      const clearAccountData = (extra: Partial<GameStore>) => {
        localGen++;
        accountGen++;
        statsGen++;
        inflightCity = [];
        offlineNoticeShown = false;
        set({
          ...G.initialData(),
          pendingPack: null,
          pendingCity: [],
          profilePending: false,
          haul: G.EMPTY_HAUL,
          showHaul: false,
          cityTiles: {},
          notifications: [],
          notificationsReadPending: [],
          packReadyNotified: false,
          // The next connect registers the token for the new account (the server moves it).
          pushSent: null,
          allTimeStats: null,
          ...extra,
        });
      };

      /** Anything on this phone the server doesn't have yet (sign-out must not drop it). */
      const hasUnsynced = () => {
        const s = get();
        return (
          s.cloud !== 'online' ||
          s.pendingCity.length > 0 ||
          inflightCity.length > 0 ||
          s.profilePending ||
          s.notificationsReadPending.length > 0 ||
          stepSyncTimer !== null ||
          flushingSteps
        );
      };

      return {
        ...G.initialData(),
        hapticsOn: true,
        soundOn: true,
        forceLegendary: false,
        forceFoil: false,
        hydrated: false,
        sensor: 'checking',
        cloud: 'connecting',
        pendingPack: null,
        pendingCity: [],
        onboarded: false,
        profilePending: false,
        accountEmail: null,
        stepTrackingRequested: false,
        haul: G.EMPTY_HAUL,
        showHaul: false,
        cityTiles: {},
        notifications: [],
        notificationsReadPending: [],
        goalCelebratedDay: null,
        cityHintSeen: false,
        notify: DEFAULT_NOTIFY,
        notifyAsked: false,
        packReadyNotified: false,
        pushNews: true,
        pushSent: null,
        allTimeStats: null,

        connect: () => {
          connecting ??= (async () => {
            set({ cloud: 'connecting' });
            try {
              const userId = await api.ensureSession();
              // This phone's push token (new, moved here from another account, or a
              // changed choice) needs only the session, so it goes first: the steps,
              // city queue and download below take seconds, and a failure in any of
              // them must not skip it for this open (#44). A registration cut off as
              // `offline` while this connect is still running is overruled by the
              // `online` below, which proves the server was reachable.
              void syncPush();
              set({ accountEmail: await api.getAccountEmail() });
              // Credit steps walked while offline (the server keeps the max per day,
              // so re-sending is harmless), then take the server's state as truth.
              const s = get();
              const today = G.dayKey();
              const days = G.recentDays(s, new Date(), 8).filter((d) => d.steps > 0);
              for (const d of days) await syncDayTotal(d.key, d.steps);
              // City changes made offline go up before we download, so the
              // server state we adopt already includes them.
              const queued = get().pendingCity.length;
              const toldOffline = offlineNoticeShown;
              await replayCityQueue();
              const server = await api.fetchState(G.activeCityOf(get()));
              set((cur) => ({ ...adopt(cur, server, today, false, cur.pendingCity), cloud: 'online' }));
              // Every open (launch or back from the background) ends here: show
              // what the walk earned once it's worth a popup.
              // (Not during onboarding: the haul waits for the first open after it.)
              if (get().onboarded && G.haulReady(get().haul)) set({ showHaul: true });
              // Name/goal picked while offline (or during the very first connect).
              if (get().profilePending) void pushProfile();
              // Notifications read while offline.
              void pushReads();
              offlineNoticeShown = false;
              if (toldOffline && queued > 0) {
                toast.dismiss('city-offline');
                toast.success('Back online', {
                  description: `${queued} city ${queued === 1 ? 'change' : 'changes'} synced.`,
                });
              }
              void startLive(userId);
              // Fresh balance and steps: plan the week's reminders from them.
              requestReschedule();
            } catch (e) {
              const reason = e instanceof BackendError ? e.reason : 'unknown';
              set({ cloud: reason === 'anonymous_disabled' ? 'signin_disabled' : 'offline' });
            } finally {
              connecting = null;
            }
          })();
          return connecting;
        },
        loadAllTimeStats: async () => {
          const gen = statsGen;
          try {
            const stats = await api.getMyStats();
            if (gen === statsGen) set({ allTimeStats: stats });
            return true;
          } catch {
            return false;
          }
        },
        refreshAll: async () => {
          // Steps first, so the sync below already credits them.
          await resyncSteps();
          await get().connect();
          return get().cloud === 'online';
        },

        addSteps: (n) => {
          set((s) => G.addSteps(s, n, G.dayKey()));
          scheduleStepSync();
        },
        raiseStepsToday: (total) => {
          const before = get().stepsToday;
          set((s) => G.raiseStepsToday(s, total, G.dayKey()));
          if (get().stepsToday > before) scheduleStepSync();
        },
        raisePastDays: (days) => {
          const { next, raised } = G.raisePastDays(get(), days);
          if (raised.length === 0) return;
          set(next);
          // Offline, connect() sends recent days anyway (the server keeps the max per day).
          if (get().cloud !== 'online') return;
          void (async () => {
            for (const d of raised) {
              try {
                await syncDayTotal(d.key, d.steps);
              } catch (e) {
                if (e instanceof BackendError && e.reason === 'offline') set({ cloud: 'offline' });
                return;
              }
            }
          })();
        },
        stepSourceEmpty: false,
        setStepSourceEmpty: (stepSourceEmpty) => set({ stepSourceEmpty }),
        syncDay: () => set((s) => G.rollDay(s, G.dayKey())),
        setGoal: (goal) => {
          const next = Math.min(30000, Math.max(1000, goal));
          // Pending until the server confirms, so a sync can't put the old goal back.
          set({ goal: next, profilePending: true });
          if (get().cloud === 'online') void pushProfile();
        },
        setDisplayName: (raw) => {
          const name = G.cleanDisplayName(raw);
          if (!name) return false;
          if (name === get().displayName) return true;
          set({ displayName: name, profilePending: true });
          if (get().cloud === 'online') void pushProfile();
          return true;
        },
        setAvatar: (id) => {
          if (!isAvatarId(id) || id === get().avatarId) return;
          set({ avatarId: id, profilePending: true });
          if (get().cloud === 'online') void pushProfile();
        },
        refreshAccount: async () => {
          try {
            set({ accountEmail: await api.getAccountEmail() });
          } catch {
            // Keeps the last known value; the next connect reads it again.
          }
        },
        signIn: async (email, code) => {
          // Quiet the guest first: once the code is accepted every request
          // carries the account's session, so a step sync, live refresh or
          // queued city change from the guest would land in the account.
          await quietSync();
          let saved: string;
          try {
            saved = await api.verifySignInCode(email, code);
          } catch (e) {
            void get().connect(); // still the guest: resume live updates
            throw e;
          }
          // `onboarded` stays: a returning player goes straight into their city.
          clearAccountData({ accountEmail: saved, cloud: 'connecting' });
          await get().connect();
        },
        signOut: async () => {
          if (!get().accountEmail) return 'guest';
          // Send what's queued (steps, city changes, profile, reads) while the
          // account's session is still here; whatever can't go would be lost.
          if (get().cloud !== 'online') await get().connect();
          await flushPendingSteps();
          if (get().profilePending) await pushProfile();
          await pushReads();
          if (hasUnsynced()) return 'unsynced';
          await quietSync();
          // No more pushes for this account on this phone. Best effort: if it fails,
          // the new guest's registration moves the token away anyway.
          const token = get().pushSent?.token ?? (await pushToken());
          if (token) await api.unregisterPushToken(token).catch(() => {});
          await api.signOutDevice();
          // Back to a first launch: the intro slides (the route guard follows
          // `onboarded`) and the steps permission step. Settings stay.
          clearAccountData({
            accountEmail: null,
            onboarded: false,
            stepTrackingRequested: false,
            sensor: 'checking',
            goalCelebratedDay: null,
            cityHintSeen: false,
            cloud: 'connecting',
          });
          // No session is left, so this signs in a new anonymous guest.
          void get().connect();
          return 'ok';
        },
        requestStepTracking: () => set({ stepTrackingRequested: true }),
        completeOnboarding: () => set({ onboarded: true }),
        replayOnboarding: () => set({ onboarded: false, stepTrackingRequested: false, sensor: 'checking' }),

        buyPack: async (setId) => {
          const listing = getListing(setId);
          if (!listing?.set) return { ok: false, reason: 'set_not_available' };
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          await flushPendingSteps();
          buying++;
          try {
            const s = get();
            const res = await api.buyPack(setId, s.forceLegendary, s.forceFoil);
            localGen++;
            const cards = toPackCards(res.cards);
            set((cur) => {
              const pity = packPity(pityOf(cur.pity, setId), cards.map((c) => c.rarity), toBuyPity(res.pity));
              const news = G.packNews(cur.collection, cards, listing.set!, pity);
              // Mirror what the server granted, so the city updates without a reload.
              const collection = { ...cur.collection };
              for (const c of cards) {
                const prev = collection[c.item.id] ?? { count: 0, foil: 0 };
                collection[c.item.id] = {
                  count: prev.count + tilesPerCard(c.item.id),
                  foil: prev.foil + (c.foil ? 1 : 0),
                };
              }
              return {
                balance: res.balance,
                collection,
                packsOpened: cur.packsOpened + 1,
                pity: { ...cur.pity, [setId]: pity.after },
                pendingPack: { setId, cards, nonce: (cur.pendingPack?.nonce ?? 0) + 1, news },
                // A purchase ends the pack-ready stretch: the next affordable pack gets its own reminder.
                packReadyNotified: false,
              };
            });
            requestReschedule();
            return { ok: true };
          } catch (e) {
            const reason = e instanceof BackendError ? e.reason : 'unknown';
            if (reason === 'offline') {
              // The request may have reached the server and only the answer got
              // lost: ask the server, so Wood and cards match what it charged.
              const before = get().packsOpened;
              await refresh();
              if (get().packsOpened > before) {
                set({ packReadyNotified: false });
                requestReschedule();
                return { ok: false, reason: 'delivered_late' };
              }
              set({ cloud: 'offline' });
            }
            if (reason === 'insufficient_wood') void refresh();
            return { ok: false, reason };
          } finally {
            buying--;
          }
        },

        placeItem: (itemId, x, y) => {
          const next = G.placeItem(get(), itemId, x, y);
          if (!next) return false;
          set(next);
          sendCityOp({ cityId: G.activeCityOf(next), op: 'place', itemId, x, y });
          return true;
        },
        removeAt: (x, y) => {
          const next = G.removeAt(get(), x, y);
          if (!next) return false;
          set(next);
          sendCityOp({ cityId: G.activeCityOf(next), op: 'remove', x, y });
          return true;
        },
        moveItem: (fx, fy, tx, ty) => {
          const next = G.moveItem(get(), fx, fy, tx, ty);
          if (!next) return false;
          set(next);
          sendCityOp({ cityId: G.activeCityOf(next), op: 'move', fx, fy, tx, ty });
          return true;
        },

        switchCity: (id) => {
          const cur = get();
          const from = G.activeCityOf(cur);
          if (id === from || !cur.cities.some((c) => c.id === id)) return;
          // A refresh already on its way is for the old city: it re-fetches.
          localGen++;
          const cityTiles = { ...cur.cityTiles };
          delete cityTiles[id];
          if (from) cityTiles[from] = cur.city;
          // The list shows the old city's real size until the server counts it again.
          const lots = G.lotsCovered(cur.city);
          const cities = cur.cities.map((c) => (c.id === from ? { ...c, lots } : c));
          set({ ...G.switchCity({ ...cur, cities }, id, cur.cityTiles[id] ?? []), cityTiles });
          if (cur.cloud === 'online') void refresh();
        },

        createCity: async (name) => {
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          await flushPendingSteps();
          try {
            const res = await api.createCity(name);
            localGen++;
            const city: G.CitySummary = { ...toCitySummary(res.city), lots: 0 };
            set((cur) => ({ balance: res.balance, cities: [...cur.cities.filter((c) => c.id !== city.id), city] }));
            get().switchCity(city.id);
            return { ok: true };
          } catch (e) {
            return failure(e);
          }
        },

        renameCity: async (id, raw) => {
          const name = raw.trim() === '' ? null : G.cleanCityName(raw);
          if (name === null && raw.trim() !== '') return { ok: false, reason: 'invalid_name' };
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          set((cur) => ({ cities: cur.cities.map((c) => (c.id === id ? { ...c, name } : c)) }));
          try {
            await api.renameCity(id, name);
            return { ok: true };
          } catch (e) {
            return failure(e);
          }
        },

        deleteCity: async (id) => {
          if (get().cities.length <= 1) return { ok: false, reason: 'last_city' };
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          try {
            await api.deleteCity(id);
            localGen++;
            set((cur) => {
              const cities = cur.cities.filter((c) => c.id !== id);
              const cityTiles = { ...cur.cityTiles };
              delete cityTiles[id];
              // Its queued changes have nowhere to go; its buildings are back in the pool.
              const pendingCity = cur.pendingCity.filter((o) => o.cityId !== id);
              if (G.activeCityOf(cur) !== id) return { cities, cityTiles, pendingCity };
              const to = cities[0].id;
              delete cityTiles[to];
              return { cities, cityTiles, pendingCity, activeCityId: to, city: cur.cityTiles[to] ?? [] };
            });
            // Exact pool counts and the new active city's tiles.
            await refresh();
            return { ok: true };
          } catch (e) {
            return failure(e);
          }
        },

        clearCity: async (id) => {
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          try {
            await api.clearCity(id);
            localGen++;
            // Changes sent for it before the clear are moot: the lawn is empty now.
            // (A null cityId is the first city, as in applyCityOps.)
            const elsewhere = (o: G.CityOp) => (o.cityId ?? get().cities[0]?.id ?? null) !== id;
            inflightCity = inflightCity.filter(elsewhere);
            set((cur) => {
              const active = G.activeCityOf(cur) === id;
              const next = G.clearCity(cur, id, active ? [] : (cur.cityTiles[id] ?? []));
              const pendingCity = cur.pendingCity.filter(elsewhere);
              return active
                ? { ...next, pendingCity }
                : { ...next, pendingCity, cityTiles: { ...cur.cityTiles, [id]: [] } };
            });
            // Exact pool counts (an inactive city's tiles may not have been cached).
            await refresh();
            return { ok: true };
          } catch (e) {
            return failure(e);
          }
        },

        expandCity: async (side) => {
          if (!(await ensureOnline())) return { ok: false, reason: 'offline' };
          await flushPendingSteps();
          try {
            const res = await api.expandCity(G.activeCityOf(get()), side);
            // A refresh already on its way predates the purchase.
            localGen++;
            const bounds = G.boundsFrom(res.min_x, res.min_y, res.width, res.height);
            set((cur) => ({
              balance: res.balance,
              cities: cur.cities.map((c) => (c.id === res.id ? { ...c, bounds, expansions: res.expansions } : c)),
            }));
            return { ok: true };
          } catch (e) {
            // Not offline: the city or the balance changed on another phone, and `failure` refreshes.
            return failure(e);
          }
        },

        loadCityTiles: async (id) => {
          if (get().cloud !== 'online' || id === G.activeCityOf(get())) return;
          try {
            const tiles = toPlaced(await api.fetchCity(id));
            // Switched to it meanwhile: the refresh owns its tiles now.
            if (id === G.activeCityOf(get()) || !get().cities.some((c) => c.id === id)) return;
            set((cur) => ({ cityTiles: { ...cur.cityTiles, [id]: tiles } }));
          } catch {
            // A preview is optional: the row keeps its placeholder.
          }
        },

        setSetting: (key, value) => {
          if (key === 'hapticsOn') setHapticsEnabled(value as boolean);
          if (key === 'soundOn') setSoundEnabled(value as boolean);
          set({ [key]: value } as Partial<GameStore>);
        },
        setSensor: (sensor) => set({ sensor }),

        pauseLive: () => {
          stopLive?.();
          stopLive = null;
          if (liveRefreshTimer) clearTimeout(liveRefreshTimer);
          liveRefreshTimer = null;
        },

        dismissHaul: () => set({ haul: G.EMPTY_HAUL, showHaul: false }),
        markGoalCelebrated: () => set((cur) => ({ goalCelebratedDay: cur.dateKey })),
        markCityHintSeen: () => set({ cityHintSeen: true }),

        setNotify: (patch) => {
          set((cur) => ({ notify: { ...cur.notify, ...patch } }));
          requestReschedule();
        },
        enableReminders: async () => {
          const answer = await askPermission();
          if (answer !== 'granted') {
            set({ notifyAsked: true });
            return answer === 'unavailable' ? 'unavailable' : 'denied';
          }
          set((cur) => ({
            notifyAsked: true,
            notify: { ...cur.notify, enabled: true, walk: true, packReady: true, expiring: true },
          }));
          requestReschedule();
          // Permission just came: news (on by default) can reach this phone now.
          if (get().cloud === 'online') void syncPush();
          return 'on';
        },
        declineReminders: () => set({ notifyAsked: true }),
        setPackReadyNotified: (packReadyNotified) => set({ packReadyNotified }),
        setPushNews: (pushNews) => {
          set({ pushNews });
          if (get().cloud === 'online') void syncPush();
        },

        markNotificationRead: (id) => {
          const cur = get();
          const notice = cur.notifications.find((n) => n.id === id);
          if (!notice || notice.readAt) return;
          set({
            notifications: markRead(cur.notifications, [id], new Date().toISOString()),
            notificationsReadPending: [...cur.notificationsReadPending, id],
          });
          if (get().cloud === 'online') void pushReads();
        },

        reset: async () => {
          if (get().cloud !== 'online') return 'offline';
          if (get().accountEmail) return 'not_guest';
          try {
            await api.resetProgress();
            localGen++;
            statsGen++;
            // The server keeps the name and avatar through a reset; so do we.
            set((cur) => ({
              ...G.initialData(),
              displayName: cur.displayName,
              avatarId: cur.avatarId,
              pendingPack: null,
              pendingCity: [],
              profilePending: false,
              haul: G.EMPTY_HAUL,
              showHaul: false,
              cityTiles: {},
              // The server re-arms the welcome; a queued read must not mark it again.
              notificationsReadPending: [],
              // A fresh start earns the daily-goal moment again (and keeps test runs repeatable).
              goalCelebratedDay: null,
              packReadyNotified: false,
              // Every all-time number starts again from zero; the stats page loads them anew.
              allTimeStats: null,
            }));
            await refresh();
            return 'done';
          } catch (e) {
            if (e instanceof BackendError && (e.reason === 'not_guest' || e.reason === 'offline')) return e.reason;
            return 'failed';
          }
        },
      };
    },
    {
      // Pre-rename key (the app was "Walking Pack City"): keep it, or every
      // install loses its cache and sees onboarding again.
      name: 'walking-pack-city/v1',
      storage: createJSONStorage(() => AsyncStorage),
      // Only durable game data is written to disk: a cache of the last server
      // state for instant start-up. No functions, no session state.
      partialize: (state) => toCache(state),
      // Versioned cache: an older (or newer) shape is upgraded by migrateCache;
      // every load is also sanitized in merge, so a corrupt or half-written
      // cache can't put the store in a shape the screens don't expect.
      version: CACHE_VERSION,
      migrate: (persisted, version) => migrateCache(persisted, version),
      merge: (persisted, current) => (persisted ? { ...current, ...sanitizeCache(persisted) } : current),
      onRehydrateStorage: () => (state) => {
        if (state) {
          setHapticsEnabled(state.hapticsOn);
          setSoundEnabled(state.soundOn);
        }
        // Deferred: the store constant isn't assigned yet if storage answers synchronously.
        setTimeout(() => useGameStore.setState({ hydrated: true }), 0);
      },
    },
  ),
);

import { isRunningInExpoGo } from 'expo';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { LogBox, Platform } from 'react-native';

import type { PlannedReminder, ReminderKind } from '../logic/reminders';

/**
 * Local notifications (the reminders planned by `logic/reminders.ts`) and the push
 * token. The only file that touches expo-notifications. Like `sound.ts`: the module
 * loads on first use, every call fails silently, and a phone without notifications
 * simply gets none.
 *
 * Local notifications work in Expo Go and in the dev build. Remote push needs the
 * Android app build (FCM via `google-services.json`): Expo Go can't receive it, so
 * `pushToken()` is null there and nothing push-related loads.
 */

type ExpoNotifications = typeof import('expo-notifications');

export const REMINDER_CHANNEL = 'reminders';
/** Pushed news (#17): the push-news Edge Function sends with this `channelId`. */
export const NEWS_CHANNEL = 'news';
/** Every id this app schedules starts with one of these, so we never cancel anything else. */
const OUR_KINDS: readonly ReminderKind[] = ['walk', 'packReady', 'expiring'];

export type PermissionStatus = 'granted' | 'denied' | 'undetermined' | 'unavailable';

let mod: ExpoNotifications | null | undefined;
let channelReady: Promise<void> | null = null;

/**
 * Loaded on first use: the module touches native code on import, which would tie every
 * importer of the store (tests included) to it. In Expo Go, importing it logs two
 * warnings about *remote* push, which we don't use; they'd sit over the screen as a
 * LogBox banner on every launch, so only those two are hidden there.
 */
function notifications(): ExpoNotifications | null {
  if (mod !== undefined) return mod;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    LogBox.ignoreLogs([
      '`expo-notifications` functionality is not fully supported in Expo Go',
      '[expo-notifications] Push notifications (remote notifications) are unavailable in Expo Go',
    ]);
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose (see above)
    mod = require('expo-notifications') as ExpoNotifications;
    // A reminder that arrives while the app is open still shows, quietly.
    mod.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
  } catch {
    mod = null;
  }
  return mod;
}

/**
 * The module with the reminders channel in place. Android 13+ shows the permission
 * prompt only once a channel exists, so this runs before asking. A channel's sound and
 * importance can't change after it's created (only the player can, in system settings),
 * so pick them carefully: shown in the list, no sound.
 */
async function ready(): Promise<ExpoNotifications | null> {
  const n = notifications();
  if (!n) return null;
  if (Platform.OS === 'android') {
    channelReady ??= n
      .setNotificationChannelAsync(REMINDER_CHANNEL, {
        name: 'Reminders',
        description: 'Walk reminders, packs ready to open and steps about to expire',
        importance: n.AndroidImportance.DEFAULT,
        sound: null,
      })
      .then(() => undefined)
      .catch(() => {
        channelReady = null;
      });
    await channelReady;
  }
  return n;
}

export async function permissionStatus(): Promise<PermissionStatus> {
  const n = notifications();
  if (!n) return 'unavailable';
  try {
    const res = await n.getPermissionsAsync();
    return res.granted ? 'granted' : res.status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'unavailable';
  }
}

/** Shows the system prompt (when the phone still allows asking) and returns the answer. */
export async function askPermission(): Promise<PermissionStatus> {
  const n = await ready();
  if (!n) return 'unavailable';
  try {
    const res = await n.requestPermissionsAsync();
    return res.granted ? 'granted' : 'denied';
  } catch {
    return 'unavailable';
  }
}

/**
 * Whether this app can receive push at all: the Android app build only (Expo Go on
 * Android dropped remote push; iOS has no build yet). Expo Go on SDK 58 reports
 * `executionEnvironment: 'bare'`, so the check looks for its native module instead.
 */
export function pushSupported(): boolean {
  return Platform.OS === 'android' && !isRunningInExpoGo();
}

let tokenRequest: Promise<string | null> | null = null;
let newsChannelReady: Promise<void> | null = null;

/**
 * The channel news pushes arrive on, so the player can turn news off (or down) in the
 * phone's settings without losing reminders. It must exist before the first push:
 * Android files a push for a missing channel under Expo's fallback channel. Same
 * quiet style as reminders (shown in the list, no sound); fixed once created.
 */
function ensureNewsChannel(n: ExpoNotifications): Promise<void> {
  newsChannelReady ??= n
    .setNotificationChannelAsync(NEWS_CHANNEL, {
      name: 'News & updates',
      description: 'New sets and features, now and then',
      importance: n.AndroidImportance.DEFAULT,
      sound: null,
    })
    .then(() => undefined)
    .catch(() => {
      newsChannelReady = null;
    });
  return newsChannelReady;
}

/**
 * This install's Expo push token, or null (Expo Go, no project id, no network, FCM not
 * set up…). Asked once per app run: the token is stable per install, and asking hits
 * Expo's servers. A failure is forgotten, so the next call tries again.
 */
export function pushToken(): Promise<string | null> {
  if (!pushSupported()) return Promise.resolve(null);
  tokenRequest ??= (async () => {
    const n = notifications();
    const projectId: unknown = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!n || typeof projectId !== 'string') return null;
    await ensureNewsChannel(n);
    try {
      const { data } = await n.getExpoPushTokenAsync({ projectId });
      return typeof data === 'string' && data.length > 0 ? data : null;
    } catch (e) {
      // Dev builds: say why (FCM not set up, a restricted API key → 403, offline…).
      if (__DEV__) console.warn('[push] no Expo push token:', e instanceof Error ? e.message : e);
      return null;
    }
  })().then((token) => {
    if (!token) tokenRequest = null;
    return token;
  });
  return tokenRequest;
}

/**
 * Which scheduled ids to cancel before scheduling a new plan: ours only, and not a
 * pending pack-ready reminder that should still fire (see `keepPackReady`).
 */
export function idsToCancel(scheduled: readonly string[], keepPackReady: boolean): string[] {
  return scheduled.filter((id) => {
    const kind = OUR_KINDS.find((k) => id.startsWith(`${k}-`));
    return kind !== undefined && !(keepPackReady && kind === 'packReady');
  });
}

/**
 * Replaces our scheduled reminders with `plan`. `keepPackReady` leaves an already
 * scheduled pack-ready reminder in place: it fires once per stretch, and re-planning
 * (which no longer includes it) must not cancel it before it has fired.
 * Returns false if nothing could be scheduled.
 */
export async function scheduleAll(
  plan: readonly PlannedReminder[],
  { keepPackReady }: { keepPackReady: boolean },
): Promise<boolean> {
  const n = await ready();
  if (!n) return false;
  try {
    const scheduled = await n.getAllScheduledNotificationsAsync();
    await Promise.all(
      idsToCancel(
        scheduled.map((r) => r.identifier),
        keepPackReady,
      ).map((id) => n.cancelScheduledNotificationAsync(id)),
    );
    await Promise.all(
      plan.map((r) =>
        n.scheduleNotificationAsync({
          identifier: r.id,
          content: { title: r.title, body: r.body, data: { route: r.route, id: r.id } },
          trigger: { type: n.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: REMINDER_CHANNEL },
        }),
      ),
    );
    return true;
  } catch {
    return false;
  }
}

/** Cancels every reminder of ours (reminders off, signed out, back to onboarding). */
export async function cancelAll(): Promise<void> {
  await scheduleAll([], { keepPackReady: false });
}

/** Our scheduled ids, for checks and the dev log. */
export async function scheduledIds(): Promise<string[]> {
  const n = notifications();
  if (!n) return [];
  try {
    return (await n.getAllScheduledNotificationsAsync()).map((r) => r.identifier);
  } catch {
    return [];
  }
}

type ResponseData = Record<string, unknown> | undefined;

function tappedData(res: import('expo-notifications').NotificationResponse | null, n: ExpoNotifications): ResponseData {
  if (!res || res.actionIdentifier !== n.DEFAULT_ACTION_IDENTIFIER) return undefined;
  return res.notification.request.content.data as ResponseData;
}

/**
 * The data of the notification that launched the app (a tap while it was closed),
 * read once: it's cleared so a later remount doesn't route again.
 */
export function takeLaunchTap(): ResponseData {
  const n = notifications();
  if (!n) return undefined;
  try {
    const data = tappedData(n.getLastNotificationResponse(), n);
    n.clearLastNotificationResponse();
    return data;
  } catch {
    return undefined;
  }
}

/** Calls `cb` with each notification tapped while the app is running. */
export function onTap(cb: (data: ResponseData) => void): () => void {
  const n = notifications();
  if (!n) return () => {};
  try {
    const sub = n.addNotificationResponseReceivedListener((res) => {
      const data = tappedData(res, n);
      if (data) {
        n.clearLastNotificationResponse();
        cb(data);
      }
    });
    return () => sub.remove();
  } catch {
    return () => {};
  }
}

/** Dev builds only: a reminder `seconds` from now that opens `route`, to check delivery and taps by hand. */
export async function scheduleTest(seconds: number, route: string): Promise<boolean> {
  const n = await ready();
  if (!n) return false;
  try {
    await n.scheduleNotificationAsync({
      identifier: `test-${Date.now()}`,
      content: { title: 'Test reminder', body: `Tap to open ${route}.`, data: { route } },
      trigger: {
        type: n.SchedulableTriggerInputTypes.DATE,
        date: Date.now() + seconds * 1000,
        channelId: REMINDER_CHANNEL,
      },
    });
    return true;
  } catch {
    return false;
  }
}

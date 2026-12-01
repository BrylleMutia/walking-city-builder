import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import { Linking, Platform } from 'react-native';

/** Reads step totals from Health Connect. */
export type HealthSteps = {
  /** Steps since local midnight, or null if Health Connect didn't answer. */
  readStepsSinceMidnight: () => Promise<number | null>;
  /**
   * Totals of the `days` finished days before today, oldest first, each with
   * its local midnight. Days Health Connect couldn't answer are left out.
   */
  readPastDays: (days: number) => Promise<{ start: Date; steps: number }[]>;
};

/** Set once Health Connect's permission sheet has been shown on this install. */
const ASKED_KEY = 'stridewood/health-connect-asked';

type HealthConnect = typeof import('react-native-health-connect');

/**
 * The library, or null where it can't run (Expo Go, iOS). See connectHealthConnect for why
 * it's required lazily. Expo Go on SDK 58 reports `executionEnvironment: 'bare'`, so Expo Go
 * is detected by its native module (`isRunningInExpoGo`), not by `expo-constants`.
 */
function library(): HealthConnect | null {
  if (Platform.OS !== 'android' || isRunningInExpoGo()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-health-connect') as HealthConnect;
  } catch {
    return null;
  }
}

/**
 * Android development build only: connects to Health Connect and checks for
 * read access to steps. Returns null in Expo Go, on iOS, when Health Connect
 * is missing or out of date, or without access; the step tracker then falls
 * back to the live sensor (or the simulate buttons in Expo Go).
 *
 * `ask`: show Health Connect's permission sheet if access is missing. It's
 * shown once per install at most: a player who said no isn't asked again on
 * every launch (Android would soon stop showing it anyway). They can allow it
 * later from Health Connect's own settings (`openStepSettings`), and the
 * tracker re-checks with `ask: false` whenever the app comes back.
 *
 * The library is required lazily, inside `library()`, on purpose: it looks
 * up its native module as soon as it's evaluated, which throws in Expo Go (no
 * such module there), so a top-level import would crash Expo Go. A `require`
 * is bundled with the app but only runs when called. (Not `import()`: in
 * development Metro serves that as a separate download, which hung.)
 */
export async function connectHealthConnect({ ask }: { ask: boolean }): Promise<HealthSteps | null> {
  const hc = library();
  if (!hc) return null;
  try {
    if ((await hc.getSdkStatus()) !== hc.SdkAvailabilityStatus.SDK_AVAILABLE) return null;
    if (!(await hc.initialize())) return null;

    // Granted lists also hold special permissions (exercise routes, history…).
    const canReadSteps = (list: readonly { recordType?: string; accessType?: string }[]) =>
      list.some((p) => p.recordType === 'Steps' && p.accessType === 'read');
    if (!canReadSteps(await hc.getGrantedPermissions())) {
      if (!ask || (await AsyncStorage.getItem(ASKED_KEY).catch(() => null))) return null;
      await AsyncStorage.setItem(ASKED_KEY, '1').catch(() => {});
      const granted = await hc.requestPermission([{ accessType: 'read', recordType: 'Steps' }]);
      if (!canReadSteps(granted)) return null;
    }

    const total = async (start: Date, end: Date): Promise<number | null> => {
      try {
        const result = await hc.aggregateRecord({
          recordType: 'Steps',
          timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() },
        });
        return result.COUNT_TOTAL;
      } catch {
        return null;
      }
    };

    return {
      readStepsSinceMidnight: () => {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        return total(start, new Date());
      },
      readPastDays: async (days) => {
        const out: { start: Date; steps: number }[] = [];
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        for (let i = days; i >= 1; i--) {
          // Local calendar days (setDate keeps daylight-saving days the right length).
          const start = new Date(today);
          start.setDate(today.getDate() - i);
          const end = new Date(today);
          end.setDate(today.getDate() - i + 1);
          const steps = await total(start, end);
          if (steps !== null) out.push({ start, steps });
        }
        return out;
      },
    };
  } catch {
    return null;
  }
}

/**
 * Where a player turns step access back on: Health Connect's settings in the
 * Android dev build, the app's system settings otherwise (iOS Motion & Fitness).
 */
export function openStepSettings(): void {
  const hc = library();
  if (hc) {
    try {
      hc.openHealthConnectSettings();
      return;
    } catch {
      // fall through to the app's settings
    }
  }
  Linking.openSettings().catch(() => {});
}

import { cancelAll, permissionStatus, scheduleAll } from '../lib/notify';
import { packStretchOver, planReminders, reminderSnapshot } from '../logic/reminders';
import { useGameStore } from './useGameStore';

/**
 * Plans the week's reminders from the store and hands them to the phone. Runs after
 * every connect (fresh balance and steps), when the app goes to the background, after
 * a purchase and when a setting changes (see `reminderSync`).
 */

let chain: Promise<void> = Promise.resolve();

/** Serialized: two plans never interleave their cancel/schedule calls, and the last one wins. */
export function rescheduleReminders(): Promise<void> {
  chain = chain.then(run, run);
  return chain;
}

async function run(): Promise<void> {
  const s = useGameStore.getState();
  if (!s.hydrated) return;
  const on = s.onboarded && s.notify.enabled && (await permissionStatus()) === 'granted';
  if (!on) {
    // Someone never asked has nothing scheduled: don't even load the module.
    if (s.notifyAsked) await cancelAll();
    return;
  }
  // The stretch ends once no pack is affordable (a purchase, a new city).
  let marked = s.packReadyNotified;
  if (marked && packStretchOver(s.balance)) {
    s.setPackReadyNotified(false);
    marked = false;
  }
  const plan = planReminders(reminderSnapshot({ ...s, packReadyNotified: marked }), s.notify, new Date());
  // A pack-ready reminder already scheduled in this stretch must still fire.
  const ok = await scheduleAll(plan, { keepPackReady: marked && s.notify.packReady });
  if (ok && plan.some((r) => r.kind === 'packReady')) s.setPackReadyNotified(true);
  if (__DEV__ && ok) {
    console.log(`[reminders] ${plan.map((r) => `${r.id}@${r.at.toTimeString().slice(0, 5)}`).join(' ') || 'none'}`);
  }
}

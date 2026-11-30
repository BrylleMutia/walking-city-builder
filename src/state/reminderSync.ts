/**
 * Lets the store ask for the reminders to be planned again (after a sync, a purchase or
 * a settings change) without importing the scheduler, which reads the store.
 * `useReminders` registers it while mounted, like `stepResync`.
 */

type Reschedule = () => Promise<void>;

let handler: Reschedule | null = null;

export function setReminderSync(fn: Reschedule | null) {
  handler = fn;
}

/** Fire and forget; does nothing until the scheduler is mounted, and never throws. */
export function requestReschedule(): void {
  handler?.().catch(() => {});
}

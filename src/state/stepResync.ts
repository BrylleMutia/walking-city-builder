/**
 * Lets the store ask the step tracker to re-read the phone's steps (a pull to
 * refresh) without importing the hook. `useStepTracker` registers its re-read
 * while it's live and clears it on cleanup.
 */

type Resync = () => Promise<void>;

let handler: Resync | null = null;

export function setStepResync(fn: Resync | null) {
  handler = fn;
}

/**
 * Re-reads today's steps and recent days, if the tracker is live. Gives up
 * after `timeoutMs` so a slow Health Connect never holds up a refresh (the
 * read still finishes in the background), and never throws.
 */
export async function resyncSteps(timeoutMs = 3000): Promise<void> {
  const run = handler;
  if (!run) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      run().catch(() => {}),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

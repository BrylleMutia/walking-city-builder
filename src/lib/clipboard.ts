type ExpoClipboard = typeof import('expo-clipboard');
let clipboardModule: ExpoClipboard | null | undefined;

/**
 * Loaded on first use, not at import: expo-clipboard calls `requireNativeModule`
 * as soon as it's imported, and that throws in an app build made before the
 * module was added (the Android dev APK until its next rebuild). There it's
 * null and callers hide the feature, like `sound.ts` does with expo-audio.
 */
function clipboard(): ExpoClipboard | null {
  if (clipboardModule === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose (see above)
      clipboardModule = require('expo-clipboard') as ExpoClipboard;
    } catch {
      clipboardModule = null;
    }
  }
  return clipboardModule;
}

/** Whether this build can read the clipboard at all (decides if "Paste" shows). */
export const clipboardAvailable = () => clipboard() !== null;

/**
 * The clipboard's text, or null when it's empty, not text, or can't be read.
 * Only call it from a tap: iOS shows a "pasted from" banner on every read.
 */
export async function readClipboardText(): Promise<string | null> {
  const mod = clipboard();
  if (!mod) return null;
  try {
    const text = await mod.getStringAsync();
    return text ? text : null;
  } catch {
    return null;
  }
}

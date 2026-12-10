/** Loose on purpose: Supabase Auth is the real judge of an address. */
export const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

/** Normalised form we send and show: trimmed, lower-case. */
export const normalizeEmail = (v: string) => v.trim().toLowerCase();

/**
 * Digits in the emailed code. Must match Supabase: Authentication → Sign In /
 * Providers → Email → "Email OTP Length" (6–10). Change both together.
 */
export const EMAIL_CODE_LENGTH = 6;

/** Seconds Supabase makes a player wait between two codes (per user). */
export const RESEND_SECONDS = 60;

/** "0:42" for a countdown in seconds. */
export const formatCountdown = (s: number) => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/**
 * A run of digits with single spaces or dashes between groups. NBSP and the
 * Unicode hyphens count as a space/dash: mail apps copy them from HTML.
 */
const DIGIT_RUN = /\d+(?:[ \u00a0\u2010-\u2013-]\d+)*/g;

/**
 * The emailed code inside pasted text ("Your code: 482 917", the email's
 * subject, the bare code): the first run of exactly `length` digits, with at
 * most one space or dash inside. A longer run (a phone number, 8 digits) is
 * skipped rather than cut down, so we never paste a wrong code. Null when
 * nothing fits.
 */
export function codeFromText(text: string, length = EMAIL_CODE_LENGTH): string | null {
  for (const [run] of text.matchAll(DIGIT_RUN)) {
    const digits = run.replace(/\D/g, '');
    if (digits.length === length && run.length - digits.length <= 1) return digits;
  }
  return null;
}

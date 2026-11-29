import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

import type { Database } from './database.types';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** False when the .env values are missing; the app then runs offline-only. */
export const backendConfigured = !!url && !!key;

/** Longest a request may hang before it counts as offline (a stuck Buy must not spin forever). */
const REQUEST_TIMEOUT_MS = 15000;

/**
 * fetch with a deadline. React Native's fetch has none, so a request on a
 * dead connection could wait for minutes. Times out as a TypeError mentioning
 * "timeout", which `toBackendError` reads as `offline`; a caller's own abort
 * signal still works.
 */
const fetchWithTimeout: typeof fetch = (input, init) => {
  const controller = new AbortController();
  const outer = init?.signal;
  const onOuterAbort = () => controller.abort();
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener('abort', onOuterAbort);
  }
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
  return fetch(input, { ...init, signal: controller.signal })
    .catch((e: unknown) => {
      throw timedOut ? new TypeError('Network request timeout') : e;
    })
    .finally(() => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onOuterAbort);
    });
};

export const supabase = createClient<Database>(url ?? 'http://localhost', key ?? 'missing', {
  global: { fetch: fetchWithTimeout },
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Only refresh the session while the app is in the foreground (Supabase's
// recommendation for React Native).
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

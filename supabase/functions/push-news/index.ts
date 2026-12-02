// push-news (#17): sends one news item as a push to every phone registered with
// news on (public.push_tokens, #16), through Expo's push service.
//
// Called by private.broadcast_news() through pg_net, once per broadcast. There is
// no user JWT (verify_jwt is off): the caller must send the shared secret from
// Vault in `x-push-secret`. The function never compares it itself; it hands it to
// news_push_tokens()/forget_push_tokens(), which refuse a wrong one, so the secret
// lives only in the database.
//
// POST { title, body, link?, user_id?, broadcast_id? } → { sent, failed, removed }
// POST { action: 'receipts' } → { checked, missing, removed }
//
// Receipts (#43): a ticket only says Expo accepted the message. Whether Google or
// Apple still know the phone arrives ~15 min later in the receipt, so every
// accepted ticket is saved (save_push_tickets), and private.check_push_receipts()
// (pg_cron, every 15 min, only while a ticket is due) calls back with
// `action: 'receipts'` to delete the tokens a receipt reports DeviceNotRegistered.
//
// Test sends (#47): broadcast_news(…, p_user_id) adds `user_id`, and only that
// player's phones with news on get the push. Same path otherwise, tickets included.
//
// Broadcast record (#48): broadcast_news() also sends `broadcast_id`, and the
// result is written back with record_news_push() (private.news_broadcasts.push_result),
// because pg_net drops its own copy of the response after a few hours.

const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send';
const EXPO_RECEIPTS = 'https://exp.host/--/api/v2/push/getReceipts';
/** Expo accepts at most 100 messages per request. */
const CHUNK = 100;
/** Same checks as the notifications table. */
const LINK = /^\/[a-z0-9/_-]{1,80}$/;
/** A player or broadcast id, as broadcast_news sends them. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Ticket = { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } };
type Receipt = { status: 'ok' | 'error'; message?: string; details?: { error?: string } };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** The project's secret key: the new `sb_secret_…` one when present, else the legacy service-role JWT. */
function adminKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    if (keys.default) return keys.default;
  } catch {
    // fall through to the legacy key
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

class Forbidden extends Error {}

/**
 * Settles the tickets whose receipts should be ready. due_push_tickets returns at
 * most 1,000 (Expo's getReceipts limit); the next run takes any rest. A ticket
 * without a receipt yet stays until due_push_tickets drops it after 24 h.
 */
async function checkReceipts(secret: string): Promise<Response> {
  let ids: string[];
  try {
    ids = (await rpc<{ id: string }[]>('due_push_tickets', { p_secret: secret })).map((r) => r.id);
  } catch (e) {
    if (e instanceof Forbidden) return json({ error: 'forbidden' }, 401);
    console.error(e);
    return json({ error: 'tickets_unavailable' }, 500);
  }
  if (ids.length === 0) return json({ checked: 0, missing: 0, removed: 0 });

  const res = await fetch(EXPO_RECEIPTS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ ids }),
  }).catch((e) => {
    console.error('expo receipts', e);
    return null;
  });
  const out = (await res?.json().catch(() => null)) as { data?: Record<string, Receipt> } | null;
  if (!res?.ok || !out?.data || typeof out.data !== 'object') {
    console.error('expo receipts', res?.status, JSON.stringify(out));
    return json({ error: 'receipts_unavailable' }, 502);
  }

  const checked: string[] = [];
  const dead: string[] = [];
  for (const id of ids) {
    const receipt = out.data[id];
    if (!receipt) continue;
    if (receipt.status === 'error' && receipt.details?.error === 'DeviceNotRegistered') dead.push(id);
    else {
      if (receipt.status === 'error') console.error('push receipt', id, receipt.details?.error, receipt.message);
      checked.push(id);
    }
  }

  let removed = 0;
  if (checked.length > 0 || dead.length > 0) {
    try {
      removed = await rpc<number>('settle_push_tickets', { p_secret: secret, p_checked: checked, p_dead: dead });
    } catch (e) {
      console.error('settle tickets', e);
      return json({ error: 'settle_failed' }, 500);
    }
  }
  return json({ checked: checked.length + dead.length, missing: ids.length - checked.length - dead.length, removed });
}

/** Calls a database function through PostgREST with the secret key (bypasses RLS). */
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const key = adminKey();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: key };
  // New secret keys aren't JWTs and must not go in Authorization; the legacy key must.
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (data?.message === 'forbidden') throw new Forbidden();
    throw new Error(`${name}: ${res.status} ${data?.message ?? ''}`);
  }
  return data as T;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const secret = req.headers.get('x-push-secret') ?? '';

  const input = (await req.json().catch(() => null)) as
    | { action?: unknown; title?: unknown; body?: unknown; link?: unknown; user_id?: unknown; broadcast_id?: unknown }
    | null;
  if (input?.action === 'receipts') return checkReceipts(secret);

  const title = typeof input?.title === 'string' ? input.title : '';
  const body = typeof input?.body === 'string' ? input.body : '';
  const link = typeof input?.link === 'string' ? input.link : null;
  // Absent or null = everyone; anything else must be a player id.
  const userId = input?.user_id ?? null;
  // Absent or null = nothing to report back to (a push sent by hand from SQL).
  const broadcastId = input?.broadcast_id ?? null;
  if (
    title.length < 1 || title.length > 80 || body.length < 1 || body.length > 500 ||
    (link !== null && !LINK.test(link)) ||
    (userId !== null && (typeof userId !== 'string' || !UUID.test(userId))) ||
    (broadcastId !== null && (typeof broadcastId !== 'string' || !UUID.test(broadcastId)))
  ) {
    return json({ error: 'invalid_news' }, 400);
  }

  let tokens: string[];
  try {
    tokens = (await rpc<{ token: string }[]>('news_push_tokens', { p_secret: secret, p_user_id: userId })).map((r) => r.token);
  } catch (e) {
    if (e instanceof Forbidden) return json({ error: 'forbidden' }, 401);
    console.error(e);
    return json({ error: 'tokens_unavailable' }, 500);
  }

  // No link: open the bell, which has the same item. The app checks the route
  // against its own allow-list before opening it.
  const route = link ?? '/notifications';
  let sent = 0;
  let failed = 0;
  const dead: string[] = [];
  const tickets: { id: string; token: string }[] = [];

  for (let i = 0; i < tokens.length; i += CHUNK) {
    const chunk = tokens.slice(i, i + CHUNK);
    const messages = chunk.map((to) => ({ to, title, body, data: { route, kind: 'news' }, channelId: 'news' }));
    try {
      const res = await fetch(EXPO_PUSH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(messages),
      });
      const out = (await res.json().catch(() => null)) as { data?: Ticket[] } | null;
      if (!res.ok || !Array.isArray(out?.data)) {
        console.error('expo push', res.status, JSON.stringify(out));
        failed += chunk.length;
        continue;
      }
      out.data.forEach((ticket, j) => {
        if (ticket.status === 'ok') {
          sent++;
          if (ticket.id) tickets.push({ id: ticket.id, token: chunk[j] });
        } else {
          failed++;
          if (ticket.details?.error === 'DeviceNotRegistered') dead.push(chunk[j]);
        }
      });
    } catch (e) {
      console.error('expo push', e);
      failed += chunk.length;
    }
  }

  let removed = 0;
  if (dead.length > 0) {
    try {
      removed = await rpc<number>('forget_push_tokens', { p_secret: secret, p_tokens: dead });
    } catch (e) {
      console.error('forget tokens', e);
    }
  }

  // Only logged on failure: the news is out either way, the receipts check just
  // won't happen for this broadcast.
  if (tickets.length > 0) {
    try {
      await rpc<number>('save_push_tickets', { p_secret: secret, p_tickets: tickets });
    } catch (e) {
      console.error('save tickets', e);
    }
  }

  // Only logged on failure too: the response below is the same either way.
  if (broadcastId !== null) {
    try {
      const known = await rpc<boolean>('record_news_push', {
        p_secret: secret,
        p_broadcast_id: broadcastId,
        p_sent: sent,
        p_failed: failed,
        p_removed: removed,
      });
      if (!known) console.error('record push: unknown broadcast', broadcastId);
    } catch (e) {
      console.error('record push', e);
    }
  }

  return json({ sent, failed, removed });
});

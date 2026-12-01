// push-news (#17): sends one news item as a push to every phone registered with
// news on (public.push_tokens, #16), through Expo's push service.
//
// Called by private.broadcast_news() through pg_net, once per broadcast. There is
// no user JWT (verify_jwt is off): the caller must send the shared secret from
// Vault in `x-push-secret`. The function never compares it itself; it hands it to
// news_push_tokens()/forget_push_tokens(), which refuse a wrong one, so the secret
// lives only in the database.
//
// POST { title, body, link? } → { sent, failed, removed }

const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send';
/** Expo accepts at most 100 messages per request. */
const CHUNK = 100;
/** Same checks as the notifications table. */
const LINK = /^\/[a-z0-9/_-]{1,80}$/;

type Ticket = { status: 'ok' | 'error'; message?: string; details?: { error?: string } };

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

  const input = (await req.json().catch(() => null)) as { title?: unknown; body?: unknown; link?: unknown } | null;
  const title = typeof input?.title === 'string' ? input.title : '';
  const body = typeof input?.body === 'string' ? input.body : '';
  const link = typeof input?.link === 'string' ? input.link : null;
  if (title.length < 1 || title.length > 80 || body.length < 1 || body.length > 500 || (link !== null && !LINK.test(link))) {
    return json({ error: 'invalid_news' }, 400);
  }

  let tokens: string[];
  try {
    tokens = (await rpc<{ token: string }[]>('news_push_tokens', { p_secret: secret })).map((r) => r.token);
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
        if (ticket.status === 'ok') sent++;
        else {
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

  return json({ sent, failed, removed });
});

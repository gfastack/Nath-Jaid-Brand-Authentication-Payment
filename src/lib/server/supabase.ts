// Supabase clients. Server only: the browser never talks to Supabase directly.
// - createRequestClient: acts as the visitor, from their cookies; Row Level Security applies.
// - publicClient: no session; for public functions such as stock_levels().
// - serviceClient: bypasses Row Level Security. Only the webhook, checkout, and admin code use it.
import { createServerClient, parseCookieHeader } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AstroCookies } from 'astro';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, SUPABASE_URL } from 'astro:env/server';
import type { Database } from './database.types';

export type Db = SupabaseClient<Database>;

/** Readable cookie that mirrors the httpOnly session so prerendered pages know to ask who is signed in. Holds no secret. */
export const SESSION_MARKER = 'nj-session';

export function supabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY && SUPABASE_SECRET_KEY);
}

export function createRequestClient(request: Request, cookies: AstroCookies): Db {
  return createServerClient<Database>(SUPABASE_URL!, SUPABASE_PUBLISHABLE_KEY!, {
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure: import.meta.env.PROD, path: '/' },
    cookies: {
      getAll: () =>
        parseCookieHeader(request.headers.get('cookie') ?? '').map(({ name, value }) => ({ name, value: value ?? '' })),
      setAll: (list) => {
        for (const { name, value, options } of list) cookies.set(name, value, { ...options, httpOnly: true });
      },
    },
  });
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
let publicDb: Db | undefined;
let serviceDb: Db | undefined;

export function publicClient(): Db {
  publicDb ??= createClient<Database>(SUPABASE_URL!, SUPABASE_PUBLISHABLE_KEY!, noSession);
  return publicDb;
}

export function serviceClient(): Db {
  serviceDb ??= createClient<Database>(SUPABASE_URL!, SUPABASE_SECRET_KEY!, noSession);
  return serviceDb;
}

export function setSessionMarker(cookies: AstroCookies, signedIn: boolean): void {
  if (signedIn) {
    cookies.set(SESSION_MARKER, '1', {
      path: '/',
      sameSite: 'lax',
      secure: import.meta.env.PROD,
      maxAge: 400 * 24 * 60 * 60,
    });
  } else {
    cookies.delete(SESSION_MARKER, { path: '/' });
  }
}

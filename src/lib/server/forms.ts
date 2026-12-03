// Form helpers for the server-rendered account and admin pages.

export const MIN_PASSWORD_LENGTH = 8;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const BASE = 'https://nathjaid.invalid';

/**
 * Returns a same-site path to send the visitor to after signing in, or the fallback.
 * The value is parsed the way a browser would parse it (so `/\evil.com`, `//evil.com`,
 * `/%09/evil.com`, and `javascript:` all fail), and only the path, query, and hash are kept.
 */
export function safeNext(value: unknown, fallback = '/account'): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > 512) return fallback;
  try {
    const url = new URL(value, BASE);
    if (url.origin !== BASE) return fallback;
    const path = `${url.pathname}${url.search}${url.hash}`;
    // Never bounce back into the auth flow itself.
    if (/^\/account\/(confirm|sign-out)\b/.test(url.pathname)) return fallback;
    return path.startsWith('//') ? fallback : path;
  } catch {
    return fallback;
  }
}

/** The address every auth email returns to; Supabase must list it in its redirect allow-list. */
export function confirmUrl(origin: string, next: string): string {
  return `${origin}/account/confirm?next=${encodeURIComponent(safeNext(next))}`;
}

/** A trimmed text field from a submitted form, capped at `max` characters. */
export function field(form: FormData, name: string, max = 200): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Like field(), but never trimmed: passwords may start or end with spaces. */
export function password(form: FormData, name = 'password'): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.slice(0, 200) : '';
}

export type FieldErrors = Record<string, string>;

/** Reads a POSTed form; returns null for any other method or a body that isn't a form. */
export async function readForm(request: Request): Promise<FormData | null> {
  if (request.method !== 'POST') return null;
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

// Loads the visitor's session for on-demand routes and guards /account/* and /admin/*.
// Prerendered pages skip all of this; they learn who is signed in from /api/session.
import { defineMiddleware } from 'astro:middleware';
import { createRequestClient, SESSION_MARKER, setSessionMarker, supabaseConfigured } from './lib/server/supabase';

/** Account pages anyone may open. Everything else under /account needs a session. */
const PUBLIC_ACCOUNT_PAGES = ['/account/sign-in', '/account/sign-up', '/account/reset-password', '/account/confirm', '/account/sign-out'];
/** Pages a signed-in customer has no reason to see. */
const SIGNED_OUT_ONLY = ['/account/sign-in', '/account/sign-up'];
/** Routes that need to know who the visitor is. */
const SESSION_ROUTES = /^\/(account|admin)(\/|$)|^\/api\/(session|checkout)$|^\/checkout\/success$/;
/** Routes whose responses are personal and must never be cached or indexed. */
const PRIVATE_ROUTES = /^\/(account|admin|checkout)(\/|$)|^\/api\/session$/;

const normalize = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path);

export const onRequest = defineMiddleware(async (context, next) => {
  context.locals.user = null;
  context.locals.isAdmin = false;
  context.locals.supabase = null;

  if (context.isPrerendered) return next();

  const path = normalize(context.url.pathname);
  const isAccount = path === '/account' || path.startsWith('/account/');
  const isAdmin = path === '/admin' || path.startsWith('/admin/');

  if (!SESSION_ROUTES.test(path)) return next();

  if (!supabaseConfigured()) {
    if (isAccount || isAdmin) return context.redirect('/checkout/unavailable');
    return next();
  }

  const supabase = createRequestClient(context.request, context.cookies);
  context.locals.supabase = supabase;
  // getUser() asks Supabase Auth to validate the session, so a forged or signed-out cookie fails.
  const { data } = await supabase.auth.getUser();
  const user = data.user ?? null;
  context.locals.user = user;
  context.locals.isAdmin = user?.app_metadata?.role === 'admin';

  if (Boolean(user) !== context.cookies.has(SESSION_MARKER)) setSessionMarker(context.cookies, Boolean(user));

  const signIn = () => context.redirect(`/account/sign-in?next=${encodeURIComponent(path + context.url.search)}`);

  if (isAccount) {
    if (!user && !PUBLIC_ACCOUNT_PAGES.includes(path)) return signIn();
    if (user && SIGNED_OUT_ONLY.includes(path)) return context.redirect('/account');
  }
  if (isAdmin) {
    if (!user) return signIn();
    // Don't reveal that the admin area exists.
    if (!context.locals.isAdmin) {
      return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain', 'X-Robots-Tag': 'noindex' } });
    }
  }

  const response = await next();
  if (PRIVATE_ROUTES.test(path)) {
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('X-Robots-Tag', 'noindex');
  }
  return response;
});

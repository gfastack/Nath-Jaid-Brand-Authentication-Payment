// POST /account/sign-out — ends the session on the server (so the old cookie stops working)
// and clears the marker cookie. Sign-out forms also empty the local bag before submitting.
import type { APIRoute } from 'astro';
import { setSessionMarker } from '../../lib/server/supabase';

export const prerender = false;

export const POST: APIRoute = async ({ locals, cookies, redirect }) => {
  if (locals.supabase) await locals.supabase.auth.signOut({ scope: 'local' });
  setSessionMarker(cookies, false);
  return redirect('/', 303);
};

export const GET: APIRoute = ({ redirect }) => redirect('/account');

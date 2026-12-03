// GET /account/confirm — where every auth email lands.
// Accepts ?token_hash=…&type=… (the branded templates, which work from any browser) and
// ?code=… (Supabase's default templates, which only work in the browser that asked for the email).
import type { APIRoute } from 'astro';
import type { EmailOtpType } from '@supabase/supabase-js';
import { safeNext } from '../../lib/server/forms';
import { setSessionMarker } from '../../lib/server/supabase';

export const prerender = false;

const OTP_TYPES: EmailOtpType[] = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email'];

/** The `next` path, either directly or inside the redirect_to address the templates pass along. */
function nextPath(url: URL): string {
  const direct = url.searchParams.get('next');
  if (direct) return safeNext(direct);
  const redirectTo = url.searchParams.get('redirect_to');
  if (redirectTo) {
    try {
      const target = new URL(redirectTo);
      if (target.origin === url.origin) return safeNext(target.searchParams.get('next'));
    } catch {
      // Not a URL; fall through to the default.
    }
  }
  return '/account';
}

export const GET: APIRoute = async ({ url, locals, cookies, redirect }) => {
  const { supabase } = locals;
  if (!supabase) return redirect('/checkout/unavailable');

  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  const code = url.searchParams.get('code');

  let ok = false;
  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    ok = !error;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
  }

  if (!ok) return redirect('/account/sign-in?notice=link-expired');

  await supabase.rpc('claim_guest_orders');
  setSessionMarker(cookies, true);
  return redirect(type === 'recovery' ? '/account/update-password' : nextPath(url));
};

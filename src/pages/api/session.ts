// GET /api/session — the signed-in visitor's own { id, firstName, email }, or null.
// Prerendered pages call it (only when the nj-session marker cookie exists) to learn who is signed in.
import type { APIRoute } from 'astro';

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
  const { user, supabase } = locals;
  if (!user || !supabase) return new Response('null', { headers });

  const { data: profile } = await supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle();
  const fullName = profile?.full_name || (user.user_metadata?.full_name as string | undefined) || '';
  const firstName = fullName.split(/\s+/)[0] || '';
  return new Response(JSON.stringify({ id: user.id, firstName, email: user.email ?? '' }), { headers });
};

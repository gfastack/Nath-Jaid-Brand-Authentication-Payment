// npm run admin:grant -- you@example.com [--revoke]
// Sets (or removes) app_metadata.role = 'admin'. Users can't edit app_metadata themselves.
// The person must sign out and in again for the role to reach their session.
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from './lib/env.mjs';

const env = loadEnv();
const email = process.argv.slice(2).find((arg) => !arg.startsWith('--'))?.toLowerCase();
const revoke = process.argv.includes('--revoke');

if (!email) {
  console.error('Usage: npm run admin:grant -- you@example.com [--revoke]');
  process.exit(1);
}
if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY in .env first.');
  process.exit(1);
}

const db = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

let user;
for (let page = 1; !user; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
  if (error) {
    console.error(`Could not list users: ${error.message}`);
    process.exit(1);
  }
  user = data.users.find((u) => u.email?.toLowerCase() === email);
  if (data.users.length < 200) break;
}

if (!user) {
  console.error(`No account uses ${email}. Sign up on the site first.`);
  process.exit(1);
}

const { error } = await db.auth.admin.updateUserById(user.id, {
  app_metadata: { ...user.app_metadata, role: revoke ? null : 'admin' },
});
if (error) {
  console.error(`Could not update ${email}: ${error.message}`);
  process.exit(1);
}
console.log(revoke ? `${email} is no longer an admin.` : `${email} is now an admin. Sign out and in again to reach /admin.`);

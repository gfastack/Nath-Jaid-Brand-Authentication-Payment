// Runs before `npm run dev`: warns about common .env mistakes without blocking startup.
import { parseEnvFile, projectRef } from './lib/env.mjs';

const { values: env, duplicates, exists } = parseEnvFile();
const warnings = [];

if (!exists) {
  console.log('check-env: no .env file — the storefront runs as in Phase 1 (commerce pages show /checkout/unavailable).');
  process.exit(0);
}

for (const key of duplicates) {
  warnings.push(`${key} is set more than once in .env. The last line silently wins; keep exactly one.`);
}

const supabaseKeys = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY'];
const stripeKeys = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'];
const filled = (key) => Boolean(env[key]) && !env[key].includes('<');

const someSupabase = supabaseKeys.some(filled);
if (someSupabase && !supabaseKeys.every(filled)) {
  warnings.push(`Supabase is partly configured. Fill in all of ${supabaseKeys.join(', ')} from the same project.`);
}
if (filled('SUPABASE_URL') && !projectRef(env.SUPABASE_URL)) {
  warnings.push('SUPABASE_URL should look like https://<project-ref>.supabase.co (no path, no trailing text).');
}

// Legacy JWT keys carry the project ref; make sure they belong to SUPABASE_URL's project.
for (const key of ['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY']) {
  const value = env[key] ?? '';
  if (value.split('.').length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString());
      if (payload.ref && payload.ref !== projectRef(env.SUPABASE_URL)) {
        warnings.push(`${key} belongs to project "${payload.ref}", not the one in SUPABASE_URL.`);
      }
    } catch {
      // Not a JWT; nothing to compare.
    }
  }
}
if (filled('SUPABASE_PUBLISHABLE_KEY') && env.SUPABASE_PUBLISHABLE_KEY.startsWith('sb_secret_')) {
  warnings.push('SUPABASE_PUBLISHABLE_KEY holds a secret key (sb_secret_…). Use the publishable key (sb_publishable_…).');
}

if (stripeKeys.some(filled) && !filled('STRIPE_SECRET_KEY')) {
  warnings.push('STRIPE_SECRET_KEY is empty. Copy the test secret key (sk_test_…) from the Stripe Dashboard.');
}
if (filled('STRIPE_SECRET_KEY')) {
  if (env.STRIPE_SECRET_KEY.startsWith('sk_live_') || env.STRIPE_SECRET_KEY.startsWith('rk_live_')) {
    warnings.push('STRIPE_SECRET_KEY is a LIVE key. Use a test key (sk_test_…) for local development.');
  } else if (!/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY)) {
    warnings.push('STRIPE_SECRET_KEY should start with sk_test_ for local development.');
  }
  if (!filled('STRIPE_WEBHOOK_SECRET')) {
    warnings.push('STRIPE_WEBHOOK_SECRET is empty. Run `npm run stripe:listen` and copy its whsec_… secret, or orders will never be marked paid.');
  }
  if (!someSupabase) warnings.push('Stripe is configured but Supabase is not. Checkout needs both.');
}
if (filled('STRIPE_WEBHOOK_SECRET') && !env.STRIPE_WEBHOOK_SECRET.startsWith('whsec_')) {
  warnings.push('STRIPE_WEBHOOK_SECRET should start with whsec_.');
}

if (env.SITE_URL && !/^http:\/\/(localhost|127\.0\.0\.1):4321\/?$/.test(env.SITE_URL) && !env.SITE_URL.startsWith('https://')) {
  warnings.push(`SITE_URL is ${env.SITE_URL}. Locally it should be http://localhost:4321 so auth email links work.`);
}

if (warnings.length) {
  console.warn('\ncheck-env found possible problems in .env:');
  for (const warning of warnings) console.warn(`  • ${warning}`);
  console.warn('');
} else {
  console.log(`check-env: .env looks good${someSupabase ? '' : ' (commerce keys not set yet)'}.`);
}

// npm run build && npm run check:launch — must pass before taking live payments.
// Fails on unconfirmed brand facts, draft policies, missing environment variables, or any secret
// that reached the build output.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadEnv, root } from './lib/env.mjs';

const env = loadEnv();
const problems = [];
const notes = [];

const walk = (dir) =>
  existsSync(dir) ? readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)])) : [];

// 1. Brand facts and policies
for (const file of walk(join(root, 'brand')).filter((f) => f.endsWith('.md'))) {
  const text = readFileSync(file, 'utf8');
  const rel = relative(root, file);
  const pending = text.split('\n').filter((line) => /pending confirmation/i.test(line));
  for (const line of pending) problems.push(`${rel}: still pending confirmation — ${line.replace(/\s+/g, ' ').trim().slice(0, 140)}`);
  if (rel.startsWith('brand/policies/') && /^status:\s*draft/m.test(text)) problems.push(`${rel}: policy is still a draft (status: draft).`);
}

// 2. Card statement descriptor
const companySource = readFileSync(join(root, 'src/data/company.ts'), 'utf8');
const descriptor = /statementDescriptor:\s*'([^']*)'/.exec(companySource)?.[1] ?? '';
if (!descriptor || descriptor.length > 22) problems.push(`Card statement descriptor "${descriptor}" must be 1–22 characters.`);

// 3. Environment
for (const key of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'SITE_URL']) {
  if (!env[key] || env[key].includes('<')) problems.push(`${key} is not set.`);
}
if (env.SITE_URL && !env.SITE_URL.startsWith('https://')) problems.push(`SITE_URL must be the https production domain (it is ${env.SITE_URL}).`);
if (env.STRIPE_SECRET_KEY?.startsWith('sk_test_')) notes.push('STRIPE_SECRET_KEY is a test key here. Production must use a live key, set only in the host’s environment variables.');

// 4. Build output: no key prefixes in browser files, no secret values anywhere
const staticDirs = ['.vercel/output/static', 'dist/client', 'dist'].map((d) => join(root, d)).filter(existsSync);
if (!staticDirs.length) problems.push('No build output found. Run `npm run build` first.');
const browserFiles = [...new Set(staticDirs.flatMap(walk))];
const allFiles = [...new Set([...browserFiles, ...walk(join(root, '.vercel/output/functions')), ...walk(join(root, 'dist'))])];
const prefixes = /\b(sk_live_|sk_test_|rk_live_|rk_test_|sb_secret_|whsec_)[A-Za-z0-9]/;
for (const file of browserFiles) {
  if (prefixes.test(readFileSync(file, 'latin1'))) problems.push(`${relative(root, file)} contains a secret key prefix.`);
}
const secretValues = ['SUPABASE_SECRET_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'SUPABASE_DB_PASSWORD', 'SUPABASE_ACCESS_TOKEN', 'SMTP_PASS']
  .map((key) => [key, env[key]])
  .filter(([, value]) => value && value.length > 8);
for (const file of allFiles) {
  const text = readFileSync(file, 'latin1');
  for (const [key, value] of secretValues) if (text.includes(value)) problems.push(`${relative(root, file)} contains the value of ${key}.`);
}

// Report
const webhookSource = readFileSync(join(root, 'src/lib/server/webhook.ts'), 'utf8');
const events = [...webhookSource.matchAll(/^\s*'([a-z_.]+)',$/gm)].map((m) => m[1]);
notes.push(`Stripe webhook endpoint: ${env.SITE_URL ?? 'https://<domain>'}/api/stripe/webhook with events: ${events.join(', ')}`);

for (const note of notes) console.log(`note: ${note}`);
if (problems.length) {
  console.error(`\ncheck:launch found ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  console.error('\nDo not take live payments until these are resolved.\n');
  process.exit(1);
}
console.log('\ncheck:launch passed.\n');

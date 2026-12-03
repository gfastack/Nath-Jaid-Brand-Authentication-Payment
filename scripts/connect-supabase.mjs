// npm run db:connect [-- --seed]
// Links the hosted Supabase project named by SUPABASE_URL, applies supabase/migrations/ (and the
// seed with --seed), pushes the auth settings and branded email templates, and fills in blank or
// mismatched API keys in .env. Needs SUPABASE_DB_PASSWORD and SUPABASE_ACCESS_TOKEN in .env.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv, projectRef, root, updateEnvFile } from './lib/env.mjs';
import { supabase } from './supabase.mjs';

const env = loadEnv();
const seed = process.argv.includes('--seed');
const ref = projectRef(env.SUPABASE_URL);
const API = 'https://api.supabase.com/v1';

function fail(message) {
  console.error(`\ndb:connect: ${message}\n`);
  process.exit(1);
}

if (!ref) fail('Set SUPABASE_URL in .env to https://<project-ref>.supabase.co first.');
if (!env.SUPABASE_DB_PASSWORD) fail('Set SUPABASE_DB_PASSWORD in .env (Supabase Dashboard → Project Settings → Database).');
if (!env.SUPABASE_ACCESS_TOKEN) {
  fail('Set SUPABASE_ACCESS_TOKEN in .env (supabase.com/dashboard/account/tokens). It lets the CLI and this script reach your project.');
}

const step = (label) => console.log(`\n→ ${label}`);
const run = (args) => {
  const result = supabase(args);
  if (result.status !== 0) fail(`\`supabase ${args.filter((a) => a !== env.SUPABASE_DB_PASSWORD).join(' ')}\` failed.`);
};

step(`Linking project ${ref}`);
run(['link', '--project-ref', ref, '-p', env.SUPABASE_DB_PASSWORD]);

step(`Applying migrations${seed ? ' and seed' : ''}`);
run(['db', 'push', '--linked', '--yes', '-p', env.SUPABASE_DB_PASSWORD, ...(seed ? ['--include-seed'] : [])]);

async function api(path, init = {}) {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json', ...init.headers },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

step('Pushing auth settings');
const siteUrl = (env.SITE_URL || 'http://localhost:4321').replace(/\/$/, '');
const redirects = new Set(['http://localhost:4321/**', 'http://127.0.0.1:4321/**', `${siteUrl}/account/confirm`, `${siteUrl}/**`]);
const smtp = env.SMTP_HOST
  ? {
      smtp_host: env.SMTP_HOST,
      smtp_port: String(env.SMTP_PORT || '587'),
      smtp_user: env.SMTP_USER,
      smtp_pass: env.SMTP_PASS,
      smtp_admin_email: env.SMTP_ADMIN_EMAIL,
      smtp_sender_name: 'NATH & JAID',
      // Supabase's default (2 an hour) blocks real sign-ups once custom SMTP is on.
      rate_limit_email_sent: 30,
    }
  : {};

const template = (name) => readFileSync(join(root, 'supabase/templates', `${name}.html`), 'utf8');
const templates = {
  mailer_subjects_confirmation: 'Confirm your NATH & JAID account',
  mailer_templates_confirmation_content: template('confirmation'),
  mailer_subjects_magic_link: 'Your NATH & JAID sign-in link',
  mailer_templates_magic_link_content: template('magic_link'),
  mailer_subjects_recovery: 'Reset your NATH & JAID password',
  mailer_templates_recovery_content: template('recovery'),
  mailer_subjects_email_change: 'Confirm your new email',
  mailer_templates_email_change_content: template('email_change'),
};
const settings = {
  site_url: siteUrl,
  uri_allow_list: [...redirects].join(','),
  mailer_autoconfirm: false,
  password_min_length: 8,
  ...smtp,
};

try {
  await api(`/projects/${ref}/config/auth`, { method: 'PATCH', body: JSON.stringify({ ...settings, ...templates }) });
  console.log('  Auth settings and branded templates pushed.');
} catch (error) {
  // Some free-tier projects refuse custom templates until custom SMTP is configured.
  console.warn(`  Templates were refused (${error.message}). Retrying without them.`);
  try {
    await api(`/projects/${ref}/config/auth`, { method: 'PATCH', body: JSON.stringify(settings) });
    console.log('  Auth settings pushed. Paste the templates from supabase/templates/ in the dashboard once SMTP is set up.');
  } catch (retryError) {
    console.warn(`  Auth settings could not be pushed: ${retryError.message}`);
  }
}
if (!env.SMTP_HOST) {
  console.log("  No SMTP_* in .env: Supabase's built-in sender only delivers to your organization's members, a few emails an hour.");
}

step('Checking API keys in .env');
try {
  const keys = await api(`/projects/${ref}/api-keys?reveal=true`);
  const publishable = keys.find((k) => k.type === 'publishable')?.api_key;
  const secret = keys.find((k) => k.type === 'secret')?.api_key;
  const known = new Set(keys.map((k) => k.api_key));
  const updates = {};
  if (publishable && !known.has(env.SUPABASE_PUBLISHABLE_KEY)) updates.SUPABASE_PUBLISHABLE_KEY = publishable;
  if (secret && !known.has(env.SUPABASE_SECRET_KEY)) updates.SUPABASE_SECRET_KEY = secret;
  if (Object.keys(updates).length) {
    updateEnvFile(updates);
    console.log(`  Filled in ${Object.keys(updates).join(' and ')} for this project.`);
  } else {
    console.log('  Keys already belong to this project.');
  }
} catch (error) {
  console.warn(`  Could not read the project's keys (${error.message}). Copy them from Project Settings → API keys.`);
}

console.log('\nConnected. Next: npm run db:types, then npm run dev.\n');

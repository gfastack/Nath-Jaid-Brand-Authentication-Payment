// Reads .env for the Node scripts (Astro and Vite read it on their own).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const envPath = join(root, '.env');

/** Parses .env, returning the values and any keys set more than once. */
export function parseEnvFile(path = envPath) {
  const values = {};
  const duplicates = new Set();
  if (!existsSync(path)) return { values, duplicates: [], exists: false };
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    let value = rawValue.trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    if (key in values) duplicates.add(key);
    values[key] = value;
  }
  return { values, duplicates: [...duplicates], exists: true };
}

/** .env values merged under real environment variables (which win). */
export function loadEnv() {
  const { values } = parseEnvFile();
  const env = { ...values };
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && value !== '') env[key] = value;
  return env;
}

/** Fills in keys in .env, replacing an existing line or appending a new one. */
export function updateEnvFile(updates, path = envPath) {
  let text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  for (const [key, value] of Object.entries(updates)) {
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    text = pattern.test(text) ? text.replace(pattern, `${key}=${value}`) : `${text.replace(/\n?$/, '\n')}${key}=${value}\n`;
  }
  writeFileSync(path, text);
}

/** "abcdefghijklmnopqrst" from https://abcdefghijklmnopqrst.supabase.co */
export function projectRef(url) {
  const match = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url ?? '');
  return match?.[1] ?? null;
}

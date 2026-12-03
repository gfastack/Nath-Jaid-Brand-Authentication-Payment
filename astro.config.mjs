// @ts-check
import { defineConfig, envField } from 'astro/config';
import vercel from '@astrojs/vercel';
import { loadEnv } from 'vite';

// astro.config.mjs runs before Vite loads .env, so read it here for build-time values.
const { SITE_URL } = loadEnv(process.env.NODE_ENV ?? 'development', process.cwd(), '');

// Every commerce secret is optional: without them the storefront behaves as in Phase 1.
// `access: 'secret'` keeps them out of client code (importing one there fails the build).
const secret = () => envField.string({ context: 'server', access: 'secret', optional: true });

export default defineConfig({
  // Set SITE_URL (e.g. https://example.com) at build time for absolute canonical and Open Graph URLs.
  site: process.env.SITE_URL ?? SITE_URL,
  // Pages stay prerendered; only routes with `export const prerender = false` render on demand.
  adapter: vercel(),
  // Auth email links point at SITE_URL, so the dev server must never drift to another port.
  server: { port: 4321 },
  vite: { server: { strictPort: true } },
  security: { checkOrigin: true },
  env: {
    schema: {
      SUPABASE_URL: secret(),
      SUPABASE_PUBLISHABLE_KEY: secret(),
      SUPABASE_SECRET_KEY: secret(),
      STRIPE_SECRET_KEY: secret(),
      STRIPE_WEBHOOK_SECRET: secret(),
    },
  },
  image: {
    service: { entrypoint: 'astro/assets/services/sharp' },
  },
});

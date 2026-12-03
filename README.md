# NATH & JAID — Storefront with Authentication & Payments

The NATH & JAID candle storefront, built with **Astro 7** and deployed on **Vercel**. Customer accounts and orders are handled by **Supabase**, and payments by **Stripe Checkout**.

- **Phase 1** is the static storefront (home, collections, products, about, contact, policies). It runs with **no configuration at all**.
- **Phase 2** adds sign-up/sign-in, the bag, checkout, order history, and an admin area for orders and inventory. It switches on once the Supabase and Stripe keys are present in `.env`. Until then, commerce pages send visitors to `/checkout/unavailable`.

Brand facts, copy, and imagery live in [`brand/`](brand/). The full build specification is in [`AGENT.md`](AGENT.md).

---

## Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| [Node.js](https://nodejs.org/) | **22.12 or newer** | Everything |
| npm | ships with Node | Installing dependencies |
| [Supabase](https://supabase.com/) account | free tier is fine | Accounts, orders, inventory (Phase 2) |
| [Stripe](https://stripe.com/) account | test mode | Payments (Phase 2) |
| [Stripe CLI](https://docs.stripe.com/stripe-cli) | current | Forwarding webhooks locally (`npm run stripe:listen`) |

You don't need to install the Supabase CLI or Docker separately: the CLI is a dev dependency, and development uses a hosted Supabase test project.

---

## 1. Quick start (storefront only)

```bash
git clone https://github.com/gfastack/Nath-Jaid-Brand-Authentication-Payment.git
cd Nath-Jaid-Brand-Authentication-Payment
npm install
npm run dev
```

Open **http://localhost:4321**. The dev server always uses port 4321 and won't move to another port, because auth email links point at that address.

`npm run dev` first runs `scripts/check-env.mjs`, which warns about common `.env` mistakes without blocking startup, and then builds the logo files into `public/brand/`.

---

## 2. Full setup (authentication & payments)

### 2.1 Create your `.env`

```bash
cp .env.example .env
```

> **Never commit `.env`.** It is already listed in `.gitignore`. Use **test** keys locally. Live keys belong only in your hosting provider's environment variables.

Fill in these values:

| Variable | Where to find it |
|---|---|
| `SITE_URL` | Keep `http://localhost:4321` for local development |
| `SUPABASE_URL` | Supabase Dashboard → Project Settings → API (`https://<project-ref>.supabase.co`) |
| `SUPABASE_PUBLISHABLE_KEY` | Same page (`sb_publishable_…`) |
| `SUPABASE_SECRET_KEY` | Same page (`sb_secret_…`), **server only** |
| `SUPABASE_DB_PASSWORD` | Project Settings → Database → password |
| `SUPABASE_ACCESS_TOKEN` | https://supabase.com/dashboard/account/tokens |
| `STRIPE_SECRET_KEY` | Stripe Dashboard → Developers → API keys (`sk_test_…`) |
| `STRIPE_WEBHOOK_SECRET` | Printed by `npm run stripe:listen` (`whsec_…`) — see step 2.3 |
| `SMTP_*` *(optional)* | Custom email sender for auth emails — see step 2.4 |

All Supabase values must come from the **same** project.

### 2.2 Set up the database

```bash
npm run db:connect -- --seed
```

This command:

- links the Supabase project named by `SUPABASE_URL`
- applies the migrations in `supabase/migrations/` and the opening stock in `supabase/seed.sql`
- pushes the auth settings (site URL, redirect allow-list, email confirmations, 8-character minimum password) and the branded email templates in `supabase/templates/`
- fills in any blank or mismatched API keys in `.env`

Run `npm run db:connect` again after adding a migration, then `npm run db:types` to regenerate `src/lib/server/database.types.ts`.

### 2.3 Run the site and the Stripe webhook listener

You need two terminals.

**Terminal 1:**

```bash
npm run dev
```

**Terminal 2:**

```bash
stripe login          # first time only
npm run stripe:listen
```

Copy the `whsec_…` secret that `stripe:listen` prints into `.env` as `STRIPE_WEBHOOK_SECRET`, then restart `npm run dev`. Checkout stays off until both Stripe keys are set. Without the webhook secret, orders are never marked as paid.

To pay in test mode, use card `4242 4242 4242 4242` with any future expiry date and any CVC.

### 2.4 (Optional) Auth emails to any address

Without custom SMTP, Supabase's built-in sender only delivers to members of your Supabase organization, and only a few emails an hour. To email any address, fill in the `SMTP_*` variables (`.env.example` shows Gmail test settings using a Google app password) and run `npm run db:connect` again.

### 2.5 Create an admin

1. Sign up on the site and confirm your email.
2. Grant yourself the admin role:

   ```bash
   npm run admin:grant -- you@example.com
   ```

3. Sign out and sign in again, then open **http://localhost:4321/admin**.

To remove the role: `npm run admin:grant -- you@example.com --revoke`.

---

## 3. Testing

| Command | What it checks | Needs |
|---|---|---|
| `npm run check` | TypeScript and Astro type checks | — |
| `npm run test:unit` | Bag ownership logic | — |
| `npm run db:test` | pgTAP tests for row-level security and stock functions (run in a rolled-back transaction) | Linked Supabase project |
| `npm run test:integration` | Webhook, checkout, concurrency, and account-security tests | `npm run dev` running and migrations applied |

Integration tests skip themselves when the dev server or database isn't ready. If the server isn't on `localhost:4321`, set `TEST_BASE_URL`. The tests create throwaway users and `itest-…` stock rows, and delete them afterwards.

---

## 4. Build & deploy

```bash
npm run build       # builds the logos, then runs astro build (Vercel adapter)
npm run preview     # serves the built site locally
```

### Going live

1. **Supabase:** create a separate production project and apply the migrations to it (`supabase link`, then `supabase db push`). Turn on email confirmations, set the Site URL, add `https://<domain>/account/confirm` as a redirect URL, paste in the templates from `supabase/templates/`, and set up custom SMTP.
2. **Stripe:** add a webhook endpoint at `https://<domain>/api/stripe/webhook` for these events: `checkout.session.completed`, `checkout.session.expired`, `charge.refunded`, and `charge.dispute.created`. Turn on customer email receipts and set the statement descriptor.
3. **Vercel:** set every environment variable from `.env.example` in the project settings, using **live** keys and an `https://` `SITE_URL`.
4. Run the pre-launch check. It must pass before you take real payments:

   ```bash
   npm run build && npm run check:launch
   ```

   It fails on unconfirmed brand facts, draft policies, missing environment variables, or any secret found in the build output.
5. Set the stock levels in `/admin/inventory`, grant the first admin, then place a real low-value order and refund it.

---

## 5. npm scripts

| Script | Purpose |
|---|---|
| `dev` | Check `.env`, build the logos, and start the dev server on port 4321 |
| `build` / `preview` | Build for production and preview the build |
| `check` | Type-check |
| `logos` | Crop the brand logos into `public/brand/` |
| `db:connect` | Link Supabase, apply migrations (add `-- --seed` for stock), and push auth settings |
| `db:push` | Apply pending migrations to the linked project |
| `db:types` | Regenerate the database TypeScript types |
| `db:test` | Run the pgTAP database tests |
| `stripe:listen` | Forward Stripe webhooks to the local dev server |
| `admin:grant` | Grant or revoke the admin role |
| `test:unit` / `test:integration` | Run the tests |
| `check:launch` | Pre-launch safety check |

---

## 6. Project structure

```
brand/                 Brand facts, voice, colours, logos, product copy, policies
scripts/               Setup and maintenance scripts (env check, Supabase, admin, launch check)
src/
  components/          Astro UI components
  data/                Catalogue, collections, navigation, company info
  layouts/             Base page layout
  lib/server/          Server-only code: Supabase, Stripe, checkout, webhook, forms
  middleware.ts        Session handling and route protection
  pages/               Routes: storefront, /account, /admin, /checkout, /api
  scripts/             Client-side scripts (bag, forms, stock)
  styles/              Global and admin CSS
supabase/
  migrations/          Database schema, RLS policies, and functions
  templates/           Branded auth email templates
  tests/database/      pgTAP tests
  seed.sql             Opening stock
tests/
  unit/                Unit tests
  integration/         End-to-end HTTP tests against the dev server
```

---

## Security notes

- Every secret is declared server-only in `astro.config.mjs` (`access: 'secret'`), so importing one into browser code fails the build.
- The Stripe webhook verifies its signature against the raw request body, and all prices and totals are recalculated on the server.
- Every table uses row-level security: customers can read only their own orders.
- `.env`, `.env.*` (except `.env.example`), `.vercel/`, `dist/`, `.astro/`, and `supabase/.temp/` are git-ignored. Don't commit credentials.

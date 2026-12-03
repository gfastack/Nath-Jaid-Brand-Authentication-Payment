/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** The signed-in user, verified with Supabase Auth by src/middleware.ts (on-demand routes only). */
    user: import('@supabase/supabase-js').User | null;
    isAdmin: boolean;
    /** Request-scoped client acting as the visitor; null when Supabase is not configured. */
    supabase: import('./lib/server/supabase').Db | null;
  }
}

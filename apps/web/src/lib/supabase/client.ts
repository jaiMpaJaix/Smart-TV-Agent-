"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";

let browserClient: SupabaseClient<Database> | null = null;

export function createSupabaseBrowserClient(): SupabaseClient<Database> | null {
  const env = getPublicSupabaseEnv();
  if (!env) return null;

  if (!browserClient) {
    // Align @supabase/ssr@0.6 return generic arity with @supabase/supabase-js@2.120+
    browserClient = createBrowserClient<Database>(
      env.url,
      env.anonKey
    ) as unknown as SupabaseClient<Database>;
  }

  return browserClient;
}

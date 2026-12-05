import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  getPublicSupabaseEnv,
  getSupabaseServiceRoleKey,
} from "@/lib/supabase/env";

/**
 * Server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * Required for pairing_sessions management and token verification.
 * Never import this file from a client component.
 */
export function createSupabaseAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error(
      "createSupabaseAdminClient hanya boleh dipanggil di sisi server."
    );
  }

  const publicEnv = getPublicSupabaseEnv();
  const serviceRoleKey = getSupabaseServiceRoleKey();

  if (!publicEnv || !serviceRoleKey) {
    return null;
  }

  return createClient<Database>(publicEnv.url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

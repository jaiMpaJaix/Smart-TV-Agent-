import { getPublicSupabaseEnv } from "@/lib/supabase/env";

export interface SupabaseAuthSettings {
  configured: boolean;
  googleEnabled: boolean;
  emailEnabled: boolean;
  requireEmailConfirmation: boolean;
}

interface RawAuthSettings {
  external?: {
    google?: boolean;
    email?: boolean;
  };
  mailer_autoconfirm?: boolean;
}

/**
 * Fetches public Supabase Auth provider settings (/auth/v1/settings) on the server
 * so the login UI never sends users into an unconfigured OAuth provider error screen.
 */
export async function getSupabaseAuthSettings(): Promise<SupabaseAuthSettings> {
  const env = getPublicSupabaseEnv();
  if (!env) {
    return {
      configured: false,
      googleEnabled: false,
      emailEnabled: false,
      requireEmailConfirmation: true,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);

  try {
    const response = await fetch(`${env.url}/auth/v1/settings`, {
      method: "GET",
      headers: {
        apikey: env.anonKey,
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!response.ok) {
      return {
        configured: true,
        googleEnabled: false,
        emailEnabled: true,
        requireEmailConfirmation: true,
      };
    }

    const data = (await response.json()) as RawAuthSettings;
    return {
      configured: true,
      googleEnabled: Boolean(data.external?.google),
      emailEnabled: data.external?.email !== false,
      requireEmailConfirmation: data.mailer_autoconfirm !== true,
    };
  } catch {
    return {
      configured: true,
      googleEnabled: false,
      emailEnabled: true,
      requireEmailConfirmation: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

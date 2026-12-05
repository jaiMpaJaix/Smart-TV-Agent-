export interface PublicSupabaseEnv {
  url: string;
  anonKey: string;
}

const PLACEHOLDER_MARKERS = [
  "your-project.supabase.co",
  "your-anon-key",
  "your-service-role-key",
];

function isValidConfiguredValue(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_MARKERS.some((marker) => trimmed.includes(marker));
}

export function getPublicSupabaseEnv(): PublicSupabaseEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!isValidConfiguredValue(url) || !isValidConfiguredValue(anonKey)) {
    return null;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
  } catch {
    return null;
  }

  return { url: url.trim(), anonKey: anonKey.trim() };
}

export function isSupabasePublicConfigured(): boolean {
  return getPublicSupabaseEnv() !== null;
}

export function getSupabaseServiceRoleKey(): string | null {
  if (typeof window !== "undefined") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY tidak boleh diakses di lingkungan browser."
    );
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return isValidConfiguredValue(key) ? key.trim() : null;
}

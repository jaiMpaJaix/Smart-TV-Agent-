import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sha256Hex, timingSafeEqualHex } from "@/lib/pairing/crypto";
import type { TvDeviceRow } from "@/types/database";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TvAuthResult =
  | { ok: true; device: TvDeviceRow }
  | { ok: false; status: number; error: string };

function extractDeviceToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const fallbackHeader = request.headers.get("x-device-token");
  if (fallbackHeader && fallbackHeader.trim()) {
    return fallbackHeader.trim();
  }

  return null;
}

/**
 * Authenticates an Android TV Agent request using x-device-id and
 * Authorization: Bearer <device_secret_token> verified against SHA-256 hash.
 */
export async function authenticateTvDeviceRequest(
  request: Request
): Promise<TvAuthResult> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return {
      ok: false,
      status: 503,
      error: "Konfigurasi server Supabase belum lengkap.",
    };
  }

  const deviceId = request.headers.get("x-device-id")?.trim() ?? "";
  if (!UUID_PATTERN.test(deviceId)) {
    return {
      ok: false,
      status: 400,
      error: "Header x-device-id tidak valid.",
    };
  }

  const token = extractDeviceToken(request);
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: "Token perangkat TV tidak ditemukan.",
    };
  }

  const { data: device, error } = await admin
    .from("tv_devices")
    .select("*")
    .eq("id", deviceId)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      status: 500,
      error: "Gagal memverifikasi perangkat TV di database.",
    };
  }

  if (!device) {
    return {
      ok: false,
      status: 401,
      error: "Perangkat TV sudah dihapus atau belum terdaftar.",
    };
  }

  const tokenHash = sha256Hex(token);
  if (!timingSafeEqualHex(tokenHash, device.device_secret_hash)) {
    return {
      ok: false,
      status: 401,
      error: "Token autentikasi perangkat TV tidak valid.",
    };
  }

  return { ok: true, device };
}

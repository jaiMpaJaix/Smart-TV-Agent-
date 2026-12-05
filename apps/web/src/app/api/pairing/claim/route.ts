import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServiceRoleKey } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  encryptHandoffSecret,
  generateSecretToken,
  normalizePairingCode,
  sha256Hex,
} from "@/lib/pairing/crypto";
import { TV_DEVICE_PUBLIC_COLUMNS } from "@/types/database";

interface ClaimPairingBody {
  pairing_code?: unknown;
  name?: unknown;
}

function sanitizeDeviceName(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) return fallback;
  return cleaned.slice(0, 80);
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  const serviceRoleKey = getSupabaseServiceRoleKey();

  if (!supabase || !admin || !serviceRoleKey) {
    return NextResponse.json(
      {
        error:
          "Konfigurasi Supabase belum lengkap di apps/web/.env.local. Tambahkan URL, Anon Key, dan Service Role Key.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "Sesi login tidak ditemukan. Masuk terlebih dahulu untuk menghubungkan TV." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!user.email_confirmed_at) {
    return NextResponse.json(
      {
        error:
          "Verifikasi email akun Anda terlebih dahulu sebelum menghubungkan perangkat TV.",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: ClaimPairingBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object") {
      return NextResponse.json(
        { error: "Body permintaan harus berupa objek JSON." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    body = parsed as ClaimPairingBody;
  } catch {
    return NextResponse.json(
      { error: "Body JSON tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (typeof body.pairing_code !== "string") {
    return NextResponse.json(
      { error: "Kode pairing wajib diisi (contoh: A7K-92M)." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const normalizedCode = normalizePairingCode(body.pairing_code);
  if (!normalizedCode) {
    return NextResponse.json(
      {
        error:
          "Format kode pairing tidak valid. Masukkan 6 karakter huruf/angka dari layar TV (contoh: A7K-92M).",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data: session, error: lookupError } = await admin
    .from("pairing_sessions")
    .select("*")
    .eq("pairing_code", normalizedCode)
    .maybeSingle();

  if (lookupError) {
    return NextResponse.json(
      { error: "Gagal memeriksa sesi pairing di database.", details: lookupError.message },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!session) {
    return NextResponse.json(
      { error: "Kode pairing tidak ditemukan. Periksa kembali kode 6 digit di layar TV." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (session.status === "CLAIMED") {
    return NextResponse.json(
      { error: "Kode pairing ini sudah digunakan oleh perangkat lain." },
      { status: 409, headers: { "Cache-Control": "no-store" } }
    );
  }

  const isExpired =
    session.status === "EXPIRED" || Date.parse(session.expires_at) <= Date.now();

  if (isExpired) {
    if (session.status !== "EXPIRED") {
      await admin
        .from("pairing_sessions")
        .update({ status: "EXPIRED" })
        .eq("id", session.id);
    }
    return NextResponse.json(
      { error: "Kode pairing sudah kedaluwarsa (batas 5 menit). Buat kode baru di layar TV." },
      { status: 410, headers: { "Cache-Control": "no-store" } }
    );
  }

  const deviceSecretToken = generateSecretToken();
  const deviceSecretHash = sha256Hex(deviceSecretToken);
  const handoffCiphertext = encryptHandoffSecret(deviceSecretToken, serviceRoleKey);
  const deviceName = sanitizeDeviceName(
    body.name,
    session.device_model?.trim() || "Google TV"
  );

  const { data: createdDevice, error: createDeviceError } = await admin
    .from("tv_devices")
    .insert({
      owner_id: user.id,
      name: deviceName,
      device_model: session.device_model || "Google TV",
      device_secret_hash: deviceSecretHash,
      auto_skip_enabled: true,
      preferred_resolution: "480p",
      is_screen_permission_granted: false,
      last_seen_at: new Date().toISOString(),
    })
    .select(TV_DEVICE_PUBLIC_COLUMNS)
    .single();

  if (createDeviceError || !createdDevice) {
    return NextResponse.json(
      {
        error: "Gagal mendaftarkan perangkat TV ke akun Anda.",
        details: createDeviceError?.message,
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Atomic conditional claim so concurrent requests cannot claim the same session twice
  const { data: claimedSession, error: claimError } = await admin
    .from("pairing_sessions")
    .update({
      status: "CLAIMED",
      claimed_by_user_id: user.id,
      paired_device_id: createdDevice.id,
      handoff_secret_ciphertext: handoffCiphertext,
    })
    .eq("id", session.id)
    .eq("status", "PENDING")
    .select("id")
    .maybeSingle();

  if (claimError || !claimedSession) {
    // Roll back orphan tv_devices record
    await admin.from("tv_devices").delete().eq("id", createdDevice.id);
    return NextResponse.json(
      { error: "Kode pairing baru saja diklaim oleh permintaan lain." },
      { status: 409, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      device: createdDevice,
      message: `${createdDevice.name} berhasil dihubungkan ke akun Anda.`,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}

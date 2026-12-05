import { NextResponse } from "next/server";
import {
  checkSlidingWindowRateLimit,
  getClientIp,
} from "@/lib/auth/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  generatePairingCode,
  generateSecretToken,
  sha256Hex,
} from "@/lib/pairing/crypto";

const PAIRING_TTL_MS = 5 * 60 * 1000;
const MAX_CODE_RETRIES = 5;
const CREATE_RATE_WINDOW_MS = 15 * 60 * 1000;

interface CreatePairingBody {
  device_model?: unknown;
}

function sanitizeDeviceModel(raw: unknown): string {
  if (typeof raw !== "string") return "Google TV";
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) return "Google TV";
  return cleaned.slice(0, 80);
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const ipLimit = checkSlidingWindowRateLimit(
    `pairing:create:${ip}`,
    20,
    CREATE_RATE_WINDOW_MS
  );
  if (!ipLimit.allowed) {
    return NextResponse.json(
      {
        error:
          "Terlalu banyak permintaan kode pairing. Tunggu beberapa menit lalu coba lagi.",
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(ipLimit.retryAfterSeconds),
        },
      }
    );
  }
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "Konfigurasi server Supabase belum lengkap. Pastikan NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY sudah diisi di apps/web/.env.local.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: CreatePairingBody = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object") {
        body = parsed as CreatePairingBody;
      }
    }
  } catch {
    return NextResponse.json(
      { error: "Body JSON tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const deviceModel = sanitizeDeviceModel(body.device_model);
  const pollToken = generateSecretToken();
  const pollTokenHash = sha256Hex(pollToken);
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS).toISOString();

  // Opportunistically mark expired pending sessions
  await admin
    .from("pairing_sessions")
    .update({ status: "EXPIRED" })
    .eq("status", "PENDING")
    .lt("expires_at", new Date().toISOString());

  for (let attempt = 0; attempt < MAX_CODE_RETRIES; attempt += 1) {
    const pairingCode = generatePairingCode();

    const { data, error } = await admin
      .from("pairing_sessions")
      .insert({
        pairing_code: pairingCode,
        device_model: deviceModel,
        poll_token_hash: pollTokenHash,
        status: "PENDING",
        expires_at: expiresAt,
      })
      .select("id, pairing_code, device_model, expires_at")
      .single();

    if (!error && data) {
      return NextResponse.json(
        {
          session_id: data.id,
          pairing_code: data.pairing_code,
          device_model: data.device_model,
          poll_token: pollToken,
          expires_at: data.expires_at,
          ttl_seconds: Math.floor(PAIRING_TTL_MS / 1000),
        },
        { status: 201, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Retry only on unique constraint violation for pairing_code
    if (error?.code !== "23505") {
      return NextResponse.json(
        {
          error:
            "Gagal membuat sesi pairing. Pastikan migrasi 001_initial_schema.sql sudah dijalankan di Supabase.",
          details: error?.message,
        },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  return NextResponse.json(
    { error: "Gagal menghasilkan kode pairing unik. Silakan coba lagi." },
    { status: 500, headers: { "Cache-Control": "no-store" } }
  );
}

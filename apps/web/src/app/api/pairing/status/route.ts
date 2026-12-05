import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServiceRoleKey } from "@/lib/supabase/env";
import {
  decryptHandoffSecret,
  sha256Hex,
  timingSafeEqualHex,
} from "@/lib/pairing/crypto";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractPollToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const customHeader = request.headers.get("x-pairing-poll-token");
  if (customHeader && customHeader.trim()) {
    return customHeader.trim();
  }

  return null;
}

export async function GET(request: Request) {
  const admin = createSupabaseAdminClient();
  const serviceRoleKey = getSupabaseServiceRoleKey();

  if (!admin || !serviceRoleKey) {
    return NextResponse.json(
      { error: "Konfigurasi server Supabase belum lengkap." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("session_id")?.trim() ?? "";

  if (!UUID_PATTERN.test(sessionId)) {
    return NextResponse.json(
      { error: "Parameter session_id tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const pollToken = extractPollToken(request);
  if (!pollToken) {
    return NextResponse.json(
      { error: "Token polling wajib dikirim melalui header Authorization atau x-pairing-poll-token." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data: session, error: lookupError } = await admin
    .from("pairing_sessions")
    .select("*")
    .eq("id", sessionId)
    .maybeSingle();

  if (lookupError) {
    return NextResponse.json(
      { error: "Gagal membaca status sesi pairing." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!session) {
    return NextResponse.json(
      { error: "Sesi pairing tidak ditemukan." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const providedHash = sha256Hex(pollToken);
  if (!timingSafeEqualHex(providedHash, session.poll_token_hash)) {
    return NextResponse.json(
      { error: "Token polling tidak cocok dengan sesi pairing." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (session.status === "PENDING") {
    if (Date.parse(session.expires_at) <= Date.now()) {
      await admin
        .from("pairing_sessions")
        .update({ status: "EXPIRED" })
        .eq("id", session.id);

      return NextResponse.json(
        {
          status: "EXPIRED",
          session_id: session.id,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        status: "PENDING",
        session_id: session.id,
        pairing_code: session.pairing_code,
        expires_at: session.expires_at,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (session.status === "EXPIRED") {
    return NextResponse.json(
      {
        status: "EXPIRED",
        session_id: session.id,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  // status === "CLAIMED"
  if (!session.paired_device_id) {
    return NextResponse.json(
      { error: "Sesi pairing tidak konsisten: perangkat belum terikat." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data: device } = await admin
    .from("tv_devices")
    .select("id, name, auto_skip_enabled, preferred_resolution")
    .eq("id", session.paired_device_id)
    .maybeSingle();

  // One-time atomic handoff of device_secret_token
  if (session.handoff_secret_ciphertext && !session.delivered_at) {
    const { data: consumed } = await admin
      .from("pairing_sessions")
      .update({
        handoff_secret_ciphertext: null,
        delivered_at: new Date().toISOString(),
      })
      .eq("id", session.id)
      .is("delivered_at", null)
      .select("id")
      .maybeSingle();

    if (consumed) {
      const secretToken = decryptHandoffSecret(
        session.handoff_secret_ciphertext,
        serviceRoleKey
      );

      if (secretToken) {
        return NextResponse.json(
          {
            status: "CLAIMED",
            session_id: session.id,
            device_id: session.paired_device_id,
            device_name: device?.name ?? "Google TV",
            device_secret_token: secretToken,
            auto_skip_enabled: device?.auto_skip_enabled ?? true,
            preferred_resolution: device?.preferred_resolution ?? "480p",
          },
          { status: 200, headers: { "Cache-Control": "no-store" } }
        );
      }
    }
  }

  return NextResponse.json(
    {
      status: "CLAIMED",
      session_id: session.id,
      device_id: session.paired_device_id,
      device_name: device?.name ?? "Google TV",
      already_delivered: true,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

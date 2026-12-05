import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { authenticateTvDeviceRequest } from "@/lib/tv/auth";

interface HeartbeatBody {
  is_screen_permission_granted?: unknown;
  device_model?: unknown;
}

export async function POST(request: Request) {
  const auth = await authenticateTvDeviceRequest(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Konfigurasi server Supabase belum lengkap." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: HeartbeatBody = {};
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        body = parsed as HeartbeatBody;
      }
    }
  } catch {
    return NextResponse.json(
      { error: "Body JSON heartbeat tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const updates: {
    last_seen_at: string;
    is_screen_permission_granted?: boolean;
    device_model?: string;
  } = {
    last_seen_at: new Date().toISOString(),
  };

  if (typeof body.is_screen_permission_granted === "boolean") {
    updates.is_screen_permission_granted = body.is_screen_permission_granted;
  }

  if (typeof body.device_model === "string" && body.device_model.trim()) {
    updates.device_model = body.device_model.trim().slice(0, 80);
  }

  const { data: updated, error } = await admin
    .from("tv_devices")
    .update(updates)
    .eq("id", auth.device.id)
    .select(
      "id, name, auto_skip_enabled, preferred_resolution, is_screen_permission_granted, last_seen_at"
    )
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: "Gagal menyimpan status heartbeat perangkat." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      device_id: updated.id,
      name: updated.name,
      auto_skip_enabled: updated.auto_skip_enabled,
      preferred_resolution: updated.preferred_resolution,
      is_screen_permission_granted: updated.is_screen_permission_granted,
      last_seen_at: updated.last_seen_at,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

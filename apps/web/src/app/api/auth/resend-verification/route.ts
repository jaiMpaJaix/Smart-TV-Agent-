import { NextResponse } from "next/server";
import { validateActiveEmail } from "@/lib/auth/email-validation";
import {
  checkSlidingWindowRateLimit,
  getClientIp,
} from "@/lib/auth/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

interface ResendBody {
  email?: unknown;
}

const RATE_WINDOW_MS = 15 * 60 * 1000;

export async function POST(request: Request) {
  const ip = getClientIp(request);

  const ipLimit = checkSlidingWindowRateLimit(
    `resend:ip:${ip}`,
    3,
    RATE_WINDOW_MS
  );
  if (!ipLimit.allowed) {
    return NextResponse.json(
      {
        error: `Tunggu ${Math.ceil(
          ipLimit.retryAfterSeconds / 60
        )} menit sebelum mengirim ulang email verifikasi.`,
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

  let body: ResendBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object") {
      return NextResponse.json(
        { error: "Permintaan tidak valid." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    body = parsed as ResendBody;
  } catch {
    return NextResponse.json(
      { error: "Format JSON tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawEmail = typeof body.email === "string" ? body.email : "";
  const emailCheck = await validateActiveEmail(rawEmail);
  if (!emailCheck.ok) {
    return NextResponse.json(
      { error: emailCheck.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Konfigurasi Supabase belum tersedia." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const origin = new URL(request.url).origin;
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: emailCheck.normalizedEmail,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=/dashboard`,
    },
  });

  if (error) {
    return NextResponse.json(
      {
        error:
          "Gagal mengirim ulang email verifikasi. Pastikan jeda minimal 60 detik sebelum mencoba kembali.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      message: `Tautan verifikasi baru telah dikirim ke ${emailCheck.normalizedEmail}. Periksa juga folder Spam atau Promosi.`,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

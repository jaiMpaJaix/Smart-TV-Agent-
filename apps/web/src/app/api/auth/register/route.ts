import { NextResponse } from "next/server";
import {
  validateActiveEmail,
  validateRegistrationPassword,
} from "@/lib/auth/email-validation";
import {
  checkSlidingWindowRateLimit,
  getClientIp,
} from "@/lib/auth/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

interface RegisterRequestBody {
  email?: unknown;
  password?: unknown;
  website?: unknown; // Honeypot field for bots
  form_opened_at?: unknown; // Anti-bot minimum fill timing check
  turnstile_token?: unknown; // Optional Cloudflare Turnstile token
}

const MIN_HUMAN_FILL_MS = 1200;
const MAX_FORM_AGE_MS = 2 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;

async function verifyOptionalTurnstile(
  token: string,
  remoteIp: string
): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  if (!token) return false;

  try {
    const formData = new URLSearchParams();
    formData.set("secret", secret);
    formData.set("response", token);
    if (remoteIp !== "unknown") {
      formData.set("remoteip", remoteIp);
    }

    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: formData,
        cache: "no-store",
      }
    );

    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return Boolean(data.success);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const ip = getClientIp(request);

  const ipLimit = checkSlidingWindowRateLimit(
    `register:ip:${ip}`,
    5,
    RATE_WINDOW_MS
  );
  if (!ipLimit.allowed) {
    return NextResponse.json(
      {
        error: `Terlalu banyak percobaan pendaftaran dari jaringan Anda. Coba lagi dalam ${Math.ceil(
          ipLimit.retryAfterSeconds / 60
        )} menit.`,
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

  let body: RegisterRequestBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object") {
      return NextResponse.json(
        { error: "Permintaan pendaftaran tidak valid." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    body = parsed as RegisterRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Format JSON pendaftaran tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Anti-bot Layer 1: Honeypot check
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return NextResponse.json(
      { error: "Pendaftaran ditolak oleh sistem keamanan anti-bot." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Anti-bot Layer 2: Minimum human form interaction timing
  if (typeof body.form_opened_at === "number") {
    const elapsed = Date.now() - body.form_opened_at;
    if (elapsed < MIN_HUMAN_FILL_MS || elapsed > MAX_FORM_AGE_MS) {
      return NextResponse.json(
        {
          error:
            "Formulir dikirim terlalu cepat atau sesi formulir sudah kedaluwarsa. Muat ulang halaman lalu coba lagi.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  // Anti-bot Layer 3: Optional Cloudflare Turnstile verification
  const turnstileToken =
    typeof body.turnstile_token === "string" ? body.turnstile_token.trim() : "";
  const turnstileOk = await verifyOptionalTurnstile(turnstileToken, ip);
  if (!turnstileOk) {
    return NextResponse.json(
      { error: "Verifikasi keamanan anti-bot gagal. Coba ulangi." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawEmail = typeof body.email === "string" ? body.email : "";
  const password = typeof body.password === "string" ? body.password : "";

  // Layer 4: Active email syntax + typo + disposable blocklist + real DNS MX check
  const emailCheck = await validateActiveEmail(rawEmail);
  if (!emailCheck.ok) {
    return NextResponse.json(
      { error: emailCheck.error, code: emailCheck.code },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const passwordError = validateRegistrationPassword(password);
  if (passwordError) {
    return NextResponse.json(
      { error: passwordError, code: "WEAK_PASSWORD" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const emailLimit = checkSlidingWindowRateLimit(
    `register:email:${emailCheck.normalizedEmail}`,
    3,
    RATE_WINDOW_MS
  );
  if (!emailLimit.allowed) {
    return NextResponse.json(
      {
        error:
          "Email ini baru saja didaftarkan. Periksa kotak masuk atau folder Spam Anda untuk tautan verifikasi.",
      },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Konfigurasi Supabase belum tersedia di server." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const origin = new URL(request.url).origin;
  const { data, error } = await supabase.auth.signUp({
    email: emailCheck.normalizedEmail,
    password,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=/dashboard`,
    },
  });

  if (error) {
    const lower = error.message.toLowerCase();
    if (lower.includes("rate limit")) {
      return NextResponse.json(
        {
          error:
            "Batas pengiriman email verifikasi tercapai sementara. Tunggu beberapa menit lalu coba lagi.",
        },
        { status: 429, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { error: error.message },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Supabase returns identities: [] when an email is already registered (anti-enumeration)
  if (
    data.user &&
    Array.isArray(data.user.identities) &&
    data.user.identities.length === 0
  ) {
    return NextResponse.json(
      {
        error:
          "Alamat email ini sudah terdaftar. Silakan masuk melalui tab Masuk atau gunakan Lupa kata sandi.",
        code: "ALREADY_REGISTERED",
      },
      { status: 409, headers: { "Cache-Control": "no-store" } }
    );
  }

  const isConfirmed = Boolean(data.user?.email_confirmed_at);

  return NextResponse.json(
    {
      ok: true,
      email: emailCheck.normalizedEmail,
      requires_confirmation: !isConfirmed,
      message: isConfirmed
        ? "Akun berhasil dibuat dan langsung aktif."
        : `Tautan verifikasi telah dikirim ke ${emailCheck.normalizedEmail}. Buka email Anda dan klik tautan konfirmasi sebelum masuk.`,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}

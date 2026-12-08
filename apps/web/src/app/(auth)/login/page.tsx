import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  MessageSquare,
  Smartphone,
  VolumeX,
  Wifi,
} from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { VersionBadgeBox } from "@/components/version/VersionBadgeBox";
import { getSupabaseAuthSettings } from "@/lib/supabase/auth-settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AURACAST_APP_VERSION } from "@/types/protocol";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Masuk",
  description:
    "Masuk ke AuraCast 4.0 untuk mengontrol Google TV dari HP lintas jaringan, kirim pesan ke layar TV, atur Screen Time, dan Auto-Mute iklan.",
};

interface LoginPageProps {
  searchParams: Promise<{ error?: string }>;
}

const ERROR_LABELS: Record<string, string> = {
  missing_code:
    "Tautan autentikasi tidak lengkap atau sudah kedaluwarsa. Coba masuk kembali.",
  supabase_not_configured:
    "Konfigurasi Supabase belum diisi pada apps/web/.env.local.",
  email_not_confirmed:
    "Email akun Anda belum diverifikasi. Klik tautan konfirmasi di kotak masuk email Anda sebelum membuka Dashboard.",
  access_denied: "Autentikasi dibatalkan oleh pengguna.",
};

function formatAuthError(raw: string | undefined): string | null {
  if (!raw) return null;
  if (ERROR_LABELS[raw]) return ERROR_LABELS[raw];
  const lower = raw.toLowerCase();
  if (lower.includes("provider is not enabled")) {
    return "Login Google belum diaktifkan pada proyek Supabase. Masuk menggunakan email aktif atau tab Tanpa Sandi.";
  }
  if (lower.includes("expired")) {
    return "Tautan verifikasi sudah kedaluwarsa. Kirim ulang tautan verifikasi baru.";
  }
  return raw;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const authSettings = await getSupabaseAuthSettings();

  if (authSettings.configured) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user && user.email_confirmed_at) {
        redirect("/dashboard");
      }
    }
  }

  const params = await searchParams;
  const initialError = formatAuthError(params.error);

  return (
    <div className="flex min-h-dvh flex-col bg-[#07070a] text-[#f4f6fa]">
      <header className="sticky top-0 z-30 border-b border-[#242836] bg-[#0b0c11]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="text-lg font-bold tracking-tight text-[#f4f6fa]">
              AuraCast
            </span>
            <span className="rounded-md border border-[#242836] bg-[#111218] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#38bdf8]">
              v{AURACAST_APP_VERSION}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/guide"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#242836] bg-[#111218] px-3 text-xs font-medium text-[#f4f6fa] transition-colors hover:border-[#636b80] hover:bg-[#191b24] sm:text-sm"
            >
              <BookOpen className="h-4 w-4 shrink-0 text-[#38bdf8]" aria-hidden="true" />
              <span>Panduan</span>
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-8 px-4 py-8 sm:px-6 md:py-12 lg:grid-cols-12 lg:items-start lg:gap-12"
      >
        {/* Right on desktop, top on mobile: Modern Auth Card + Compact Version Box */}
        <section className="order-1 space-y-4 lg:order-2 lg:col-span-5">
          <LoginForm
            supabaseConfigured={authSettings.configured}
            googleAuthEnabled={authSettings.googleEnabled}
            initialError={initialError}
          />
          <VersionBadgeBox compact />
        </section>

        {/* Left on desktop: Product-First Editorial Preview of AuraCast 4.0 */}
        <section className="order-2 space-y-6 lg:order-1 lg:col-span-7">
          <div className="space-y-3.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#242836] bg-[#111218] px-3 py-1 text-xs font-medium text-[#a8b0c2]">
              <Wifi className="h-3.5 w-3.5 text-[#34d399]" aria-hidden="true" />
              <span>Remote Google TV Lintas Jaringan · Update 4.0</span>
            </div>

            <h1 className="text-[clamp(1.75rem,3.6vw,2.75rem)] font-bold leading-[1.12] tracking-tight text-[#f4f6fa]">
              Kendalikan Google TV rumah dari mana saja, langsung dari HP.
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-[#a8b0c2] sm:text-base">
              Kirim pesan langsung ke layar TV, atur jadwal tidur otomatis
              (Screen Time), bisukan &amp; lewati iklan YouTube, serta lihat
              layar TV sambil menavigasi tombol remote dalam satu tampilan
              menyatu.
            </p>
          </div>

          {/* Real Structural Product Preview: Unified TV Screen + Docked Remote */}
          <div
            aria-label="Pratinjau antarmuka AuraCast 4.0"
            className="overflow-hidden rounded-2xl border border-[#2c3244] bg-[#111218]"
          >
            {/* Simulated TV Screen Stage */}
            <div className="relative border-b border-[#242836] bg-[#07070a] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#8e97ab]">
                <span className="inline-flex items-center gap-1.5 text-[#34d399]">
                  <span
                    className="h-2 w-2 rounded-full bg-[#34d399]"
                    aria-hidden="true"
                  />
                  TV Ruang Tamu · Live
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded border border-[#1d6f56] bg-[#0c211b] px-2 py-0.5 text-[#6ee7b7]">
                    Auto-Mute Iklan
                  </span>
                  <span className="rounded border border-[#8a6116] bg-[#241b0b] px-2 py-0.5 text-[#fcd34d]">
                    Tidur 21:00
                  </span>
                </div>
              </div>

              {/* Floating TV Notification Preview */}
              <div className="mt-4 ml-auto max-w-sm rounded-xl border border-[#38bdf8] bg-[#111218] p-3.5">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#38bdf8]">
                  PESAN · DARI RUANG MAKAN
                </p>
                <p className="mt-1 text-sm font-semibold text-[#f4f6fa]">
                  Makan malam sudah siap, TV otomatis tidur pukul 21:00 ya.
                </p>
              </div>
            </div>

            {/* Attached Compact Remote Bar Preview */}
            <div className="flex flex-wrap items-center justify-between gap-4 bg-[#0c0d12] px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-2" aria-hidden="true">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#3a4052] bg-[#191b24] text-[#a8b0c2]">
                  <ChevronLeft className="h-4 w-4" />
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#3a4052] bg-[#191b24] text-[#a8b0c2]">
                  <ChevronUp className="h-4 w-4" />
                </span>
                <span className="flex h-8 w-10 items-center justify-center rounded-lg border border-[#38bdf8] bg-[#38bdf8] text-[11px] font-bold text-[#04131c]">
                  OK
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#3a4052] bg-[#191b24] text-[#a8b0c2]">
                  <ChevronDown className="h-4 w-4" />
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#3a4052] bg-[#191b24] text-[#a8b0c2]">
                  <ChevronRight className="h-4 w-4" />
                </span>
              </div>
              <p className="text-xs text-[#a8b0c2]">
                Layar langsung menempel dengan navigasi &amp; tap layar TV
              </p>
            </div>
          </div>

          {/* 3 Concrete New 4.0 Features */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="space-y-1.5 rounded-xl border border-[#242836] bg-[#111218] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f6fa]">
                <MessageSquare
                  className="h-4 w-4 shrink-0 text-[#38bdf8]"
                  aria-hidden="true"
                />
                <span>Pesan ke Layar TV</span>
              </div>
              <p className="text-xs leading-relaxed text-[#a8b0c2]">
                Tampilkan notifikasi mengambang dari HP langsung di atas YouTube
                atau tontonan TV.
              </p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-[#242836] bg-[#111218] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f6fa]">
                <Clock
                  className="h-4 w-4 shrink-0 text-[#fbbf24]"
                  aria-hidden="true"
                />
                <span>Screen Time TV</span>
              </div>
              <p className="text-xs leading-relaxed text-[#a8b0c2]">
                Jadwalkan jam tidur TV (misal 21:00) dari HP dengan pengingat 2
                menit sebelum mati.
              </p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-[#242836] bg-[#111218] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f6fa]">
                <VolumeX
                  className="h-4 w-4 shrink-0 text-[#34d399]"
                  aria-hidden="true"
                />
                <span>Auto-Mute Iklan</span>
              </div>
              <p className="text-xs leading-relaxed text-[#a8b0c2]">
                Otomatis membisukan suara selama iklan YouTube berjalan dan
                mengembalikannya saat video lanjut.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              href="/guide"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#636b80] bg-[#191b24] px-4 py-2.5 text-sm font-medium text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533]"
            >
              <BookOpen
                className="h-4 w-4 shrink-0 text-[#38bdf8]"
                aria-hidden="true"
              />
              <span>Panduan Pasang di Google TV</span>
            </Link>

            <Link
              href="/guide#pasang-hp"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#636b80] bg-[#191b24] px-4 py-2.5 text-sm font-medium text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533]"
            >
              <Smartphone
                className="h-4 w-4 shrink-0 text-[#38bdf8]"
                aria-hidden="true"
              />
              <span>Unduh Aplikasi HP &amp; TV</span>
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}

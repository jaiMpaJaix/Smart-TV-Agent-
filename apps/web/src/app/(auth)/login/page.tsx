import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, ShieldCheck, Smartphone, Tv } from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { getSupabaseAuthSettings } from "@/lib/supabase/auth-settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Masuk",
  description:
    "Masuk ke akun AuraCast untuk menghubungkan dan mengontrol Google TV dari jarak jauh.",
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
    return "Login Google belum diaktifkan pada proyek Supabase. Masuk menggunakan email aktif Anda.";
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
    <div className="min-h-dvh bg-[#07070a] text-[#f4f6fa]">
      <header className="border-b border-[#242836]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <span className="text-lg font-bold tracking-tight text-[#f4f6fa]">
            AuraCast
          </span>
          <Link
            href="/guide"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#a8b0c2] hover:bg-[#191b24] hover:text-[#f4f6fa] sm:text-sm"
          >
            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Panduan Lengkap</span>
          </Link>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-8 sm:px-6 md:py-14 lg:grid-cols-12 lg:items-start lg:gap-14"
      >
        <section className="order-1 lg:order-2 lg:col-span-5">
          <LoginForm
            supabaseConfigured={authSettings.configured}
            googleAuthEnabled={authSettings.googleEnabled}
            initialError={initialError}
          />
        </section>

        <section className="order-2 space-y-8 lg:order-1 lg:col-span-7 lg:pt-4">
          <div className="space-y-4">
            <h1 className="text-[clamp(1.75rem,3.4vw,2.625rem)] font-bold leading-[1.15] tracking-tight text-[#f4f6fa]">
              Kontrol Google TV rumah dari browser, lintas jaringan.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-[#a8b0c2]">
              Hubungkan Google TV di rumah dengan akun AuraCast menggunakan kode
              pairing 6 digit. Buka tontonan, atur volume, dan bantu anggota
              keluarga memilih saluran tanpa harus berada di Wi-Fi yang sama.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[#242836] pt-8 sm:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-[#242836] bg-[#111218] p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f6fa]">
                <Tv className="h-4 w-4 text-[#38bdf8]" aria-hidden="true" />
                <span>Pairing 6 digit &amp; QR Code</span>
              </div>
              <p className="text-sm leading-relaxed text-[#a8b0c2]">
                Satu akun dapat mengelola beberapa TV sekaligus, misalnya TV
                Ruang Tamu dan TV Kamar, dengan kode sesi berlaku 5 menit.
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-[#242836] bg-[#111218] p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f6fa]">
                <ShieldCheck
                  className="h-4 w-4 text-[#34d399]"
                  aria-hidden="true"
                />
                <span>Verifikasi email aktif &amp; RLS</span>
              </div>
              <p className="text-sm leading-relaxed text-[#a8b0c2]">
                Pendaftaran memvalidasi domain email aktif (MX) dan mewajibkan
                konfirmasi kotak masuk agar database bebas akun fiktif dan bot.
              </p>
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-[#242836] bg-[#0c0d12] p-5">
            <p className="text-xs font-medium text-[#8e97ab]">
              Contoh format kode pairing di layar TV
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <span
                className="inline-block rounded-lg border border-[#3a4052] bg-[#111218] px-4 py-2 font-mono text-2xl font-semibold tracking-[0.2em] text-[#f4f6fa]"
                aria-label="Contoh kode pairing A7K-92M"
              >
                A7K-92M
              </span>
              <p className="text-sm text-[#a8b0c2]">
                Masukkan 6 karakter yang tampil di TV setelah Anda masuk ke
                dashboard.
              </p>
            </div>

            <div className="flex flex-wrap gap-3 border-t border-[#242836] pt-4">
              <Link
                href="/guide"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#636b80] bg-[#191b24] px-4 py-2.5 text-sm font-medium text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533]"
              >
                <BookOpen
                  className="h-4 w-4 shrink-0 text-[#38bdf8]"
                  aria-hidden="true"
                />
                <span>Panduan Pasang &amp; Sambungkan TV</span>
              </Link>

              <Link
                href="/guide#pasang-hp"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#636b80] bg-[#191b24] px-4 py-2.5 text-sm font-medium text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533]"
              >
                <Smartphone
                  className="h-4 w-4 shrink-0 text-[#38bdf8]"
                  aria-hidden="true"
                />
                <span>Unduh Aplikasi HP</span>
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

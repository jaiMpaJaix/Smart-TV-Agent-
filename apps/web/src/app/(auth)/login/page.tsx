import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, ShieldCheck, Tv } from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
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
  missing_code: "Kode autentikasi dari penyedia login tidak ditemukan.",
  supabase_not_configured:
    "Konfigurasi Supabase belum diisi pada apps/web/.env.local.",
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const supabaseConfigured = isSupabasePublicConfigured();

  if (supabaseConfigured) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        redirect("/dashboard");
      }
    }
  }

  const params = await searchParams;
  const rawError = params.error;
  const initialError = rawError
    ? ERROR_LABELS[rawError] ?? rawError
    : null;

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
            <span>Panduan Pasang TV</span>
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
            supabaseConfigured={supabaseConfigured}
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
                <span>Pairing 6 digit per perangkat</span>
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
                <span>Isolasi akun dengan RLS</span>
              </div>
              <p className="text-sm leading-relaxed text-[#a8b0c2]">
                Setiap perangkat terikat ke akun pemilik menggunakan kebijakan
                Row Level Security PostgreSQL dan token hash perangkat.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[#242836] bg-[#0c0d12] p-5">
            <p className="text-xs font-medium text-[#8e97ab]">
              Contoh format kode pairing di layar TV
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-4">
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
          </div>
        </section>
      </main>
    </div>
  );
}

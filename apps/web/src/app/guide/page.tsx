import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, BookOpen, Download, Globe, ShieldCheck, Tv } from "lucide-react";
import { GlassCard } from "@/components/glass/GlassCard";
import { AppHeader } from "@/components/layout/AppHeader";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Panduan Pasang TV & Publish",
  description:
    "Langkah sideload APK AuraCast ke Google TV, aktivasi izin, dan publikasi web controller ke Vercel.",
};

export default async function GuidePage() {
  let userEmail: string | null = null;

  if (isSupabasePublicConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      userEmail = user?.email ?? null;
    }
  }

  return (
    <div className="min-h-dvh bg-[#07070a] text-[#f4f6fa]">
      {userEmail ? (
        <AppHeader userEmail={userEmail} activePath="guide" />
      ) : (
        <header className="sticky top-0 z-30 border-b border-[#242836] bg-[#0b0c11]/88 backdrop-blur-md">
          <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center text-lg font-bold tracking-tight text-[#f4f6fa] hover:text-[#38bdf8]"
            >
              AuraCast
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-[#38bdf8] bg-[#38bdf8] px-4 text-sm font-semibold text-[#04131c] hover:bg-[#5ccbff]"
            >
              Masuk ke Aplikasi
            </Link>
          </div>
        </header>
      )}

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-4xl space-y-8 px-4 py-8 sm:px-6 sm:py-10"
      >
        <div className="space-y-3 border-b border-[#242836] pb-6">
          <Link
            href={userEmail ? "/dashboard" : "/login"}
            className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-[#a8b0c2] hover:text-[#38bdf8]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{userEmail ? "Kembali ke Daftar TV" : "Kembali ke Login"}</span>
          </Link>

          <div className="flex items-center gap-2.5 text-[#38bdf8]">
            <BookOpen className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Dokumentasi Instalasi &amp; Publish
            </span>
          </div>

          <h1 className="text-[clamp(1.5rem,3vw,2.25rem)] font-bold tracking-tight text-[#f4f6fa]">
            Panduan Pemasangan Google TV &amp; Publikasi Lintas Jaringan
          </h1>
          <p className="text-sm leading-relaxed text-[#a8b0c2] sm:text-base">
            Ikuti urutan berikut agar Google TV di rumah terhubung secara stabil
            dan dapat dikendalikan dari HP atau laptop dari jaringan mana pun.
          </p>
        </div>

        {/* Step 1: Deploy Web to Vercel */}
        <GlassCard variant="solid" className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <Globe className="h-5 w-5 shrink-0 text-[#38bdf8]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-[#f4f6fa]">
              1. Publish Web Controller ke Vercel
            </h2>
          </div>
          <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-relaxed text-[#a8b0c2]">
            <li>
              Push repositori <code className="font-mono text-[#f4f6fa]">auracast</code> ke
              GitHub, lalu import di Vercel dengan{" "}
              <strong className="text-[#f4f6fa]">Root Directory</strong> disetel ke{" "}
              <code className="font-mono text-[#f4f6fa]">apps/web</code>.
            </li>
            <li>
              Masukkan 5 Environment Variables di Vercel:{" "}
              <code className="break-all font-mono text-[#f4f6fa]">
                NEXT_PUBLIC_SUPABASE_URL
              </code>
              ,{" "}
              <code className="break-all font-mono text-[#f4f6fa]">
                NEXT_PUBLIC_SUPABASE_ANON_KEY
              </code>
              ,{" "}
              <code className="break-all font-mono text-[#f4f6fa]">
                SUPABASE_SERVICE_ROLE_KEY
              </code>
              , serta{" "}
              <code className="break-all font-mono text-[#f4f6fa]">
                TURN_API_URL
              </code>{" "}
              dan{" "}
              <code className="break-all font-mono text-[#f4f6fa]">
                TURN_API_TOKEN
              </code>{" "}
              (dari Cloudflare Calls atau Metered.ca agar WebRTC menembus CGNAT
              jaringan seluler).
            </li>
            <li>
              Di Supabase{" "}
              <strong className="text-[#f4f6fa]">
                Authentication &gt; URL Configuration
              </strong>
              , tambahkan domain produksi Vercel Anda (
              <code className="break-all font-mono text-[#f4f6fa]">
                https://domain-anda.vercel.app/auth/callback
              </code>
              ) ke daftar Redirect URLs.
            </li>
          </ol>
        </GlassCard>

        {/* Step 2: Build APK */}
        <GlassCard variant="solid" className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <Download className="h-5 w-5 shrink-0 text-[#38bdf8]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-[#f4f6fa]">
              2. Build APK TV Agent via GitHub Actions (atau Android Studio)
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-[#a8b0c2]">
            Proyek Android TV di{" "}
            <code className="font-mono text-[#f4f6fa]">apps/tv-agent</code>{" "}
            sudah dilengkapi workflow otomatis{" "}
            <code className="break-all font-mono text-[#f4f6fa]">
              .github/workflows/build-tv-agent.yml
            </code>
            . Anda tidak wajib memasang Android Studio di laptop.
          </p>
          <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-relaxed text-[#a8b0c2]">
            <li>
              Di GitHub repository Anda, buka{" "}
              <strong className="text-[#f4f6fa]">
                Settings &gt; Secrets and variables &gt; Actions
              </strong>
              , lalu tambahkan 3 secrets publik berikut (jangan pernah
              memasukkan service role key ke APK):
              <ul className="mt-2 list-disc space-y-1 pl-5 font-mono text-xs text-[#f4f6fa]">
                <li>AURACAST_WEB_URL = https://domain-anda.vercel.app</li>
                <li>AURACAST_SUPABASE_URL = https://PROJECT_REF.supabase.co</li>
                <li>AURACAST_SUPABASE_ANON_KEY = sb_publishable_...</li>
              </ul>
            </li>
            <li>
              Jalankan workflow{" "}
              <strong className="text-[#f4f6fa]">Build AuraCast TV Agent APK</strong>{" "}
              (atau buat tag rilis seperti{" "}
              <code className="font-mono text-[#f4f6fa]">v1.0.0</code>) untuk
              menghasilkan file{" "}
              <code className="font-mono text-[#f4f6fa]">
                auracast-tv-agent.apk
              </code>{" "}
              langsung di halaman GitHub Releases.
            </li>
          </ol>
        </GlassCard>

        {/* Step 3: Sideload to Google TV */}
        <GlassCard variant="solid" className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <Tv className="h-5 w-5 shrink-0 text-[#38bdf8]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-[#f4f6fa]">
              3. Sideload APK ke Google TV dengan Aplikasi Downloader
            </h2>
          </div>
          <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-relaxed text-[#a8b0c2]">
            <li>
              Di Google TV, pasang aplikasi{" "}
              <strong className="text-[#f4f6fa]">Downloader by AFTVnews</strong>{" "}
              dari Play Store.
            </li>
            <li>
              Buka{" "}
              <strong className="text-[#f4f6fa]">
                Setelan &gt; Sistem &gt; Tentang &gt; Build OS Android TV
              </strong>{" "}
              lalu tekan OK 7 kali sampai Opsi Developer aktif.
            </li>
            <li>
              Masuk ke{" "}
              <strong className="text-[#f4f6fa]">
                Aplikasi &gt; Keamanan &amp; Pembatasan &gt; Sumber tidak
                dikenal
              </strong>{" "}
              dan izinkan <strong className="text-[#f4f6fa]">Downloader</strong>.
            </li>
            <li>
              Buka Downloader, masukkan URL rilis{" "}
              <code className="font-mono text-[#f4f6fa]">
                auracast-tv-agent.apk
              </code>{" "}
              dari GitHub Releases Anda, unduh, lalu pilih{" "}
              <strong className="text-[#f4f6fa]">Install</strong>.
            </li>
          </ol>
        </GlassCard>

        {/* Step 4: Permissions & Pairing */}
        <GlassCard variant="solid" className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <ShieldCheck
              className="h-5 w-5 shrink-0 text-[#34d399]"
              aria-hidden="true"
            />
            <h2 className="text-lg font-semibold text-[#f4f6fa]">
              4. Aktivasi Izin di TV &amp; Pasang sebagai PWA di HP
            </h2>
          </div>
          <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-relaxed text-[#a8b0c2]">
            <li>
              Buka <strong className="text-[#f4f6fa]">AuraCast</strong> di
              Google TV. Kode pairing 6 karakter dan QR Code akan tampil di
              layar. Pindai QR Code dari HP atau masukkan kodenya di{" "}
              <Link href="/dashboard" className="text-[#38bdf8] hover:underline">
                Dashboard AuraCast
              </Link>
              .
            </li>
            <li>
              Di layar status AuraCast pada TV, aktifkan izin{" "}
              <strong className="text-[#f4f6fa]">Aksesibilitas</strong> (untuk
              D-Pad, Back, Home, dan Auto-Skip iklan YouTube) serta izin{" "}
              <strong className="text-[#f4f6fa]">Rekam Layar</strong> (untuk
              Live View WebRTC).
            </li>
            <li>
              Opsional agar izin Rekam Layar tidak reset saat Google TV
              dimatikan/restart, jalankan perintah ADB berikut sekali saja dari
              laptop yang satu Wi-Fi dengan TV:
              <pre className="mt-2 overflow-x-auto rounded-lg border border-[#242836] bg-[#07070a] p-3 font-mono text-xs text-[#f4f6fa]">
                <code>
                  adb shell appops set com.auracast.tvagent PROJECT_MEDIA allow
                </code>
              </pre>
            </li>
            <li>
              Di browser HP (Chrome Android / Safari iOS), buka alamat web
              AuraCast Anda lalu pilih{" "}
              <strong className="text-[#f4f6fa]">
                Tambahkan ke Layar Utama (Install App)
              </strong>{" "}
              agar tampil penuh seperti aplikasi remote native.
            </li>
          </ol>
        </GlassCard>
      </main>
    </div>
  );
}

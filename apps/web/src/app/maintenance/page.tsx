import type { Metadata } from "next";
import Link from "next/link";
import { RefreshCw, ShieldAlert, Wrench } from "lucide-react";
import { GlassCard } from "@/components/glass/GlassCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sedang Dalam Pemeliharaan | AuraCast",
  description:
    "AuraCast sedang ditutup sementara untuk pembaruan besar dan perbaikan menyeluruh dari tahap Beta.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function MaintenancePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-[#07070a] text-[#f4f6fa]">
      <header className="border-b border-[#242836] bg-[#0b0c11]">
        <div className="mx-auto flex min-h-16 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
          <span className="text-lg font-bold tracking-tight text-[#f4f6fa]">
            AuraCast
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8a6116] bg-[#241b0b] px-3 py-1 text-xs font-semibold text-[#fcd34d]">
            <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Maintenance</span>
          </span>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-10 sm:px-6"
      >
        <GlassCard variant="solid" className="space-y-6 p-6 sm:p-8">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-xl border border-[#8a6116] bg-[#241b0b] px-3 py-1.5 text-xs font-semibold text-[#fcd34d]">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Penutupan Sementara (Tahap Beta)</span>
            </div>

            <h1 className="text-[clamp(1.5rem,3.5vw,2rem)] font-bold leading-tight tracking-tight text-[#f4f6fa]">
              AuraCast Sedang Dalam Pembaruan Besar
            </h1>

            <p className="text-sm leading-relaxed text-[#a8b0c2] sm:text-base">
              Layanan Web Controller, Aplikasi Remote HP, dan penghubungan
              Google TV saat ini ditutup sementara untuk perbaikan menyeluruh
              pada sejumlah bug serta optimalisasi fitur dari versi Beta.
            </p>
          </div>

          <div className="space-y-2.5 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
            <h2 className="text-sm font-semibold text-[#f4f6fa]">
              Fokus pembaruan yang sedang dikerjakan
            </h2>
            <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-[#a8b0c2] sm:text-sm">
              <li>
                Penyempurnaan kendali navigasi TV (D-Pad, tombol OK, dan kontrol
                aplikasi seperti YouTube TV).
              </li>
              <li>
                Perbaikan keandalan pengiriman tautan video, pencarian dari HP,
                dan sistem lewati iklan.
              </li>
              <li>
                Peningkatan kestabilan koneksi latar belakang, proses instalasi,
                serta performa keseluruhan aplikasi.
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-[#242836] bg-[#191b24] p-4 text-xs leading-relaxed text-[#a8b0c2]">
            <p className="font-semibold text-[#f4f6fa]">
              Sudah mengunduh aplikasi di HP atau Google TV?
            </p>
            <p className="mt-1">
              Akun dan data perangkat Anda tetap aman. Anda tidak perlu
              mendaftar ulang; begitu pembaruan besar selesai dirilis, layanan
              ini akan otomatis kembali normal dan siap digunakan.
            </p>
          </div>

          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <Link
              href="/"
              prefetch={false}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#38bdf8] bg-[#38bdf8] px-5 text-sm font-semibold text-[#04131c] transition-colors hover:bg-[#5ccbff] active:bg-[#22acec]"
            >
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Periksa Status Layanan</span>
            </Link>

            <p className="font-mono text-xs text-[#8e97ab]">
              Status: Maintenance Aktif
            </p>
          </div>
        </GlassCard>
      </main>
    </div>
  );
}

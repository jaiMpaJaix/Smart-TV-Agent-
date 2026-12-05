import Link from "next/link";
import { GlassCard } from "@/components/glass/GlassCard";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#07070a] px-4 py-12 text-[#f4f6fa]">
      <main id="main-content" tabIndex={-1} className="w-full max-w-md">
        <GlassCard variant="solid" className="space-y-4 p-7">
          <p className="font-mono text-xs text-[#8e97ab]">404</p>
          <h1 className="text-xl font-bold text-[#f4f6fa]">
            Halaman atau perangkat tidak ditemukan
          </h1>
          <p className="text-sm leading-relaxed text-[#a8b0c2]">
            Perangkat TV mungkin sudah dihapus atau bukan milik akun Anda.
          </p>
          <div className="pt-2">
            <Link
              href="/dashboard"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#38bdf8] bg-[#38bdf8] px-4 py-2.5 text-sm font-semibold text-[#04131c] hover:bg-[#5ccbff]"
            >
              Kembali ke Daftar TV
            </Link>
          </div>
        </GlassCard>
      </main>
    </div>
  );
}

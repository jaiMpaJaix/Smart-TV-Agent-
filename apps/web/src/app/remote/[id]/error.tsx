"use client";

import Link from "next/link";
import { AlertCircle, RefreshCw } from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import { GlassCard } from "@/components/glass/GlassCard";

interface RemoteErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function RemoteErrorBoundary({ reset }: RemoteErrorProps) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#07070a] px-4 py-12 text-[#f4f6fa]">
      <main id="main-content" tabIndex={-1} className="w-full max-w-md">
        <GlassCard variant="solid" className="space-y-4 p-7">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#c93b5a] bg-[#261018] text-[#fda4af]">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-[#f4f6fa]">
            Koneksi ke ruang kontrol TV terganggu
          </h1>
          <p className="text-sm leading-relaxed text-[#a8b0c2]">
            Terjadi kesalahan saat memuat sesi remote atau WebRTC untuk TV ini.
            Muat ulang sesi untuk menyambungkan kembali.
          </p>
          <div className="flex flex-wrap gap-2.5 pt-2">
            <GlassButton variant="primary" onClick={reset}>
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Muat Ulang Remote</span>
            </GlassButton>
            <Link
              href="/dashboard"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#636b80] bg-[#191b24] px-4 py-2.5 text-sm font-medium text-[#f4f6fa] hover:border-[#838ca3] hover:bg-[#222533]"
            >
              Kembali ke Daftar TV
            </Link>
          </div>
        </GlassCard>
      </main>
    </div>
  );
}

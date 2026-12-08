"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, Download, Sparkles, Tag } from "lucide-react";
import type { AppVersionManifest } from "@/app/api/app/version/route";
import { isNewerSemver } from "@/lib/version";
import { AURACAST_APP_VERSION } from "@/types/protocol";

interface VersionBadgeBoxProps {
  compact?: boolean;
  tvVersion?: string | null;
}

export function VersionBadgeBox({
  compact = false,
  tvVersion = null,
}: VersionBadgeBoxProps) {
  const [manifest, setManifest] = useState<AppVersionManifest | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadVersion() {
      try {
        const res = await fetch("/api/app/version");
        if (!res.ok) return;
        const data = (await res.json()) as AppVersionManifest;
        if (!cancelled && data?.latestVersion) {
          setManifest(data);
        }
      } catch {
        // Keep local constant when offline
      }
    }
    void loadVersion();
    return () => {
      cancelled = true;
    };
  }, []);

  const latestVersion = manifest?.latestVersion ?? AURACAST_APP_VERSION;
  const hasNewerRelease = isNewerSemver(latestVersion, AURACAST_APP_VERSION);

  return (
    <div
      className={`rounded-xl border border-[#242836] bg-[#111218] text-xs ${
        compact ? "p-3" : "p-3.5 sm:p-4"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${
              hasNewerRelease ? "bg-[#38bdf8]" : "bg-[#34d399]"
            }`}
            aria-hidden="true"
          />
          <Tag className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" aria-hidden="true" />
          <span className="font-mono font-semibold text-[#f4f6fa]">
            AuraCast v{latestVersion}
          </span>
          <span className="rounded-md border border-[#242836] bg-[#0c0d12] px-1.5 py-0.5 text-[11px] font-medium text-[#a8b0c2]">
            {hasNewerRelease ? "Update Tersedia" : "Rilis Terbaru"}
          </span>
          {tvVersion ? (
            <span className="font-mono text-[11px] text-[#8e97ab]">
              · TV v{tvVersion}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#a8b0c2] transition-colors hover:bg-[#191b24] hover:text-[#f4f6fa]"
        >
          <span>{expanded ? "Tutup Info" : "Info Versi"}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${
              expanded ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        </button>
      </div>

      {expanded ? (
        <div className="mt-3 space-y-3 border-t border-[#242836] pt-3 text-xs leading-relaxed text-[#a8b0c2]">
          <div className="flex items-start gap-2">
            <Sparkles
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#38bdf8]"
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-1">
              <p className="font-semibold text-[#f4f6fa]">
                Pembaruan Utama AuraCast 4.0
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[#a8b0c2]">
                <li>Kirim Pesan mengambang langsung ke layar TV.</li>
                <li>Screen Time: jadwalkan jam tidur otomatis Google TV.</li>
                <li>Auto-Mute Iklan YouTube + Skip otomatis &amp; tap layar langsung.</li>
                <li>Live Screen menyatu dengan tombol navigasi &amp; login tanpa sandi (OTP).</li>
              </ul>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href={manifest?.tvApkUrl ?? "/tv"}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#636b80] bg-[#191b24] px-3 font-medium text-[#f4f6fa] transition-colors hover:border-[#838ca3]"
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" aria-hidden="true" />
              <span>APK TV v{latestVersion}</span>
            </a>
            <a
              href={manifest?.mobileApkUrl ?? "/hp"}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#636b80] bg-[#191b24] px-3 font-medium text-[#f4f6fa] transition-colors hover:border-[#838ca3]"
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" aria-hidden="true" />
              <span>APK HP v{latestVersion}</span>
            </a>
            <Link
              href="/guide"
              className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 font-medium text-[#38bdf8] hover:underline"
            >
              Panduan Pemasangan
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

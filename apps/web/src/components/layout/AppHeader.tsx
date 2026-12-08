"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, LogOut, Tv } from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import { AURACAST_APP_VERSION } from "@/types/protocol";

interface AppHeaderProps {
  userEmail: string | null;
  activePath?: "dashboard" | "remote" | "guide";
}

export function AppHeader({
  userEmail,
  activePath = "dashboard",
}: AppHeaderProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/signout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-[#242836] bg-[#0b0c11]/88 backdrop-blur-md">
      <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-4 sm:gap-6">
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-1 text-lg font-bold tracking-tight text-[#f4f6fa] hover:text-[#38bdf8]"
          >
            <span>AuraCast</span>
            <span className="hidden rounded border border-[#242836] bg-[#111218] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#38bdf8] sm:inline-block">
              v{AURACAST_APP_VERSION}
            </span>
          </Link>

          <nav aria-label="Navigasi utama" className="flex items-center gap-1">
            <Link
              href="/dashboard"
              aria-current={activePath === "dashboard" ? "page" : undefined}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${
                activePath === "dashboard"
                  ? "bg-[#191b24] text-[#f4f6fa]"
                  : "text-[#a8b0c2] hover:bg-[#191b24] hover:text-[#f4f6fa]"
              }`}
            >
              <Tv className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Daftar TV</span>
            </Link>

            <Link
              href="/guide"
              aria-current={activePath === "guide" ? "page" : undefined}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${
                activePath === "guide"
                  ? "bg-[#191b24] text-[#f4f6fa]"
                  : "text-[#a8b0c2] hover:bg-[#191b24] hover:text-[#f4f6fa]"
              }`}
            >
              <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Panduan TV</span>
            </Link>
          </nav>
        </div>

        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {userEmail ? (
            <span
              className="hidden max-w-[220px] truncate text-sm text-[#a8b0c2] md:inline"
              title={userEmail}
            >
              {userEmail}
            </span>
          ) : null}

          <GlassButton
            variant="secondary"
            onClick={handleSignOut}
            disabled={signingOut}
            aria-label="Keluar dari akun AuraCast"
            className="px-3 text-xs sm:px-4 sm:text-sm"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{signingOut ? "Keluar..." : "Keluar"}</span>
          </GlassButton>
        </div>
      </div>
    </header>
  );
}

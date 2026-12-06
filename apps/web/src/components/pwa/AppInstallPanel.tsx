"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Download, Laptop, Share2, Smartphone } from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const MOBILE_APK_URL =
  "https://github.com/jaiMpaJaix/Smart-TV-Agent-/releases/latest/download/auracast-remote.apk";

function subscribeStandalone(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(display-mode: standalone)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getStandaloneSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true
  );
}

function getServerStandaloneSnapshot(): boolean {
  return false;
}

export function AppInstallPanel() {
  const isStandalone = useSyncExternalStore(
    subscribeStandalone,
    getStandaloneSnapshot,
    getServerStandaloneSnapshot
  );
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [justInstalled, setJustInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);

  const installed = isStandalone || justInstalled;

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      setJustInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function handlePwaInstall() {
    if (!deferredPrompt) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setJustInstalled(true);
      }
      setDeferredPrompt(null);
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* Android Native Remote App */}
        <div className="flex flex-col justify-between space-y-4 rounded-xl border border-[#3a4052] bg-[#0c0d12] p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f6fa]">
              <Smartphone
                className="h-4 w-4 shrink-0 text-[#38bdf8]"
                aria-hidden="true"
              />
              <span>Aplikasi HP Android (APK)</span>
            </div>
            <p className="text-xs leading-relaxed text-[#a8b0c2]">
              Aplikasi khusus pengendali untuk HP Android (Android 8.0+). Tampil
              layar penuh tanpa bilah browser, mendukung fullscreen Live View
              otomatis lanskap, serta fitur{" "}
              <strong className="text-[#f4f6fa]">
                Bagikan langsung dari aplikasi YouTube ke TV
              </strong>
              .
            </p>
            <div className="flex items-start gap-2 rounded-lg border border-[#242836] bg-[#111218] p-2.5 text-[11px] text-[#a8b0c2]">
              <Share2
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#38bdf8]"
                aria-hidden="true"
              />
              <span>
                Buka video di aplikasi YouTube HP, ketuk Bagikan, pilih{" "}
                <strong className="text-[#f4f6fa]">AuraCast Remote</strong>{" "}
                untuk langsung putar di Google TV.
              </span>
            </div>
          </div>

          <a
            href={MOBILE_APK_URL}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#38bdf8] bg-[#38bdf8] px-4 py-2.5 text-sm font-semibold text-[#04131c] transition-colors hover:bg-[#5ccbff] active:bg-[#22acec]"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Unduh AuraCast Remote (.apk)</span>
          </a>
        </div>

        {/* iPhone / Laptop / Chrome PWA */}
        <div className="flex flex-col justify-between space-y-4 rounded-xl border border-[#242836] bg-[#0c0d12] p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f6fa]">
              <Laptop
                className="h-4 w-4 shrink-0 text-[#38bdf8]"
                aria-hidden="true"
              />
              <span>iPhone, iPad &amp; Laptop (PWA)</span>
            </div>
            <p className="text-xs leading-relaxed text-[#a8b0c2]">
              Pasang langsung dari browser tanpa perlu toko aplikasi. Ringan,
              selalu otomatis versi terbaru, dan muncul sebagai ikon aplikasi di
              layar utama atau Dock.
            </p>
            <ul className="list-disc space-y-1 pl-4 text-xs text-[#a8b0c2]">
              <li>
                <strong className="text-[#f4f6fa]">iPhone Safari:</strong> ketuk
                tombol Bagikan &gt; Tambahkan ke Layar Utama.
              </li>
              <li>
                <strong className="text-[#f4f6fa]">Chrome / Edge:</strong> klik
                tombol pasang di bawah atau ikon instal di bilah alamat.
              </li>
            </ul>
          </div>

          {installed ? (
            <div className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#1d6f56] bg-[#0c211b] px-4 text-xs font-semibold text-[#6ee7b7]">
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Aplikasi sudah terpasang di perangkat ini</span>
            </div>
          ) : deferredPrompt ? (
            <GlassButton
              variant="secondary"
              fullWidth
              onClick={() => void handlePwaInstall()}
              disabled={installing}
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {installing ? "Memasang..." : "Instal Aplikasi ke Perangkat Ini"}
              </span>
            </GlassButton>
          ) : (
            <div className="rounded-xl border border-[#242836] bg-[#111218] px-3.5 py-2.5 text-xs text-[#8e97ab]">
              Gunakan menu browser (<em>Instal aplikasi</em> atau{" "}
              <em>Tambahkan ke Layar Utama</em>) untuk memasang di perangkat ini.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

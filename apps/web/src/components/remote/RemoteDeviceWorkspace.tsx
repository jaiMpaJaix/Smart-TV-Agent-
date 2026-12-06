"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Gamepad2,
  Play,
  Settings2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { AppVersionManifest } from "@/app/api/app/version/route";
import { GlassButton } from "@/components/glass/GlassButton";
import { GlassCard } from "@/components/glass/GlassCard";
import { QuickCastBar } from "@/components/remote/QuickCastBar";
import { TactileDPad } from "@/components/remote/TactileDPad";
import { VideoViewport } from "@/components/remote/VideoViewport";
import { useTVCommandChannel } from "@/hooks/useTVCommandChannel";
import { useWebRTCViewer } from "@/hooks/useWebRTCViewer";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  formatRelativeSeen,
  getDeviceStatus,
  type DeviceConnectionState,
} from "@/lib/devices/status";
import { isAtLeastSemver, isNewerSemver } from "@/lib/version";
import type {
  PreferredResolution,
  QuickShortcut,
  TvDevice,
} from "@/types/database";
import type { CommandAction, RemoteKey } from "@/types/protocol";

interface RemoteDeviceWorkspaceProps {
  initialDevice: TvDevice;
  initialShortcuts: QuickShortcut[];
  initialCastUrl?: string | null;
}

type ControlTab = "remote" | "cast" | "settings";

const ADB_COMMAND =
  "adb shell appops set com.auracast.tvagent PROJECT_MEDIA allow";

const TAB_ORDER: ControlTab[] = ["remote", "cast", "settings"];

export function RemoteDeviceWorkspace({
  initialDevice,
  initialShortcuts,
  initialCastUrl = null,
}: RemoteDeviceWorkspaceProps) {
  const router = useRouter();
  const [device, setDevice] = useState<TvDevice>(initialDevice);
  const [activeTab, setActiveTab] = useState<ControlTab>(
    initialCastUrl ? "cast" : "remote"
  );
  const [pendingCastUrl, setPendingCastUrl] = useState<string | null>(
    initialCastUrl
  );

  const [nameInput, setNameInput] = useState(initialDevice.name);
  const [savingName, setSavingName] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissedEventTs, setDismissedEventTs] = useState<number | null>(null);
  const [copiedAdb, setCopiedAdb] = useState(false);
  const [latestRelease, setLatestRelease] = useState<AppVersionManifest | null>(
    null
  );
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [sendingUpdate, setSendingUpdate] = useState(false);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  const tabRefs = useRef<Record<ControlTab, HTMLButtonElement | null>>({
    remote: null,
    cast: null,
    settings: null,
  });

  const {
    channelState,
    channelError,
    presence,
    activeTransport,
    lastLatencyMs,
    adsSkippedCount,
    events,
    sendCommand,
    sendSignal,
    registerSignalHandler,
    attachDataChannel,
  } = useTVCommandChannel(device.id);

  const {
    viewerState,
    remoteStream,
    streamError,
    idleWarning,
    metrics,
    startStream,
    stopStream,
    bumpActivity,
  } = useWebRTCViewer({
    resolution: device.preferred_resolution,
    sendSignal,
    registerSignalHandler,
    attachDataChannel,
  });

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;

    if (confirmDeleteOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [confirmDeleteOpen]);

  useEffect(() => {
    let cancelled = false;
    async function loadLatestRelease() {
      try {
        const res = await fetch("/api/app/version");
        if (!res.ok) return;
        const data = (await res.json()) as AppVersionManifest;
        if (!cancelled && data?.latestVersion) {
          setLatestRelease(data);
        }
      } catch {
        // Ignore version check failure when offline
      }
    }
    void loadLatestRelease();
    return () => {
      cancelled = true;
    };
  }, []);

  // Combine live Supabase Realtime Presence with persisted DB heartbeat status
  const dbStatus = getDeviceStatus(device);
  let connectionState: DeviceConnectionState = dbStatus.state;
  let connectionLabel = dbStatus.label;

  if (presence.online) {
    if (viewerState === "streaming") {
      connectionState = "online";
      connectionLabel = "Live Stream Aktif";
    } else if (presence.screenReady) {
      connectionState = "online";
      connectionLabel = "Online & Siap Stream";
    } else {
      connectionState = "headless";
      connectionLabel = "Mode Perintah Aktif";
    }
  }

  const effectiveAutoSkip =
    presence.online && presence.autoSkip !== null
      ? presence.autoSkip
      : device.auto_skip_enabled;

  const isLegacyTvAgent =
    presence.online &&
    presence.appVersion !== null &&
    presence.appVersion.startsWith("1.");

  const tvHasUpdate = Boolean(
    presence.online &&
      presence.appVersion &&
      latestRelease &&
      isNewerSemver(latestRelease.latestVersion, presence.appVersion)
  );

  const tvSupportsRemoteOta = Boolean(
    presence.appVersion && isAtLeastSemver(presence.appVersion, "2.1.0")
  );

  const latestAlertEvent =
    events[0] &&
    (events[0].type === "PERMISSION_REQUIRED" || events[0].type === "ERROR") &&
    events[0].timestamp !== dismissedEventTs
      ? events[0]
      : null;

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    current: ControlTab
  ) {
    const idx = TAB_ORDER.indexOf(current);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = TAB_ORDER[(idx + 1) % TAB_ORDER.length] ?? "remote";
      setActiveTab(next);
      tabRefs.current[next]?.focus();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prev =
        TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length] ?? "remote";
      setActiveTab(prev);
      tabRefs.current[prev]?.focus();
    }
  }

  async function handleSendKey(action: CommandAction, key: RemoteKey) {
    bumpActivity();
    setError(null);
    const result = await sendCommand(action, { key });
    if (!result.ok && result.error) {
      setError(result.error);
    }
  }

  async function handleSendText(text: string) {
    bumpActivity();
    setError(null);
    const result = await sendCommand("TEXT_INPUT", { text });
    if (!result.ok && result.error) {
      setError(result.error);
    } else {
      setFeedback(`Teks "${text}" dikirim ke kotak input TV.`);
    }
  }

  async function handleSearchYouTube(query: string) {
    bumpActivity();
    setError(null);
    const result = await sendCommand("SEARCH_YOUTUBE", { text: query });
    if (!result.ok && result.error) {
      setError(result.error);
    } else {
      setFeedback(`Membuka pencarian "${query}" di YouTube TV.`);
    }
  }

  async function handleManualSkipAd() {
    bumpActivity();
    setError(null);
    const result = await sendCommand("SKIP_AD", {});
    if (!result.ok && result.error) {
      setError(result.error);
    } else {
      setFeedback("Perintah lewati iklan dikirim ke TV.");
    }
  }

  async function handleDiagnoseTv() {
    bumpActivity();
    setError(null);
    const result = await sendCommand("DIAGNOSE", {});
    if (!result.ok && result.error) {
      setError(result.error);
    } else {
      setFeedback("Permintaan diagnosa dikirim ke TV. Lihat hasil di Log Respons TV Agent.");
    }
  }

  async function handleTriggerTvUpdate() {
    bumpActivity();
    setError(null);
    setSendingUpdate(true);
    try {
      const result = await sendCommand("TRIGGER_UPDATE", {});
      if (!result.ok && result.error) {
        setError(result.error);
      } else {
        setFeedback(
          `Perintah unduh update v${latestRelease?.latestVersion ?? "terbaru"} dikirim ke TV. Pantau progres di Log Respons TV Agent.`
        );
      }
    } finally {
      setSendingUpdate(false);
    }
  }

  async function handleLaunchUrl(url: string, label?: string) {
    bumpActivity();
    setError(null);
    const result = await sendCommand("LAUNCH_URL", { url });
    if (!result.ok && result.error) {
      setError(result.error);
    } else {
      setFeedback(
        label
          ? `Memutar preset "${label}" di TV.`
          : "Perintah putar tautan dikirim ke TV."
      );
    }
  }

  async function handleLaunchApp(packageName: string, label?: string) {
    bumpActivity();
    setError(null);
    const result = await sendCommand("LAUNCH_APP", {
      package_name: packageName,
    });
    if (!result.ok && result.error) {
      setError(result.error);
    } else {
      setFeedback(`Membuka ${label ?? packageName} di TV.`);
    }
  }

  async function handleSaveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setError("Nama perangkat TV tidak boleh kosong.");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Konfigurasi Supabase belum aktif.");
      return;
    }

    setSavingName(true);
    setError(null);
    setFeedback(null);

    try {
      const { error: updateError } = await supabase
        .from("tv_devices")
        .update({ name: trimmed })
        .eq("id", device.id);

      if (updateError) {
        setError(`Gagal mengubah nama TV: ${updateError.message}`);
        return;
      }

      setDevice((prev) => ({ ...prev, name: trimmed }));
      setFeedback("Nama perangkat berhasil disimpan.");
    } finally {
      setSavingName(false);
    }
  }

  async function handleToggleAutoSkip() {
    bumpActivity();
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Konfigurasi Supabase belum aktif.");
      return;
    }

    const nextValue = !effectiveAutoSkip;
    setSavingConfig(true);
    setError(null);
    setFeedback(null);

    try {
      const { error: updateError } = await supabase
        .from("tv_devices")
        .update({ auto_skip_enabled: nextValue })
        .eq("id", device.id);

      if (updateError) {
        setError(`Gagal memperbarui Auto-Skip: ${updateError.message}`);
        return;
      }

      setDevice((prev) => ({ ...prev, auto_skip_enabled: nextValue }));
      await sendCommand("CONFIG", { auto_skip_enabled: nextValue });

      setFeedback(
        nextValue
          ? "Auto-Skip iklan YouTube diaktifkan."
          : "Auto-Skip iklan YouTube dinonaktifkan."
      );
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleResolutionChange(resolution: PreferredResolution) {
    if (resolution === device.preferred_resolution) return;
    bumpActivity();

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Konfigurasi Supabase belum aktif.");
      return;
    }

    setSavingConfig(true);
    setError(null);
    setFeedback(null);

    try {
      const { error: updateError } = await supabase
        .from("tv_devices")
        .update({ preferred_resolution: resolution })
        .eq("id", device.id);

      if (updateError) {
        setError(`Gagal memperbarui resolusi stream: ${updateError.message}`);
        return;
      }

      setDevice((prev) => ({ ...prev, preferred_resolution: resolution }));
      await sendCommand("CONFIG", { preferred_resolution: resolution });

      setFeedback(`Preferensi resolusi diatur ke ${resolution}.`);

      // If currently streaming, seamlessly restart with new resolution
      if (viewerState === "streaming") {
        void startStream(resolution);
      }
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleDeleteDevice() {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Konfigurasi Supabase belum aktif.");
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      await stopStream(true);
      const { error: deleteError } = await supabase
        .from("tv_devices")
        .delete()
        .eq("id", device.id);

      if (deleteError) {
        setError(`Gagal menghapus perangkat: ${deleteError.message}`);
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } finally {
      setDeleting(false);
    }
  }

  async function handleCopyAdb() {
    try {
      await navigator.clipboard.writeText(ADB_COMMAND);
      setCopiedAdb(true);
      window.setTimeout(() => setCopiedAdb(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div className="space-y-5">
      {/* Top breadcrumb & device identity */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242836] pb-4">
        <div className="min-w-0 space-y-1">
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg pr-3 text-sm font-medium text-[#a8b0c2] hover:text-[#38bdf8]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Kembali ke Daftar TV</span>
          </Link>

          <h1 className="truncate text-[clamp(1.25rem,2.4vw,1.75rem)] font-bold tracking-tight text-[#f4f6fa]">
            {device.name}
          </h1>
          <p className="text-xs text-[#8e97ab]">
            {device.device_model ?? "Google TV"} ·{" "}
            {presence.online
              ? "Tersambung via Realtime"
              : `Terakhir aktif: ${formatRelativeSeen(device.last_seen_at)}`}
            {presence.online && presence.appVersion
              ? ` · TV Agent v${presence.appVersion}`
              : ""}
            {presence.online && presence.androidRelease
              ? ` (Android ${presence.androidRelease})`
              : ""}
            {adsSkippedCount > 0
              ? ` · ${adsSkippedCount} iklan dilewati sesi ini`
              : ""}
          </p>
        </div>

        {/* Quick Auto-Skip toggle visible on mobile & desktop */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={effectiveAutoSkip}
            disabled={savingConfig}
            onClick={() => void handleToggleAutoSkip()}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
              effectiveAutoSkip
                ? "border-[#1d6f56] bg-[#0c211b] text-[#6ee7b7]"
                : "border-[#636b80] bg-[#191b24] text-[#a8b0c2]"
            }`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Auto-Skip: {effectiveAutoSkip ? "Aktif" : "Mati"}</span>
          </button>
        </div>
      </div>

      {pendingCastUrl ? (
        <GlassCard
          variant="solid"
          className="border-[#38bdf8] bg-[#0c1d28] p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-[#f4f6fa]">
                Tautan dibagikan siap diputar di {device.name}
              </p>
              <p className="break-all font-mono text-xs text-[#a8b0c2]">
                {pendingCastUrl}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <GlassButton
                variant="primary"
                disabled={channelState !== "connected"}
                onClick={() => {
                  const target = pendingCastUrl;
                  setPendingCastUrl(null);
                  void handleLaunchUrl(target);
                }}
              >
                <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Putar Sekarang</span>
              </GlassButton>
              <GlassButton
                variant="secondary"
                onClick={() => setPendingCastUrl(null)}
              >
                Tutup
              </GlassButton>
            </div>
          </div>
        </GlassCard>
      ) : null}

      {isLegacyTvAgent ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#c93b5a] bg-[#261018] p-3.5 text-xs leading-relaxed text-[#fda4af]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold text-[#fecdd3]">
              TV masih memakai AuraCast v{presence.appVersion} (versi lama)
            </p>
            <p>
              Hapus (Uninstall) AuraCast lama di Google TV satu kali, lalu instal
              APK TV Agent v{latestRelease?.latestVersion ?? "2.1.0"} agar D-Pad,
              tautan YouTube, pencarian, Auto-Skip, dan fitur auto-update dalam
              aplikasi berjalan penuh.
            </p>
          </div>
        </div>
      ) : tvHasUpdate && !updateBannerDismissed && latestRelease ? (
        <GlassCard
          variant="solid"
          className="border-[#38bdf8] bg-[#0c1d28] p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-[#f4f6fa]">
                Update TV Agent v{latestRelease.latestVersion} tersedia (TV saat
                ini: v{presence.appVersion})
              </p>
              <p className="text-xs leading-relaxed text-[#a8b0c2]">
                {tvSupportsRemoteOta
                  ? "Kirim update langsung ke Google TV tanpa perlu membuka Downloader atau mengetik URL."
                  : "Pasang v2.1.0 satu kali di TV agar semua pembaruan berikutnya otomatis cukup 1 klik dari dalam aplikasi TV atau HP."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {tvSupportsRemoteOta ? (
                <GlassButton
                  variant="primary"
                  disabled={channelState !== "connected" || sendingUpdate}
                  onClick={() => void handleTriggerTvUpdate()}
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {sendingUpdate
                      ? "Mengirim..."
                      : "Kirim Update ke TV Sekarang"}
                  </span>
                </GlassButton>
              ) : (
                <Link
                  href="/guide#pasang-tv"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#38bdf8] bg-[#38bdf8] px-4 text-xs font-semibold text-[#04131c] hover:bg-[#5ccbff]"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Lihat Cara Update v{latestRelease.latestVersion}</span>
                </Link>
              )}
              <GlassButton
                variant="secondary"
                onClick={() => setUpdateBannerDismissed(true)}
              >
                Nanti
              </GlassButton>
            </div>
          </div>
        </GlassCard>
      ) : null}

      {presence.online && presence.accessibilityReady === false ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#8a6116] bg-[#241b0b] p-3.5 text-xs leading-relaxed text-[#fcd34d]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold text-[#fde68a]">
              Izin Aksesibilitas AuraCast di Google TV belum aktif
            </p>
            <p>
              Buka Setelan Google TV &gt; Sistem &gt; Aksesibilitas &gt;
              Layanan, lalu aktifkan AuraCast Kontrol TV &amp; Auto-Skip agar
              tombol D-Pad, OK, Kembali, dan Auto-Skip iklan berfungsi.
            </p>
          </div>
        </div>
      ) : null}

      {presence.online && presence.overlayReady === false ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#8a6116] bg-[#241b0b] p-3.5 text-xs leading-relaxed text-[#fcd34d]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold text-[#fde68a]">
              Izin Tampilkan di Atas Aplikasi Lain (Overlay) di TV belum aktif
            </p>
            <p>
              Buka aplikasi AuraCast di Google TV lalu klik Aktifkan Overlay
              agar tautan YouTube, hasil pencarian video, dan aplikasi TV dari
              HP selalu terbuka instan dari latar belakang.
            </p>
          </div>
        </div>
      ) : null}

      {channelError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#8a6116] bg-[#241b0b] p-3.5 text-xs text-[#fcd34d]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{channelError}</span>
        </div>
      ) : null}

      {latestAlertEvent ? (
        <div
          role="alert"
          className={`flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
            latestAlertEvent.type === "PERMISSION_REQUIRED"
              ? "border-[#8a6116] bg-[#241b0b] text-[#fcd34d]"
              : "border-[#c93b5a] bg-[#261018] text-[#fda4af]"
          }`}
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span className="break-words">{latestAlertEvent.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setDismissedEventTs(latestAlertEvent.timestamp)}
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-lg px-2 text-xs font-medium hover:bg-white/5"
          >
            Tutup
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#c93b5a] bg-[#261018] p-3.5 text-sm text-[#fda4af]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {feedback ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2.5 rounded-xl border border-[#1d6f56] bg-[#0c211b] px-4 py-3 text-sm text-[#6ee7b7]"
        >
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="inline-flex min-h-[44px] items-center rounded-lg px-2 text-xs text-[#a7f3d0] hover:bg-[#133329]"
          >
            Tutup
          </button>
        </div>
      ) : null}

      {/* Main Split Workspace: Desktop 65%/35% | Mobile Sticky Video + Ergonomic Controls */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left 65% (8 cols): Live Viewport (sticky on mobile when streaming) + Real TV Event Log */}
        <section className="space-y-5 lg:col-span-7 xl:col-span-8">
          <div className="sticky top-[68px] z-20 lg:static">
            <VideoViewport
              deviceName={device.name}
              connectionState={connectionState}
              connectionLabel={connectionLabel}
              tvOnline={presence.online}
              screenReady={presence.screenReady}
              resolution={device.preferred_resolution}
              transport={activeTransport}
              lastCommandLatencyMs={lastLatencyMs}
              viewerState={viewerState}
              remoteStream={remoteStream}
              streamError={streamError}
              idleWarning={idleWarning}
              metrics={metrics}
              onStartStream={() => void startStream(device.preferred_resolution)}
              onStopStream={() => void stopStream(true)}
              onExtendIdle={bumpActivity}
            />
          </div>

          {/* Live Event Log from TV Agent (real events only) */}
          <GlassCard variant="muted" className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242836] pb-3">
              <div className="flex items-center gap-2.5">
                <h2 className="text-sm font-semibold text-[#f4f6fa]">
                  Log Respons TV Agent
                </h2>
                <button
                  type="button"
                  disabled={channelState !== "connected"}
                  onClick={() => void handleDiagnoseTv()}
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-[#636b80] bg-[#191b24] px-3 text-xs font-medium text-[#f4f6fa] transition-colors hover:border-[#838ca3] disabled:opacity-50"
                >
                  Cek Status TV
                </button>
              </div>
              <span className="font-mono text-xs text-[#8e97ab]">
                Channel:{" "}
                {channelState === "connected"
                  ? "Terhubung"
                  : channelState === "connecting"
                  ? "Menyambungkan..."
                  : "Terputus"}
              </span>
            </div>

            {events.length === 0 ? (
              <p className="mt-3 text-xs leading-relaxed text-[#8e97ab]">
                Belum ada respons dari TV pada sesi ini. Saat TV Agent menerima
                perintah atau melewati iklan YouTube otomatis, log real-time
                akan tampil di sini.
              </p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {events.map((evt, index) => (
                  <li
                    key={`${evt.timestamp}-${evt.cmd_id ?? index}`}
                    className="flex items-start justify-between gap-3 rounded-lg border border-[#242836] bg-[#111218] px-3 py-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          evt.type === "AD_SKIPPED"
                            ? "text-[#34d399]"
                            : evt.type === "ERROR"
                            ? "text-[#fb7185]"
                            : evt.type === "PERMISSION_REQUIRED"
                            ? "text-[#fbbf24]"
                            : "text-[#38bdf8]"
                        }`}
                      >
                        {evt.type}
                      </span>
                      <p className="break-words text-[#f4f6fa]">
                        {evt.message}
                      </p>
                    </div>
                    <time className="shrink-0 font-mono text-[11px] text-[#8e97ab]">
                      {new Date(evt.timestamp).toLocaleTimeString("id-ID", {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </GlassCard>
        </section>

        {/* Right 35% (4-5 cols): Tabbed Control Panel (Remote | Quick Cast | Pengaturan) */}
        <section className="lg:col-span-5 xl:col-span-4">
          <GlassCard variant="solid" className="p-5 sm:p-6">
            <div
              role="tablist"
              aria-label="Panel kontrol TV"
              className="mb-6 grid grid-cols-3 gap-1 rounded-xl border border-[#242836] bg-[#0b0c11] p-1"
            >
              <button
                ref={(el) => {
                  tabRefs.current.remote = el;
                }}
                type="button"
                role="tab"
                id="tab-remote"
                aria-selected={activeTab === "remote"}
                aria-controls="panel-remote"
                tabIndex={activeTab === "remote" ? 0 : -1}
                onClick={() => setActiveTab("remote")}
                onKeyDown={(e) => handleTabKeyDown(e, "remote")}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors sm:text-sm ${
                  activeTab === "remote"
                    ? "border border-[#636b80] bg-[#191b24] text-[#f4f6fa]"
                    : "border border-transparent text-[#a8b0c2] hover:text-[#f4f6fa]"
                }`}
              >
                <Gamepad2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Remote</span>
              </button>

              <button
                ref={(el) => {
                  tabRefs.current.cast = el;
                }}
                type="button"
                role="tab"
                id="tab-cast"
                aria-selected={activeTab === "cast"}
                aria-controls="panel-cast"
                tabIndex={activeTab === "cast" ? 0 : -1}
                onClick={() => setActiveTab("cast")}
                onKeyDown={(e) => handleTabKeyDown(e, "cast")}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors sm:text-sm ${
                  activeTab === "cast"
                    ? "border border-[#636b80] bg-[#191b24] text-[#f4f6fa]"
                    : "border border-transparent text-[#a8b0c2] hover:text-[#f4f6fa]"
                }`}
              >
                <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Quick Cast</span>
              </button>

              <button
                ref={(el) => {
                  tabRefs.current.settings = el;
                }}
                type="button"
                role="tab"
                id="tab-settings"
                aria-selected={activeTab === "settings"}
                aria-controls="panel-settings"
                tabIndex={activeTab === "settings" ? 0 : -1}
                onClick={() => setActiveTab("settings")}
                onKeyDown={(e) => handleTabKeyDown(e, "settings")}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors sm:text-sm ${
                  activeTab === "settings"
                    ? "border border-[#636b80] bg-[#191b24] text-[#f4f6fa]"
                    : "border border-transparent text-[#a8b0c2] hover:text-[#f4f6fa]"
                }`}
              >
                <Settings2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Setelan</span>
              </button>
            </div>

            {/* Tab 1: Remote D-Pad & Volume & Text Input */}
            <div
              id="panel-remote"
              role="tabpanel"
              aria-labelledby="tab-remote"
              hidden={activeTab !== "remote"}
            >
              <TactileDPad
                onSendKey={(action, key) => void handleSendKey(action, key)}
                onSendText={(text) => void handleSendText(text)}
                onSearchYouTubeOnTv={(query) => void handleSearchYouTube(query)}
                onPlayVideoUrl={(url, title) => void handleLaunchUrl(url, title)}
                onManualSkipAd={() => void handleManualSkipAd()}
                disabled={channelState !== "connected"}
              />
            </div>

            {/* Tab 2: Quick Cast URL, App Launcher & Presets */}
            <div
              id="panel-cast"
              role="tabpanel"
              aria-labelledby="tab-cast"
              hidden={activeTab !== "cast"}
            >
              <QuickCastBar
                deviceId={device.id}
                ownerId={device.owner_id}
                initialShortcuts={initialShortcuts}
                onLaunchUrl={(url, label) => void handleLaunchUrl(url, label)}
                onLaunchApp={(pkg, label) => void handleLaunchApp(pkg, label)}
                disabled={channelState !== "connected"}
              />
            </div>

            {/* Tab 3: Settings (Rename, Auto-Skip, Resolution, ADB, Unpair) */}
            <div
              id="panel-settings"
              role="tabpanel"
              aria-labelledby="tab-settings"
              hidden={activeTab !== "settings"}
              className="space-y-6"
            >
              <form onSubmit={handleSaveName} className="space-y-3">
                <label
                  htmlFor="device-rename-input"
                  className="block text-sm font-medium text-[#f4f6fa]"
                >
                  Nama tampilan TV
                </label>
                <input
                  id="device-rename-input"
                  type="text"
                  maxLength={80}
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="ac-input"
                />
                <GlassButton
                  type="submit"
                  variant="secondary"
                  fullWidth
                  disabled={savingName || nameInput.trim() === device.name}
                >
                  {savingName ? "Menyimpan..." : "Simpan Nama TV"}
                </GlassButton>
              </form>

              <div className="space-y-2 border-t border-[#242836] pt-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <span
                      id="settings-auto-skip-label"
                      className="block text-sm font-medium text-[#f4f6fa]"
                    >
                      Auto-Skip Iklan YouTube
                    </span>
                    <p className="text-xs text-[#8e97ab]">
                      Berjalan lokal di TV via AccessibilityService.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveAutoSkip}
                    aria-labelledby="settings-auto-skip-label"
                    disabled={savingConfig}
                    onClick={() => void handleToggleAutoSkip()}
                    className={`relative inline-flex h-11 w-16 shrink-0 items-center rounded-xl border p-1 transition-colors ${
                      effectiveAutoSkip
                        ? "border-[#38bdf8] bg-[#38bdf8]/20"
                        : "border-[#636b80] bg-[#0c0d12]"
                    }`}
                  >
                    <span
                      className={`inline-block h-7 w-7 rounded-lg transition-transform ${
                        effectiveAutoSkip
                          ? "translate-x-6 bg-[#38bdf8]"
                          : "translate-x-0 bg-[#8e97ab]"
                      }`}
                    />
                  </button>
                </div>
              </div>

              <fieldset className="space-y-2.5 border-t border-[#242836] pt-5">
                <legend className="text-sm font-medium text-[#f4f6fa]">
                  Resolusi stream WebRTC
                </legend>
                <p className="text-xs text-[#8e97ab]">
                  480p hemat kuota lintas seluler; 720p lebih tajam untuk teks
                  menu TV.
                </p>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  {(["480p", "720p"] as const).map((option) => {
                    const active = device.preferred_resolution === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={active}
                        disabled={savingConfig}
                        onClick={() => void handleResolutionChange(option)}
                        className={`min-h-[48px] rounded-xl border px-3 py-2 text-left transition-colors ${
                          active
                            ? "border-[#38bdf8] bg-[#0c2230] text-[#f4f6fa]"
                            : "border-[#636b80] bg-[#191b24] text-[#a8b0c2] hover:border-[#838ca3] hover:text-[#f4f6fa]"
                        }`}
                      >
                        <span className="block font-mono text-sm font-semibold">
                          {option}
                        </span>
                        <span className="block text-xs text-[#8e97ab]">
                          {option === "480p"
                            ? "15 FPS · Hemat"
                            : "20 FPS · Tajam"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="space-y-2.5 border-t border-[#242836] pt-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#f4f6fa]">
                    Pembaruan Aplikasi TV (OTA)
                  </span>
                  <span className="font-mono text-[11px] text-[#8e97ab]">
                    TV: {presence.appVersion ? `v${presence.appVersion}` : "-"} ·
                    Terbaru: {latestRelease ? `v${latestRelease.latestVersion}` : "-"}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#8e97ab]">
                  Mulai v2.1.0, aplikasi TV dan HP memeriksa pembaruan otomatis
                  dan bisa langsung diupdate dalam 1 klik tanpa mengetik URL.
                </p>
                {presence.online && tvSupportsRemoteOta ? (
                  <GlassButton
                    variant="secondary"
                    fullWidth
                    disabled={channelState !== "connected" || sendingUpdate}
                    onClick={() => void handleTriggerTvUpdate()}
                  >
                    <Download className="h-4 w-4 shrink-0 text-[#38bdf8]" aria-hidden="true" />
                    <span>
                      {sendingUpdate
                        ? "Mengirim perintah update..."
                        : "Cek & Kirim Update ke TV"}
                    </span>
                  </GlassButton>
                ) : null}
              </div>

              <div className="space-y-2.5 border-t border-[#242836] pt-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#f4f6fa]">
                    Izin Rekam Layar Permanen (ADB)
                  </span>
                  <GlassButton
                    variant="ghost"
                    onClick={() => void handleCopyAdb()}
                    className="px-2.5 text-xs"
                  >
                    {copiedAdb ? (
                      <Check
                        className="h-3.5 w-3.5 text-[#34d399]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedAdb ? "Disalin" : "Salin"}</span>
                  </GlassButton>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-[#242836] bg-[#07070a] p-2.5 font-mono text-[11px] text-[#f4f6fa]">
                  <code>{ADB_COMMAND}</code>
                </pre>
                <p className="font-mono text-[11px] break-all text-[#8e97ab]">
                  ID Perangkat: {device.id}
                </p>
              </div>

              <div className="border-t border-[#242836] pt-5">
                <GlassButton
                  variant="danger"
                  fullWidth
                  onClick={() => setConfirmDeleteOpen(true)}
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Putuskan &amp; Hapus TV</span>
                </GlassButton>
              </div>
            </div>
          </GlassCard>
        </section>
      </div>

      {/* Delete confirmation native modal */}
      <dialog
        ref={deleteDialogRef}
        onClose={() => {
          if (deleteDialogRef.current) {
            deleteDialogRef.current.returnValue = "";
          }
          setConfirmDeleteOpen(false);
        }}
        aria-labelledby="remote-delete-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[#3a4052] bg-[#111218]/92 p-6 text-[#f4f6fa] backdrop-blur-md shadow-[0_16px_48px_rgba(0,0,0,0.65)]"
      >
        <h1
          id="remote-delete-title"
          className="text-lg font-semibold text-[#f4f6fa]"
        >
          Hapus {device.name}?
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#a8b0c2]">
          Perangkat ini beserta seluruh preset favoritnya akan dihapus dari akun
          Anda. TV Agent akan kembali ke layar pairing 6 digit secara otomatis.
        </p>

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <GlassButton
            variant="secondary"
            autoFocus
            onClick={() => deleteDialogRef.current?.close()}
            disabled={deleting}
          >
            Batal
          </GlassButton>
          <GlassButton
            variant="danger"
            onClick={() => void handleDeleteDevice()}
            disabled={deleting}
          >
            {deleting ? "Menghapus..." : "Hapus Perangkat"}
          </GlassButton>
        </div>
      </dialog>
    </div>
  );
}

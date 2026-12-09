"use client";

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type SyntheticEvent,
} from "react";
import {
  AlertCircle,
  Hand,
  Loader2,
  Maximize2,
  Play,
  RefreshCw,
  Square,
  Tv,
} from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import { StatusBadge } from "@/components/glass/StatusBadge";
import type { DeviceConnectionState } from "@/lib/devices/status";
import type { PreferredResolution } from "@/types/database";
import type { CommandTransport } from "@/hooks/useTVCommandChannel";
import type {
  StreamMetrics,
  StreamViewerState,
} from "@/hooks/useWebRTCViewer";

// 1x1 transparent GIF prevents Android WebView from painting its giant grey default Play poster
const TRANSPARENT_POSTER =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

let rippleSeq = 0;
function nextRippleId(): number {
  rippleSeq += 1;
  return rippleSeq;
}

interface VideoViewportProps {
  deviceName: string;
  connectionState: DeviceConnectionState;
  connectionLabel: string;
  tvOnline: boolean;
  screenReady: boolean;
  resolution: PreferredResolution;
  transport: CommandTransport;
  lastCommandLatencyMs: number | null;
  viewerState: StreamViewerState;
  remoteStream: MediaStream | null;
  fallbackFrameUrl?: string | null;
  iceStateLabel?: string | null;
  streamError: string | null;
  idleWarning: boolean;
  metrics: StreamMetrics;
  embedded?: boolean;
  onStartStream: () => void;
  onStopStream: () => void;
  onExtendIdle: () => void;
  onTapScreen?: (xRatio: number, yRatio: number) => void;
}

export function VideoViewport({
  deviceName,
  connectionState,
  connectionLabel,
  tvOnline,
  screenReady,
  resolution,
  transport,
  lastCommandLatencyMs,
  viewerState,
  remoteStream,
  fallbackFrameUrl = null,
  iceStateLabel = null,
  streamError,
  idleWarning,
  metrics,
  embedded = false,
  onStartStream,
  onStopStream,
  onExtendIdle,
  onTapScreen,
}: VideoViewportProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [decodedStream, setDecodedStream] = useState<MediaStream | null>(null);
  const [tapRipple, setTapRipple] = useState<{
    xPct: number;
    yPct: number;
    id: number;
  } | null>(null);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (remoteStream) {
      videoEl.srcObject = remoteStream;
      void videoEl.play().catch(() => {
        // Autoplay muted should succeed; retried again on loadedmetadata/canplay
      });
    } else {
      videoEl.srcObject = null;
    }
  }, [remoteStream]);

  function handleVideoReady(event: SyntheticEvent<HTMLVideoElement>) {
    const videoEl = event.currentTarget;
    if (videoEl.paused) {
      void videoEl.play().catch(() => {
        // Ignore transient play rejections
      });
    }
    if (remoteStream && videoEl.videoWidth > 0 && videoEl.readyState >= 2) {
      setDecodedStream(remoteStream);
    }
  }

  async function handleFullscreen() {
    const container = frameRef.current;
    if (!container) return;

    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (container.requestFullscreen) {
        await container.requestFullscreen();
      }
    } catch {
      // Fullscreen API unavailable in current browser context
    }
  }

  const hasWebRtcFrame = remoteStream !== null && decodedStream === remoteStream;
  const isRelayMode = fallbackFrameUrl !== null && !hasWebRtcFrame;
  const hasVisibleVisual = hasWebRtcFrame || isRelayMode;
  const isStreaming =
    viewerState === "streaming" && (remoteStream !== null || isRelayMode);
  const isBusy = viewerState === "requesting" || viewerState === "connecting";

  function handleVideoStageClick(event: MouseEvent<HTMLDivElement>) {
    if (!hasVisibleVisual || !onTapScreen) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const xRatio = Math.min(
      0.98,
      Math.max(0.02, (event.clientX - rect.left) / rect.width)
    );
    const yRatio = Math.min(
      0.98,
      Math.max(0.02, (event.clientY - rect.top) / rect.height)
    );

    const rippleId = nextRippleId();
    setTapRipple({ xPct: xRatio * 100, yPct: yRatio * 100, id: rippleId });
    window.setTimeout(() => {
      setTapRipple((prev) => (prev?.id === rippleId ? null : prev));
    }, 450);

    onTapScreen(xRatio, yRatio);
  }

  return (
    <div
      className={
        embedded
          ? "overflow-hidden bg-[#111218]"
          : "overflow-hidden rounded-2xl border border-[#242836] bg-[#111218]"
      }
    >
      {/* Compact top telemetry bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242836] bg-[#0c0d12] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge state={connectionState} label={connectionLabel} />
          <span className="font-mono text-[11px] text-[#8e97ab]">
            {transport === "datachannel" ? "DataChannel" : "Realtime"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px] text-[#a8b0c2]">
          {hasVisibleVisual && metrics.fps !== null ? (
            <span>{metrics.fps} FPS</span>
          ) : null}
          {hasWebRtcFrame && metrics.rttMs !== null ? (
            <span>{metrics.rttMs} ms</span>
          ) : lastCommandLatencyMs !== null ? (
            <span>{lastCommandLatencyMs} ms</span>
          ) : null}
          {hasVisibleVisual && metrics.routeType ? (
            <span className="rounded border border-[#242836] bg-[#111218] px-1.5 py-0.5 text-[#f4f6fa]">
              {metrics.routeType}
            </span>
          ) : (
            <span className="text-[#8e97ab]">{resolution}</span>
          )}
        </div>
      </div>

      {/* 16:9 Live video stage with direct Tap-to-Click support */}
      <div
        ref={frameRef}
        onClick={handleVideoStageClick}
        className={`relative aspect-video min-h-[196px] w-full overflow-hidden bg-[#07070a] sm:min-h-0 ${
          hasVisibleVisual && onTapScreen ? "cursor-crosshair select-none" : ""
        }`}
      >
        {/* Keep video mounted with opacity (not display:none) while stream attaches so Android WebView decodes frame #1 */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          poster={TRANSPARENT_POSTER}
          width={1280}
          height={720}
          onLoadedMetadata={handleVideoReady}
          onLoadedData={handleVideoReady}
          onCanPlay={handleVideoReady}
          onPlaying={handleVideoReady}
          onResize={handleVideoReady}
          aria-label={`Tampilan layar langsung ${deviceName}`}
          className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-200 ${
            hasWebRtcFrame ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        />

        {/* Automatic cross-network 4G/5G Relay visual layer when direct WebRTC is blocked by cellular CGNAT */}
        {isRelayMode && fallbackFrameUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={fallbackFrameUrl}
            alt={`Tampilan layar langsung ${deviceName} (Mode Relay)`}
            draggable={false}
            className="absolute inset-0 h-full w-full object-contain"
          />
        ) : null}

        {tapRipple ? (
          <span
            aria-hidden="true"
            style={{
              left: `${tapRipple.xPct}%`,
              top: `${tapRipple.yPct}%`,
            }}
            className="pointer-events-none absolute z-10 h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#38bdf8] bg-[#38bdf8]/25"
          />
        ) : null}

        {hasVisibleVisual && onTapScreen ? (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 inline-flex items-center gap-1.5 rounded-lg border border-[#242836] bg-[#07070a]/85 px-2.5 py-1 text-[11px] font-medium text-[#f4f6fa]">
            <Hand className="h-3.5 w-3.5 text-[#38bdf8]" aria-hidden="true" />
            <span>
              {isRelayMode
                ? "Mode Relay 4G/5G · Tap layar TV tetap aktif"
                : "Tap langsung pada layar TV untuk klik"}
            </span>
          </div>
        ) : null}

        {!hasVisibleVisual ? (
          <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-4 py-3 text-center">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#242836] bg-[#111218] text-[#38bdf8]">
              {isBusy || isStreaming || viewerState === "reconnecting" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Tv className="h-4 w-4" aria-hidden="true" />
              )}
            </div>

            <h2 className="mt-2 text-sm font-semibold text-[#f4f6fa]">
              {isBusy
                ? "Menghubungkan layar langsung TV..."
                : isStreaming
                ? "Menunggu frame pertama dari TV..."
                : viewerState === "reconnecting"
                ? "Menyambungkan ulang stream..."
                : tvOnline
                ? screenReady
                  ? "Layar TV siap ditampilkan di sini"
                  : "Mode Perintah Aktif (Izin Rekam Layar Belum Aktif)"
                : "Menunggu TV Agent tersambung"}
            </h2>

            <p className="mt-1 max-w-md text-xs leading-snug text-[#a8b0c2]">
              {isBusy || isStreaming || viewerState === "reconnecting"
                ? iceStateLabel ??
                  "Menyiapkan jalur video WebRTC lintas jaringan."
                : tvOnline
                ? screenReady
                  ? "Nyalakan Live View agar Anda bisa melihat layar TV sambil menekan tombol navigasi tepat di bawahnya."
                  : "Navigasi D-Pad, Pesan TV, Screen Time, dan Auto-Mute tetap aktif. Izinkan Rekam Layar di TV untuk melihat layar."
                : "Pastikan AuraCast TV Agent berjalan di Google TV Anda."}
            </p>

            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              {isBusy || isStreaming || viewerState === "reconnecting" ? (
                <GlassButton
                  variant="secondary"
                  onClick={onStopStream}
                  className="px-3.5 text-xs"
                >
                  <Square className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Batalkan</span>
                </GlassButton>
              ) : (
                <GlassButton
                  variant="primary"
                  onClick={onStartStream}
                  className="px-4 text-xs sm:text-sm"
                >
                  <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Mulai Live View ({resolution})</span>
                </GlassButton>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Idle auto-stop warning */}
      {idleWarning ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-[#8a6116] bg-[#241b0b] px-3.5 py-2 text-xs text-[#fcd34d]"
        >
          <span>Stream berhenti otomatis dalam 30 detik karena idle.</span>
          <GlassButton
            variant="secondary"
            onClick={onExtendIdle}
            className="px-3 text-xs"
          >
            Tetap Tonton
          </GlassButton>
        </div>
      ) : null}

      {/* Stream error alert */}
      {streamError ? (
        <div
          role="alert"
          className="flex items-start gap-2 border-t border-[#c93b5a] bg-[#261018] px-3.5 py-2.5 text-xs text-[#fda4af]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{streamError}</span>
        </div>
      ) : null}

      {/* Compact attached action bar (stream controls when active; slim 1-line note when idle) */}
      {isStreaming || isBusy || viewerState === "reconnecting" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242836] bg-[#0c0d12] px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <GlassButton
              variant="danger"
              onClick={onStopStream}
              className="px-3 text-xs"
            >
              <Square className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Stop Stream</span>
            </GlassButton>

            <GlassButton
              variant="secondary"
              onClick={onStartStream}
              className="px-3 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Refresh</span>
            </GlassButton>
          </div>

          {hasVisibleVisual ? (
            <GlassButton
              variant="secondary"
              onClick={() => void handleFullscreen()}
              aria-label="Tampilkan layar penuh"
              className="px-3 text-xs"
            >
              <Maximize2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Layar Penuh</span>
            </GlassButton>
          ) : null}
        </div>
      ) : (
        <div className="border-t border-[#242836] bg-[#0c0d12] px-3.5 py-2 text-center text-[11px] text-[#8e97ab] sm:text-left">
          DRM (Netflix/Vidio) tampil hitam, remote tetap aktif
        </div>
      )}
    </div>
  );
}

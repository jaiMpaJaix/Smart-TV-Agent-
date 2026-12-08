"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import {
  AlertCircle,
  Hand,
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
        // Autoplay muted should succeed; user can tap play if blocked
      });
    } else {
      videoEl.srcObject = null;
    }
  }, [remoteStream]);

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

  function handleVideoStageClick(event: MouseEvent<HTMLDivElement>) {
    if (!isStreaming || !onTapScreen) return;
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

    const rippleId = Date.now();
    setTapRipple({ xPct: xRatio * 100, yPct: yRatio * 100, id: rippleId });
    window.setTimeout(() => {
      setTapRipple((prev) => (prev?.id === rippleId ? null : prev));
    }, 450);

    onTapScreen(xRatio, yRatio);
  }

  const isStreaming = viewerState === "streaming" && remoteStream !== null;
  const isBusy = viewerState === "requesting" || viewerState === "connecting";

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
          {isStreaming && metrics.fps !== null ? (
            <span>{metrics.fps} FPS</span>
          ) : null}
          {isStreaming && metrics.rttMs !== null ? (
            <span>{metrics.rttMs} ms</span>
          ) : lastCommandLatencyMs !== null ? (
            <span>{lastCommandLatencyMs} ms</span>
          ) : null}
          {isStreaming && metrics.routeType ? (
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
        className={`relative aspect-video w-full bg-[#07070a] ${
          isStreaming && onTapScreen ? "cursor-crosshair select-none" : ""
        }`}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          width={1280}
          height={720}
          aria-label={`Tampilan layar langsung ${deviceName}`}
          className={`h-full w-full object-contain ${
            isStreaming ? "block" : "hidden"
          }`}
        />

        {tapRipple ? (
          <span
            aria-hidden="true"
            style={{
              left: `${tapRipple.xPct}%`,
              top: `${tapRipple.yPct}%`,
            }}
            className="pointer-events-none absolute h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#38bdf8] bg-[#38bdf8]/25"
          />
        ) : null}

        {isStreaming && onTapScreen ? (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-lg border border-[#242836] bg-[#07070a]/85 px-2.5 py-1 text-[11px] font-medium text-[#f4f6fa]">
            <Hand className="h-3.5 w-3.5 text-[#38bdf8]" aria-hidden="true" />
            <span>Tap langsung pada layar TV untuk klik</span>
          </div>
        ) : null}

        {!isStreaming ? (
          <div className="flex h-full w-full flex-col items-center justify-center px-4 py-4 text-center">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#242836] bg-[#111218] text-[#38bdf8]">
              <Tv className="h-5 w-5" aria-hidden="true" />
            </div>

            <h2 className="mt-2.5 text-sm font-semibold text-[#f4f6fa]">
              {isBusy
                ? "Menghubungkan layar langsung TV..."
                : viewerState === "reconnecting"
                ? "Menyambungkan ulang stream..."
                : tvOnline
                ? screenReady
                  ? "Layar TV siap ditampilkan di sini"
                  : "Mode Perintah Aktif (Izin Rekam Layar Belum Aktif)"
                : "Menunggu TV Agent tersambung"}
            </h2>

            <p className="mt-1 max-w-md text-xs leading-relaxed text-[#a8b0c2]">
              {isBusy
                ? "Menyiapkan jalur video WebRTC lintas jaringan."
                : tvOnline
                ? screenReady
                  ? "Nyalakan Live View agar Anda bisa melihat layar TV sambil menekan tombol navigasi tepat di bawahnya."
                  : "Navigasi D-Pad, Pesan TV, Screen Time, dan Auto-Mute tetap aktif. Izinkan Rekam Layar di TV untuk melihat layar."
                : "Pastikan AuraCast TV Agent berjalan di Google TV Anda."}
            </p>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              {isBusy ? (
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

      {/* Compact attached action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242836] bg-[#0c0d12] px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {isStreaming || isBusy || viewerState === "reconnecting" ? (
            <>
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
            </>
          ) : (
            <GlassButton
              variant="secondary"
              onClick={onStartStream}
              className="px-3 text-xs"
            >
              <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Nyalakan Live View</span>
            </GlassButton>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isStreaming ? (
            <GlassButton
              variant="secondary"
              onClick={() => void handleFullscreen()}
              aria-label="Tampilkan layar penuh"
              className="px-3 text-xs"
            >
              <Maximize2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Layar Penuh</span>
            </GlassButton>
          ) : (
            <span className="text-[11px] text-[#8e97ab]">
              DRM (Netflix/Vidio) tampil hitam, remote tetap aktif
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

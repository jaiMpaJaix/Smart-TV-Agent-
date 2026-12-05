"use client";

import { useEffect, useRef } from "react";
import {
  AlertCircle,
  Maximize2,
  Play,
  RefreshCw,
  Square,
  Tv,
} from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import { GlassCard } from "@/components/glass/GlassCard";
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
  onStartStream: () => void;
  onStopStream: () => void;
  onExtendIdle: () => void;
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
  onStartStream,
  onStopStream,
  onExtendIdle,
}: VideoViewportProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);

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

  const isStreaming = viewerState === "streaming" && remoteStream !== null;
  const isBusy = viewerState === "requesting" || viewerState === "connecting";

  return (
    <GlassCard variant="solid" className="overflow-hidden">
      {/* Top status & telemetry bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#242836] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusBadge state={connectionState} label={connectionLabel} />
          <span className="font-mono text-xs text-[#8e97ab]">
            {transport === "datachannel"
              ? "DataChannel"
              : "Realtime Headless"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-[#a8b0c2]">
          {isStreaming && metrics.fps !== null ? (
            <span>{metrics.fps} FPS</span>
          ) : null}
          {isStreaming && metrics.rttMs !== null ? (
            <span>{metrics.rttMs} ms</span>
          ) : lastCommandLatencyMs !== null ? (
            <span>ACK {lastCommandLatencyMs} ms</span>
          ) : null}
          {isStreaming && metrics.bitrateKbps !== null ? (
            <span>{metrics.bitrateKbps} kbps</span>
          ) : null}
          {isStreaming && metrics.routeType ? (
            <span className="rounded border border-[#242836] bg-[#0c0d12] px-1.5 py-0.5 text-[11px] text-[#f4f6fa]">
              {metrics.routeType}
            </span>
          ) : (
            <span className="text-[#8e97ab]">{resolution}</span>
          )}
        </div>
      </div>

      {/* 16:9 Live video stage (intrinsic aspect-video prevents CLS) */}
      <div
        ref={frameRef}
        className="relative aspect-video w-full bg-[#07070a]"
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

        {!isStreaming ? (
          <div className="flex h-full w-full flex-col items-center justify-center px-5 py-6 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[#242836] bg-[#111218] text-[#38bdf8]">
              <Tv className="h-6 w-6" aria-hidden="true" />
            </div>

            <h2 className="mt-3.5 text-sm font-semibold text-[#f4f6fa] sm:text-base">
              {isBusy
                ? "Menghubungkan stream layar TV..."
                : viewerState === "reconnecting"
                ? "Menyambungkan ulang stream..."
                : tvOnline
                ? screenReady
                  ? "Live View siap dinyalakan"
                  : "Mode Perintah Aktif (Tangkapan Layar Perlu Izin di TV)"
                : "Menunggu TV Agent tersambung"}
            </h2>

            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#a8b0c2] sm:text-sm">
              {isBusy
                ? "Mengirim sinyal WebRTC Offer/Answer lintas jaringan."
                : tvOnline
                ? screenReady
                  ? `Stream on-demand (${resolution}) hanya aktif saat dibutuhkan agar TV tetap dingin dan hemat kuota.`
                  : "Peluncur URL YouTube, Volume, D-Pad, dan Auto-Skip tetap berjalan normal. Izinkan Rekam Layar di layar TV jika ingin melihat tampilan layar."
                : "Pastikan aplikasi AuraCast terpasang dan berjalan di Google TV Anda. Perintah remote tetap dapat dikirim segera setelah TV online."}
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              {isBusy ? (
                <GlassButton variant="secondary" onClick={onStopStream}>
                  <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Batalkan</span>
                </GlassButton>
              ) : (
                <GlassButton variant="primary" onClick={onStartStream}>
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
          className="flex flex-wrap items-center justify-between gap-2 border-t border-[#8a6116] bg-[#241b0b] px-4 py-2.5 text-xs text-[#fcd34d]"
        >
          <span>
            Stream akan berhenti otomatis dalam 30 detik karena tidak ada
            aktivitas.
          </span>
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
          className="flex items-start gap-2.5 border-t border-[#c93b5a] bg-[#261018] px-4 py-3 text-xs text-[#fda4af]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{streamError}</span>
        </div>
      ) : null}

      {/* Bottom control bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#242836] bg-[#0c0d12] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {isStreaming || isBusy || viewerState === "reconnecting" ? (
            <>
              <GlassButton
                variant="danger"
                onClick={onStopStream}
                className="px-3 text-xs sm:text-sm"
              >
                <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Hentikan Stream</span>
              </GlassButton>

              <GlassButton
                variant="secondary"
                onClick={onStartStream}
                className="px-3 text-xs sm:text-sm"
              >
                <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Sambung Ulang</span>
              </GlassButton>
            </>
          ) : (
            <GlassButton
              variant="secondary"
              onClick={onStartStream}
              className="px-3 text-xs sm:text-sm"
            >
              <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Nyalakan Stream</span>
            </GlassButton>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isStreaming ? (
            <GlassButton
              variant="secondary"
              onClick={() => void handleFullscreen()}
              aria-label="Tampilkan layar penuh"
              className="px-3 text-xs sm:text-sm"
            >
              <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Layar Penuh</span>
            </GlassButton>
          ) : null}
        </div>
      </div>

      {/* DRM transparency note (PRD Section 7.4) */}
      <p className="border-t border-[#242836] bg-[#0b0c11] px-4 py-2 text-[11px] leading-relaxed text-[#8e97ab]">
        Catatan OS Android TV: konten berproteksi DRM (Netflix, Disney+, Vidio)
        tampil hitam pada mirror layar, tetapi seluruh tombol remote, volume,
        dan peluncur tautan tetap aktif.
      </p>
    </GlassCard>
  );
}

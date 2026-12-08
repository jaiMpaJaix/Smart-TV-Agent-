"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PreferredResolution } from "@/types/database";
import {
  QUALITY_PRESETS,
  type IceServerConfig,
  type SignalMessage,
} from "@/types/protocol";

export type StreamViewerState =
  | "idle"
  | "requesting"
  | "connecting"
  | "streaming"
  | "reconnecting"
  | "error";

export interface StreamMetrics {
  fps: number | null;
  rttMs: number | null;
  bitrateKbps: number | null;
  routeType: "P2P" | "TURN Relay" | null;
  turnConfigured: boolean;
}

interface UseWebRTCViewerOptions {
  resolution: PreferredResolution;
  sendSignal: (signal: Omit<SignalMessage, "sender">) => Promise<boolean>;
  registerSignalHandler: (
    handler: ((signal: SignalMessage) => void) | null
  ) => void;
  attachDataChannel: (dc: RTCDataChannel | null) => void;
}

const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // PRD F2: auto-stop after 5 minutes idle
const IDLE_WARNING_MS = 4.5 * 60 * 1000;
const OFFER_TIMEOUT_MS = 15_000;

export function useWebRTCViewer({
  resolution,
  sendSignal,
  registerSignalHandler,
  attachDataChannel,
}: UseWebRTCViewerOptions) {
  const [viewerState, setViewerState] = useState<StreamViewerState>("idle");
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [idleWarning, setIdleWarning] = useState(false);
  const [metrics, setMetrics] = useState<StreamMetrics>({
    fps: null,
    rttMs: null,
    bitrateKbps: null,
    routeType: null,
    turnConfigured: false,
  });

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const offerTimerRef = useRef<number | null>(null);
  const statsTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const idleWarnTimerRef = useRef<number | null>(null);
  const lastBytesRef = useRef<{ bytes: number; ts: number } | null>(null);
  const activeSessionRef = useRef<string | null>(null);
  const streamActiveRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (offerTimerRef.current !== null) {
      window.clearTimeout(offerTimerRef.current);
      offerTimerRef.current = null;
    }
    if (statsTimerRef.current !== null) {
      window.clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (idleWarnTimerRef.current !== null) {
      window.clearTimeout(idleWarnTimerRef.current);
      idleWarnTimerRef.current = null;
    }
  }, []);

  const teardownPeer = useCallback(() => {
    clearTimers();
    streamActiveRef.current = false;
    activeSessionRef.current = null;
    pendingIceRef.current = [];
    lastBytesRef.current = null;
    setIdleWarning(false);

    attachDataChannel(null);

    const pc = pcRef.current;
    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.oniceconnectionstatechange = null;
      pc.ondatachannel = null;
      pc.close();
      pcRef.current = null;
    }

    setRemoteStream((prev) => {
      prev?.getTracks().forEach((track) => track.stop());
      return null;
    });

    setMetrics((prev) => ({
      ...prev,
      fps: null,
      rttMs: null,
      bitrateKbps: null,
      routeType: null,
    }));
  }, [attachDataChannel, clearTimers]);

  const stopStream = useCallback(
    async (notifyTv: boolean = true) => {
      const wasActive = streamActiveRef.current || pcRef.current !== null;
      teardownPeer();
      setViewerState("idle");
      setStreamError(null);

      if (notifyTv && wasActive) {
        await sendSignal({ type: "STOP_STREAM" });
      }
    },
    [sendSignal, teardownPeer]
  );

  const resetIdleTimers = useCallback(() => {
    if (!streamActiveRef.current) return;

    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    if (idleWarnTimerRef.current !== null) {
      window.clearTimeout(idleWarnTimerRef.current);
    }

    setIdleWarning(false);

    idleWarnTimerRef.current = window.setTimeout(() => {
      setIdleWarning(true);
    }, IDLE_WARNING_MS);

    idleTimerRef.current = window.setTimeout(() => {
      void stopStream(true);
      setStreamError(
        "Stream dihentikan otomatis setelah 5 menit tidak ada aktivitas untuk menghemat kuota."
      );
    }, IDLE_TIMEOUT_MS);
  }, [stopStream]);

  const startStatsPolling = useCallback((pc: RTCPeerConnection) => {
    if (statsTimerRef.current !== null) {
      window.clearInterval(statsTimerRef.current);
    }

    statsTimerRef.current = window.setInterval(async () => {
      if (pc.connectionState === "closed") return;
      try {
        const report = await pc.getStats();
        let fps: number | null = null;
        let rttMs: number | null = null;
        let bitrateKbps: number | null = null;
        let routeType: "P2P" | "TURN Relay" | null = null;
        let selectedLocalId: string | null = null;
        const candidateTypes = new Map<string, string>();

        report.forEach((stat) => {
          if (stat.type === "inbound-rtp" && stat.kind === "video") {
            if (typeof stat.framesPerSecond === "number") {
              fps = Math.round(stat.framesPerSecond);
            }
            if (
              typeof stat.bytesReceived === "number" &&
              typeof stat.timestamp === "number"
            ) {
              const prev = lastBytesRef.current;
              if (prev && stat.timestamp > prev.ts) {
                const deltaBytes = stat.bytesReceived - prev.bytes;
                const deltaSec = (stat.timestamp - prev.ts) / 1000;
                if (deltaBytes >= 0 && deltaSec > 0) {
                  bitrateKbps = Math.round((deltaBytes * 8) / deltaSec / 1000);
                }
              }
              lastBytesRef.current = {
                bytes: stat.bytesReceived,
                ts: stat.timestamp,
              };
            }
          }

          if (stat.type === "candidate-pair" && stat.state === "succeeded") {
            if (stat.nominated || !selectedLocalId) {
              if (typeof stat.currentRoundTripTime === "number") {
                rttMs = Math.round(stat.currentRoundTripTime * 1000);
              }
              if (typeof stat.localCandidateId === "string") {
                selectedLocalId = stat.localCandidateId;
              }
            }
          }

          if (stat.type === "local-candidate" && typeof stat.id === "string") {
            if (typeof stat.candidateType === "string") {
              candidateTypes.set(stat.id, stat.candidateType);
            }
          }
        });

        if (selectedLocalId) {
          const cType = candidateTypes.get(selectedLocalId);
          if (cType === "relay") {
            routeType = "TURN Relay";
          } else if (cType) {
            routeType = "P2P";
          }
        }

        setMetrics((prev) => ({
          ...prev,
          fps,
          rttMs,
          bitrateKbps,
          routeType,
        }));
      } catch {
        // Ignore transient getStats error during teardown
      }
    }, 2000);
  }, []);

  const createPeerConnection = useCallback(
    async (sessionId: string): Promise<RTCPeerConnection> => {
      let iceServers: IceServerConfig[] = [
        { urls: "stun:stun.l.google.com:19302" },
      ];
      let turnConfigured = false;

      try {
        const res = await fetch("/api/ice-servers", { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as {
            iceServers?: IceServerConfig[];
            turnEnabled?: boolean;
          };
          if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
            iceServers = data.iceServers;
          }
          turnConfigured = Boolean(data.turnEnabled);
        }
      } catch {
        // Fall back to Google STUN
      }

      setMetrics((prev) => ({ ...prev, turnConfigured }));

      const pc = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 4,
      });
      pcRef.current = pc;

      pc.addTransceiver("video", { direction: "recvonly" });

      pc.ontrack = (event) => {
        const stream =
          event.streams[0] ?? new MediaStream([event.track]);
        setRemoteStream(stream);
        setViewerState("streaming");
        setStreamError(null);
        if (offerTimerRef.current !== null) {
          window.clearTimeout(offerTimerRef.current);
          offerTimerRef.current = null;
        }
        startStatsPolling(pc);
        resetIdleTimers();
      };

      pc.ondatachannel = (event) => {
        if (event.channel.label === "control") {
          attachDataChannel(event.channel);
        }
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        void sendSignal({
          type: "ICE_CANDIDATE",
          session_id: sessionId,
          payload: {
            candidate: {
              candidate: event.candidate.candidate,
              sdpMid: event.candidate.sdpMid,
              sdpMLineIndex: event.candidate.sdpMLineIndex,
            },
          },
        });
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === "connected" || state === "completed") {
          setViewerState("streaming");
          setStreamError(null);
        } else if (state === "disconnected") {
          setViewerState("reconnecting");
        } else if (state === "failed") {
          setViewerState("error");
          setStreamError(
            "Koneksi WebRTC gagal menembus jaringan. Pastikan TV aktif dan TURN sudah dikonfigurasi jika lintas seluler."
          );
        }
      };

      return pc;
    },
    [attachDataChannel, resetIdleTimers, sendSignal, startStatsPolling]
  );

  const startStream = useCallback(
    async (overrideResolution?: PreferredResolution) => {
      if (typeof RTCPeerConnection === "undefined") {
        setViewerState("error");
        setStreamError("Browser ini tidak mendukung WebRTC.");
        return;
      }

      teardownPeer();
      setStreamError(null);
      setViewerState("requesting");

      const targetResolution = overrideResolution ?? resolution;
      const quality = QUALITY_PRESETS[targetResolution];
      const sessionId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `sess_${Date.now()}`;

      activeSessionRef.current = sessionId;
      streamActiveRef.current = true;

      try {
        await createPeerConnection(sessionId);

        const sent = await sendSignal({
          type: "REQUEST_STREAM",
          session_id: sessionId,
          payload: { quality },
        });

        if (!sent) {
          teardownPeer();
          setViewerState("error");
          setStreamError(
            "Gagal mengirim sinyal REQUEST_STREAM. Periksa koneksi channel Realtime."
          );
          return;
        }

        offerTimerRef.current = window.setTimeout(() => {
          if (pcRef.current && !pcRef.current.remoteDescription) {
            teardownPeer();
            setViewerState("error");
            setStreamError(
              "TV tidak merespons permintaan stream dalam 15 detik. Pastikan aplikasi AuraCast di TV aktif dan izin Rekam Layar sudah diberikan."
            );
          }
        }, OFFER_TIMEOUT_MS);
      } catch {
        teardownPeer();
        setViewerState("error");
        setStreamError("Gagal menginisialisasi koneksi WebRTC.");
      }
    },
    [createPeerConnection, resolution, sendSignal, teardownPeer]
  );

  // Handle incoming WebRTC signaling messages from TV Agent
  useEffect(() => {
    registerSignalHandler((signal) => {
      if (signal.type === "STOP_STREAM") {
        void stopStream(false);
        return;
      }

      if (signal.type === "OFFER" && signal.payload?.sdp) {
        const sdp = signal.payload.sdp;
        const sessionId = signal.session_id ?? activeSessionRef.current ?? "";

        void (async () => {
          try {
            let pc = pcRef.current;
            if (!pc) {
              pc = await createPeerConnection(sessionId);
              streamActiveRef.current = true;
            }

            setViewerState("connecting");
            await pc.setRemoteDescription({ type: "offer", sdp });

            for (const queued of pendingIceRef.current) {
              await pc.addIceCandidate(queued);
            }
            pendingIceRef.current = [];

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            if (answer.sdp) {
              await sendSignal({
                type: "ANSWER",
                session_id: sessionId,
                payload: { sdp: answer.sdp },
              });
            }
          } catch {
            setViewerState("error");
            setStreamError(
              "Gagal menyelesaikan negosiasi WebRTC Offer/Answer dengan TV."
            );
          }
        })();
        return;
      }

      if (signal.type === "ICE_CANDIDATE" && signal.payload?.candidate) {
        const candidate: RTCIceCandidateInit = {
          candidate: signal.payload.candidate.candidate,
          sdpMid: signal.payload.candidate.sdpMid ?? undefined,
          sdpMLineIndex: signal.payload.candidate.sdpMLineIndex ?? undefined,
        };

        const pc = pcRef.current;
        if (!pc || !pc.remoteDescription) {
          pendingIceRef.current.push(candidate);
          return;
        }

        void pc.addIceCandidate(candidate).catch(() => {
          // Ignore late/invalid candidate during teardown
        });
      }
    });

    return () => {
      registerSignalHandler(null);
    };
  }, [createPeerConnection, registerSignalHandler, sendSignal, stopStream]);

  // Auto-stop when tab is closed or page hides (PRD F2)
  useEffect(() => {
    const handlePageHide = () => {
      if (streamActiveRef.current) {
        void sendSignal({ type: "STOP_STREAM" });
        teardownPeer();
      }
    };

    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      if (streamActiveRef.current) {
        void sendSignal({ type: "STOP_STREAM" });
      }
      teardownPeer();
    };
  }, [sendSignal, teardownPeer]);

  return {
    viewerState,
    remoteStream,
    streamError,
    idleWarning,
    metrics,
    startStream,
    stopStream,
    bumpActivity: resetIdleTimers,
  };
}

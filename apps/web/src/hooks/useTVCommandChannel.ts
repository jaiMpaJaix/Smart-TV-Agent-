"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import {
  createCommandId,
  getTvChannelName,
  type CommandAction,
  type SignalMessage,
  type TvCommandMessage,
  type TvEventMessage,
  type TvPresencePayload,
} from "@/types/protocol";

export type ChannelConnectionState =
  | "connecting"
  | "connected"
  | "error"
  | "closed";

export type CommandTransport = "datachannel" | "broadcast";

export interface TvLivePresence {
  online: boolean;
  screenReady: boolean;
  autoSkip: boolean | null;
  accessibilityReady: boolean | null;
  overlayReady: boolean | null;
  androidSdk: number | null;
  androidRelease: string | null;
  appVersion: string | null;
}

export interface SendCommandResult {
  ok: boolean;
  cmdId: string;
  transport: CommandTransport;
  error?: string;
}

type SignalHandler = (signal: SignalMessage) => void;

const MAX_EVENT_LOG = 15;

export function useTVCommandChannel(deviceId: string) {
  const [channelState, setChannelState] = useState<ChannelConnectionState>(() =>
    isSupabasePublicConfigured() ? "connecting" : "error"
  );
  const [presence, setPresence] = useState<TvLivePresence>({
    online: false,
    screenReady: false,
    autoSkip: null,
    accessibilityReady: null,
    overlayReady: null,
    androidSdk: null,
    androidRelease: null,
    appVersion: null,
  });
  const [dataChannelOpen, setDataChannelOpen] = useState(false);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [adsSkippedCount, setAdsSkippedCount] = useState(0);
  const [events, setEvents] = useState<TvEventMessage[]>([]);
  const [channelError, setChannelError] = useState<string | null>(() =>
    isSupabasePublicConfigured()
      ? null
      : "Konfigurasi Supabase belum tersedia."
  );

  const channelRef = useRef<RealtimeChannel | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const signalHandlerRef = useRef<SignalHandler | null>(null);
  const pendingTimestampsRef = useRef<Map<string, number>>(new Map());

  const handleIncomingTvEvent = useCallback((raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const evt = raw as Partial<TvEventMessage>;
    if (
      evt.type !== "CMD_ACK" &&
      evt.type !== "AD_SKIPPED" &&
      evt.type !== "PERMISSION_REQUIRED" &&
      evt.type !== "ERROR"
    ) {
      return;
    }

    const normalized: TvEventMessage = {
      type: evt.type,
      cmd_id: typeof evt.cmd_id === "string" ? evt.cmd_id : undefined,
      message:
        typeof evt.message === "string" && evt.message.trim()
          ? evt.message
          : evt.type,
      timestamp:
        typeof evt.timestamp === "number" ? evt.timestamp : Date.now(),
    };

    if (normalized.cmd_id) {
      const sentAt = pendingTimestampsRef.current.get(normalized.cmd_id);
      if (sentAt !== undefined) {
        pendingTimestampsRef.current.delete(normalized.cmd_id);
        setLastLatencyMs(Math.max(1, Date.now() - sentAt));
      }
    }

    if (normalized.type === "AD_SKIPPED") {
      setAdsSkippedCount((prev) => prev + 1);
    }

    setEvents((prev) => [normalized, ...prev].slice(0, MAX_EVENT_LOG));
  }, []);

  const syncPresenceFromChannel = useCallback((channel: RealtimeChannel) => {
    const state = channel.presenceState<TvPresencePayload>();
    let foundTv: TvPresencePayload | null = null;

    for (const entries of Object.values(state)) {
      for (const entry of entries) {
        if (entry && entry.role === "tv" && entry.online) {
          foundTv = entry;
          break;
        }
      }
      if (foundTv) break;
    }

    if (foundTv) {
      setPresence({
        online: true,
        screenReady: Boolean(foundTv.screen_ready),
        autoSkip:
          typeof foundTv.auto_skip === "boolean" ? foundTv.auto_skip : null,
        accessibilityReady:
          typeof foundTv.accessibility_ready === "boolean"
            ? foundTv.accessibility_ready
            : null,
        overlayReady:
          typeof foundTv.overlay_ready === "boolean"
            ? foundTv.overlay_ready
            : null,
        androidSdk:
          typeof foundTv.android_sdk === "number" ? foundTv.android_sdk : null,
        androidRelease:
          typeof foundTv.android_release === "string" &&
          foundTv.android_release.trim()
            ? foundTv.android_release.trim()
            : null,
        appVersion:
          typeof foundTv.app_version === "string" ? foundTv.app_version : null,
      });
    } else {
      setPresence((prev) => ({
        ...prev,
        online: false,
        screenReady: false,
      }));
    }
  }, []);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      return;
    }

    const presenceKey = `web-${Math.random().toString(36).slice(2, 10)}`;
    const channel = supabase.channel(getTvChannelName(deviceId), {
      config: {
        broadcast: { ack: true, self: false },
        presence: { key: presenceKey },
      },
    });

    channelRef.current = channel;

    channel
      .on("presence", { event: "sync" }, () => {
        syncPresenceFromChannel(channel);
      })
      .on("presence", { event: "join" }, () => {
        syncPresenceFromChannel(channel);
      })
      .on("presence", { event: "leave" }, () => {
        syncPresenceFromChannel(channel);
      })
      .on("broadcast", { event: "signal" }, ({ payload }) => {
        if (
          payload &&
          typeof payload === "object" &&
          (payload as SignalMessage).sender === "tv"
        ) {
          signalHandlerRef.current?.(payload as SignalMessage);
        }
      })
      .on("broadcast", { event: "tv_event" }, ({ payload }) => {
        handleIncomingTvEvent(payload);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setChannelState("connected");
          setChannelError(null);
          void channel.track({
            role: "web",
            online: true,
            joined_at: Date.now(),
          });
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setChannelState("error");
          setChannelError(
            "Koneksi channel Realtime terganggu. Mencoba menyambungkan ulang."
          );
        } else if (status === "CLOSED") {
          setChannelState("closed");
        }
      });

    return () => {
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [deviceId, handleIncomingTvEvent, syncPresenceFromChannel]);

  const registerSignalHandler = useCallback((handler: SignalHandler | null) => {
    signalHandlerRef.current = handler;
  }, []);

  const attachDataChannel = useCallback(
    (dc: RTCDataChannel | null) => {
      const prev = dataChannelRef.current;
      if (prev && prev !== dc) {
        prev.onopen = null;
        prev.onclose = null;
        prev.onmessage = null;
      }

      dataChannelRef.current = dc;

      if (!dc) {
        setDataChannelOpen(false);
        return;
      }

      setDataChannelOpen(dc.readyState === "open");

      dc.onopen = () => {
        setDataChannelOpen(true);
      };

      dc.onclose = () => {
        setDataChannelOpen(false);
      };

      dc.onmessage = (event) => {
        if (typeof event.data !== "string") return;
        try {
          const parsed: unknown = JSON.parse(event.data);
          handleIncomingTvEvent(parsed);
        } catch {
          // Ignore malformed DataChannel frame
        }
      };
    },
    [handleIncomingTvEvent]
  );

  const sendSignal = useCallback(
    async (signal: Omit<SignalMessage, "sender">): Promise<boolean> => {
      const channel = channelRef.current;
      if (!channel) return false;

      const fullSignal: SignalMessage = {
        ...signal,
        sender: "web",
      };

      const status = await channel.send({
        type: "broadcast",
        event: "signal",
        payload: fullSignal,
      });

      return status === "ok";
    },
    []
  );

  const sendCommand = useCallback(
    async (
      action: CommandAction,
      payload: TvCommandMessage["payload"]
    ): Promise<SendCommandResult> => {
      const cmdId = createCommandId();
      const command: TvCommandMessage = {
        id: cmdId,
        timestamp: Date.now(),
        action,
        payload,
      };

      // Keep map bounded in case TV is offline and doesn't ACK
      if (pendingTimestampsRef.current.size > 40) {
        const oldestKey = pendingTimestampsRef.current.keys().next().value;
        if (oldestKey) pendingTimestampsRef.current.delete(oldestKey);
      }
      pendingTimestampsRef.current.set(cmdId, command.timestamp);

      // Prefer low-latency WebRTC DataChannel when active
      const dc = dataChannelRef.current;
      if (dc && dc.readyState === "open") {
        try {
          dc.send(JSON.stringify(command));
          return { ok: true, cmdId, transport: "datachannel" };
        } catch {
          // Fall back to Supabase Realtime Broadcast
        }
      }

      // Headless fallback via Supabase Realtime Broadcast
      const channel = channelRef.current;
      if (!channel) {
        pendingTimestampsRef.current.delete(cmdId);
        return {
          ok: false,
          cmdId,
          transport: "broadcast",
          error: "Channel kontrol belum tersambung.",
        };
      }

      const sendStatus = await channel.send({
        type: "broadcast",
        event: "command",
        payload: command,
      });

      if (sendStatus !== "ok") {
        pendingTimestampsRef.current.delete(cmdId);
        return {
          ok: false,
          cmdId,
          transport: "broadcast",
          error: "Gagal mengirim perintah ke channel Realtime.",
        };
      }

      return { ok: true, cmdId, transport: "broadcast" };
    },
    []
  );

  const activeTransport: CommandTransport = dataChannelOpen
    ? "datachannel"
    : "broadcast";

  return {
    channelState,
    channelError,
    presence,
    activeTransport,
    dataChannelOpen,
    lastLatencyMs,
    adsSkippedCount,
    events,
    sendCommand,
    sendSignal,
    registerSignalHandler,
    attachDataChannel,
  };
}

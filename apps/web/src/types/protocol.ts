import type { PreferredResolution } from "@/types/database";

export const AURACAST_APP_VERSION = "4.2.1";

export type TvPresencePayload = {
  role: "tv";
  online: boolean;
  screen_ready: boolean;
  auto_skip: boolean;
  auto_mute_ads?: boolean;
  accessibility_ready?: boolean;
  overlay_ready?: boolean;
  tv_remote_paired?: boolean;
  tv_remote_connected?: boolean;
  android_sdk?: number;
  android_release?: string;
  app_version?: string;
  sleep_at_ms?: number;
  sleep_label?: string;
};

export type StreamQuality = {
  width: number;
  height: number;
  fps: number;
};

export const QUALITY_PRESETS: Record<PreferredResolution, StreamQuality> = {
  "480p": { width: 848, height: 480, fps: 15 },
  "720p": { width: 1280, height: 720, fps: 20 },
};

export type SignalType =
  | "REQUEST_STREAM"
  | "START_RELAY_FALLBACK"
  | "VIDEO_FRAME"
  | "STOP_STREAM"
  | "OFFER"
  | "ANSWER"
  | "ICE_CANDIDATE";

export type IceCandidatePayload = {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
};

export type SignalMessage = {
  type: SignalType;
  sender: "web" | "tv";
  session_id?: string;
  payload?: {
    sdp?: string;
    candidate?: IceCandidatePayload;
    quality?: StreamQuality;
    frame_jpeg?: string;
    width?: number;
    height?: number;
  };
};

export type CommandAction =
  | "DPAD"
  | "GLOBAL"
  | "VOLUME"
  | "MEDIA_KEY"
  | "LAUNCH_URL"
  | "LAUNCH_APP"
  | "SEARCH_YOUTUBE"
  | "SKIP_AD"
  | "TEXT_INPUT"
  | "TAP_SCREEN"
  | "SHOW_MESSAGE"
  | "SET_SCREEN_TIME"
  | "CANCEL_SCREEN_TIME"
  | "SLEEP_NOW"
  | "ATV_PAIR_START"
  | "ATV_PAIR_CONFIRM"
  | "DIAGNOSE"
  | "TRIGGER_UPDATE"
  | "CONFIG";

export type RemoteKey =
  | "UP"
  | "DOWN"
  | "LEFT"
  | "RIGHT"
  | "OK"
  | "BACK"
  | "HOME"
  | "RECENTS"
  | "VOL_UP"
  | "VOL_DOWN"
  | "MUTE"
  | "PLAY_PAUSE"
  | "REWIND"
  | "FAST_FORWARD"
  | "NEXT"
  | "PREVIOUS";

export type TvCommandMessage = {
  id: string;
  timestamp: number;
  action: CommandAction;
  payload: {
    key?: RemoteKey;
    url?: string;
    package_name?: string;
    text?: string;
    sender_name?: string;
    duration_seconds?: number;
    play_sound?: boolean;
    sleep_time?: string;
    trigger_at_ms?: number;
    x_ratio?: number;
    y_ratio?: number;
    auto_skip_enabled?: boolean;
    auto_mute_ads_enabled?: boolean;
    preferred_resolution?: PreferredResolution;
  };
};

export type TvEventType =
  | "CMD_ACK"
  | "AD_SKIPPED"
  | "AD_MUTED"
  | "AD_UNMUTED"
  | "SCREEN_TIME_TRIGGERED"
  | "PERMISSION_REQUIRED"
  | "ERROR";

export type TvEventMessage = {
  type: TvEventType;
  cmd_id?: string;
  message: string;
  timestamp: number;
};

export type IceServerConfig = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

export function createCommandId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `cmd_${crypto.randomUUID()}`;
  }
  return `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getTvChannelName(deviceId: string): string {
  return `tv-session:${deviceId}`;
}

export const POPULAR_TV_APPS: ReadonlyArray<{
  label: string;
  packageName: string;
  drmProtected: boolean;
}> = [
  {
    label: "YouTube TV",
    packageName: "com.google.android.youtube.tv",
    drmProtected: false,
  },
  {
    label: "SmartTube",
    packageName: "com.teamsmart.videomanager.tv",
    drmProtected: false,
  },
  {
    label: "Vidio",
    packageName: "com.vidio.android.tv",
    drmProtected: true,
  },
  {
    label: "Netflix",
    packageName: "com.netflix.ninja",
    drmProtected: true,
  },
];

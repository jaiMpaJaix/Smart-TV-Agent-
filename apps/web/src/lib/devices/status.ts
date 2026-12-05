import type { TvDevice } from "@/types/database";

export type DeviceConnectionState = "online" | "headless" | "offline";

export interface DeviceStatusMeta {
  state: DeviceConnectionState;
  label: string;
  detail: string;
}

const ONLINE_WINDOW_MS = 2 * 60 * 1000;

export function getDeviceStatus(
  device: Pick<TvDevice, "last_seen_at" | "is_screen_permission_granted">,
  nowMs: number = Date.now()
): DeviceStatusMeta {
  if (!device.last_seen_at) {
    return {
      state: "offline",
      label: "Belum terhubung",
      detail: "Menunggu TV Agent aktif dan mengirim heartbeat.",
    };
  }

  const lastSeenMs = Date.parse(device.last_seen_at);
  if (Number.isNaN(lastSeenMs) || nowMs - lastSeenMs > ONLINE_WINDOW_MS) {
    return {
      state: "offline",
      label: "Offline",
      detail: "TV tidak terdeteksi aktif dalam 2 menit terakhir.",
    };
  }

  if (device.is_screen_permission_granted) {
    return {
      state: "online",
      label: "Online & Siap Stream",
      detail: "Tangkapan layar dan kontrol perintah jarak jauh aktif.",
    };
  }

  return {
    state: "headless",
    label: "Mode Perintah Aktif",
    detail: "Perintah remote aktif. Izin tangkapan layar belum diberikan di TV.",
  };
}

export function formatRelativeSeen(
  isoDate: string | null,
  nowMs: number = Date.now()
): string {
  if (!isoDate) return "Belum pernah aktif";
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return "Waktu tidak diketahui";

  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 30) return "Baru saja";
  if (diffSec < 60) return `${diffSec} detik lalu`;

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;

  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} hari lalu`;
}

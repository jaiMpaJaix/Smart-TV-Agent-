import { Radio, Tv, WifiOff } from "lucide-react";
import type { DeviceConnectionState } from "@/lib/devices/status";

interface StatusBadgeProps {
  state: DeviceConnectionState;
  label: string;
}

const STATE_STYLES: Record<
  DeviceConnectionState,
  { container: string; dot: string }
> = {
  online: {
    container: "bg-[#0c211b] text-[#6ee7b7] border border-[#1d6f56]",
    dot: "bg-[#34d399]",
  },
  headless: {
    container: "bg-[#241b0b] text-[#fcd34d] border border-[#8a6116]",
    dot: "bg-[#fbbf24]",
  },
  offline: {
    container: "bg-[#261018] text-[#fda4af] border border-[#c93b5a]",
    dot: "bg-[#fb7185]",
  },
};

export function StatusBadge({ state, label }: StatusBadgeProps) {
  const styles = STATE_STYLES[state];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium leading-4 ${styles.container}`}
    >
      {state === "online" ? (
        <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : state === "headless" ? (
        <Tv className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}

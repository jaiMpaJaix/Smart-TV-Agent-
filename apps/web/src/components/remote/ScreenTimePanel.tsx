"use client";

import { useState, type FormEvent } from "react";
import { Clock, Moon, Power, XCircle } from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";

interface ScreenTimePanelProps {
  activeSleepLabel: string | null;
  activeSleepAtMs: number | null;
  onScheduleSleep: (sleepTimeLabel: string, triggerAtMs: number) => void;
  onCancelSleep: () => void;
  onSleepNow: () => void;
  disabled?: boolean;
}

const QUICK_TIMERS = [
  { label: "+15 mnt", minutes: 15 },
  { label: "+30 mnt", minutes: 30 },
  { label: "+1 jam", minutes: 60 },
  { label: "+2 jam", minutes: 120 },
] as const;

function computeNextClockTrigger(hhmm: string): number | null {
  const parts = hhmm.split(":");
  if (parts.length !== 2) return null;
  const hour = Number.parseInt(parts[0] ?? "", 10);
  const minute = Number.parseInt(parts[1] ?? "", 10);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;

  const target = new Date();
  target.setHours(hour, minute, 0, 0);
  if (target.getTime() <= Date.now() + 15_000) {
    target.setDate(target.getDate() + 1);
  }
  return target.getTime();
}

function computeQuickMinutesTrigger(minutes: number): number {
  return Date.now() + minutes * 60_000;
}

function formatClock(epochMs: number): string {
  const date = new Date(epochMs);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function ScreenTimePanel({
  activeSleepLabel,
  activeSleepAtMs,
  onScheduleSleep,
  onCancelSleep,
  onSleepNow,
  disabled = false,
}: ScreenTimePanelProps) {
  const [clockInput, setClockInput] = useState("21:00");

  function handleClockSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const triggerAtMs = computeNextClockTrigger(clockInput);
    if (!triggerAtMs) return;
    onScheduleSleep(clockInput, triggerAtMs);
  }

  function handleQuickMinutes(minutes: number) {
    const triggerAtMs = computeQuickMinutesTrigger(minutes);
    const label = formatClock(triggerAtMs);
    setClockInput(label);
    onScheduleSleep(label, triggerAtMs);
  }

  const hasActiveSchedule = Boolean(activeSleepLabel && activeSleepAtMs);

  return (
    <div className="space-y-4 border-t border-[#242836] pt-5">
      <div className="flex items-start gap-2.5">
        <Clock
          className="mt-0.5 h-5 w-5 shrink-0 text-[#fbbf24]"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold text-[#f4f6fa]">
            Screen Time (Jadwal Tidur TV)
          </h3>
          <p className="text-xs leading-relaxed text-[#8e97ab]">
            Atur jam tidur otomatis Google TV. TV akan menampilkan pengingat 2
            menit sebelumnya, lalu menghentikan video dan masuk mode tidur.
          </p>
        </div>
      </div>

      {hasActiveSchedule ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#8a6116] bg-[#241b0b] p-3.5 text-xs text-[#fcd34d]">
          <div className="flex items-center gap-2">
            <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Jadwal aktif: TV tidur otomatis pukul{" "}
              <strong className="font-mono text-[#fde68a]">
                {activeSleepLabel}
              </strong>
            </span>
          </div>
          <GlassButton
            variant="secondary"
            disabled={disabled}
            onClick={onCancelSleep}
            className="px-3 text-xs"
          >
            <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Batalkan</span>
          </GlassButton>
        </div>
      ) : null}

      <form onSubmit={handleClockSubmit} className="space-y-3">
        <div>
          <label
            htmlFor="screen-time-clock"
            className="block text-xs font-medium text-[#a8b0c2]"
          >
            Pilih jam TV mati / tidur (contoh: 21:00)
          </label>
          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
            <input
              id="screen-time-clock"
              type="time"
              required
              value={clockInput}
              onChange={(e) => setClockInput(e.target.value)}
              disabled={disabled}
              className="ac-input font-mono sm:w-40"
            />
            <GlassButton
              type="submit"
              variant="primary"
              disabled={disabled || !clockInput}
              className="flex-1 text-xs sm:text-sm"
            >
              <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Atur Tidur Pukul {clockInput}</span>
            </GlassButton>
          </div>
        </div>
      </form>

      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-[#8e97ab]">
          Atau pilih hitung mundur cepat:
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {QUICK_TIMERS.map((item) => (
            <GlassButton
              key={item.minutes}
              variant="secondary"
              disabled={disabled}
              onClick={() => handleQuickMinutes(item.minutes)}
              className="px-2 text-xs"
            >
              {item.label}
            </GlassButton>
          ))}
        </div>
      </div>

      <GlassButton
        variant="danger"
        fullWidth
        disabled={disabled}
        onClick={onSleepNow}
        className="text-xs sm:text-sm"
      >
        <Power className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Tidurkan / Matikan Layar TV Sekarang</span>
      </GlassButton>
    </div>
  );
}

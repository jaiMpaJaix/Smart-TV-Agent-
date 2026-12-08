"use client";

import { useState, type FormEvent } from "react";
import { MessageSquare, Send, Volume2, VolumeX } from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";

interface TvMessagePanelProps {
  onSendMessage: (options: {
    text: string;
    senderName: string;
    durationSeconds: number;
    playSound: boolean;
  }) => void;
  disabled?: boolean;
}

const QUICK_MESSAGES = [
  "Makan malam sudah siap!",
  "Sebentar lagi waktunya tidur ya.",
  "Tolong kecilkan suara TV sebentar.",
  "Ada tamu di depan rumah.",
] as const;

const DURATION_OPTIONS = [8, 15, 30] as const;

export function TvMessagePanel({
  onSendMessage,
  disabled = false,
}: TvMessagePanelProps) {
  const [senderName, setSenderName] = useState("Dari HP");
  const [messageText, setMessageText] = useState("");
  const [durationSeconds, setDurationSeconds] = useState<number>(12);
  const [playSound, setPlaySound] = useState(true);

  const trimmedMessage = messageText.trim();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmedMessage) return;

    onSendMessage({
      text: trimmedMessage,
      senderName: senderName.trim() || "AuraCast Remote",
      durationSeconds,
      playSound,
    });
    setMessageText("");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-start gap-2.5">
        <MessageSquare
          className="mt-0.5 h-5 w-5 shrink-0 text-[#38bdf8]"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold text-[#f4f6fa]">
            Kirim Pesan ke Layar TV
          </h3>
          <p className="text-xs leading-relaxed text-[#8e97ab]">
            Tampilkan notifikasi mengambang di pojok layar TV di atas YouTube
            atau film tanpa menghentikan tontonan.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <label
            htmlFor="tv-msg-sender"
            className="block text-xs font-medium text-[#a8b0c2]"
          >
            Nama pengirim
          </label>
          <input
            id="tv-msg-sender"
            type="text"
            maxLength={40}
            value={senderName}
            onChange={(e) => setSenderName(e.target.value)}
            placeholder="Misal: Ibu, Ayah, atau Ruang Makan"
            disabled={disabled}
            className="ac-input mt-1.5"
          />
        </div>

        <div>
          <label
            htmlFor="tv-msg-body"
            className="block text-xs font-medium text-[#a8b0c2]"
          >
            Isi pesan (maks. 280 karakter)
          </label>
          <textarea
            id="tv-msg-body"
            rows={3}
            maxLength={280}
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            placeholder="Tulis pesan untuk ditampilkan di layar TV..."
            disabled={disabled}
            className="ac-input mt-1.5 min-h-[84px] resize-y py-2.5"
          />
        </div>

        {/* 1-tap family quick templates */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-[#8e97ab]">
            Pesan cepat (tap untuk isi):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_MESSAGES.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={disabled}
                onClick={() => setMessageText(preset)}
                className="inline-flex min-h-[44px] items-center rounded-lg border border-[#242836] bg-[#0c0d12] px-3 text-left text-xs text-[#a8b0c2] transition-colors hover:border-[#636b80] hover:text-[#f4f6fa] disabled:opacity-50"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* Duration + Sound toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div
            role="group"
            aria-label="Durasi tampil pesan"
            className="flex items-center gap-1.5"
          >
            {DURATION_OPTIONS.map((sec) => {
              const active = durationSeconds === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDurationSeconds(sec)}
                  className={`inline-flex min-h-[44px] items-center rounded-lg border px-3 font-mono text-xs font-medium transition-colors ${
                    active
                      ? "border-[#38bdf8] bg-[#0c2230] text-[#f4f6fa]"
                      : "border-[#242836] bg-[#0c0d12] text-[#a8b0c2] hover:border-[#636b80]"
                  }`}
                >
                  {sec}d
                </button>
              );
            })}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={playSound}
            onClick={() => setPlaySound((prev) => !prev)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              playSound
                ? "border-[#1d6f56] bg-[#0c211b] text-[#6ee7b7]"
                : "border-[#242836] bg-[#0c0d12] text-[#a8b0c2]"
            }`}
          >
            {playSound ? (
              <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{playSound ? "Bunyi Aktif" : "Senyap"}</span>
          </button>
        </div>

        <GlassButton
          type="submit"
          variant="primary"
          fullWidth
          disabled={disabled || !trimmedMessage}
        >
          <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Tampilkan Pesan di Layar TV</span>
        </GlassButton>
      </div>
    </form>
  );
}

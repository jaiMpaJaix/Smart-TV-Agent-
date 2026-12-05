"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Home,
  Layers,
  Send,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import type { CommandAction, RemoteKey } from "@/types/protocol";

interface TactileDPadProps {
  onSendKey: (action: CommandAction, key: RemoteKey) => void;
  onSendText: (text: string) => void;
  disabled?: boolean;
}

export function TactileDPad({
  onSendKey,
  onSendText,
  disabled = false,
}: TactileDPadProps) {
  const [textInput, setTextInput] = useState("");

  function handleTextSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    onSendText(trimmed);
    setTextInput("");
  }

  return (
    <div className="space-y-6">
      {/* Tactile D-Pad (thumb-friendly >= 56px targets with clear gaps) */}
      <div className="flex flex-col items-center">
        <div
          role="group"
          aria-label="Navigasi D-Pad TV"
          className="grid grid-cols-3 gap-2.5"
        >
          <div aria-hidden="true" />
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSendKey("DPAD", "UP")}
            aria-label="Arah Atas"
            className="flex h-14 w-16 items-center justify-center rounded-xl border border-[#636b80] bg-[#191b24] text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533] active:bg-[#111218] disabled:opacity-50"
          >
            <ChevronUp className="h-6 w-6" aria-hidden="true" />
          </button>
          <div aria-hidden="true" />

          <button
            type="button"
            disabled={disabled}
            onClick={() => onSendKey("DPAD", "LEFT")}
            aria-label="Arah Kiri"
            className="flex h-14 w-16 items-center justify-center rounded-xl border border-[#636b80] bg-[#191b24] text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533] active:bg-[#111218] disabled:opacity-50"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onSendKey("DPAD", "OK")}
            aria-label="Pilih atau OK"
            className="flex h-14 w-16 items-center justify-center rounded-xl border border-[#38bdf8] bg-[#38bdf8] text-sm font-bold text-[#04131c] transition-colors hover:bg-[#5ccbff] active:bg-[#22acec] disabled:opacity-50"
          >
            OK
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onSendKey("DPAD", "RIGHT")}
            aria-label="Arah Kanan"
            className="flex h-14 w-16 items-center justify-center rounded-xl border border-[#636b80] bg-[#191b24] text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533] active:bg-[#111218] disabled:opacity-50"
          >
            <ChevronRight className="h-6 w-6" aria-hidden="true" />
          </button>

          <div aria-hidden="true" />
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSendKey("DPAD", "DOWN")}
            aria-label="Arah Bawah"
            className="flex h-14 w-16 items-center justify-center rounded-xl border border-[#636b80] bg-[#191b24] text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533] active:bg-[#111218] disabled:opacity-50"
          >
            <ChevronDown className="h-6 w-6" aria-hidden="true" />
          </button>
          <div aria-hidden="true" />
        </div>
      </div>

      {/* System Global Controls (Back / Home / Recents) */}
      <div
        role="group"
        aria-label="Tombol sistem Google TV"
        className="grid grid-cols-3 gap-2.5"
      >
        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => onSendKey("GLOBAL", "BACK")}
          className="flex-col gap-1 py-2.5 text-xs"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => onSendKey("GLOBAL", "HOME")}
          className="flex-col gap-1 py-2.5 text-xs"
        >
          <Home className="h-4 w-4" aria-hidden="true" />
          <span>Beranda</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => onSendKey("GLOBAL", "RECENTS")}
          className="flex-col gap-1 py-2.5 text-xs"
        >
          <Layers className="h-4 w-4" aria-hidden="true" />
          <span>Aplikasi</span>
        </GlassButton>
      </div>

      {/* Volume Controls */}
      <div
        role="group"
        aria-label="Kontrol volume TV"
        className="grid grid-cols-3 gap-2.5"
      >
        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => onSendKey("VOLUME", "VOL_DOWN")}
          aria-label="Kurangi volume TV"
          className="text-xs sm:text-sm"
        >
          <Volume1 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Vol -</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => onSendKey("VOLUME", "MUTE")}
          aria-label="Bisukan atau bunyikan suara TV"
          className="text-xs sm:text-sm"
        >
          <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Bisu</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => onSendKey("VOLUME", "VOL_UP")}
          aria-label="Naikkan volume TV"
          className="text-xs sm:text-sm"
        >
          <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Vol +</span>
        </GlassButton>
      </div>

      {/* Direct Text Injection into focused TV field */}
      <form
        onSubmit={handleTextSubmit}
        className="space-y-2 border-t border-[#242836] pt-5"
      >
        <label
          htmlFor="tv-text-input"
          className="block text-sm font-medium text-[#f4f6fa]"
        >
          Ketik teks ke kolom pencarian TV
        </label>
        <p className="text-xs text-[#8e97ab]">
          Teks dikirim langsung ke kotak input yang sedang aktif di layar TV.
        </p>
        <div className="flex gap-2 pt-1">
          <input
            id="tv-text-input"
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Contoh: pengajian terbaru"
            enterKeyHint="send"
            disabled={disabled}
            className="ac-input min-w-0 flex-1"
          />
          <GlassButton
            type="submit"
            variant="secondary"
            disabled={disabled || !textInput.trim()}
            aria-label="Kirim teks ke TV"
            className="shrink-0 px-3.5"
          >
            <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Kirim</span>
          </GlassButton>
        </div>
      </form>
    </div>
  );
}

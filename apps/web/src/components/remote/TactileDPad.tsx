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
  Search,
  Send,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import type { CommandAction, RemoteKey } from "@/types/protocol";

interface TactileDPadProps {
  onSendKey: (action: CommandAction, key: RemoteKey) => void;
  onSendText: (text: string) => void;
  onSearchYouTube: (query: string) => void;
  onManualSkipAd: () => void;
  disabled?: boolean;
}

function triggerHaptic() {
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.vibrate === "function"
  ) {
    try {
      navigator.vibrate(15);
    } catch {
      // Ignore unsupported browsers
    }
  }
}

export function TactileDPad({
  onSendKey,
  onSendText,
  onSearchYouTube,
  onManualSkipAd,
  disabled = false,
}: TactileDPadProps) {
  const [textInput, setTextInput] = useState("");
  const trimmedInput = textInput.trim();

  function pressKey(action: CommandAction, key: RemoteKey) {
    triggerHaptic();
    onSendKey(action, key);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmedInput) return;
    triggerHaptic();
    onSearchYouTube(trimmedInput);
    setTextInput("");
  }

  function handleInjectText() {
    if (!trimmedInput) return;
    triggerHaptic();
    onSendText(trimmedInput);
    setTextInput("");
  }

  function handleSkipAdClick() {
    triggerHaptic();
    onManualSkipAd();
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
            onClick={() => pressKey("DPAD", "UP")}
            aria-label="Arah Atas"
            className="flex h-14 w-16 items-center justify-center rounded-xl border border-[#636b80] bg-[#191b24] text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533] active:bg-[#111218] disabled:opacity-50"
          >
            <ChevronUp className="h-6 w-6" aria-hidden="true" />
          </button>
          <div aria-hidden="true" />

          <button
            type="button"
            disabled={disabled}
            onClick={() => pressKey("DPAD", "LEFT")}
            aria-label="Arah Kiri"
            className="flex h-14 w-16 items-center justify-center rounded-xl border border-[#636b80] bg-[#191b24] text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533] active:bg-[#111218] disabled:opacity-50"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => pressKey("DPAD", "OK")}
            aria-label="Pilih atau OK"
            className="flex h-14 w-16 items-center justify-center rounded-xl border border-[#38bdf8] bg-[#38bdf8] text-sm font-bold text-[#04131c] transition-colors hover:bg-[#5ccbff] active:bg-[#22acec] disabled:opacity-50"
          >
            OK
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => pressKey("DPAD", "RIGHT")}
            aria-label="Arah Kanan"
            className="flex h-14 w-16 items-center justify-center rounded-xl border border-[#636b80] bg-[#191b24] text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533] active:bg-[#111218] disabled:opacity-50"
          >
            <ChevronRight className="h-6 w-6" aria-hidden="true" />
          </button>

          <div aria-hidden="true" />
          <button
            type="button"
            disabled={disabled}
            onClick={() => pressKey("DPAD", "DOWN")}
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
          onClick={() => pressKey("GLOBAL", "BACK")}
          className="flex-col gap-1 py-2.5 text-xs"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => pressKey("GLOBAL", "HOME")}
          className="flex-col gap-1 py-2.5 text-xs"
        >
          <Home className="h-4 w-4" aria-hidden="true" />
          <span>Beranda</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => pressKey("GLOBAL", "RECENTS")}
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
          onClick={() => pressKey("VOLUME", "VOL_DOWN")}
          aria-label="Kurangi volume TV"
          className="text-xs sm:text-sm"
        >
          <Volume1 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Vol -</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => pressKey("VOLUME", "MUTE")}
          aria-label="Bisukan atau bunyikan suara TV"
          className="text-xs sm:text-sm"
        >
          <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Bisu</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => pressKey("VOLUME", "VOL_UP")}
          aria-label="Naikkan volume TV"
          className="text-xs sm:text-sm"
        >
          <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Vol +</span>
        </GlassButton>
      </div>

      {/* Manual YouTube Ad Skip trigger (works alongside background Auto-Skip) */}
      <GlassButton
        variant="secondary"
        fullWidth
        disabled={disabled}
        onClick={handleSkipAdClick}
        aria-label="Lewati iklan YouTube sekarang di TV"
        className="text-xs sm:text-sm"
      >
        <SkipForward className="h-4 w-4 shrink-0 text-[#38bdf8]" aria-hidden="true" />
        <span>Lewati Iklan YouTube Sekarang</span>
      </GlassButton>

      {/* YouTube TV Search & Direct Text Injection */}
      <form
        onSubmit={handleSearchSubmit}
        className="space-y-2.5 border-t border-[#242836] pt-5"
      >
        <label
          htmlFor="tv-text-input"
          className="block text-sm font-medium text-[#f4f6fa]"
        >
          Cari di YouTube TV atau ketik teks
        </label>
        <p className="text-xs leading-relaxed text-[#8e97ab]">
          Pilih Cari di YouTube TV untuk langsung membuka hasil pencarian di
          layar TV, atau Ketik ke Input TV saat kolom teks di TV sedang terbuka.
        </p>
        <input
          id="tv-text-input"
          type="text"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          placeholder="Contoh: pengajian terbaru"
          enterKeyHint="search"
          disabled={disabled}
          className="ac-input w-full"
        />
        <div className="grid grid-cols-1 gap-2 pt-0.5 sm:grid-cols-2">
          <GlassButton
            type="submit"
            variant="primary"
            fullWidth
            disabled={disabled || !trimmedInput}
            aria-label="Cari kata kunci langsung di YouTube TV"
            className="text-xs sm:text-sm"
          >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Cari di YouTube TV</span>
          </GlassButton>
          <GlassButton
            type="button"
            variant="secondary"
            fullWidth
            disabled={disabled || !trimmedInput}
            onClick={handleInjectText}
            aria-label="Ketik teks ke kolom input aktif di TV"
            className="text-xs sm:text-sm"
          >
            <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Ketik ke Input TV</span>
          </GlassButton>
        </div>
      </form>
    </div>
  );
}

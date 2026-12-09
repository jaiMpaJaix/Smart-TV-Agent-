"use client";

import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FastForward,
  Home,
  Layers,
  Loader2,
  Play,
  Rewind,
  Search,
  Send,
  SkipForward,
  Tv,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import type { YouTubeVideoResult } from "@/app/api/youtube/search/route";
import type { CommandAction, RemoteKey } from "@/types/protocol";

interface TactileDPadProps {
  onSendKey: (action: CommandAction, key: RemoteKey) => void;
  onSendText: (text: string) => void;
  onSearchYouTubeOnTv: (query: string) => void;
  onPlayVideoUrl: (url: string, title?: string) => void;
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
  onSearchYouTubeOnTv,
  onPlayVideoUrl,
  onManualSkipAd,
  disabled = false,
}: TactileDPadProps) {
  const [textInput, setTextInput] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<YouTubeVideoResult[]>([]);
  const [lastQuery, setLastQuery] = useState<string | null>(null);

  const trimmedInput = textInput.trim();

  function pressKey(action: CommandAction, key: RemoteKey) {
    triggerHaptic();
    onSendKey(action, key);
  }

  async function handleLiveYouTubeSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (trimmedInput.length < 2) {
      setSearchError("Ketik minimal 2 karakter untuk mencari video.");
      return;
    }

    triggerHaptic();
    setSearching(true);
    setSearchError(null);
    setLastQuery(trimmedInput);

    try {
      const res = await fetch(
        `/api/youtube/search?q=${encodeURIComponent(trimmedInput)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as {
        videos?: YouTubeVideoResult[];
        error?: string;
      };

      if (!res.ok) {
        setSearchError(data.error ?? "Gagal mencari video YouTube.");
        setSearchResults([]);
        return;
      }

      const items = Array.isArray(data.videos) ? data.videos : [];
      setSearchResults(items);
      if (items.length === 0) {
        setSearchError(
          "Video tidak ditemukan. Coba kata kunci lain atau tekan Cari di Layar TV."
        );
      }
    } catch {
      setSearchError(
        "Koneksi pencarian terganggu. Coba lagi atau gunakan Cari di Layar TV."
      );
    } finally {
      setSearching(false);
    }
  }

  function handleInjectText() {
    if (!trimmedInput) return;
    triggerHaptic();
    onSendText(trimmedInput);
    setTextInput("");
  }

  function handleSearchDirectlyOnTv() {
    if (!trimmedInput) return;
    triggerHaptic();
    onSearchYouTubeOnTv(trimmedInput);
  }

  function handleSkipAdClick() {
    triggerHaptic();
    onManualSkipAd();
  }

  function handleSelectVideo(video: YouTubeVideoResult) {
    triggerHaptic();
    onPlayVideoUrl(video.watchUrl, video.title);
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Tactile D-Pad (thumb-friendly >= 52px targets with clear gaps) */}
      <div className="flex flex-col items-center">
        <div
          role="group"
          aria-label="Navigasi D-Pad TV"
          className="grid grid-cols-3 gap-2 sm:gap-2.5"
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

      {/* Native Android Media Transport (works inside YouTube TV on ALL Android TV 10-14) */}
      <div
        role="group"
        aria-label="Kontrol pemutar media YouTube TV"
        className="grid grid-cols-4 gap-2"
      >
        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => pressKey("MEDIA_KEY", "REWIND")}
          aria-label="Mundur video"
          className="px-2 text-xs"
        >
          <Rewind className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">Mundur</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => pressKey("MEDIA_KEY", "PLAY_PAUSE")}
          aria-label="Putar atau jeda video"
          className="col-span-2 px-2 text-xs"
        >
          <Play className="h-4 w-4 shrink-0 text-[#38bdf8]" aria-hidden="true" />
          <span>Putar / Jeda</span>
        </GlassButton>

        <GlassButton
          variant="secondary"
          disabled={disabled}
          onClick={() => pressKey("MEDIA_KEY", "FAST_FORWARD")}
          aria-label="Maju cepat video"
          className="px-2 text-xs"
        >
          <FastForward className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">Maju</span>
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
        <SkipForward
          className="h-4 w-4 shrink-0 text-[#38bdf8]"
          aria-hidden="true"
        />
        <span>Lewati Iklan YouTube Sekarang</span>
      </GlassButton>

      {/* Live YouTube Search (tap result to play instantly on TV) + Direct TV Text Input */}
      <div className="space-y-3 border-t border-[#242836] pt-5">
        <form onSubmit={(e) => void handleLiveYouTubeSearch(e)} className="space-y-2.5">
          <label
            htmlFor="tv-text-input"
            className="block text-sm font-medium text-[#f4f6fa]"
          >
            Cari &amp; Putar Video YouTube di TV
          </label>
          <p className="text-xs leading-relaxed text-[#8e97ab]">
            Cari judul video di sini lalu tap hasilnya untuk langsung diputar di
            YouTube TV. Bisa juga kirim teks ke kolom pencarian TV.
          </p>

          <div className="flex gap-2">
            <input
              id="tv-text-input"
              type="text"
              value={textInput}
              onChange={(e) => {
                setTextInput(e.target.value);
                if (searchError) setSearchError(null);
              }}
              placeholder="Contoh: pengajian terbaru"
              enterKeyHint="search"
              className="ac-input min-w-0 flex-1"
            />
            <GlassButton
              type="submit"
              variant="primary"
              disabled={searching || trimmedInput.length < 2}
              aria-label="Cari video YouTube"
              className="shrink-0 px-3.5 text-xs sm:text-sm"
            >
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>Cari</span>
            </GlassButton>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <GlassButton
              type="button"
              variant="secondary"
              fullWidth
              disabled={disabled || !trimmedInput}
              onClick={handleInjectText}
              aria-label="Ketik teks ke kolom input aktif di TV"
              className="text-xs"
            >
              <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Ketik ke Input TV</span>
            </GlassButton>
            <GlassButton
              type="button"
              variant="secondary"
              fullWidth
              disabled={disabled || !trimmedInput}
              onClick={handleSearchDirectlyOnTv}
              aria-label="Buka pencarian langsung di layar TV"
              className="text-xs"
            >
              <Tv className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Cari di Layar TV</span>
            </GlassButton>
          </div>
        </form>

        {searchError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#8a6116] bg-[#241b0b] p-3 text-xs text-[#fcd34d]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{searchError}</span>
          </div>
        ) : null}

        {searchResults.length > 0 ? (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#a8b0c2]">
                Hasil untuk &ldquo;{lastQuery}&rdquo; (tap untuk putar di TV)
              </p>
              <button
                type="button"
                onClick={() => setSearchResults([])}
                className="inline-flex min-h-[44px] items-center rounded-lg px-2 text-xs text-[#8e97ab] hover:text-[#f4f6fa]"
              >
                Bersihkan
              </button>
            </div>

            <ul className="max-h-80 space-y-2 overflow-y-auto pr-0.5">
              {searchResults.map((video) => (
                <li key={video.videoId}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectVideo(video)}
                    className="flex w-full min-h-[68px] items-center gap-3 rounded-xl border border-[#242836] bg-[#0c0d12] p-2 text-left transition-colors hover:border-[#38bdf8] hover:bg-[#151822] disabled:opacity-50"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      width={96}
                      height={54}
                      loading="lazy"
                      decoding="async"
                      className="h-[54px] w-24 shrink-0 rounded-lg bg-[#191b24] object-cover"
                    />
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="line-clamp-2 block text-xs font-semibold leading-snug text-[#f4f6fa]">
                        {video.title}
                      </span>
                      <span className="block truncate text-[11px] text-[#8e97ab]">
                        {video.channel}
                        {video.duration ? ` · ${video.duration}` : ""}
                      </span>
                    </span>
                    <Play
                      className="h-4 w-4 shrink-0 text-[#38bdf8]"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

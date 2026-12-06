"use client";

import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  ExternalLink,
  Pencil,
  Play,
  Plus,
  Trash2,
  Tv,
} from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import { PresetManagerModal } from "@/components/presets/PresetManagerModal";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { QuickShortcut } from "@/types/database";
import { POPULAR_TV_APPS } from "@/types/protocol";

interface QuickCastBarProps {
  deviceId: string;
  ownerId: string;
  initialShortcuts: QuickShortcut[];
  onLaunchUrl: (url: string, label?: string) => void;
  onLaunchApp: (packageName: string, label?: string) => void;
  disabled?: boolean;
}

export function QuickCastBar({
  deviceId,
  ownerId,
  initialShortcuts,
  onLaunchUrl,
  onLaunchApp,
  disabled = false,
}: QuickCastBarProps) {
  const [urlInput, setUrlInput] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [shortcuts, setShortcuts] = useState<QuickShortcut[]>(initialShortcuts);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingShortcut, setEditingShortcut] = useState<QuickShortcut | null>(
    null
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [shortcutError, setShortcutError] = useState<string | null>(null);

  function handleUrlSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUrlError(null);

    const trimmed = urlInput.trim();
    if (!trimmed) {
      setUrlError("Tempel tautan YouTube atau media terlebih dahulu.");
      return;
    }

    // Extract the first URL automatically if user pasted a YouTube Share message with title text
    const extractedMatch = trimmed.match(/https?:\/\/[^\s]+/i);
    let normalized = extractedMatch ? extractedMatch[0] : trimmed;
    if (!/^https?:\/\//i.test(normalized)) {
      normalized = `https://${normalized}`;
    }

    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        setUrlError("Gunakan tautan dengan awalan https://.");
        return;
      }
      onLaunchUrl(parsed.toString());
      setUrlInput("");
    } catch {
      setUrlError(
        "Format URL tidak valid. Contoh: https://youtu.be/dQw4w9WgXcQ"
      );
    }
  }

  function handleOpenCreate() {
    setEditingShortcut(null);
    setModalOpen(true);
  }

  function handleOpenEdit(item: QuickShortcut) {
    setEditingShortcut(item);
    setModalOpen(true);
  }

  function handleSaved(saved: QuickShortcut, isEdit: boolean) {
    if (isEdit) {
      setShortcuts((prev) =>
        prev.map((item) => (item.id === saved.id ? saved : item))
      );
    } else {
      setShortcuts((prev) => [...prev, saved]);
    }
  }

  async function handleDeleteShortcut(item: QuickShortcut) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setShortcutError("Konfigurasi Supabase belum aktif.");
      return;
    }

    setDeletingId(item.id);
    setShortcutError(null);
    try {
      const { error } = await supabase
        .from("quick_shortcuts")
        .delete()
        .eq("id", item.id);

      if (error) {
        setShortcutError(`Gagal menghapus preset: ${error.message}`);
        return;
      }

      setShortcuts((prev) => prev.filter((s) => s.id !== item.id));
    } finally {
      setDeletingId(null);
    }
  }

  function handleTriggerShortcut(item: QuickShortcut) {
    if (item.category === "app") {
      onLaunchApp(item.target_url, item.title);
    } else {
      onLaunchUrl(item.target_url, item.title);
    }
  }

  const nextSortOrder =
    shortcuts.length > 0
      ? Math.max(...shortcuts.map((s) => s.sort_order)) + 1
      : 0;

  return (
    <div className="space-y-6">
      {/* Direct URL Launcher */}
      <form onSubmit={handleUrlSubmit} noValidate className="space-y-2.5">
        <label
          htmlFor="quick-cast-url"
          className="block text-sm font-medium text-[#f4f6fa]"
        >
          Putar tautan YouTube langsung di TV
        </label>
        <p className="text-xs text-[#8e97ab]">
          Tempel tautan video, saluran, atau playlist YouTube lalu klik Putar.
        </p>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="quick-cast-url"
            type="url"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              if (urlError) setUrlError(null);
            }}
            placeholder="https://youtu.be/..."
            enterKeyHint="go"
            disabled={disabled}
            className="ac-input min-w-0 flex-1"
          />
          <GlassButton
            type="submit"
            variant="primary"
            disabled={disabled}
            className="shrink-0"
          >
            <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Putar di TV</span>
          </GlassButton>
        </div>

        {urlError ? (
          <p
            role="alert"
            className="flex items-center gap-1.5 text-xs text-[#fb7185]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{urlError}</span>
          </p>
        ) : null}
      </form>

      {/* Quick App Launchers */}
      <div className="space-y-2.5 border-t border-[#242836] pt-5">
        <p className="text-sm font-medium text-[#f4f6fa]">
          Buka aplikasi TV cepat
        </p>
        <div className="grid grid-cols-2 gap-2">
          {POPULAR_TV_APPS.map((app) => (
            <GlassButton
              key={app.packageName}
              variant="secondary"
              disabled={disabled}
              onClick={() => onLaunchApp(app.packageName, app.label)}
              className="justify-start px-3 text-xs"
            >
              <Tv className="h-4 w-4 shrink-0 text-[#38bdf8]" aria-hidden="true" />
              <span className="truncate">{app.label}</span>
            </GlassButton>
          ))}
        </div>
      </div>

      {/* Saved Favorite Presets CRUD */}
      <div className="space-y-3 border-t border-[#242836] pt-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-medium text-[#f4f6fa]">
              Preset Tontonan Favorit
            </h3>
            <p className="text-xs text-[#8e97ab]">
              Satu klik untuk langsung memutar tontonan keluarga.
            </p>
          </div>
          <GlassButton
            variant="secondary"
            onClick={handleOpenCreate}
            className="shrink-0 px-3 text-xs"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tambah</span>
          </GlassButton>
        </div>

        {shortcutError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#c93b5a] bg-[#261018] p-3 text-xs text-[#fda4af]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{shortcutError}</span>
          </div>
        ) : null}

        {shortcuts.length === 0 ? (
          <div className="rounded-xl border border-[#242836] bg-[#0c0d12] p-4 text-xs leading-relaxed text-[#a8b0c2]">
            Belum ada preset tersimpan untuk TV ini. Tambahkan saluran YouTube
            atau playlist favorit keluarga agar dapat diputar dalam satu klik.
          </div>
        ) : (
          <ul className="space-y-2">
            {shortcuts.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#242836] bg-[#0c0d12] p-2.5"
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleTriggerShortcut(item)}
                  className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-left transition-colors hover:bg-[#191b24] disabled:opacity-50"
                >
                  <ExternalLink
                    className="h-4 w-4 shrink-0 text-[#38bdf8]"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[#f4f6fa]">
                      {item.title}
                    </span>
                    <span className="block truncate font-mono text-[11px] text-[#8e97ab]">
                      {item.category} · {item.target_url}
                    </span>
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(item)}
                    aria-label={`Ubah preset ${item.title}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#a8b0c2] hover:bg-[#191b24] hover:text-[#f4f6fa]"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => void handleDeleteShortcut(item)}
                    aria-label={`Hapus preset ${item.title}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#a8b0c2] hover:bg-[#261018] hover:text-[#fda4af] disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <PresetManagerModal
        key={editingShortcut?.id ?? (modalOpen ? "new-open" : "new-closed")}
        open={modalOpen}
        deviceId={deviceId}
        ownerId={ownerId}
        editingShortcut={editingShortcut}
        nextSortOrder={nextSortOrder}
        onClose={() => {
          setModalOpen(false);
          setEditingShortcut(null);
        }}
        onSaved={handleSaved}
      />
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, X } from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { QuickShortcut, ShortcutCategory } from "@/types/database";

interface PresetManagerModalProps {
  open: boolean;
  deviceId: string;
  ownerId: string;
  editingShortcut: QuickShortcut | null;
  nextSortOrder: number;
  onClose: () => void;
  onSaved: (shortcut: QuickShortcut, isEdit: boolean) => void;
}

export function PresetManagerModal({
  open,
  deviceId,
  ownerId,
  editingShortcut,
  nextSortOrder,
  onClose,
  onSaved,
}: PresetManagerModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [title, setTitle] = useState(editingShortcut?.title ?? "");
  const [targetUrl, setTargetUrl] = useState(editingShortcut?.target_url ?? "");
  const [category, setCategory] = useState<ShortcutCategory>(
    editingShortcut?.category ?? "youtube"
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = "";
    }
    setError(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback for Safari (without closedby="any")
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (event: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom
      );
    };

    const onDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const onUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const cleanTitle = title.trim();
    const cleanTarget = targetUrl.trim();

    if (!cleanTitle) {
      setError("Judul preset wajib diisi.");
      return;
    }

    if (!cleanTarget) {
      setError(
        category === "app"
          ? "Nama paket aplikasi Android wajib diisi."
          : "Tautan URL YouTube atau playlist wajib diisi."
      );
      return;
    }

    if (category !== "app") {
      try {
        const parsed = new URL(cleanTarget);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          setError("URL harus diawali https:// atau http://.");
          return;
        }
      } catch {
        setError("Format URL tidak valid. Pastikan diawali https://.");
        return;
      }
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Konfigurasi Supabase belum tersedia.");
      return;
    }

    setSaving(true);
    try {
      if (editingShortcut) {
        const { data, error: updateError } = await supabase
          .from("quick_shortcuts")
          .update({
            title: cleanTitle,
            target_url: cleanTarget,
            category,
          })
          .eq("id", editingShortcut.id)
          .select("*")
          .single();

        if (updateError || !data) {
          setError(
            updateError?.message ?? "Gagal memperbarui preset favorit."
          );
          return;
        }

        onSaved(data as QuickShortcut, true);
        dialogRef.current?.close();
      } else {
        const { data, error: insertError } = await supabase
          .from("quick_shortcuts")
          .insert({
            device_id: deviceId,
            owner_id: ownerId,
            title: cleanTitle,
            target_url: cleanTarget,
            category,
            sort_order: nextSortOrder,
          })
          .select("*")
          .single();

        if (insertError || !data) {
          setError(insertError?.message ?? "Gagal menambahkan preset favorit.");
          return;
        }

        onSaved(data as QuickShortcut, false);
        dialogRef.current?.close();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={handleClose}
      aria-labelledby="preset-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[#3a4052] bg-[#111218]/92 p-6 text-[#f4f6fa] backdrop-blur-md shadow-[0_16px_48px_rgba(0,0,0,0.65)]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#242836] pb-4">
        <div className="space-y-1">
          <h1
            id="preset-dialog-title"
            className="text-lg font-semibold text-[#f4f6fa]"
          >
            {editingShortcut ? "Ubah Preset Tontonan" : "Tambah Preset Favorit"}
          </h1>
          <p className="text-xs text-[#a8b0c2]">
            Putar saluran, playlist, atau aplikasi TV dalam satu klik.
          </p>
        </div>

        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Tutup dialog preset"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-transparent text-[#a8b0c2] hover:border-[#636b80] hover:bg-[#191b24] hover:text-[#f4f6fa]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-xl border border-[#c93b5a] bg-[#261018] p-3 text-xs text-[#fda4af]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
        <div>
          <label
            htmlFor="preset-title"
            className="block text-sm font-medium text-[#f4f6fa]"
          >
            Judul preset
          </label>
          <p className="mt-1 text-xs text-[#8e97ab]">
            Nama singkat agar mudah dikenali anggota keluarga.
          </p>
          <input
            id="preset-title"
            type="text"
            autoFocus
            required
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Contoh: Pengajian Pagi"
            className="ac-input mt-2"
          />
        </div>

        <div>
          <label
            htmlFor="preset-category"
            className="block text-sm font-medium text-[#f4f6fa]"
          >
            Jenis pintasan
          </label>
          <select
            id="preset-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ShortcutCategory)}
            className="ac-input mt-2"
          >
            <option value="youtube">Video / Saluran YouTube</option>
            <option value="playlist">Playlist YouTube</option>
            <option value="app">Aplikasi Android TV (Package Name)</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="preset-target"
            className="block text-sm font-medium text-[#f4f6fa]"
          >
            {category === "app" ? "Package name aplikasi TV" : "Tautan URL"}
          </label>
          <p className="mt-1 text-xs text-[#8e97ab]">
            {category === "app"
              ? "Contoh: com.google.android.youtube.tv"
              : "Tempel URL lengkap YouTube (youtu.be atau youtube.com)."}
          </p>
          <input
            id="preset-target"
            type={category === "app" ? "text" : "url"}
            required
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder={
              category === "app"
                ? "com.google.android.youtube.tv"
                : "https://www.youtube.com/watch?v=..."
            }
            className="ac-input mt-2 font-mono text-xs"
          />
        </div>

        <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
          <GlassButton
            variant="secondary"
            onClick={() => dialogRef.current?.close()}
            disabled={saving}
          >
            Batal
          </GlassButton>
          <GlassButton type="submit" variant="primary" disabled={saving}>
            {saving
              ? "Menyimpan..."
              : editingShortcut
              ? "Simpan Perubahan"
              : "Simpan Preset"}
          </GlassButton>
        </div>
      </form>
    </dialog>
  );
}

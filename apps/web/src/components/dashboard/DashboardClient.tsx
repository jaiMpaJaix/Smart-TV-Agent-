"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Tv,
} from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import { GlassCard } from "@/components/glass/GlassCard";
import { StatusBadge } from "@/components/glass/StatusBadge";
import { PairingDialog } from "@/components/pairing/PairingDialog";
import { VersionBadgeBox } from "@/components/version/VersionBadgeBox";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatRelativeSeen, getDeviceStatus } from "@/lib/devices/status";
import { TV_DEVICE_PUBLIC_COLUMNS, type TvDevice } from "@/types/database";

interface DashboardClientProps {
  initialDevices: TvDevice[];
  initialError: string | null;
  initialPairCode?: string;
  sharedUrl?: string | null;
}

export function DashboardClient({
  initialDevices,
  initialError,
  initialPairCode = "",
  sharedUrl = null,
}: DashboardClientProps) {
  const [devices, setDevices] = useState<TvDevice[]>(initialDevices);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [pairingOpen, setPairingOpen] = useState(Boolean(initialPairCode));
  const [deviceToDelete, setDeviceToDelete] = useState<TvDevice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;

    if (deviceToDelete) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [deviceToDelete]);

  const fetchDevices = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError(
        "Konfigurasi Supabase belum aktif. Periksa file apps/web/.env.local."
      );
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from("tv_devices")
        .select(TV_DEVICE_PUBLIC_COLUMNS)
        .order("created_at", { ascending: false });

      if (fetchError) {
        setError(
          `Gagal memuat perangkat TV: ${fetchError.message}`
        );
        return;
      }

      setDevices((data ?? []) as TvDevice[]);
    } catch {
      setError("Koneksi terputus saat memuat daftar perangkat TV.");
    } finally {
      setLoading(false);
    }
  }, []);

  function handleDevicePaired(newDevice: TvDevice) {
    setDevices((prev) => [
      newDevice,
      ...prev.filter((item) => item.id !== newDevice.id),
    ]);
    setStatusMessage(`${newDevice.name} berhasil ditambahkan ke akun Anda.`);
  }

  async function handleConfirmDelete() {
    if (!deviceToDelete) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Konfigurasi Supabase belum aktif.");
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      const { error: deleteError } = await supabase
        .from("tv_devices")
        .delete()
        .eq("id", deviceToDelete.id);

      if (deleteError) {
        setError(`Gagal menghapus ${deviceToDelete.name}: ${deleteError.message}`);
        return;
      }

      const removedName = deviceToDelete.name;
      setDevices((prev) => prev.filter((item) => item.id !== deviceToDelete.id));
      setDeviceToDelete(null);
      setStatusMessage(`Koneksi ke ${removedName} telah dihapus.`);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-5 border-b border-[#242836] pb-6 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <h1 className="text-[clamp(1.5rem,2.6vw,2.125rem)] font-bold tracking-tight text-[#f4f6fa]">
            Perangkat TV Anda
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[#a8b0c2] sm:text-base">
            Pilih Google TV untuk membuka remote dan pengaturan, atau hubungkan
            perangkat baru dengan kode pairing 6 karakter.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <GlassButton
            variant="secondary"
            onClick={() => void fetchDevices()}
            disabled={loading}
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
          </GlassButton>

          <GlassButton variant="primary" onClick={() => setPairingOpen(true)}>
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Hubungkan TV Baru</span>
          </GlassButton>
        </div>
      </section>

      <VersionBadgeBox compact />

      {sharedUrl ? (
        <GlassCard
          variant="solid"
          className="border-[#38bdf8] bg-[#0c1d28] p-4 sm:p-5"
        >
          <p className="text-sm font-semibold text-[#f4f6fa]">
            Tautan siap diputar di TV
          </p>
          <p className="mt-1 break-all font-mono text-xs text-[#a8b0c2]">
            {sharedUrl}
          </p>
          <p className="mt-2 text-xs text-[#a8b0c2]">
            Pilih salah satu perangkat TV di bawah ini untuk langsung memutar
            tautan tersebut.
          </p>
        </GlassCard>
      ) : null}

      {statusMessage ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-[#1d6f56] bg-[#0c211b] px-4 py-3 text-sm text-[#6ee7b7]"
        >
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-xs font-medium text-[#a7f3d0] hover:bg-[#133329]"
          >
            Tutup
          </button>
        </div>
      ) : null}

      {error ? (
        <GlassCard variant="solid" className="border-[#c93b5a] bg-[#261018] p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-[#fb7185]"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#fda4af]">
                  Gagal memuat daftar TV
                </h2>
                <p className="text-sm text-[#fecdd3]">{error}</p>
              </div>
            </div>
            <GlassButton
              variant="secondary"
              onClick={() => void fetchDevices()}
              disabled={loading}
              className="shrink-0"
            >
              Coba Muat Ulang
            </GlassButton>
          </div>
        </GlassCard>
      ) : null}

      {loading && devices.length === 0 ? (
        <GlassCard
          variant="solid"
          role="status"
          aria-live="polite"
          className="p-8 text-center"
        >
          <p className="text-sm font-medium text-[#f4f6fa]">
            Memuat daftar perangkat TV dari akun Anda...
          </p>
          <p className="mt-1 text-xs text-[#8e97ab]">
            Memverifikasi perangkat yang terikat dengan kebijakan Row Level
            Security.
          </p>
        </GlassCard>
      ) : null}

      {!loading && !error && devices.length === 0 ? (
        <GlassCard variant="solid" className="p-7 sm:p-10">
          <div className="max-w-xl space-y-4">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[#242836] bg-[#191b24] text-[#38bdf8]">
              <Tv className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-[#f4f6fa]">
                Belum ada Google TV yang terhubung
              </h2>
              <p className="text-sm leading-relaxed text-[#a8b0c2]">
                Buka aplikasi AuraCast di Google TV Anda untuk menampilkan kode
                pairing 6 karakter. Untuk pengujian Fase 1, Anda juga dapat
                membuat kode pairing simulasi langsung dari dialog pairing.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <GlassButton
                variant="primary"
                onClick={() => setPairingOpen(true)}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Hubungkan TV Pertama</span>
              </GlassButton>

              <Link
                href="/guide"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#636b80] bg-[#191b24] px-4 py-2.5 text-sm font-medium text-[#f4f6fa] transition-colors hover:border-[#838ca3] hover:bg-[#222533]"
              >
                <BookOpen
                  className="h-4 w-4 shrink-0 text-[#38bdf8]"
                  aria-hidden="true"
                />
                <span>Baca Panduan Pemasangan TV</span>
              </Link>
            </div>
          </div>
        </GlassCard>
      ) : null}

      {devices.length > 0 ? (
        <section aria-label="Daftar perangkat Google TV terhubung">
          <div className="mb-4 flex items-center justify-between text-xs text-[#8e97ab]">
            <span>
              Menampilkan {devices.length} perangkat milik akun ini
            </span>
            <span>Diproteksi RLS PostgreSQL</span>
          </div>

          <ul
            className={`grid grid-cols-1 gap-4 ${
              devices.length === 1
                ? "max-w-xl"
                : devices.length === 2
                ? "sm:grid-cols-2"
                : "sm:grid-cols-2 lg:grid-cols-3"
            }`}
          >
            {devices.map((device) => {
              const status = getDeviceStatus(device);

              return (
                <li key={device.id} className="min-w-0">
                  <GlassCard
                    variant="solid"
                    className="flex h-full flex-col justify-between p-5 transition-colors hover:border-[#3a4052]"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <h2 className="truncate text-base font-semibold text-[#f4f6fa]">
                            {device.name}
                          </h2>
                          <p className="truncate text-xs text-[#8e97ab]">
                            {device.device_model ?? "Google TV"}
                          </p>
                        </div>
                        <StatusBadge state={status.state} label={status.label} />
                      </div>

                      <dl className="grid grid-cols-2 gap-3 rounded-xl border border-[#242836] bg-[#0c0d12] p-3.5 text-xs">
                        <div>
                          <dt className="text-[#8e97ab]">Auto-Skip Iklan</dt>
                          <dd className="mt-1 font-medium text-[#f4f6fa]">
                            {device.auto_skip_enabled ? "Aktif" : "Nonaktif"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#8e97ab]">Resolusi Stream</dt>
                          <dd className="mt-1 font-mono font-medium text-[#f4f6fa]">
                            {device.preferred_resolution}
                          </dd>
                        </div>
                        <div className="col-span-2 border-t border-[#242836] pt-2.5">
                          <dt className="text-[#8e97ab]">Terakhir aktif</dt>
                          <dd className="mt-0.5 text-[#a8b0c2]">
                            {formatRelativeSeen(device.last_seen_at)}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="mt-5 flex items-center gap-2.5">
                      <Link
                        href={
                          sharedUrl
                            ? `/remote/${device.id}?cast_url=${encodeURIComponent(
                                sharedUrl
                              )}`
                            : `/remote/${device.id}`
                        }
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#38bdf8] bg-[#38bdf8] px-4 py-2.5 text-sm font-semibold text-[#04131c] transition-colors hover:bg-[#5ccbff] active:bg-[#22acec]"
                      >
                        <SlidersHorizontal
                          className="h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          {sharedUrl ? "Putar di TV Ini" : "Kelola & Remote"}
                        </span>
                      </Link>

                      <button
                        type="button"
                        onClick={() => setDeviceToDelete(device)}
                        aria-label={`Hapus perangkat ${device.name}`}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#636b80] bg-[#191b24] text-[#a8b0c2] transition-colors hover:border-[#fb7185] hover:bg-[#261018] hover:text-[#fda4af]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </GlassCard>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <PairingDialog
        open={pairingOpen}
        initialCode={initialPairCode}
        onClose={() => setPairingOpen(false)}
        onDevicePaired={handleDevicePaired}
      />

      <dialog
        ref={deleteDialogRef}
        onClose={() => {
          if (deleteDialogRef.current) {
            deleteDialogRef.current.returnValue = "";
          }
          setDeviceToDelete(null);
        }}
        aria-labelledby="delete-device-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[#3a4052] bg-[#111218]/92 p-6 text-[#f4f6fa] backdrop-blur-md shadow-[0_16px_48px_rgba(0,0,0,0.65)]"
      >
        <h1
          id="delete-device-title"
          className="text-lg font-semibold text-[#f4f6fa]"
        >
          Putuskan perangkat TV?
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#a8b0c2]">
          Perangkat{" "}
          <strong className="font-semibold text-[#f4f6fa]">
            {deviceToDelete?.name}
          </strong>{" "}
          beserta seluruh preset pintasannya akan dihapus dari akun Anda. Anda
          harus melakukan pairing ulang di layar TV jika ingin menghubungkannya
          kembali.
        </p>

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <GlassButton
            variant="secondary"
            autoFocus
            onClick={() => deleteDialogRef.current?.close()}
            disabled={deleting}
          >
            Batal
          </GlassButton>
          <GlassButton
            variant="danger"
            onClick={() => void handleConfirmDelete()}
            disabled={deleting}
          >
            {deleting ? "Menghapus..." : "Hapus Perangkat"}
          </GlassButton>
        </div>
      </dialog>
    </div>
  );
}

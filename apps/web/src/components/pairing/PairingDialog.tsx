"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  Check,
  Copy,
  RefreshCw,
  Tv,
  X,
} from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import type { TvDevice } from "@/types/database";

interface PairingDialogProps {
  open: boolean;
  initialCode?: string;
  onClose: () => void;
  onDevicePaired: (device: TvDevice) => void;
}

interface SimulatedSession {
  session_id: string;
  pairing_code: string;
  device_model: string;
  poll_token: string;
  expires_at: string;
}

interface PollingStatusResult {
  status: "PENDING" | "CLAIMED" | "EXPIRED";
  device_id?: string;
  device_name?: string;
  device_secret_token?: string;
  already_delivered?: boolean;
}

function formatCodeInput(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  if (cleaned.length > 3) {
    return `${cleaned.slice(0, 3)}-${cleaned.slice(3)}`;
  }
  return cleaned;
}

function formatRemainingTime(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(
    0,
    Math.floor((Date.parse(expiresAtIso) - nowMs) / 1000)
  );
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function PairingDialog({
  open,
  initialCode = "",
  onClose,
  onDevicePaired,
}: PairingDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  const [pairingCode, setPairingCode] = useState(() =>
    formatCodeInput(initialCode)
  );
  const [deviceName, setDeviceName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Real Fase 1 TV Agent simulator state (uses real /api/pairing/create + /api/pairing/status)
  const [simModel, setSimModel] = useState("Google TV (Simulasi Fase 1)");
  const [simCreating, setSimCreating] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simSession, setSimSession] = useState<SimulatedSession | null>(null);
  const [simStatus, setSimStatus] = useState<PollingStatusResult | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const handleClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = "";
    }
    setError(null);
    setSuccessMsg(null);
    onClose();
  }, [onClose]);

  // Sync open prop with native top-layer showModal()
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

  // Fallback light-dismiss for browsers without native closedby="any" (Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    let pressedOutside = false;

    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };

    const onPointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);

    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  // Countdown tick for active simulated pairing session
  useEffect(() => {
    if (!open || !simSession) return;
    if (simStatus?.status === "CLAIMED" || simStatus?.status === "EXPIRED") {
      return;
    }

    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [open, simSession, simStatus?.status]);

  // Real polling against GET /api/pairing/status while simulator session is PENDING
  useEffect(() => {
    if (!open || !simSession) return;
    if (simStatus?.status === "CLAIMED" || simStatus?.status === "EXPIRED") {
      return;
    }

    let cancelled = false;

    async function pollOnce() {
      if (!simSession || cancelled) return;
      try {
        const res = await fetch(
          `/api/pairing/status?session_id=${encodeURIComponent(
            simSession.session_id
          )}`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${simSession.poll_token}`,
            },
            cache: "no-store",
          }
        );

        if (!res.ok || cancelled) return;
        const data = (await res.json()) as PollingStatusResult;
        if (!cancelled) {
          setSimStatus(data);
        }
      } catch {
        // Keep current status on transient network hiccup
      }
    }

    const interval = window.setInterval(() => {
      void pollOnce();
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [open, simSession, simStatus?.status]);

  async function handleClaimSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const formatted = formatCodeInput(pairingCode);
    if (formatted.replace("-", "").length !== 6) {
      setError(
        "Masukkan kode pairing 6 karakter lengkap sesuai tampilan layar TV (contoh: A7K-92M)."
      );
      codeInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/pairing/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pairing_code: formatted,
          name: deviceName.trim() || undefined,
        }),
      });

      const payload = (await response.json()) as {
        device?: TvDevice;
        message?: string;
        error?: string;
      };

      if (!response.ok || !payload.device) {
        setError(payload.error ?? "Gagal menghubungkan perangkat TV.");
        return;
      }

      onDevicePaired(payload.device);
      setSuccessMsg(
        payload.message ?? `${payload.device.name} berhasil dihubungkan.`
      );
      setPairingCode("");
      setDeviceName("");

      // Trigger an immediate status poll if the user claimed their own simulated code
      if (simSession && simSession.pairing_code === formatted) {
        const statusRes = await fetch(
          `/api/pairing/status?session_id=${encodeURIComponent(
            simSession.session_id
          )}`,
          {
            headers: { Authorization: `Bearer ${simSession.poll_token}` },
            cache: "no-store",
          }
        );
        if (statusRes.ok) {
          const statusData = (await statusRes.json()) as PollingStatusResult;
          setSimStatus(statusData);
        }
      }
    } catch {
      setError("Koneksi ke server terputus. Periksa jaringan lalu coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateSimulatedSession() {
    setSimError(null);
    setSimStatus(null);
    setCopiedCode(false);
    setSimCreating(true);

    try {
      const response = await fetch("/api/pairing/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_model: simModel.trim() || "Google TV (Simulasi Fase 1)",
        }),
      });

      const payload = (await response.json()) as SimulatedSession & {
        error?: string;
      };

      if (!response.ok || !payload.session_id) {
        setSimError(payload.error ?? "Gagal membuat sesi pairing simulasi.");
        return;
      }

      setSimSession(payload);
      setSimStatus({ status: "PENDING" });
      setNowMs(Date.now());
    } catch {
      setSimError("Gagal menghubungi endpoint /api/pairing/create.");
    } finally {
      setSimCreating(false);
    }
  }

  async function handleCopySimulatedCode() {
    if (!simSession) return;
    try {
      await navigator.clipboard.writeText(simSession.pairing_code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Fallback: fill directly into claim field
    }
  }

  function handleApplySimulatedCode() {
    if (!simSession) return;
    setPairingCode(simSession.pairing_code);
    setError(null);
    codeInputRef.current?.focus();
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={handleClose}
      aria-labelledby="pairing-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-[#3a4052] bg-[#111218]/92 p-0 text-[#f4f6fa] backdrop-blur-md shadow-[0_16px_48px_rgba(0,0,0,0.65)]"
    >
      <div className="p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-[#242836] pb-4">
          <div className="space-y-1">
            <h1
              id="pairing-dialog-title"
              className="text-lg font-semibold text-[#f4f6fa]"
            >
              Hubungkan Google TV
            </h1>
            <p className="text-sm text-[#a8b0c2]">
              Masukkan kode pairing 6 karakter yang tampil di layar TV.
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Tutup dialog hubungkan TV"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-transparent text-[#a8b0c2] hover:border-[#636b80] hover:bg-[#191b24] hover:text-[#f4f6fa]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {error ? (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#c93b5a] bg-[#261018] p-3.5 text-sm text-[#fda4af]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        ) : null}

        {successMsg ? (
          <div
            role="status"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#1d6f56] bg-[#0c211b] p-3.5 text-sm text-[#6ee7b7]"
          >
            <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-medium">{successMsg}</p>
              <p className="text-xs text-[#a7f3d0]">
                Perangkat sudah muncul di daftar TV Anda.
              </p>
            </div>
          </div>
        ) : null}

        <form onSubmit={handleClaimSubmit} noValidate className="mt-5 space-y-5">
          <div>
            <label
              htmlFor="pairing-code-input"
              className="block text-sm font-medium text-[#f4f6fa]"
            >
              Kode pairing 6 karakter
            </label>
            <p
              id="pairing-code-hint"
              className="mt-1 text-xs text-[#8e97ab]"
            >
              Berlaku 5 menit sejak muncul di TV. Tanda hubung diisi otomatis.
            </p>
            <input
              ref={codeInputRef}
              id="pairing-code-input"
              name="pairing_code"
              type="text"
              autoFocus
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="next"
              maxLength={7}
              required
              value={pairingCode}
              onChange={(e) => setPairingCode(formatCodeInput(e.target.value))}
              aria-describedby="pairing-code-hint"
              placeholder="A7K-92M"
              className="ac-input mt-2 font-mono text-xl font-semibold tracking-[0.22em] uppercase"
            />
          </div>

          <div>
            <label
              htmlFor="pairing-device-name"
              className="block text-sm font-medium text-[#f4f6fa]"
            >
              Nama perangkat TV (opsional)
            </label>
            <p
              id="pairing-name-hint"
              className="mt-1 text-xs text-[#8e97ab]"
            >
              Gunakan nama ruangan agar mudah dibedakan saat memiliki lebih dari
              satu TV.
            </p>
            <input
              id="pairing-device-name"
              name="device_name"
              type="text"
              autoComplete="off"
              enterKeyHint="done"
              maxLength={80}
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              aria-describedby="pairing-name-hint"
              placeholder="Contoh: TV Ruang Tamu"
              className="ac-input mt-2"
            />
          </div>

          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <GlassButton
              variant="secondary"
              onClick={() => dialogRef.current?.close()}
            >
              Tutup
            </GlassButton>
            <GlassButton
              type="submit"
              variant="primary"
              disabled={submitting}
            >
              <Tv className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? "Menghubungkan..." : "Hubungkan TV Ini"}</span>
            </GlassButton>
          </div>
        </form>

        <details className="mt-6 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
          <summary className="flex min-h-[44px] items-center justify-between gap-2 text-sm font-medium text-[#f4f6fa]">
            <span>Simulasi TV Agent (Uji Pairing Fase 1)</span>
            <span className="shrink-0 text-xs font-normal text-[#8e97ab]">
              Endpoint real
            </span>
          </summary>

          <div className="mt-4 space-y-4 border-t border-[#242836] pt-4">
            <p className="break-words text-xs leading-relaxed text-[#a8b0c2]">
              Belum memasang aplikasi TV Agent? Buat sesi pairing nyata melalui{" "}
              <code className="break-all font-mono text-[#f4f6fa]">
                POST /api/pairing/create
              </code>{" "}
              lalu klaim kodenya pada formulir di atas untuk menguji alur penuh
              beserta polling{" "}
              <code className="break-all font-mono text-[#f4f6fa]">
                GET /api/pairing/status
              </code>
              .
            </p>

            <div>
              <label
                htmlFor="sim-device-model"
                className="block text-xs font-medium text-[#a8b0c2]"
              >
                Model TV simulasi
              </label>
              <input
                id="sim-device-model"
                type="text"
                maxLength={80}
                value={simModel}
                onChange={(e) => setSimModel(e.target.value)}
                className="ac-input mt-1.5 text-sm"
              />
            </div>

            <GlassButton
              variant="secondary"
              fullWidth
              onClick={handleCreateSimulatedSession}
              disabled={simCreating}
            >
              <RefreshCw
                className={`h-4 w-4 shrink-0 ${
                  simCreating ? "animate-spin" : ""
                }`}
                aria-hidden="true"
              />
              <span>
                {simCreating
                  ? "Membuat sesi pairing..."
                  : "Buat Kode Pairing Simulasi"}
              </span>
            </GlassButton>

            {simError ? (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#c93b5a] bg-[#261018] p-3 text-xs text-[#fda4af]"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{simError}</span>
              </p>
            ) : null}

            {simSession ? (
              <div className="space-y-3 rounded-xl border border-[#3a4052] bg-[#111218] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#8e97ab]">
                    Kode di layar TV simulasi
                  </span>
                  <span className="font-mono text-xs text-[#a8b0c2]">
                    {simStatus?.status === "CLAIMED"
                      ? "Status: CLAIMED"
                      : simStatus?.status === "EXPIRED"
                      ? "Status: EXPIRED"
                      : `Berlaku ${formatRemainingTime(
                          simSession.expires_at,
                          nowMs
                        )}`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-2xl font-bold tracking-[0.22em] text-[#f4f6fa]">
                    {simSession.pairing_code}
                  </span>

                  <div className="flex items-center gap-2">
                    <GlassButton
                      variant="ghost"
                      onClick={handleCopySimulatedCode}
                      aria-label="Salin kode pairing simulasi"
                      className="px-3 text-xs"
                    >
                      {copiedCode ? (
                        <Check className="h-4 w-4 text-[#34d399]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>{copiedCode ? "Disalin" : "Salin"}</span>
                    </GlassButton>

                    <GlassButton
                      variant="secondary"
                      onClick={handleApplySimulatedCode}
                      className="px-3 text-xs"
                    >
                      Isi ke Form
                    </GlassButton>
                  </div>
                </div>

                {simStatus?.status === "CLAIMED" ? (
                  <div className="rounded-lg border border-[#1d6f56] bg-[#0c211b] p-3 text-xs text-[#6ee7b7]">
                    <p className="font-semibold">
                      Handshake pairing selesai (device_secret_token diterima 1x).
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[#a7f3d0]">
                      device_id: {simStatus.device_id}
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </details>
      </div>
    </dialog>
  );
}

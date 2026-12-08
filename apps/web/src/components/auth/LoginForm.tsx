"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import { GlassCard } from "@/components/glass/GlassCard";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type AuthMode = "login" | "otp" | "register" | "reset";

interface LoginFormProps {
  supabaseConfigured: boolean;
  googleAuthEnabled: boolean;
  initialError?: string | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PRIMARY_MODES: ReadonlyArray<"login" | "otp" | "register"> = [
  "login",
  "otp",
  "register",
];

function evaluatePasswordStrength(pwd: string): {
  level: 0 | 1 | 2 | 3;
  label: string;
  colorClass: string;
} {
  if (!pwd) return { level: 0, label: "", colorClass: "bg-[#242836]" };
  let score = 0;
  if (pwd.length >= 8) score += 1;
  if (/[A-Za-z]/.test(pwd) && /\d/.test(pwd)) score += 1;
  if (pwd.length >= 12 || /[^A-Za-z0-9]/.test(pwd)) score += 1;

  if (score <= 1) {
    return { level: 1, label: "Lemah", colorClass: "bg-[#fb7185]" };
  }
  if (score === 2) {
    return { level: 2, label: "Cukup kuat", colorClass: "bg-[#fbbf24]" };
  }
  return { level: 3, label: "Sangat kuat", colorClass: "bg-[#34d399]" };
}

export function LoginForm({
  supabaseConfigured,
  googleAuthEnabled,
  initialError = null,
}: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [honeypot, setHoneypot] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [emailEdited, setEmailEdited] = useState(false);
  const [passwordEdited, setPasswordEdited] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(initialError);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(
    null
  );
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  const formOpenedAtRef = useRef<number>(0);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Record<"login" | "otp" | "register", HTMLButtonElement | null>>({
    login: null,
    otp: null,
    register: null,
  });

  useEffect(() => {
    formOpenedAtRef.current = Date.now();
  }, [mode]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const emailError =
    emailTouched && !EMAIL_PATTERN.test(email.trim())
      ? "Masukkan alamat email yang valid, misalnya nama@gmail.com."
      : null;

  const needsPassword = mode === "login" || mode === "register";
  const passwordError =
    needsPassword && passwordTouched
      ? password.length < 8
        ? "Kata sandi minimal 8 karakter."
        : mode === "register" &&
          (!/[A-Za-z]/.test(password) || !/\d/.test(password))
        ? "Kata sandi harus mengandung minimal 1 huruf dan 1 angka."
        : null
      : null;

  const passwordStrength =
    mode === "register" ? evaluatePasswordStrength(password) : null;

  function announce(message: string) {
    setLiveAnnouncement("");
    requestAnimationFrame(() => {
      setLiveAnnouncement(message);
    });
  }

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setFormError(null);
    setFormSuccess(null);
    setOtpCode("");
    setOtpSentTo(null);
    setEmailEdited(false);
    setPasswordEdited(false);
    setEmailTouched(false);
    setPasswordTouched(false);
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    current: "login" | "otp" | "register"
  ) {
    const idx = PRIMARY_MODES.indexOf(current);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = PRIMARY_MODES[(idx + 1) % PRIMARY_MODES.length] ?? "login";
      switchMode(next);
      tabRefs.current[next]?.focus();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prev =
        PRIMARY_MODES[(idx - 1 + PRIMARY_MODES.length) % PRIMARY_MODES.length] ??
        "login";
      switchMode(prev);
      tabRefs.current[prev]?.focus();
    }
  }

  async function handleResendVerification(targetEmail: string) {
    if (!targetEmail.trim() || resendCooldown > 0) return;

    setResending(true);
    setFormError(null);
    setFormSuccess(null);

    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail.trim() }),
      });

      const payload = (await response.json()) as {
        message?: string;
        error?: string;
      };

      if (!response.ok) {
        const msg = payload.error ?? "Gagal mengirim ulang email verifikasi.";
        setFormError(msg);
        announce(msg);
        return;
      }

      const msg =
        payload.message ??
        `Tautan verifikasi baru telah dikirim ke ${targetEmail.trim()}.`;
      setFormSuccess(msg);
      setResendCooldown(60);
      announce(msg);
    } catch {
      setFormError("Koneksi terputus saat mengirim ulang email verifikasi.");
    } finally {
      setResending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const trimmedEmail = email.trim();
    const isEmailValid = EMAIL_PATTERN.test(trimmedEmail);
    const isPasswordValid =
      !needsPassword ||
      (password.length >= 8 &&
        (mode === "login" ||
          (/[A-Za-z]/.test(password) && /\d/.test(password))));

    setEmailTouched(true);
    if (needsPassword) {
      setPasswordTouched(true);
    }

    if (!isEmailValid) {
      emailRef.current?.focus();
      announce("Alamat email tidak valid.");
      return;
    }

    if (!isPasswordValid) {
      passwordRef.current?.focus();
      announce(
        mode === "register"
          ? "Kata sandi minimal 8 karakter dengan kombinasi huruf dan angka."
          : "Kata sandi minimal 8 karakter."
      );
      return;
    }

    if (!supabaseConfigured) {
      const msg =
        "Konfigurasi Supabase belum tersedia di apps/web/.env.local. Isi NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY terlebih dahulu.";
      setFormError(msg);
      announce(msg);
      return;
    }

    setSubmitting(true);

    try {
      if (mode === "register") {
        const response = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: trimmedEmail,
            password,
            website: honeypot,
            form_opened_at: formOpenedAtRef.current,
          }),
        });

        const payload = (await response.json()) as {
          ok?: boolean;
          email?: string;
          requires_confirmation?: boolean;
          message?: string;
          error?: string;
        };

        if (!response.ok || !payload.ok) {
          const msg = payload.error ?? "Pendaftaran gagal diproses.";
          setFormError(msg);
          announce(msg);
          return;
        }

        if (payload.requires_confirmation) {
          const verifiedEmail = payload.email ?? trimmedEmail;
          setPendingVerifyEmail(verifiedEmail);
          setResendCooldown(60);
          setPassword("");
          const msg =
            payload.message ??
            `Tautan verifikasi dikirim ke ${verifiedEmail}. Buka kotak masuk email Anda sebelum masuk.`;
          setFormSuccess(msg);
          announce(msg);
        } else {
          announce("Akun aktif. Mengarahkan ke dashboard TV.");
          router.push("/dashboard");
          router.refresh();
        }
        return;
      }

      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        setFormError("Konfigurasi Supabase belum tersedia.");
        return;
      }

      // Modern Passwordless Login (Magic Link + 6-digit OTP Code)
      if (mode === "otp") {
        if (otpSentTo && otpCode.trim().length >= 6) {
          const { error } = await supabase.auth.verifyOtp({
            email: otpSentTo,
            token: otpCode.trim(),
            type: "email",
          });

          if (error) {
            const msg =
              "Kode OTP tidak valid atau sudah kedaluwarsa. Periksa email Anda atau kirim ulang kode baru.";
            setFormError(msg);
            announce(msg);
            return;
          }

          announce("Verifikasi OTP berhasil. Mengarahkan ke dashboard TV.");
          router.push("/dashboard");
          router.refresh();
          return;
        }

        const { error } = await supabase.auth.signInWithOtp({
          email: trimmedEmail,
          options: {
            shouldCreateUser: false,
            emailRedirectTo: `${window.location.origin}/auth/callback?next=/dashboard`,
          },
        });

        if (error) {
          const lower = error.message.toLowerCase();
          const msg =
            lower.includes("signups not allowed") ||
            lower.includes("user not found")
              ? "Email ini belum terdaftar di AuraCast. Pilih tab Daftar terlebih dahulu untuk membuat akun."
              : error.message;
          setFormError(msg);
          announce(msg);
          return;
        }

        setOtpSentTo(trimmedEmail);
        setResendCooldown(60);
        const msg = `Tautan masuk cepat dan kode 6 digit telah dikirim ke ${trimmedEmail}. Klik tautan di email atau ketik kodenya di bawah.`;
        setFormSuccess(msg);
        announce(msg);
        window.setTimeout(() => otpRef.current?.focus(), 100);
        return;
      }

      if (mode === "login") {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          const lower = error.message.toLowerCase();
          if (lower.includes("email not confirmed")) {
            setPendingVerifyEmail(trimmedEmail);
            const msg =
              "Email Anda belum diverifikasi. Klik tautan konfirmasi yang kami kirim ke kotak masuk email Anda terlebih dahulu.";
            setFormError(msg);
            announce(msg);
            return;
          }

          const msg =
            error.message === "Invalid login credentials"
              ? "Email atau kata sandi salah. Periksa kembali atau gunakan tab Tanpa Sandi."
              : error.message;
          setFormError(msg);
          announce(msg);
          return;
        }

        if (!data.user?.email_confirmed_at) {
          await supabase.auth.signOut();
          setPendingVerifyEmail(trimmedEmail);
          const msg =
            "Akun memerlukan email aktif terverifikasi. Buka kotak masuk email Anda dan klik tautan verifikasi.";
          setFormError(msg);
          announce(msg);
          return;
        }

        announce("Berhasil masuk. Mengarahkan ke dashboard TV.");
        router.push("/dashboard");
        router.refresh();
        return;
      }

      // Reset password
      const { error } = await supabase.auth.resetPasswordForEmail(
        trimmedEmail,
        {
          redirectTo: `${window.location.origin}/auth/callback?next=/dashboard`,
        }
      );

      if (error) {
        setFormError(error.message);
        announce(error.message);
        return;
      }

      const msg =
        "Tautan pengaturan ulang kata sandi telah dikirim jika email terdaftar.";
      setFormSuccess(msg);
      announce(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    setFormError(null);
    setFormSuccess(null);

    if (!googleAuthEnabled) {
      setFormError(
        "Login Google belum diaktifkan pada proyek Supabase ini. Gunakan tab Masuk atau Tanpa Sandi (OTP Email)."
      );
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      const msg =
        "Konfigurasi Supabase belum tersedia. Lengkapi apps/web/.env.local terlebih dahulu.";
      setFormError(msg);
      announce(msg);
      return;
    }

    setOauthLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=/dashboard`,
          queryParams: {
            prompt: "select_account",
          },
        },
      });

      if (error) {
        const lower = error.message.toLowerCase();
        const msg = lower.includes("provider is not enabled")
          ? "Login Google belum diaktifkan di Supabase Dashboard. Gunakan email aktif atau tab Tanpa Sandi."
          : error.message;
        setFormError(msg);
        announce(msg);
        setOauthLoading(false);
      }
    } catch {
      const msg =
        "Gagal memulai autentikasi Google. Periksa koneksi jaringan Anda.";
      setFormError(msg);
      announce(msg);
      setOauthLoading(false);
    }
  }

  const emailDescribedBy = emailError
    ? "auth-email-hint auth-email-error"
    : "auth-email-hint";

  const passwordDescribedBy =
    mode === "register"
      ? passwordError
        ? "auth-password-hint auth-password-error"
        : "auth-password-hint"
      : passwordError
      ? "auth-password-error"
      : undefined;

  return (
    <GlassCard variant="solid" className="w-full border-[#2e3446] p-6 sm:p-8">
      <div className="sr-live" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div className="mb-6 space-y-1.5">
        <h2 className="text-xl font-bold tracking-tight text-[#f4f6fa]">
          {mode === "login"
            ? "Masuk ke AuraCast"
            : mode === "otp"
            ? "Masuk Cepat Tanpa Sandi"
            : mode === "register"
            ? "Buat Akun AuraCast"
            : "Atur Ulang Kata Sandi"}
        </h2>
        <p className="text-xs leading-relaxed text-[#8e97ab]">
          {mode === "login"
            ? "Akses remote Google TV rumah Anda dari HP atau browser mana pun."
            : mode === "otp"
            ? "Kami kirim tautan klik-langsung dan kode 6 digit ke email terdaftar Anda."
            : mode === "register"
            ? "Gunakan email aktif untuk melindungi akun dari bot dan spam."
            : "Masukkan email akun Anda untuk menerima tautan reset sandi."}
        </p>
      </div>

      {!supabaseConfigured ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-3 rounded-xl border border-[#8a6116] bg-[#241b0b] p-4 text-sm text-[#fcd34d]"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Konfigurasi Supabase belum aktif</p>
            <p className="break-words text-xs leading-relaxed text-[#fde68a]">
              Isi{" "}
              <code className="break-all font-mono">
                NEXT_PUBLIC_SUPABASE_URL
              </code>{" "}
              dan{" "}
              <code className="break-all font-mono">
                NEXT_PUBLIC_SUPABASE_ANON_KEY
              </code>{" "}
              di <code className="break-all font-mono">apps/web/.env.local</code>.
            </p>
          </div>
        </div>
      ) : null}

      {mode !== "reset" ? (
        <div
          role="tablist"
          aria-label="Mode autentikasi akun"
          className="mb-6 grid grid-cols-3 gap-1 rounded-xl border border-[#242836] bg-[#0b0c11] p-1"
        >
          {(
            [
              { id: "login", label: "Masuk" },
              { id: "otp", label: "Tanpa Sandi" },
              { id: "register", label: "Daftar" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={mode === tab.id}
              aria-controls="panel-auth-form"
              tabIndex={mode === tab.id ? 0 : -1}
              onClick={() => switchMode(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, tab.id)}
              className={`min-h-[44px] rounded-lg px-2 text-xs font-semibold transition-colors sm:text-sm ${
                mode === tab.id
                  ? "border border-[#636b80] bg-[#191b24] text-[#f4f6fa]"
                  : "border border-transparent text-[#a8b0c2] hover:text-[#f4f6fa]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="mb-6 flex items-center justify-between gap-3 border-b border-[#242836] pb-4">
          <div className="flex items-center gap-2 text-[#f4f6fa]">
            <KeyRound className="h-4 w-4 text-[#38bdf8]" aria-hidden="true" />
            <span className="text-sm font-semibold">Reset Kata Sandi</span>
          </div>
          <button
            type="button"
            onClick={() => switchMode("login")}
            className="min-h-[44px] rounded-lg px-2 text-xs font-medium text-[#38bdf8] hover:underline sm:text-sm"
          >
            Kembali masuk
          </button>
        </div>
      )}

      {formError ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#c93b5a] bg-[#261018] p-3.5 text-sm text-[#fda4af]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1 break-words">{formError}</p>
        </div>
      ) : null}

      {formSuccess ? (
        <div
          role="status"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#1d6f56] bg-[#0c211b] p-3.5 text-sm text-[#6ee7b7]"
        >
          <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">{formSuccess}</span>
        </div>
      ) : null}

      {pendingVerifyEmail ? (
        <div className="mb-5 space-y-3 rounded-xl border border-[#3a4052] bg-[#0c0d12] p-4">
          <div className="flex items-start gap-2.5">
            <MailCheck
              className="mt-0.5 h-5 w-5 shrink-0 text-[#38bdf8]"
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-1 text-xs leading-relaxed text-[#a8b0c2]">
              <p className="font-semibold text-[#f4f6fa]">
                Verifikasi email aktif diperlukan
              </p>
              <p className="break-words">
                Buka kotak masuk atau folder Spam pada{" "}
                <strong className="font-mono text-[#f4f6fa]">
                  {pendingVerifyEmail}
                </strong>{" "}
                lalu klik tautan konfirmasi sebelum masuk ke Dashboard.
              </p>
            </div>
          </div>

          <GlassButton
            variant="secondary"
            fullWidth
            disabled={resending || resendCooldown > 0}
            onClick={() => void handleResendVerification(pendingVerifyEmail)}
            className="text-xs"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 ${
                resending ? "animate-spin" : ""
              }`}
              aria-hidden="true"
            />
            <span>
              {resending
                ? "Mengirim ulang..."
                : resendCooldown > 0
                ? `Kirim ulang dalam ${resendCooldown} detik`
                : "Kirim Ulang Tautan Verifikasi"}
            </span>
          </GlassButton>
        </div>
      ) : null}

      <div
        id="panel-auth-form"
        role={mode === "reset" ? undefined : "tabpanel"}
        aria-labelledby={mode === "reset" ? undefined : `tab-${mode}`}
      >
        <form
          key={mode}
          onSubmit={handleSubmit}
          noValidate
          className="space-y-5"
        >
          {/* Hidden anti-bot honeypot field */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
          >
            <label htmlFor="auth-website">Website</label>
            <input
              id="auth-website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="auth-email"
              className="block text-sm font-medium text-[#f4f6fa]"
            >
              Alamat email aktif
            </label>
            <p id="auth-email-hint" className="mt-1 text-xs text-[#8e97ab]">
              {mode === "register"
                ? "Wajib email asli aktif (email fiktif/disposable ditolak otomatis)."
                : mode === "otp"
                ? "Masukkan email akun AuraCast Anda untuk menerima kode masuk cepat."
                : "Contoh: nama@gmail.com"}
            </p>
            <input
              ref={emailRef}
              id="auth-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              enterKeyHint={needsPassword ? "next" : "done"}
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setEmailEdited(true);
              }}
              onBlur={() => {
                if (emailEdited) {
                  setEmailTouched(true);
                }
              }}
              onInvalid={() => setEmailTouched(true)}
              aria-invalid={emailError ? "true" : "false"}
              aria-describedby={emailDescribedBy}
              placeholder="nama@gmail.com"
              className={`ac-input mt-2 ${
                emailError ? "user-invalid-fallback" : ""
              }`}
            />
            {emailError ? (
              <p
                id="auth-email-error"
                className="mt-1.5 flex items-center gap-1.5 text-xs text-[#fb7185]"
              >
                <AlertCircle
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{emailError}</span>
              </p>
            ) : null}
          </div>

          {mode === "otp" && otpSentTo ? (
            <div className="space-y-2 rounded-xl border border-[#38bdf8]/40 bg-[#0c1d28] p-4">
              <label
                htmlFor="auth-otp-code"
                className="block text-sm font-medium text-[#f4f6fa]"
              >
                Kode Masuk 6 Digit dari Email
              </label>
              <p className="text-xs text-[#a8b0c2]">
                Ketik kode dari email Anda, atau langsung klik tombol tautan
                masuk di dalam email.
              </p>
              <input
                ref={otpRef}
                id="auth-otp-code"
                name="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                value={otpCode}
                onChange={(e) =>
                  setOtpCode(e.target.value.replace(/[^0-9]/g, ""))
                }
                placeholder="123456"
                className="ac-input font-mono text-lg tracking-[0.3em]"
              />
            </div>
          ) : null}

          {needsPassword ? (
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="auth-password"
                  className="block text-sm font-medium text-[#f4f6fa]"
                >
                  Kata sandi
                </label>
                {mode === "login" ? (
                  <button
                    type="button"
                    onClick={() => switchMode("reset")}
                    className="-mr-2 inline-flex min-h-[44px] items-center rounded-lg px-2 text-xs font-medium text-[#38bdf8] hover:underline"
                  >
                    Lupa kata sandi?
                  </button>
                ) : null}
              </div>

              {mode === "register" ? (
                <p
                  id="auth-password-hint"
                  className="mt-1 text-xs text-[#8e97ab]"
                >
                  Minimal 8 karakter dengan kombinasi huruf dan angka.
                </p>
              ) : null}

              <div className="relative mt-2">
                <input
                  ref={passwordRef}
                  id="auth-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  minLength={8}
                  enterKeyHint="done"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setPasswordEdited(true);
                  }}
                  onBlur={() => {
                    if (passwordEdited) {
                      setPasswordTouched(true);
                    }
                  }}
                  onInvalid={() => setPasswordTouched(true)}
                  aria-invalid={passwordError ? "true" : "false"}
                  aria-describedby={passwordDescribedBy}
                  placeholder="Minimal 8 karakter"
                  className={`ac-input pr-12 ${
                    passwordError ? "user-invalid-fallback" : ""
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? "Sembunyikan kata sandi"
                      : "Tampilkan kata sandi"
                  }
                  aria-pressed={showPassword}
                  className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[#a8b0c2] hover:bg-[#191b24] hover:text-[#f4f6fa]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {passwordStrength && passwordStrength.level > 0 ? (
                <div className="mt-2 space-y-1">
                  <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
                    {[1, 2, 3].map((step) => (
                      <span
                        key={step}
                        className={`h-1.5 rounded-full transition-colors ${
                          passwordStrength.level >= step
                            ? passwordStrength.colorClass
                            : "bg-[#242836]"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-[#a8b0c2]">
                    Kekuatan sandi:{" "}
                    <strong className="text-[#f4f6fa]">
                      {passwordStrength.label}
                    </strong>
                  </p>
                </div>
              ) : null}

              {passwordError ? (
                <p
                  id="auth-password-error"
                  className="mt-1.5 flex items-center gap-1.5 text-xs text-[#fb7185]"
                >
                  <AlertCircle
                    className="h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{passwordError}</span>
                </p>
              ) : null}
            </div>
          ) : null}

          <GlassButton
            type="submit"
            variant="primary"
            fullWidth
            disabled={submitting || oauthLoading}
          >
            {mode === "otp" ? (
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : null}
            <span>
              {submitting
                ? mode === "register"
                  ? "Memeriksa email & mendaftar..."
                  : "Memproses..."
                : mode === "login"
                ? "Masuk ke AuraCast"
                : mode === "otp"
                ? otpSentTo && otpCode.trim().length >= 6
                  ? "Verifikasi Kode & Masuk"
                  : "Kirim Kode / Magic Link ke Email"
                : mode === "register"
                ? "Daftar & Verifikasi Email"
                : "Kirim Tautan Reset Sandi"}
            </span>
          </GlassButton>
        </form>

        {mode !== "reset" && googleAuthEnabled ? (
          <>
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#242836]" aria-hidden="true" />
              <span className="text-xs text-[#8e97ab]">atau</span>
              <div className="h-px flex-1 bg-[#242836]" aria-hidden="true" />
            </div>

            <GlassButton
              variant="secondary"
              fullWidth
              onClick={handleGoogleSignIn}
              disabled={submitting || oauthLoading}
            >
              <span>
                {oauthLoading
                  ? "Menghubungkan ke Google..."
                  : "Lanjutkan dengan Google"}
              </span>
            </GlassButton>
          </>
        ) : null}

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#242836] pt-4 text-xs text-[#8e97ab]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck
              className="h-3.5 w-3.5 shrink-0 text-[#34d399]"
              aria-hidden="true"
            />
            <span>Sesi terenkripsi &amp; verifikasi email aktif</span>
          </span>
          <Link
            href="/guide"
            className="shrink-0 font-medium text-[#38bdf8] hover:underline"
          >
            Bantuan
          </Link>
        </div>
      </div>
    </GlassCard>
  );
}

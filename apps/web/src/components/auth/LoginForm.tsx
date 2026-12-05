"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, Eye, EyeOff, KeyRound } from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";
import { GlassCard } from "@/components/glass/GlassCard";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type AuthMode = "login" | "register" | "reset";

interface LoginFormProps {
  supabaseConfigured: boolean;
  initialError?: string | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginForm({
  supabaseConfigured,
  initialError = null,
}: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [emailEdited, setEmailEdited] = useState(false);
  const [passwordEdited, setPasswordEdited] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(initialError);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const loginTabRef = useRef<HTMLButtonElement>(null);
  const registerTabRef = useRef<HTMLButtonElement>(null);

  const emailError =
    emailTouched && !EMAIL_PATTERN.test(email.trim())
      ? "Masukkan alamat email yang valid, misalnya nama@domain.com."
      : null;

  const passwordError =
    mode !== "reset" && passwordTouched && password.length < 8
      ? "Kata sandi minimal 8 karakter."
      : null;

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
    setEmailEdited(false);
    setPasswordEdited(false);
    setEmailTouched(false);
    setPasswordTouched(false);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      if (mode === "login") {
        switchMode("register");
        registerTabRef.current?.focus();
      } else {
        switchMode("login");
        loginTabRef.current?.focus();
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const trimmedEmail = email.trim();
    const isEmailValid = EMAIL_PATTERN.test(trimmedEmail);
    const isPasswordValid = mode === "reset" || password.length >= 8;

    setEmailTouched(true);
    if (mode !== "reset") {
      setPasswordTouched(true);
    }

    if (!isEmailValid) {
      emailRef.current?.focus();
      announce("Alamat email tidak valid.");
      return;
    }

    if (!isPasswordValid) {
      passwordRef.current?.focus();
      announce("Kata sandi minimal 8 karakter.");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      const msg =
        "Konfigurasi Supabase belum tersedia di apps/web/.env.local. Isi NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY terlebih dahulu.";
      setFormError(msg);
      announce(msg);
      return;
    }

    setSubmitting(true);

    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          const msg =
            error.message === "Invalid login credentials"
              ? "Email atau kata sandi salah. Periksa kembali lalu coba lagi."
              : error.message;
          setFormError(msg);
          announce(msg);
          return;
        }

        announce("Berhasil masuk. Mengarahkan ke dashboard TV.");
        router.push("/dashboard");
        router.refresh();
        return;
      }

      if (mode === "register") {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=/dashboard`,
          },
        });

        if (error) {
          setFormError(error.message);
          announce(error.message);
          return;
        }

        if (data.session) {
          announce("Akun berhasil dibuat. Mengarahkan ke dashboard TV.");
          router.push("/dashboard");
          router.refresh();
        } else {
          const msg =
            "Akun berhasil dibuat. Periksa kotak masuk email Anda untuk konfirmasi sebelum masuk.";
          setFormSuccess(msg);
          announce(msg);
        }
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
        },
      });

      if (error) {
        setFormError(error.message);
        announce(error.message);
        setOauthLoading(false);
      }
    } catch {
      const msg = "Gagal memulai autentikasi Google. Periksa koneksi jaringan Anda.";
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
    <GlassCard variant="solid" className="w-full p-6 sm:p-8">
      <div className="sr-live" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {!supabaseConfigured ? (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-xl border border-[#8a6116] bg-[#241b0b] p-4 text-sm text-[#fcd34d]"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Konfigurasi Supabase belum aktif</p>
            <p className="break-words text-xs leading-relaxed text-[#fde68a]">
              Salin <code className="break-all font-mono">apps/web/.env.example</code> ke{" "}
              <code className="break-all font-mono">apps/web/.env.local</code>, masukkan
              kredensial proyek Supabase Anda, lalu jalankan migrasi{" "}
              <code className="break-all font-mono">
                supabase/migrations/001_initial_schema.sql
              </code>
              .
            </p>
          </div>
        </div>
      ) : null}

      {mode !== "reset" ? (
        <div
          role="tablist"
          aria-label="Mode autentikasi akun"
          className="mb-6 grid grid-cols-2 gap-1.5 rounded-xl border border-[#242836] bg-[#0b0c11] p-1"
        >
          <button
            ref={loginTabRef}
            type="button"
            role="tab"
            id="tab-login"
            aria-selected={mode === "login"}
            aria-controls="panel-auth-form"
            tabIndex={mode === "login" ? 0 : -1}
            onClick={() => switchMode("login")}
            onKeyDown={handleTabKeyDown}
            className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold transition-colors ${
              mode === "login"
                ? "bg-[#191b24] text-[#f4f6fa] border border-[#636b80]"
                : "text-[#a8b0c2] hover:text-[#f4f6fa] border border-transparent"
            }`}
          >
            Masuk
          </button>

          <button
            ref={registerTabRef}
            type="button"
            role="tab"
            id="tab-register"
            aria-selected={mode === "register"}
            aria-controls="panel-auth-form"
            tabIndex={mode === "register" ? 0 : -1}
            onClick={() => switchMode("register")}
            onKeyDown={handleTabKeyDown}
            className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold transition-colors ${
              mode === "register"
                ? "bg-[#191b24] text-[#f4f6fa] border border-[#636b80]"
                : "text-[#a8b0c2] hover:text-[#f4f6fa] border border-transparent"
            }`}
          >
            Buat Akun
          </button>
        </div>
      ) : (
        <div className="mb-6 flex items-center justify-between gap-3 border-b border-[#242836] pb-4">
          <div className="flex items-center gap-2 text-[#f4f6fa]">
            <KeyRound className="h-4 w-4 text-[#38bdf8]" aria-hidden="true" />
            <h2 className="text-base font-semibold">Reset Kata Sandi</h2>
          </div>
          <button
            type="button"
            onClick={() => switchMode("login")}
            className="min-h-[44px] rounded-lg px-2 text-sm font-medium text-[#38bdf8] hover:underline"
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
          <span>{formError}</span>
        </div>
      ) : null}

      {formSuccess ? (
        <div
          role="status"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#1d6f56] bg-[#0c211b] p-3.5 text-sm text-[#6ee7b7]"
        >
          <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formSuccess}</span>
        </div>
      ) : null}

      <div
        id="panel-auth-form"
        role={mode === "reset" ? undefined : "tabpanel"}
        aria-labelledby={
          mode === "login"
            ? "tab-login"
            : mode === "register"
            ? "tab-register"
            : undefined
        }
      >
        <form key={mode} onSubmit={handleSubmit} noValidate className="space-y-5">
          <div>
            <label
              htmlFor="auth-email"
              className="block text-sm font-medium text-[#f4f6fa]"
            >
              Alamat email
            </label>
            <p id="auth-email-hint" className="mt-1 text-xs text-[#8e97ab]">
              Format: nama@domain.com
            </p>
            <input
              ref={emailRef}
              id="auth-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              enterKeyHint={mode === "reset" ? "done" : "next"}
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
              placeholder="email@example.com"
              className={`ac-input mt-2 ${
                emailError ? "user-invalid-fallback" : ""
              }`}
            />
            {emailError ? (
              <p
                id="auth-email-error"
                className="mt-1.5 flex items-center gap-1.5 text-xs text-[#fb7185]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{emailError}</span>
              </p>
            ) : null}
          </div>

          {mode !== "reset" ? (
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
                    className="inline-flex min-h-[44px] items-center rounded-lg px-2 -mr-2 text-xs font-medium text-[#38bdf8] hover:underline"
                  >
                    Lupa kata sandi?
                  </button>
                ) : null}
              </div>

              {mode === "register" ? (
                <p id="auth-password-hint" className="mt-1 text-xs text-[#8e97ab]">
                  Minimal 8 karakter. Anda dapat menempelkan kata sandi dari
                  pengelola sandi.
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

              {passwordError ? (
                <p
                  id="auth-password-error"
                  className="mt-1.5 flex items-center gap-1.5 text-xs text-[#fb7185]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
            {submitting
              ? "Memproses..."
              : mode === "login"
              ? "Masuk ke AuraCast"
              : mode === "register"
              ? "Buat Akun AuraCast"
              : "Kirim Tautan Reset Sandi"}
          </GlassButton>
        </form>

        {mode !== "reset" ? (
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
      </div>
    </GlassCard>
  );
}

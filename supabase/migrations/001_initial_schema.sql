-- AuraCast Initial Database Schema & Row Level Security
-- Migration: 001_initial_schema.sql
-- Target: Supabase PostgreSQL

-- 1. Tabel Perangkat TV
CREATE TABLE IF NOT EXISTS public.tv_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Google TV' CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
    device_model TEXT,
    device_secret_hash TEXT NOT NULL, -- SHA-256 hash untuk autentikasi TV Agent
    auto_skip_enabled BOOLEAN NOT NULL DEFAULT true,
    preferred_resolution TEXT NOT NULL DEFAULT '480p' CHECK (preferred_resolution IN ('480p', '720p')),
    is_screen_permission_granted BOOLEAN NOT NULL DEFAULT false,
    last_seen_at TIMESTAMPTZ DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Tabel Sesi Pairing Sementara (TTL 5 Menit)
-- Diakses eksklusif melalui server-side API route dengan SUPABASE_SERVICE_ROLE_KEY.
CREATE TABLE IF NOT EXISTS public.pairing_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pairing_code VARCHAR(8) UNIQUE NOT NULL,
    device_model TEXT,
    poll_token_hash TEXT NOT NULL, -- SHA-256 hash dari token polling milik TV Agent pembuat sesi
    claimed_by_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    paired_device_id UUID REFERENCES public.tv_devices(id) ON DELETE CASCADE,
    handoff_secret_ciphertext TEXT, -- AES-256-GCM ciphertext untuk penyerahan 1x device_secret_token ke TV
    delivered_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CLAIMED', 'EXPIRED')),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '5 minutes'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Tabel Preset Tontonan (Quick-Launch Shortcuts)
CREATE TABLE IF NOT EXISTS public.quick_shortcuts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id UUID NOT NULL REFERENCES public.tv_devices(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 80),
    target_url TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'youtube' CHECK (category IN ('youtube', 'playlist', 'app')),
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indeks untuk query dashboard, preset, dan validasi pairing
CREATE INDEX IF NOT EXISTS idx_tv_devices_owner_id ON public.tv_devices (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pairing_sessions_code_status ON public.pairing_sessions (pairing_code, status);
CREATE INDEX IF NOT EXISTS idx_pairing_sessions_expires_at ON public.pairing_sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_quick_shortcuts_device_sort ON public.quick_shortcuts (device_id, sort_order ASC);
CREATE INDEX IF NOT EXISTS idx_quick_shortcuts_owner_id ON public.quick_shortcuts (owner_id);

-- Aktifkan Row Level Security (RLS) di semua tabel
ALTER TABLE public.tv_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quick_shortcuts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pairing_sessions ENABLE ROW LEVEL SECURITY;

-- Cabut seluruh akses langsung anon/authenticated pada pairing_sessions (wajib via server/service_role)
REVOKE ALL ON TABLE public.pairing_sessions FROM anon, authenticated;

-- Policy: Pengguna hanya bisa mengelola TV miliknya sendiri
DROP POLICY IF EXISTS "Users manage own devices" ON public.tv_devices;
CREATE POLICY "Users manage own devices"
ON public.tv_devices FOR ALL
TO authenticated
USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

-- Policy: Pengguna hanya bisa mengelola shortcut miliknya sendiri pada perangkat miliknya
DROP POLICY IF EXISTS "Users manage own shortcuts" ON public.quick_shortcuts;
CREATE POLICY "Users manage own shortcuts"
ON public.quick_shortcuts FOR ALL
TO authenticated
USING (auth.uid() = owner_id)
WITH CHECK (
    auth.uid() = owner_id
    AND EXISTS (
        SELECT 1
        FROM public.tv_devices d
        WHERE d.id = device_id AND d.owner_id = auth.uid()
    )
);

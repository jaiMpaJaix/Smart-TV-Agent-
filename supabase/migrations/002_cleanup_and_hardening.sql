-- AuraCast Anti-Bot & Database Hygiene Migration
-- Migration: 002_cleanup_and_hardening.sql
-- Purpose: Prevent database bloat from expired pairing sessions and abandoned unconfirmed signups.

-- 1. Bersihkan sesi pairing yang sudah kedaluwarsa lebih dari 1 jam
CREATE OR REPLACE FUNCTION public.cleanup_expired_pairing_sessions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM public.pairing_sessions
    WHERE expires_at < (now() - interval '1 hour')
      AND status IN ('PENDING', 'EXPIRED');

    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$;

-- 2. Bersihkan akun yang tidak memverifikasi email dalam N jam (default 24 jam)
-- Mencegah penumpukan akun bot/fiktif di auth.users.
CREATE OR REPLACE FUNCTION public.cleanup_unconfirmed_users(older_than_hours INT DEFAULT 24)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = auth, public
AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM auth.users
    WHERE email_confirmed_at IS NULL
      AND created_at < (now() - make_interval(hours => GREATEST(older_than_hours, 1)));

    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$;

-- Cabut izin eksekusi publik (hanya bisa dipanggil oleh postgres/service_role/pg_cron)
REVOKE ALL ON FUNCTION public.cleanup_expired_pairing_sessions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_unconfirmed_users(INT) FROM PUBLIC, anon, authenticated;

-- Opsional: jika ekstensi pg_cron aktif di Supabase (Database > Extensions > pg_cron),
-- buka komentar di bawah ini untuk menjadwalkan pembersihan otomatis setiap hari pukul 03:00 UTC:
--
-- SELECT cron.schedule(
--     'auracast-cleanup-expired-pairings',
--     '0 * * * *',
--     $$SELECT public.cleanup_expired_pairing_sessions();$$
-- );
--
-- SELECT cron.schedule(
--     'auracast-cleanup-unconfirmed-users',
--     '0 3 * * *',
--     $$SELECT public.cleanup_unconfirmed_users(24);$$
-- );

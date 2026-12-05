# AuraCast

Platform remote control dan live screen mirroring jarak jauh lintas jaringan untuk perangkat Google TV dan Android TV.

## Struktur Monorepo

- `apps/web`: Web Controller (Next.js 16 App Router, TypeScript strict, Tailwind CSS v4, WebRTC, Supabase SSR + Realtime, PWA)
- `apps/tv-agent`: Android TV / Google TV Agent (Kotlin, Jetpack Compose, `supabase-kt` Realtime, GetStream WebRTC Android, `MediaProjection`, `AccessibilityService` Auto-Skip Ad Engine)
- `supabase/migrations/001_initial_schema.sql`: Skema PostgreSQL (`tv_devices`, `pairing_sessions`, `quick_shortcuts`) + kebijakan Row Level Security (RLS)
- `.github/workflows/build-tv-agent.yml`: Pipeline GitHub Actions untuk mem-build dan merilis `auracast-tv-agent.apk`

## Cara Publish ke Produksi

### 1. Database & Auth (Supabase)
1. Jalankan `supabase/migrations/001_initial_schema.sql` di SQL Editor proyek Supabase Anda.
2. Di **Authentication > URL Configuration**, tambahkan URL produksi Vercel (`https://domain-anda.vercel.app/auth/callback`) ke **Redirect URLs**.

### 2. Web Controller (Vercel)
1. Import repository ini ke Vercel dan atur **Root Directory** ke `apps/web`.
2. Isi Environment Variables berikut:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `TURN_API_URL` (Cloudflare Calls / Metered.ca untuk menembus CGNAT jaringan seluler)
   - `TURN_API_TOKEN`

### 3. Android TV Agent APK (GitHub Releases & Sideload Google TV)
1. Di GitHub repository, tambahkan 3 **Actions Secrets** (hanya nilai publik, jangan pernah memasukkan `SUPABASE_SERVICE_ROLE_KEY`):
   - `AURACAST_WEB_URL` (`https://domain-anda.vercel.app`)
   - `AURACAST_SUPABASE_URL` (`https://PROJECT_REF.supabase.co`)
   - `AURACAST_SUPABASE_ANON_KEY` (`sb_publishable_...`)
2. Push tag versi baru (misalnya `git tag v1.0.0 && git push origin v1.0.0`) atau jalankan workflow **Build AuraCast TV Agent APK** secara manual.
3. Unduh `auracast-tv-agent.apk` di Google TV menggunakan aplikasi **Downloader by AFTVnews**, aktifkan izin **Aksesibilitas** dan **Rekam Layar**, lalu pindai QR Code atau masukkan kode pairing 6 karakter dari dashboard web.

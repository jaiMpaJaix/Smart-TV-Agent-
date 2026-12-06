# AuraCast

Platform remote control dan live screen mirroring jarak jauh lintas jaringan untuk perangkat Google TV dan Android TV.

## Struktur Monorepo

- `apps/web`: Web Controller & PWA (Next.js 16 App Router, TypeScript strict, Tailwind CSS v4, WebRTC, Supabase SSR + Realtime, Service Worker + Share Target)
- `apps/tv-agent`: Aplikasi Google TV / Android TV (`auracast-tv-agent.apk`, Kotlin, Jetpack Compose, `supabase-kt` Realtime, GetStream WebRTC Android, `MediaProjection`, `AccessibilityService` Auto-Skip Ad Engine)
- `apps/mobile-controller`: Aplikasi Pengendali HP Android (`auracast-remote.apk`, Kotlin, layar penuh Obsidian, Share langsung dari aplikasi YouTube ke TV, fullscreen WebRTC video lanskap)
- `supabase/migrations/`: Skema PostgreSQL (`tv_devices`, `pairing_sessions`, `quick_shortcuts`), RLS, serta fungsi pembersihan otomatis akun tak terverifikasi
- `.github/workflows/build-tv-agent.yml`: Pipeline GitHub Actions untuk mengompilasi dan merilis `auracast-tv-agent.apk` dan `auracast-remote.apk` secara bersamaan

## Tautan Unduh APK Terbaru

- **Untuk Google TV / Android TV:** `https://github.com/jaiMpaJaix/Smart-TV-Agent-/releases/latest/download/auracast-tv-agent.apk`
- **Untuk HP Android (Pengendali):** `https://github.com/jaiMpaJaix/Smart-TV-Agent-/releases/latest/download/auracast-remote.apk`
- **Untuk iPhone / iPad / Laptop:** Buka web produksi lalu pasang sebagai PWA (*Tambahkan ke Layar Utama* / *Install App*).

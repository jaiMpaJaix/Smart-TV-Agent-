# PRD: AuraCast — Cross-Network Google TV Remote & Media Controller

- **Versi:** 1.0 (MVP to Public Release)
- **Target:** AI Coding Agent (Antigravity) & Software Engineer
- **Arsitektur:** Full-Stack Monorepo (`apps/web` + `apps/tv-agent` + `supabase`)

---

## 1. Ringkasan Eksekutif & Visi Produk

**AuraCast** adalah platform *remote control* dan *screen mirroring* jarak jauh lintas jaringan (publik/multi-tenant) khusus perangkat **Google TV / Android TV**.

### Masalah yang Diselesaikan
Aplikasi remote bawaan (Google TV / Google Home) hanya bekerja dalam satu jaringan Wi-Fi lokal. Anggota keluarga di rumah yang kurang paham teknologi (seperti lansia) sering kesulitan memilih tontonan, mencari video, atau melewati iklan saat pemilik rumah sedang berada di luar jaringan rumah.

### Solusi Utama
1. **Akses Lintas Jaringan via Web:** Kontrol TV dari mana saja lewat browser HP atau laptop tanpa perlu satu Wi-Fi dan tanpa instalasi aplikasi tambahan di sisi pengontrol.
2. **Kontrol Hibrida (Visual + Headless):** Mendukung *live screen mirroring* latensi rendah via WebRTC sekaligus kontrol berbasis perintah langsung (*Direct URL/Intent Launcher*) yang tetap berjalan meskipun izin tangkapan layar belum aktif.
3. **Otomatisasi Anti-Repot:** Fitur **Auto-Skip Iklan** lokal berbasis `AccessibilityService` di sisi TV dan **Quick-Launch Presets** (satu klik langsung memutar saluran/playlist favorit).

---

## 2. Arsitektur & Tech Stack

| Lapisan | Teknologi & Library | Peran Utama |
| :--- | :--- | :--- |
| **Web Controller (Frontend)** | **Next.js 16 (App Router)**, TypeScript (`strict: true`), Tailwind CSS, Lucide Icons, WebRTC Native API, PWA Manifest | Dashboard pengguna, pairing TV, live video player, D-pad virtual, dan peluncur tautan. |
| **Backend & Signaling** | **Supabase** (Auth, PostgreSQL + RLS, Realtime Broadcast & Presence) | Autentikasi multi-user, penyimpanan perangkat & preset, pertukaran SDP/ICE WebRTC, dan jalur perintah cadangan. |
| **NAT Traversal** | STUN (`stun.l.google.com:19302`) + TURN (**Cloudflare Calls / Metered.ca**) | Menembus CGNAT ISP dan jaringan seluler agar koneksi WebRTC tetap tersambung. |
| **TV Agent (Android TV)** | **Kotlin**, Jetpack Compose for TV, Android SDK (Min API 29 / Target API 34), `supabase-kt`, `webrtc-android` (Stream/GetStream), `MediaProjection`, `AccessibilityService` | Menangkap layar, menerima perintah, mengeksekusi Intent, dan menjalankan *Auto-Skip* lokal. |
| **Deployment** | **Vercel** (Web Controller) & **GitHub Releases** (APK TV Agent untuk sideload/Downloader) | Hosting web dengan latensi rendah dan distribusi APK publik tanpa hambatan kebijakan Play Store. |

---

## 3. Roadmap Implementasi

- **Fase 1:** Fondasi Backend, Auth & Pairing (`001_initial_schema.sql`, Next.js 16 Obsidian UI, Login, Dashboard TV, `/api/pairing/create|claim|status`)
- **Fase 2:** TV Agent Core — Headless Control, Intent Launcher & Auto-Skip
- **Fase 3:** WebRTC On-Demand Screen Mirroring & DataChannel
- **Fase 4:** Quick-Launch Presets, PWA & Polish

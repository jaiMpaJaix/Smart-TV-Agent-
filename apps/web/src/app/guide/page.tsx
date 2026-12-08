import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Download,
  Gamepad2,
  Link2,
  Settings2,
  ShieldCheck,
  Smartphone,
  Tv,
} from "lucide-react";
import { GlassCard } from "@/components/glass/GlassCard";
import { CopyCodeBlock } from "@/components/guide/CopyCodeBlock";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppInstallPanel } from "@/components/pwa/AppInstallPanel";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Panduan Lengkap AuraCast",
  description:
    "Panduan langkah demi langkah memasang aplikasi di Google TV, menyambungkan pairing 6 digit, mengaktifkan izin, dan mengontrol TV dari HP lintas jaringan.",
};

const SHORT_TV_APK_URL = "https://auracast-six.vercel.app/tv";
const GITHUB_RELEASES_URL =
  "https://github.com/jaiMpaJaix/Smart-TV-Agent-/releases/latest/download/auracast-tv-agent.apk";
const ADB_COMMAND =
  "adb shell appops set com.auracast.tvagent PROJECT_MEDIA allow";

const GUIDE_SECTIONS = [
  { href: "#cara-kerja", label: "Cara Kerja" },
  { href: "#pasang-tv", label: "1. Pasang di TV" },
  { href: "#sambungkan-tv", label: "2. Sambungkan TV" },
  { href: "#izin-tv", label: "3. Izin di TV" },
  { href: "#cara-pakai", label: "4. Pakai Remote" },
  { href: "#pasang-hp", label: "5. Pasang di HP" },
  { href: "#kendala", label: "Atasi Kendala" },
  { href: "#pengelola", label: "Setelan Pengelola" },
] as const;

export default async function GuidePage() {
  const publicEnv = getPublicSupabaseEnv();
  let userEmail: string | null = null;

  if (publicEnv) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.email_confirmed_at) {
        userEmail = user.email ?? null;
      }
    }
  }

  const supabaseCallbackUrl = publicEnv
    ? `${publicEnv.url}/auth/v1/callback`
    : "https://PROJECT_REF.supabase.co/auth/v1/callback";

  return (
    <div className="min-h-dvh bg-[#07070a] text-[#f4f6fa]">
      {userEmail ? (
        <AppHeader userEmail={userEmail} activePath="guide" />
      ) : (
        <header className="sticky top-0 z-30 border-b border-[#242836] bg-[#0b0c11]/88 backdrop-blur-md">
          <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center text-lg font-bold tracking-tight text-[#f4f6fa] hover:text-[#38bdf8]"
            >
              AuraCast
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-[#38bdf8] bg-[#38bdf8] px-4 text-sm font-semibold text-[#04131c] hover:bg-[#5ccbff]"
            >
              Masuk ke Aplikasi
            </Link>
          </div>
        </header>
      )}

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-4xl space-y-8 px-4 py-8 sm:px-6 sm:py-10"
      >
        {/* Header */}
        <section className="space-y-4 border-b border-[#242836] pb-6">
          <Link
            href={userEmail ? "/dashboard" : "/login"}
            className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-[#a8b0c2] hover:text-[#38bdf8]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{userEmail ? "Kembali ke Daftar TV" : "Kembali ke Login"}</span>
          </Link>

          <div className="flex items-center gap-2 text-xs font-semibold text-[#38bdf8]">
            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Pusat Informasi &amp; Panduan Penggunaan</span>
          </div>

          <h1 className="text-[clamp(1.5rem,3vw,2.25rem)] font-bold leading-tight tracking-tight text-[#f4f6fa]">
            Cara Menggunakan &amp; Menyambungkan Google TV ke AuraCast
          </h1>

          <p className="text-sm leading-relaxed text-[#a8b0c2] sm:text-base">
            Halaman ini menjelaskan seluruh langkah dari nol hingga Anda dapat
            mengontrol Google TV di rumah dari HP atau laptop, meskipun berada
            di luar rumah pada jaringan internet berbeda.
          </p>

          {/* In-page jump links */}
          <nav
            aria-label="Daftar isi panduan"
            className="flex flex-wrap gap-2 pt-2"
          >
            {GUIDE_SECTIONS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[#242836] bg-[#111218] px-3.5 text-xs font-medium text-[#f4f6fa] transition-colors hover:border-[#636b80] hover:bg-[#191b24]"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </section>

        {/* Overview: Cara Kerja */}
        <section id="cara-kerja" className="scroll-mt-24">
          <GlassCard variant="solid" className="space-y-4 p-6">
            <div className="flex items-center gap-2.5">
              <Tv className="h-5 w-5 shrink-0 text-[#38bdf8]" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-[#f4f6fa]">
                Cara Kerja AuraCast Lintas Jaringan
              </h2>
            </div>

            <p className="text-sm leading-relaxed text-[#a8b0c2]">
              Remote bawaan Google TV hanya bekerja saat HP dan TV berada di
              Wi-Fi yang sama. AuraCast menghubungkan dua sisi melalui internet
              secara aman:
            </p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <p className="text-sm font-semibold text-[#f4f6fa]">
                  1. Aplikasi AuraCast di Google TV
                </p>
                <p className="text-xs leading-relaxed text-[#a8b0c2]">
                  Dipasang sekali saja di TV rumah (Android TV / Google TV
                  minimal Android 10). Berjalan ringan di latar belakang untuk
                  menerima perintah remote, membuka YouTube, melewati iklan
                  otomatis, dan mengirim layar saat diminta.
                </p>
              </div>

              <div className="space-y-1.5 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <p className="text-sm font-semibold text-[#f4f6fa]">
                  2. Web Controller di HP atau Laptop
                </p>
                <p className="text-xs leading-relaxed text-[#a8b0c2]">
                  Cukup dibuka lewat browser HP/laptop dari jaringan Wi-Fi atau
                  data seluler 4G/5G mana pun tanpa perlu instalasi rumit. Anda
                  dapat mengontrol banyak TV sekaligus dalam satu akun.
                </p>
              </div>
            </div>
          </GlassCard>
        </section>

        {/* Step 1: Pasang APK di Google TV */}
        <section id="pasang-tv" className="scroll-mt-24">
          <GlassCard variant="solid" className="space-y-5 p-6">
            <div className="flex items-center gap-2.5">
              <Download
                className="h-5 w-5 shrink-0 text-[#38bdf8]"
                aria-hidden="true"
              />
              <h2 className="text-lg font-semibold text-[#f4f6fa]">
                Langkah 1: Pasang Aplikasi AuraCast di Google TV
              </h2>
            </div>

            <p className="text-sm leading-relaxed text-[#a8b0c2]">
              Siapkan remote fisik Google TV Anda untuk pemasangan pertama kali
              (memakan waktu sekitar 3 menit):
            </p>

            <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-[#a8b0c2]">
              <li>
                <strong className="text-[#f4f6fa]">
                  Pasang aplikasi Downloader di Google TV:
                </strong>{" "}
                Buka <strong className="text-[#f4f6fa]">Google Play Store</strong>{" "}
                di TV, cari dan instal{" "}
                <strong className="text-[#f4f6fa]">
                  Downloader by AFTVnews
                </strong>
                .
              </li>
              <li>
                <strong className="text-[#f4f6fa]">
                  Aktifkan izin pemasangan APK (Sumber tidak dikenal):
                </strong>{" "}
                Buka menu <strong className="text-[#f4f6fa]">Setelan (ikon gerigi)</strong>{" "}
                di Google TV, lalu masuk ke{" "}
                <strong className="text-[#f4f6fa]">
                  Sistem &gt; Tentang &gt; Build OS Android TV
                </strong>
                . Tekan tombol <strong className="text-[#f4f6fa]">OK</strong>{" "}
                sebanyak 7 kali berturut-turut sampai muncul tulisan{" "}
                <em>&quot;Anda sekarang adalah developer&quot;</em>.
              </li>
              <li>
                <strong className="text-[#f4f6fa]">
                  Izinkan Downloader menginstal aplikasi:
                </strong>{" "}
                Kembali ke{" "}
                <strong className="text-[#f4f6fa]">
                  Setelan &gt; Aplikasi &gt; Keamanan &amp; Pembatasan &gt;
                  Sumber tidak dikenal
                </strong>
                , lalu aktifkan sakelar untuk{" "}
                <strong className="text-[#f4f6fa]">Downloader</strong>.
              </li>
              <li>
                <strong className="text-[#f4f6fa]">
                  Unduh dan instal file APK AuraCast:
                </strong>{" "}
                Buka aplikasi <strong className="text-[#f4f6fa]">Downloader</strong>{" "}
                di Google TV, ketik URL rilis APK berikut pada kolom alamat,
                pilih <strong className="text-[#f4f6fa]">Go</strong>, tunggu
                unduhan selesai, lalu klik{" "}
                <strong className="text-[#f4f6fa]">Install</strong> dan{" "}
                <strong className="text-[#f4f6fa]">Open</strong>.
              </li>
            </ol>

            <CopyCodeBlock
              label="Tautan pendek untuk diketik di Downloader Google TV (mudah)"
              code={SHORT_TV_APK_URL}
            />

            <CopyCodeBlock
              label="Tautan langsung GitHub Releases (alternatif)"
              code={GITHUB_RELEASES_URL}
            />

            <p className="rounded-xl border border-[#242836] bg-[#0c0d12] p-3.5 text-xs leading-relaxed text-[#a8b0c2]">
              <strong className="text-[#f4f6fa]">
                Auto-Update Otomatis (Mulai v2.1.0):
              </strong>{" "}
              Pemasangan lewat Downloader hanya perlu dilakukan sekali. Setelah
              AuraCast v2.1.0 terpasang di TV maupun HP, setiap pembaruan baru
              otomatis memunculkan notifikasi{" "}
              <strong className="text-[#f4f6fa]">Update Sekarang</strong> di
              dalam aplikasi (dan bisa dipicu langsung dari HP ke TV dalam 1
              klik).
            </p>
          </GlassCard>
        </section>

        {/* Step 2: Daftar & Pairing */}
        <section id="sambungkan-tv" className="scroll-mt-24">
          <GlassCard variant="solid" className="space-y-5 p-6">
            <div className="flex items-center gap-2.5">
              <Link2
                className="h-5 w-5 shrink-0 text-[#38bdf8]"
                aria-hidden="true"
              />
              <h2 className="text-lg font-semibold text-[#f4f6fa]">
                Langkah 2: Daftar Akun Aktif &amp; Sambungkan TV (Pairing)
              </h2>
            </div>

            <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-[#a8b0c2]">
              <li>
                <strong className="text-[#f4f6fa]">
                  Buat akun dengan email pribadi aktif:
                </strong>{" "}
                Buka halaman{" "}
                <Link
                  href="/login"
                  className="font-medium text-[#38bdf8] hover:underline"
                >
                  Masuk / Buat Akun
                </Link>
                , pilih tab <strong className="text-[#f4f6fa]">Buat Akun</strong>,
                lalu masukkan alamat email aktif Anda (misalnya Gmail/Outlook)
                dan kata sandi minimal 8 karakter berisi huruf dan angka.
                <br />
                <span className="text-xs text-[#8e97ab]">
                  Catatan keamanan: email sementara/fiktif otomatis ditolak
                  untuk menjaga sistem bebas bot.
                </span>
              </li>
              <li>
                <strong className="text-[#f4f6fa]">
                  Klik tautan verifikasi di kotak masuk email Anda:
                </strong>{" "}
                Buka aplikasi email di HP Anda, cari email konfirmasi dari
                AuraCast (periksa juga folder <em>Spam</em> atau <em>Promosi</em>
                ), lalu klik tautan verifikasinya. Setelah terverifikasi, Anda
                otomatis masuk ke Dashboard.
              </li>
              <li>
                <strong className="text-[#f4f6fa]">
                  Lihat kode 6 karakter di layar Google TV:
                </strong>{" "}
                Saat aplikasi <strong className="text-[#f4f6fa]">AuraCast</strong>{" "}
                dibuka di TV, layar menampilkan kode 6 karakter (contoh:{" "}
                <code className="font-mono text-[#f4f6fa]">A7K-92M</code>) dan{" "}
                <strong className="text-[#f4f6fa]">QR Code</strong> yang berlaku
                selama 5 menit.
              </li>
              <li>
                <strong className="text-[#f4f6fa]">
                  Hubungkan dari HP (pilih salah satu cara):
                </strong>
                <ul className="mt-2 list-disc space-y-1.5 pl-5">
                  <li>
                    <strong className="text-[#f4f6fa]">Cara Cepat (QR Code):</strong>{" "}
                    Arahkan kamera HP ke QR Code di layar TV, lalu buka tautan
                    yang muncul. Dialog pairing terbuka otomatis dengan kode
                    sudah terisi.
                  </li>
                  <li>
                    <strong className="text-[#f4f6fa]">Cara Manual:</strong>{" "}
                    Buka Dashboard di HP, tekan{" "}
                    <strong className="text-[#f4f6fa]">Hubungkan TV Baru</strong>,
                    ketik kode 6 karakter di layar TV, beri nama ruangan (contoh:
                    <em> TV Ruang Tamu</em>), lalu tekan{" "}
                    <strong className="text-[#f4f6fa]">Hubungkan TV Ini</strong>.
                  </li>
                </ul>
              </li>
              <li>
                Dalam 2 sampai 3 detik, layar TV akan otomatis berpindah dari
                halaman kode pairing ke halaman status{" "}
                <strong className="text-[#34d399]">Terhubung</strong>, dan kartu
                TV langsung muncul di Dashboard Anda.
              </li>
            </ol>
          </GlassCard>
        </section>

        {/* Step 3: Aktivasi 2 Izin Penting di TV */}
        <section id="izin-tv" className="scroll-mt-24">
          <GlassCard variant="solid" className="space-y-5 p-6">
            <div className="flex items-center gap-2.5">
              <ShieldCheck
                className="h-5 w-5 shrink-0 text-[#34d399]"
                aria-hidden="true"
              />
              <h2 className="text-lg font-semibold text-[#f4f6fa]">
                Langkah 3: Aktifkan 3 Izin Penting di Layar Google TV
              </h2>
            </div>

            <p className="text-sm leading-relaxed text-[#a8b0c2]">
              Setelah pairing berhasil, layar AuraCast di TV menampilkan
              checklist 3 izin. Gunakan remote TV untuk mengaktifkannya:
            </p>

            <div className="space-y-4">
              <div className="space-y-2 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Izin A: Layanan Aksesibilitas (Wajib untuk Remote &amp; Auto-Skip)
                </h3>
                <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-[#a8b0c2]">
                  <li>
                    Di layar status AuraCast pada TV, tekan tombol{" "}
                    <strong className="text-[#f4f6fa]">
                      Aktifkan Aksesibilitas
                    </strong>
                    .
                  </li>
                  <li>
                    Pada halaman Setelan Aksesibilitas Google TV, gulir ke bawah
                    ke bagian <strong className="text-[#f4f6fa]">Layanan</strong>,
                    pilih{" "}
                    <strong className="text-[#f4f6fa]">
                      AuraCast Kontrol TV &amp; Auto-Skip
                    </strong>
                    .
                  </li>
                  <li>
                    Ubah status menjadi <strong className="text-[#f4f6fa]">Aktif</strong>{" "}
                    lalu pilih <strong className="text-[#f4f6fa]">OK / Izinkan</strong>.
                    Tanpa izin ini, tombol D-Pad, Back, Home, ketik teks, dan
                    Auto-Skip iklan tidak dapat bekerja.
                  </li>
                </ol>
              </div>

              <div className="space-y-2 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Izin B: Tampilkan di Atas Aplikasi Lain / Overlay (Wajib untuk Link &amp; Pencarian)
                </h3>
                <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-[#a8b0c2]">
                  <li>
                    Di layar status AuraCast pada TV, tekan tombol{" "}
                    <strong className="text-[#f4f6fa]">Aktifkan Overlay</strong>.
                  </li>
                  <li>
                    Izinkan <strong className="text-[#f4f6fa]">AuraCast</strong>{" "}
                    untuk <em>Tampilkan di atas aplikasi lain</em> (Display over
                    other apps).
                  </li>
                  <li>
                    Izin ini membebaskan AuraCast dari blokir latar belakang
                    Android TV 10-14 sehingga tautan YouTube, hasil pencarian
                    video, dan buka aplikasi dari HP selalu muncul instan di TV.
                  </li>
                </ol>
              </div>

              <div className="space-y-2 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Izin C: Rekam Layar / MediaProjection (Untuk Live Screen Mirroring)
                </h3>
                <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-[#a8b0c2]">
                  <li>
                    Kembali ke aplikasi AuraCast di TV, lalu tekan tombol{" "}
                    <strong className="text-[#f4f6fa]">
                      Izinkan Rekam Layar
                    </strong>
                    .
                  </li>
                  <li>
                    Saat dialog sistem Android muncul, pilih{" "}
                    <strong className="text-[#f4f6fa]">Mulai Sekarang</strong>.
                  </li>
                  <li>
                    Setelah selesai, Anda boleh menekan tombol{" "}
                    <strong className="text-[#f4f6fa]">Home</strong> di remote TV
                    untuk menonton seperti biasa. AuraCast tetap berjaga ringan
                    di latar belakang.
                  </li>
                </ol>
                <p className="pt-1 text-xs text-[#fcd34d]">
                  Catatan restart TV: OS Android TV mereset izin Rekam Layar
                  setiap TV dimatikan total. Namun saat TV menyala kembali,
                  AuraCast otomatis berjalan dalam{" "}
                  <strong>Mode Perintah Aktif</strong> sehingga peluncur
                  YouTube, Volume, Back/Home, dan Auto-Skip tetap berfungsi
                  penuh.
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-xs font-medium text-[#f4f6fa]">
                Opsional (tingkat lanjut): buat izin Rekam Layar permanen meski
                TV restart lewat ADB (cukup dijalankan sekali dari laptop di
                Wi-Fi yang sama):
              </p>
              <CopyCodeBlock label="Perintah ADB permanen" code={ADB_COMMAND} />
            </div>
          </GlassCard>
        </section>

        {/* Step 4: Cara Menggunakan Fitur Remote */}
        <section id="cara-pakai" className="scroll-mt-24">
          <GlassCard variant="solid" className="space-y-5 p-6">
            <div className="flex items-center gap-2.5">
              <Gamepad2
                className="h-5 w-5 shrink-0 text-[#38bdf8]"
                aria-hidden="true"
              />
              <h2 className="text-lg font-semibold text-[#f4f6fa]">
                Langkah 4: Cara Mengontrol TV dari HP atau Laptop
              </h2>
            </div>

            <p className="text-sm leading-relaxed text-[#a8b0c2]">
              Di Dashboard, klik{" "}
              <strong className="text-[#f4f6fa]">Kelola &amp; Remote</strong>{" "}
              pada kartu TV tujuan. Di AuraCast 4.0, layar Live View menempel
              langsung dengan panel kontrol yang terbagi dalam 4 tab utama:
            </p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Tab Remote &amp; Tap Layar Live View
                </h3>
                <p className="text-xs leading-relaxed text-[#a8b0c2]">
                  Navigasi D-Pad (Atas, Bawah, Kiri, Kanan, OK), tombol media
                  (Putar/Jeda, Maju, Mundur), Volume, pencarian video YouTube
                  instan, serta tap langsung pada video Live View untuk mengklik
                  posisi tertentu di TV.
                </p>
              </div>

              <div className="space-y-2 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Tab Pesan &amp; Screen Time (Baru 4.0)
                </h3>
                <p className="text-xs leading-relaxed text-[#a8b0c2]">
                  Kirim pesan notifikasi mengambang dari HP langsung ke pojok
                  layar TV (di atas YouTube/Netflix) dan atur jam tidur otomatis
                  TV (misal 21:00) lengkap dengan pengingat 2 menit sebelumnya.
                </p>
              </div>

              <div className="space-y-2 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Tab Putar &amp; Preset Favorit
                </h3>
                <p className="text-xs leading-relaxed text-[#a8b0c2]">
                  Tempel tautan video atau playlist YouTube lalu klik{" "}
                  <strong>Putar di TV</strong>, buka aplikasi TV cepat, atau
                  simpan <strong>Preset Favorit</strong> keluarga untuk 1 klik
                  putar.
                </p>
              </div>

              <div className="space-y-2 rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Tab Setelan, Auto-Mute &amp; Auto-Skip
                </h3>
                <p className="text-xs leading-relaxed text-[#a8b0c2]">
                  Nyalakan <strong>Auto-Mute Iklan</strong> agar suara TV
                  otomatis senyap selama iklan YouTube, aktifkan{" "}
                  <strong>Auto-Skip</strong>, pilih resolusi{" "}
                  <code className="font-mono text-[#f4f6fa]">480p</code> /{" "}
                  <code className="font-mono text-[#f4f6fa]">720p</code>, atau
                  kirim update OTA langsung ke TV.
                </p>
              </div>
            </div>
          </GlassCard>
        </section>

        {/* Step 5: Pasang Aplikasi Pengendali di HP / Laptop */}
        <section id="pasang-hp" className="scroll-mt-24">
          <GlassCard variant="solid" className="space-y-5 p-6">
            <div className="flex items-center gap-2.5">
              <Smartphone
                className="h-5 w-5 shrink-0 text-[#38bdf8]"
                aria-hidden="true"
              />
              <h2 className="text-lg font-semibold text-[#f4f6fa]">
                Langkah 5: Pasang Aplikasi Pengendali di HP &amp; Laptop
              </h2>
            </div>

            <p className="text-sm leading-relaxed text-[#a8b0c2]">
              Agar lebih praktis dan langsung bisa dibuka dari layar utama HP
              kapan saja, pasang aplikasi pengendali AuraCast sesuai perangkat
              Anda:
            </p>

            <AppInstallPanel />
          </GlassCard>
        </section>

        {/* Troubleshooting spesifik AuraCast */}
        <section id="kendala" className="scroll-mt-24">
          <GlassCard variant="solid" className="space-y-5 p-6">
            <div className="flex items-center gap-2.5">
              <AlertCircle
                className="h-5 w-5 shrink-0 text-[#fbbf24]"
                aria-hidden="true"
              />
              <h2 className="text-lg font-semibold text-[#f4f6fa]">
                Pemecahan Masalah Umum
              </h2>
            </div>

            <div className="space-y-3">
              <div className="rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Email verifikasi tidak masuk saat mendaftar
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#a8b0c2]">
                  Periksa folder Spam, Junk, atau Promosi pada email Anda.
                  Pastikan Anda memakai email aktif (domain sementara seperti
                  tempmail/mailinator otomatis ditolak). Jika belum masuk dalam
                  1 menit, klik tombol <strong>Kirim Ulang Tautan Verifikasi</strong>{" "}
                  di halaman Login.
                </p>
              </div>

              <div className="rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Status TV &quot;Mode Perintah Aktif&quot; tapi Live View belum tampil
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#a8b0c2]">
                  Artinya TV sudah online dan siap menerima perintah YouTube,
                  Volume, serta Auto-Skip, tetapi izin Rekam Layar belum
                  diberikan (atau tereset setelah TV restart). Buka aplikasi
                  AuraCast di TV lalu tekan <strong>Izinkan Rekam Layar</strong>,
                  atau gunakan perintah ADB permanen pada Langkah 3.
                </p>
              </div>

              <div className="rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Live View gagal menyambung saat HP memakai data seluler 4G/5G
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#a8b0c2]">
                  Jaringan seluler umumnya berada di balik CGNAT. Pengelola
                  server perlu mengisi kredensial{" "}
                  <code className="font-mono text-[#f4f6fa]">TURN_API_URL</code>{" "}
                  dan{" "}
                  <code className="font-mono text-[#f4f6fa]">
                    TURN_API_TOKEN
                  </code>{" "}
                  (Cloudflare Calls / Metered.ca) di Vercel agar video WebRTC
                  dapat melewati relay TURN dengan lancar.
                </p>
              </div>

              <div className="rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Layar TV tampil hitam pada Live View saat membuka Netflix atau Vidio
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#a8b0c2]">
                  Hal ini merupakan proteksi DRM (<code>FLAG_SECURE</code>)
                  bawaan sistem operasi Android TV untuk mencegah perekaman
                  konten berhak cipta. Tombol D-Pad, Back, Home, dan Volume
                  tetap bekerja normal.
                </p>
              </div>

              <div className="rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Muncul pesan &quot;Aplikasi tidak terinstal&quot; saat update APK di TV
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#a8b0c2]">
                  Jika sebelumnya Anda memakai versi lama{" "}
                  <code className="font-mono text-[#f4f6fa]">v1.x</code>, hapus
                  (Uninstall) aplikasi AuraCast lama di Google TV satu kali
                  sebelum menginstal{" "}
                  <code className="font-mono text-[#f4f6fa]">v2.0.0</code>.
                  Mulai dari v2.0.0, seluruh rilis menggunakan sertifikat tanda
                  tangan permanen sehingga update berikutnya bisa langsung
                  ditimpa tanpa uninstall.
                </p>
              </div>

              <div className="rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Tautan YouTube atau hasil pencarian dikirim dari HP tetapi TV tidak membuka video
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#a8b0c2]">
                  Android TV 10-14 memblokir pembukaan aplikasi dari latar
                  belakang jika izin{" "}
                  <strong>Tampilkan di atas aplikasi lain (Overlay)</strong>{" "}
                  belum aktif. Buka AuraCast di Google TV, tekan{" "}
                  <strong>Aktifkan Overlay</strong>, lalu izinkan AuraCast.
                </p>
              </div>

              <div className="rounded-xl border border-[#242836] bg-[#0c0d12] p-4">
                <h3 className="text-sm font-semibold text-[#f4f6fa]">
                  Tombol D-Pad, Back, atau Auto-Skip tidak merespons
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#a8b0c2]">
                  Buka AuraCast di Google TV dan pastikan checklist{" "}
                  <strong>Layanan Aksesibilitas</strong> berstatus{" "}
                  <strong>Aktif</strong>. Jika masih belum aktif, tekan tombol{" "}
                  <strong>Aktifkan Aksesibilitas</strong> lalu nyalakan sakelar{" "}
                  <em>AuraCast Kontrol TV &amp; Auto-Skip</em>. Di tab Remote
                  HP, Anda juga dapat menekan tombol{" "}
                  <strong>Cek Status TV</strong> untuk melihat diagnosa versi
                  Android dan izin TV secara langsung.
                </p>
              </div>
            </div>
          </GlassCard>
        </section>

        {/* Collapsible Admin / Self-Host Configuration */}
        <section id="pengelola" className="scroll-mt-24">
          <GlassCard variant="muted" className="p-5 sm:p-6">
            <details>
              <summary className="flex min-h-[44px] items-center justify-between gap-3 text-sm font-semibold text-[#f4f6fa]">
                <span className="flex items-center gap-2">
                  <Settings2
                    className="h-4 w-4 shrink-0 text-[#38bdf8]"
                    aria-hidden="true"
                  />
                  <span>
                    Panduan Pengelola Server (Google OAuth, Anti-Bot, Vercel &amp;
                    Build APK)
                  </span>
                </span>
                <span className="shrink-0 text-xs font-normal text-[#8e97ab]">
                  Buka detail
                </span>
              </summary>

              <div className="mt-5 space-y-5 border-t border-[#242836] pt-5 text-xs leading-relaxed text-[#a8b0c2]">
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-[#f4f6fa]">
                    A. Cara Mengaktifkan Login Google (Google OAuth)
                  </h3>
                  <p>
                    Tombol <strong>Lanjutkan dengan Google</strong> di halaman
                    login otomatis aktif begitu provider Google dinyalakan di
                    Supabase (tanpa perlu deploy ulang):
                  </p>
                  <ol className="list-decimal space-y-1.5 pl-5">
                    <li>
                      Buka{" "}
                      <strong className="text-[#f4f6fa]">
                        Google Cloud Console &gt; APIs &amp; Services &gt;
                        Credentials
                      </strong>
                      , lalu buat{" "}
                      <strong className="text-[#f4f6fa]">
                        OAuth 2.0 Client ID (Web application)
                      </strong>
                      .
                    </li>
                    <li>
                      Pada kolom{" "}
                      <strong className="text-[#f4f6fa]">
                        Authorized redirect URIs
                      </strong>
                      , tempel URL callback Supabase berikut:
                    </li>
                  </ol>
                  <CopyCodeBlock
                    label="Authorized Redirect URI untuk Google Cloud Console"
                    code={supabaseCallbackUrl}
                  />
                  <ol className="list-decimal space-y-1.5 pl-5" start={3}>
                    <li>
                      Salin <strong className="text-[#f4f6fa]">Client ID</strong>{" "}
                      dan{" "}
                      <strong className="text-[#f4f6fa]">Client Secret</strong>{" "}
                      dari Google Cloud Console.
                    </li>
                    <li>
                      Buka Supabase Dashboard &gt;{" "}
                      <strong className="text-[#f4f6fa]">
                        Authentication &gt; Sign In / Providers &gt; Google
                      </strong>
                      , aktifkan sakelar{" "}
                      <strong className="text-[#f4f6fa]">
                        Enable Sign in with Google
                      </strong>
                      , tempel Client ID dan Client Secret, lalu klik{" "}
                      <strong className="text-[#f4f6fa]">Save</strong>.
                    </li>
                  </ol>
                </div>

                <div className="space-y-2 border-t border-[#242836] pt-4">
                  <h3 className="text-sm font-semibold text-[#f4f6fa]">
                    B. Pencegahan Bot &amp; Pembersihan Database Otomatis
                  </h3>
                  <ul className="list-disc space-y-1.5 pl-5">
                    <li>
                      Pastikan opsi{" "}
                      <strong className="text-[#f4f6fa]">Confirm email</strong>{" "}
                      di Supabase{" "}
                      <em>Authentication &gt; Providers &gt; Email</em> selalu{" "}
                      <strong className="text-[#f4f6fa]">Aktif</strong>.
                    </li>
                    <li>
                      Endpoint{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        POST /api/auth/register
                      </code>{" "}
                      otomatis menolak email fiktif/disposable, memeriksa record
                      DNS MX aktif, menerapkan honeypot + waktu isi form, dan
                      membatasi percobaan per IP.
                    </li>
                    <li>
                      Jalankan{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        supabase/migrations/002_cleanup_and_hardening.sql
                      </code>{" "}
                      di SQL Editor Supabase agar akun yang tidak memverifikasi
                      email lebih dari 24 jam serta sesi pairing kedaluwarsa
                      dapat dibersihkan secara berkala.
                    </li>
                  </ul>
                </div>

                <div className="space-y-2 border-t border-[#242836] pt-4">
                  <h3 className="text-sm font-semibold text-[#f4f6fa]">
                    C. Environment Variables Vercel &amp; GitHub Secrets APK
                  </h3>
                  <ul className="list-disc space-y-1.5 pl-5">
                    <li>
                      <strong className="text-[#f4f6fa]">Vercel (Root: apps/web):</strong>{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        NEXT_PUBLIC_SUPABASE_URL
                      </code>
                      ,{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        NEXT_PUBLIC_SUPABASE_ANON_KEY
                      </code>
                      ,{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        SUPABASE_SERVICE_ROLE_KEY
                      </code>
                      , opsional{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        TURN_API_URL
                      </code>{" "}
                      dan{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        TURN_API_TOKEN
                      </code>
                      .
                    </li>
                    <li>
                      <strong className="text-[#f4f6fa]">
                        GitHub Actions Secrets (hanya nilai publik):
                      </strong>{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        AURACAST_WEB_URL
                      </code>
                      ,{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        AURACAST_SUPABASE_URL
                      </code>
                      ,{" "}
                      <code className="break-all font-mono text-[#f4f6fa]">
                        AURACAST_SUPABASE_ANON_KEY
                      </code>
                      .
                    </li>
                  </ul>
                </div>
              </div>
            </details>
          </GlassCard>
        </section>
      </main>
    </div>
  );
}

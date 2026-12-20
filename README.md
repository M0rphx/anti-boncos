# Anti-Boncos

Aplikasi pencatat pengeluaran, pemasukan tambahan, dan tabungan berbasis siklus gajian (custom payday cycle, misal tanggal 25–24) dengan input bahasa Indonesia natural. Bisa dipakai langsung **offline di browser (PWA)** tanpa server, atau dihubungkan ke **Supabase** untuk sinkronisasi lintas perangkat, pengingat harian (Web Push), dan scan struk Split Bill.

---

## Fitur Utama

### 1. Catat Cepat Bahasa Natural & Hitung Otomatis
- **Multi-transaksi dalam satu ketikan:** pisahkan dengan koma, baris baru, `;`, `dan`, `terus`, atau `+`.
- **Deteksi otomatis jenis transaksi:**
  - **Pengeluaran (`-Rp...` merah):** `kopi 28rb, parkir 5rb`, `makan siang 35rb`.
  - **Pemasukan tambahan (`+Rp...` hijau):** `freelance desain 500rb`, `bonus 300rb`, `hasil jualan 150rb`, `cashback 20rb` (langsung menambah *Sisa Uang* dan *Sisa Jatah Harian* tanpa mengubah gaji pokok/THP).
  - **Setoran Tabungan:** `nabung duit darurat 1jt dan beli hape 500rb` atau multi-kantong sekaligus.
- **Kalkulator mini langsung di input & field nominal:** dukung `*`, `x`, `/`, serta `+`/`-` di antara dua nominal (contoh: `makan 135rb/3`, `kopi 22rb*2`, `jajan 15rb+8rb`, `bensin 50rb-5rb`).
- **Kamus kategori otomatis** termasuk variasi *top up*:
  - E-money (`etoll`, `e-toll`, `flazz`, `e-money`, `brizzi`, `tapcash`, `jakcard`) masuk **Transportasi**.
  - E-wallet (`gopay`, `ovo`, `dana`, `shopeepay`, `linkaja`, `isaku`) masuk **Lainnya** tanpa status ragu.
- **Preview sebelum simpan** (`Cek dulu`): edit nama, nominal, kategori, jenis, atau tanggal sebelum masuk ke catatan.
- **Duplikat cepat:** tombol **Catat lagi hari ini** di modal edit transaksi.

### 2. Siklus Gajian & Brankas Tabungan
- **Sisa Jatah Harian & Batas Aman:** dihitung otomatis dari sisa dana periode dibagi sisa hari sampai gajian berikutnya (tidak ikut terdistorsi tagihan wajib).
- **Brankas Tabungan lintas periode:** kantong tabungan terpisah (default sweep ke *Duit Darurat*) dengan aksi **Setor**, **Pakai** (beli tujuan kantong), dan **Cairkan** (kembali ke budget periode aktif).
- **Target Kantong Tabungan:** atur target nominal per kantong lengkap dengan progress bar persentase, sisa kebutuhan, dan estimasi berapa periode lagi tercapai.
- **Tutup Periode:** rekap otomatis periode sebelumnya + undo tutup periode.

### 3. Tagihan Rutin / Pengeluaran Wajib
- Kelola daftar pengeluaran wajib bulanan (kos, WiFi, listrik, cicilan, dll) di tab **Riwayat**.
- Catat semua tagihan wajib aktif sekali klik saat awal periode gajian baru agar *Sisa Jatah Harian* akurat sejak hari pertama.

### 4. Grafik Visual, Laporan & Pencarian
- **Tab Rincian:** `CategoryDonutChart` (proporsi pengeluaran per kategori) dan `DailyTrendChart` (tren pengeluaran harian vs garis *Batas Aman Harian*, merah saat lewat batas).
- **Tab Riwayat:**
  - Filter **Laporan Tahunan** (12 bulan: Keluar vs Nabung) dan **Laporan Bulanan**.
  - `AssetTrendChart`: grafik garis pertumbuhan total saldo **Brankas Tabungan** dari waktu ke waktu.
- Semua grafik dibangun dengan **SVG murni** (tanpa library chart eksternal), responsif untuk HP & desktop, mengikuti tema terang/gelap, dan mendukung hover, tap, maupun keyboard.
- **Search & Filter transaksi:** cari berdasarkan nama item, filter jenis (*Semua*, *Pengeluaran*, *Nabung*, *Pemasukan*), dan filter kategori.

### 5. Split Bill Temporary (+ Opsional Scan Struk)
- Diakses dari tombol **Split Bill** di tab **Catat** (tidak disimpan ke `AppState` atau database Supabase; ada tombol **Hapus / Reset** untuk menghapus bersih data sementara).
- Mendukung 2 mode:
  - **Bagi Rata Cepat** (selisih pembulatan Rp1 ditangani otomatis agar total pas).
  - **Per Item** dengan alokasi **PPN, Service Charge, dan Diskon secara proporsional** ke subtotal masing-masing peserta.
- **Scan Struk (Foto) opsional:** foto dikompres di browser (maks lebar 1280px JPEG), dikirim ke Supabase Edge Function *provider-agnostic* (OpenAI-compatible API seperti OpenRouter / NVIDIA NIM), diparsing jadi daftar item, lalu fotonya langsung dibuang tanpa disimpan.
- 3 aksi cepat: **Salin untuk WA**, **Catat porsi gua** (masuk sebagai `expense`), dan **Hapus / Reset**.

### 6. Pengingat Harian (PWA Web Push & Kalender `.ics`)
- **Web Push Notification** (via custom Service Worker `src/sw.ts` + Supabase Edge Function `send-daily-reminders` + `pg_cron` tiap jam) — tetap masuk ke HP walaupun aplikasi sedang ditutup.
- **Fallback tanpa server:** tombol **Tes notifikasi** dan **Tambah pengingat ke Kalender (.ics)** (jadwal berulang harian).
- Banner pengingat ringan di tab **Catat** jika hari ini belum ada catatan.

### 7. Offline-First, Cloud Sync, Backup & Keamanan
- **Mode Lokal & Offline (PWA):** berjalan penuh di browser (`localStorage`), bisa di-install ke Home Screen Android & iOS.
- **Cloud Sync Opsional (Supabase):** login email/password dengan Row Level Security (RLS), deteksi konflik berbasis `revision` (*compare-and-swap*), serta tawaran unggah data lokal saat pertama login.
- **Export & Import:** **Export/Import Backup (`.json`)** dan **Export CSV** (UTF-8 BOM, escaping RFC 4180, dan proteksi formula injection untuk Excel).
- **Tema Terang & Gelap** serta **CSP ketat** (`_headers` di-generate otomatis saat build).

---

## Contoh Input

| Ketik | Hasil |
| --- | --- |
| `kopi 28rb, parkir 5rb` | 2 pengeluaran |
| `makan 135rb/3` | 1 pengeluaran Rp45.000 |
| `kopi 22rb*2` | 1 pengeluaran Rp44.000 |
| `jajan 15rb+8rb` | 1 pengeluaran Rp23.000 |
| `kopi 20rb + parkir 5rb` | 2 pengeluaran terpisah |
| `freelance desain 500rb` | 1 pemasukan tambahan (+Rp500.000) |
| `nabung beli hape dan duit darurat 500rb` | 2 setoran @ Rp500.000 |
| `nabung duit darurat 1jt dan beli hape 500rb` | setoran Rp1.000.000 + Rp500.000 |
| `nabung duit darurat dan beli hape total 1jt` | diminta memilih nominal per kantong |
| `top up etoll 100rb` | pengeluaran (Transportasi) |
| `top up gopay 200rb` | pengeluaran (Lainnya) |

---

## Cara Menjalankan (Semua OS)

**Prasyarat:** Node.js `>= 22` dan `npm` (atau package manager kompatibel).

```bash
git clone https://github.com/M0rphx/anti-boncos.git
cd anti-boncos
npm ci
npm run dev          # http://localhost:5173
```

Untuk build produksi (PWA + Service Worker offline):

```bash
npm run build
npm run preview      # http://localhost:4173
```

Menjalankan test & pengecekan layout:

```bash
npm test             # npx vitest run
npm run e2e:overflow # audit horizontal overflow mobile (butuh Playwright & preview server)
```

---

## Setup Opsional (Cloud Sync, Web Push, Scan Struk)

Tanpa file `.env.local`, Anti-Boncos otomatis berjalan dalam **mode lokal murni**.

### 1. Cloud Sync (Supabase Auth + Database)
1. Buat project baru di [Supabase](https://www.google.com/search?q=https%3A%2F%2Fsupabase.com%2F).
2. Jalankan `supabase/schema.sql` di **SQL Editor** (membuat tabel `public.user_states` lengkap dengan RLS dan trigger revision).
3. Salin `.env.example` menjadi `.env.local`, lalu isi dengan **Project URL** dan **anon/publishable key** (jangan pernah pakai `service_role`):
   ```env
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon-atau-publishable-key>
   ```
4. Atur **Site URL** dan **Redirect URLs** di Supabase Authentication ke alamat app kamu.

### 2. Pengingat Harian (Web Push)
Lihat panduan lengkap di [docs/push-setup.md](https://www.google.com/search?q=docs%2Fpush-setup.md) (generate VAPID key, jalankan `supabase/push_schema.sql`, set secret `VAPID_*` & `CRON_SECRET`, deploy `send-daily-reminders`, dan jadwalkan `pg_cron` tiap jam `'0 * * * *'`).

### 3. Scan Struk Split Bill (Vision API)
Lihat panduan lengkap di [docs/splitbill-setup.md](https://www.google.com/search?q=docs%2Fsplitbill-setup.md) (set secret `VISION_API_URL`, `VISION_API_KEY`, `VISION_MODEL`, lalu deploy `scan-receipt`). Mendukung endpoint OpenAI-compatible seperti OpenRouter (`openrouter/free`) atau provider Vision lain.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Zustand, Zod
- **PWA:** `vite-plugin-pwa` (Workbox `injectManifest`)
- **Backend Opsional:** Supabase (Auth, Postgres + RLS, Edge Functions Deno, `pg_cron` + `pg_net`)
- **Testing:** Vitest

---

## Dokumentasi Lainnya

- [docs/PRD.md](https://www.google.com/search?q=docs%2FPRD.md) — Product Requirements Document
- [docs/tech-stack.md](https://www.google.com/search?q=docs%2Ftech-stack.md) — Pilihan teknologi & arsitektur
- [docs/agent.md](https://www.google.com/search?q=docs%2Fagent.md) — Desain arsitektur agent rule-based
- [docs/push-setup.md](https://www.google.com/search?q=docs%2Fpush-setup.md) — Setup Web Push & cron pengingat harian
- [docs/splitbill-setup.md](https://www.google.com/search?q=docs%2Fsplitbill-setup.md) — Setup Scan Struk Edge Function

---

## Catatan Privasi & Lisensi

- Data cloud dilindungi Row Level Security (RLS), tetapi tidak dienkripsi end-to-end.
- Jangan pernah commit file `.env.local`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `VISION_API_KEY`, maupun `service_role` key ke repositori publik.
- Dibuat sebagai proyek pribadi & pembelajaran — silakan fork atau modifikasi sesuai kebutuhan.

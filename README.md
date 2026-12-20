# Anti-Boncos

Catat pengeluaran dan tabungan per periode gajian. PWA, jalan di browser, tanpa server dan tanpa API key.

## Jalankan di CachyOS (fish)

```fish
paru -S --needed nodejs npm unzip     # butuh Node >= 22
unzip anti-boncos.zip
cd anti-boncos
npm ci
npm run dev                           # http://localhost:5173
```

Pemakaian harian (build produksi, bisa di-install sebagai PWA dan jalan offline):

```fish
npm run build
npm run preview                       # http://localhost:4173
```

Test: `npx vitest run`

## Contoh input

| Ketik | Hasil |
|---|---|
| `kopi 28rb, parkir 5rb` | 2 pengeluaran |
| `nabung beli hape dan duit darurat 500rb` | 2 setoran @ Rp500.000 |
| `nabung duit darurat 1jt dan beli hape 500rb` | setoran Rp1.000.000 + Rp500.000 |
| `beli hape 3jt` | pengeluaran |
| `nabung duit darurat dan beli hape total 1jt` | kamu diminta memilih nominal per kantong |

Tagihan rutin: daftar di tab Riwayat, lalu "Catat tagihan rutin periode ini" (atau banner di tab Catat) memasukkan semua tagihan aktif sebagai pengeluaran biasa. Target kantong diatur dari Tabungan > Kelola.

Kata `sama` belum dianggap pemisah; pakai `dan`.

## Login & Cloud Sync (opsional, Supabase)

Tanpa konfigurasi, app jalan lokal murni (LocalStorage), tanpa login. Untuk mengaktifkan:

1. Buat project di supabase.com, lalu jalankan `supabase/schema.sql` di SQL Editor (tabel `user_states` + RLS + trigger revision).
2. Authentication > URL Configuration: isi Site URL dengan alamat app lu (mis. `http://localhost:5173`).
3. ```fish
   cp .env.example .env.local   # isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY (anon key, bukan service_role)
   npm run dev
   ```
   Env dibaca saat build, jadi ubah env = build ulang. CSP otomatis mengizinkan origin Supabase itu saja.

Cara kerjanya:
- LocalStorage tetap cache utama; tiap perubahan dikirim ke cloud setelah jeda singkat dengan compare-and-swap pada `revision`.
- Login pertama dengan cloud kosong dan data lokal ada: ditawari upload. Dua sisi sama-sama berubah: **tidak digabung otomatis**, lu pilih satu (cadangan lokal disimpan dulu).
- Data lokal milik akun lain di browser yang sama tidak pernah diunggah ke akun baru.
- Email confirmation Supabase aktif secara default: daftar, klik link di email, baru masuk.
- Sign out hanya menghapus sesi; data lokal tetap di browser.

## Pengingat Harian (opsional, Web Push)

Kartu "Pengingat harian" di tab Riwayat: toggle, jam (default 21:00, zona perangkat), **Tes notifikasi**, dan fallback **file .ics** (acara harian berulang di kalender). Web Push sungguhan butuh login Supabase + `VITE_VAPID_PUBLIC_KEY`; tanpa itu kartu menampilkan statusnya dan fallback tetap jalan. Setup lengkap (VAPID, secrets, Edge Function, cron per jam): `docs/push-setup.md`.

## Pemasukan tambahan (di luar THP)

Tulis `freelance desain 500rb`, `bonus 300rb`, `jualan kaos 150rb`, `cashback 20rb`, dst. (kata kunci dikenali di awal kalimat: freelance, pemasukan, bonus, komisi, thr, cuan, jualan, refund, cashback, uang masuk, dapet duit). Tercatat sebagai `income`: menambah dana periode (sisa uang dan jatah harian naik) tanpa mengubah THP, dan bukan pengeluaran/tabungan. `gajian` tetap lewat Edit THP. Data lama kompatibel (`schema_version: 1`); catatan: klien versi lama yang membaca data berisi `income` akan menolaknya, jadi update semua perangkat sebelum memakai fitur ini.

## Hitung otomatis, export CSV, tren tabungan

- **Ekspresi hitung** di nominal: `kopi 22rb*2`, `22rb x 3`, `makan 135rb/3`, `jajan 15rb+8rb`, `bensin 50rb-5rb`. `+` yang diikuti nama item tetap memisahkan transaksi (`kopi 20rb + parkir 5rb` = 2 item). Hasil dibulatkan (`Math.round`), harus positif dan di bawah batas nominal.
- **Export CSV** (Riwayat, kartu Cadangan data): kolom Tanggal, Periode, Jenis, Item, Kategori/Kantong, Nominal. UTF-8 dengan BOM; sel teks yang diawali `= + - @` diberi awalan `'` agar tidak dieksekusi sebagai rumus di Excel/Sheets.
- **Tren Brankas Tabungan** (Riwayat): total saldo semua kantong dari `savings_ledger`; per bulan bila titiknya banyak.
- **Catat lagi hari ini**: tombol di modal ubah transaksi, menyalin transaksi ke hari ini tanpa mengubah yang lama.

## Split Bill

Tombol **Split Bill** di halaman Catat: bagi rata atau per item (PPN/service/diskon proporsional), salin teks WhatsApp, catat porsi sendiri sebagai pengeluaran. Data sementara, tidak ikut sync. Scan foto struk opsional via Edge Function `scan-receipt`: lihat [docs/splitbill-setup.md](docs/splitbill-setup.md).

## Data

- Tersimpan di LocalStorage browser, **tidak terenkripsi** (di cloud: terlindungi RLS, tapi tidak dienkripsi end-to-end, operator Supabase secara teknis bisa membacanya), per origin dan per device. Port beda = data beda, jadi data `npm run dev` (5173) tidak muncul di `preview` (4173).
- Hapus data situs = data hilang. Export Backup JSON secara rutin.

## Akses dari HP

`npm run preview -- --host` membuka app ke semua orang di jaringan (jangan di Wi-Fi publik). Lewat HTTP IP LAN, service worker tidak aktif (tidak bisa install/offline), dan datanya terpisah dari laptop. Untuk dipakai beneran di HP, deploy `dist/` ke hosting HTTPS; header keamanan ada di `public/_headers` (format Netlify/Cloudflare Pages).

Dokumen desain: `docs/`. Audit overflow layar sempit: `npm run build && npx vite preview --port 4173`, lalu `W=360 npm run e2e:overflow` (butuh Playwright).

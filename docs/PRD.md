# PRD: Anti-Boncos (Personal Expense Tracker)

Versi 0.1 (Fase 1) · 4 Des 2026

## 1. Ringkasan

Web app mobile-first untuk mencatat uang keluar dengan bahasa santai, dihitung per **periode gajian**, dengan **Brankas Tabungan** yang akumulatif lintas periode.

**Target pengguna:** satu orang, pemakaian pribadi, HP dan laptop.

**Ukuran sukses MVP**
- Mencatat 3 item dalam waktu di bawah 10 detik (ketik, cek preview, simpan).
- Angka "Sisa Uang" selalu bisa direkonstruksi dari data mentah.
- Jalan penuh tanpa API key AI.

**Non-goal MVP:** multi-user, sinkron bank, scan struk, pencatatan investasi, sinkron antar-device.

## 2. Celah di Spec Awal dan Keputusannya

| # | Masalah | Keputusan |
|---|---|---|
| 1 | LocalStorage tidak sinkron antara HP dan laptop. Keduanya punya data sendiri-sendiri. | MVP: **satu device utama** + Export/Import JSON (replace, bukan merge). Sync masuk Next Phase. |
| 2 | Rumus Sisa Uang tidak punya tempat untuk rollover. Menambahkannya ke THP merusak saving rate dan riwayat. | Field terpisah `carry_in`. |
| 3 | "Tarik/Pakai Tabungan" ambigu. | Dua aksi: **Pakai** (uang langsung dibelanjakan, Sisa tidak berubah) dan **Cairkan ke Budget** (Sisa bertambah). |
| 4 | User baru biasanya sudah punya tabungan. | Entry `opening_balance`, tidak mengurangi Sisa. |
| 5 | Mulai pakai app di tengah periode, sebagian THP sudah habis. | Input opsional "uang yang tersisa sekarang"; selisihnya disimpan di `opening_adjustment`. |
| 6 | Sisa bisa minus, sweep minus tidak masuk akal. | Sweep nonaktif. Pilih: bawa defisit ke periode baru, atau tutup dari kantong tabungan. |
| 7 | Edit transaksi di periode tertutup membuat nilai sweep/rollover salah. | Periode tertutup **read-only**. "Batalkan Tutup Periode" hanya selama periode baru masih kosong. |
| 8 | Hapus/edit setoran yang uangnya sudah ditarik bisa membuat saldo kantong minus. | Operasi ditolak dengan pesan jelas. Saldo kantong tidak boleh < 0. |
| 9 | Bayar kos 1,5jt sekali membuat burn rate harian tampak gila. | Burn rate hanya menghitung belanja variabel (tanpa `Tagihan & Wajib`). |
| 10 | Timestamp UTC menggeser transaksi dini hari WIB ke hari sebelumnya. | Simpan `local_date` (`YYYY-MM-DD`, zona device) untuk penentuan periode. |
| 11 | Lupa menutup periode, lalu mencatat setelah cut-off. | Banner "Periode sudah lewat". Saat ditutup, transaksi bertanggal setelah `end_date` pindah ke periode baru. |
| 12 | LLM menghitung uang bisa halusinasi. | Semua angka dihitung kode. LLM hanya opsional untuk parsing sulit, kategori tak dikenal, dan merangkai saran. |
| 13 | `kemarin` di hari pertama periode jatuh ke periode yang sudah ditutup. | Preview menolak tanggal itu: ganti tanggal, atau catat di periode aktif secara eksplisit. |

## 3. Definisi dan Rumus

Semua nominal adalah **integer rupiah**.

```
carry_in    = rollover_in + opening_adjustment        // boleh negatif
sisa        = thp + carry_in
              - total_expense
              - total_deposit
              + total_withdraw_to_budget
available   = thp + carry_in + total_withdraw_to_budget

pct_spent   = total_expense / available
pct_saved   = total_deposit / available
saving_rate = total_deposit / thp                     // sweep tidak dihitung

days_total   = end_date - start_date + 1
days_elapsed = clamp(today - start_date + 1, 1, days_total)
days_left    = max(end_date - today + 1, 1)           // termasuk hari ini

variable_burn = expense_non_tagihan / days_elapsed
safe_daily    = floor(max(sisa, 0) / days_left)
projected_end = sisa - variable_burn * (days_left - 1)
```

Jatah hari ini (supaya tidak bergeser tiap kali mencatat):

```
today_quota = floor(max(sisa + spent_today_variable, 0) / days_left)
today_left  = today_quota - spent_today_variable      // boleh negatif = kebablasan
```

**Contoh** (hari ini 4 Des, periode 25 Nov – 24 Des): THP 6.000.000, tagihan 1.500.000, belanja variabel 600.000, setoran 1.500.000.

| Metrik | Nilai |
|---|---|
| sisa | 2.400.000 |
| days_total / elapsed / left | 30 / 10 / 21 |
| safe_daily | 114.285 |
| variable_burn | 60.000 |
| projected_end | 1.200.000 |
| saving_rate | 25% |

**Aturan periode**
- `cutoff_start_day` default 25. Periode berakhir sehari sebelum tanggal mulai berikutnya.
- Jika tanggal itu tidak ada di bulan tersebut (29–31), pakai hari terakhir bulan.
- Gaji cair lebih cepat atau telat: tanggal mulai periode baru bisa diubah; `end_date` periode lama = mulai baru − 1.
- Mengubah `cutoff_start_day` berlaku mulai periode berikutnya. `end_date` periode aktif bisa diedit manual.

## 4. User Flow

### 4.1 Onboarding
1. Set tanggal gajian (default 25).
2. Isi THP periode ini.
3. Opsional: "uang yang tersisa sekarang".
4. Kantong `Duit Darurat` dibuat otomatis; opsional isi saldo awal dan tambah kantong lain.

### 4.2 Catat cepat
1. Ketik: `bayar kos 1.5jt, nabung beli hape 500rb, bensin 50rb`.
2. Parser → Categorizer → **Preview card** per item.
3. Item ambigu ditandai kuning dan harus dibereskan. Kantong baru tampil sebagai "Buat kantong *Beli Hape*?" (atau pilih kantong mirip).
4. Tap **Simpan** → commit atomik → toast dengan tombol **Undo**.

### 4.3 Koreksi
- Tap item → ubah nominal, nama, tanggal, kategori/kantong, tipe, atau hapus.
- Ubah kategori → toggle "Ingat untuk nama ini" (default aktif) → simpan `CategoryRule`.
- Edit THP periode aktif dari header.

### 4.4 Brankas Tabungan
- Total semua kantong dan saldo per kantong.
- Tambah, ganti nama, arsipkan kantong (hanya jika saldo 0).
- **Setor** (mengurangi Sisa periode), **Pakai**, **Cairkan ke Budget**.
- `Pakai` bukan pengeluaran konsumsi periode ini, sehingga pembelian HP dari tabungan tidak dianggap boros.

### 4.5 Mulai Periode Selanjutnya (auto-sweep)

```mermaid
flowchart TD
  A[Tap Mulai Periode Selanjutnya] --> K[Input tanggal mulai + THP periode baru]
  K --> B[Preview periode lama dengan end_date baru, tanpa entry yang akan pindah]
  B --> C{Sisa}
  C -->|lebih dari 0| D{Pilih}
  D -->|Reset| E[Sweep ke Duit Darurat / kantong pilihan]
  D -->|Rollover| F[rollover_in periode baru = sisa]
  C -->|sama dengan 0| H[Tidak ada yang dipindah]
  C -->|minus| G{Pilih}
  G -->|Bawa defisit| I[rollover_in = sisa negatif]
  G -->|Tutup dari tabungan| J[Cairkan sebesar defisit ke periode lama]
  E --> L[Konfirmasi: satu commit atomik]
  F --> L
  H --> L
  I --> L
  J --> L
```

Urutan commit: (1) set `end_date` lama = mulai baru − 1, lalu pindahkan transaksi **dan entry ledger** bertanggal > `end_date` ke periode baru, (2) hitung ulang sisa, (3) tulis ledger sweep/penutup defisit, (4) simpan `closing_snapshot` dan set `closed`, (5) buat periode baru. Gagal di satu langkah = semua batal. Angka di preview harus sama persis dengan yang di-commit. "Tutup dari tabungan" hanya aktif bila saldo kantong cukup.

**Batalkan Tutup Periode** hanya boleh jika belum ada entry yang **dibuat setelah** `closed_at` (entry pindahan tidak dihitung). Pembatalan menghapus sweep/penutup defisit dan mengembalikan entry pindahan beserta `end_date` lama.

### 4.6 Riwayat
Daftar periode tertutup: THP, carry-in, konsumsi, setoran, sisa akhir, dan nasib sisa (sweep/rollover/defisit). Tap untuk detail transaksi (read-only).

## 5. Scope Fitur

**MVP**
- Periode gajian custom, edit THP
- Input natural + preview + undo
- Kategorisasi rule-based + belajar dari koreksi
- CRUD transaksi periode aktif
- Brankas: kantong, setor, pakai, cairkan, saldo awal
- Tutup periode (sweep/rollover/defisit), riwayat
- Rincian & Evaluasi (progress bar CSS), tips rule-based
- Export/Import JSON, PWA offline

**MVP opsional:** LLM via proxy (fallback parser, kategori, tips).

**Next Phase**
- Sinkron HP–laptop (backend + auth)
- Tagihan rutin dan "dana terkunci" yang belum dibayar (membuat `safe_daily` lebih akurat)
- Target nominal dan tenggat per kantong
- Transfer antar-kantong, pemasukan tambahan non-THP
- Slang nominal (`goceng`, `ceban`, `gocap`), input suara, scan struk
- Enkripsi data at-rest dengan passphrase, app lock

## 6. Skema Data

```ts
type ID = string;          // crypto.randomUUID()
type LocalDate = string;   // "YYYY-MM-DD"
type ISODateTime = string;

type Category =
  | "makanan_pokok" | "jajan_kopi" | "transportasi"
  | "tagihan_wajib" | "belanja_lifestyle" | "lainnya";

interface Period {
  id: ID;
  start_date: LocalDate;
  end_date: LocalDate;
  thp: number;
  rollover_in: number;
  opening_adjustment: number;
  status: "active" | "closed";
  closed_at?: ISODateTime;
  previous_end_date?: LocalDate;   // untuk Batalkan Tutup Periode
  closing_snapshot?: {
    total_expense: number;
    total_deposit: number;
    total_withdraw_to_budget: number;
    ending_remaining: number;
    disposition: "sweep" | "rollover" | "deficit_carried" | "deficit_covered" | "none";
    sweep_bucket_id?: ID;
  };
}

interface Transaction {
  id: ID;
  period_id: ID;
  type: "expense" | "saving_deposit";
  item_name: string;
  amount: number;              // integer > 0
  category?: Category;         // hanya expense
  bucket_id?: ID;              // hanya saving_deposit
  local_date: LocalDate;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  raw_input: string;
  source: "rule" | "llm" | "user";
}

interface SavingsBucket {
  id: ID;
  name: string;
  normalized_name: string;     // unik
  is_default_sweep: boolean;
  archived: boolean;
  created_at: ISODateTime;
}

interface SavingsLedger {
  id: ID;
  bucket_id: ID;
  period_id: ID;
  type: "opening_balance" | "deposit" | "sweep" | "withdraw_spend" | "withdraw_to_budget";
  amount: number;              // positif; tanda ditentukan type
  transaction_id?: ID;         // wajib untuk deposit
  note?: string;               // mis. "Sweep Sisa Periode"
  local_date: LocalDate;
  created_at: ISODateTime;
}

interface CategoryRule {
  id: ID;
  keyword: string;             // nama item ternormalisasi
  match: "exact" | "contains";
  target_type: "expense" | "saving_deposit";
  category?: Category;
  bucket_id?: ID;
  hits: number;
  updated_at: ISODateTime;
}

interface AppState {
  schema_version: 1;
  revision: number;            // deteksi konflik multi-tab
  settings: { cutoff_start_day: number; llm_enabled: boolean };
  periods: Period[];
  transactions: Transaction[];
  savings_buckets: SavingsBucket[];
  savings_ledger: SavingsLedger[];
  category_rules: CategoryRule[];
}
```

**Invarian (wajib diuji)**
1. Tepat satu periode `active` setelah onboarding.
2. Saldo kantong = jumlah (`opening_balance` + `deposit` + `sweep`) − (`withdraw_*`). Tidak disimpan sebagai field.
3. Saldo kantong ≥ 0.
4. Setiap `saving_deposit` punya tepat satu ledger `deposit` dengan nominal sama.
5. Sisa periode aktif selalu dihitung, tidak disimpan.
6. Ledger `sweep` bukan `Transaction`, supaya riwayat tetap menampilkan sisa akhir.

## 7. UI/UX

Mobile-first (lebar acuan 360px). Navigasi bawah 4 tab; di desktop jadi sidebar. Target sentuh ≥ 44px.

**Tab Catat**
```
┌──────────────────────────────┐
│ 25 Nov – 24 Des      [THP ✎] │
│ Sisa  Rp2.400.000            │
│ Jatah hari ini  Rp115.857    │
│ Sisa jatah      Rp82.857     │
├──────────────────────────────┤
│ Hari ini                     │
│  Kopi kenangan   Jajan  28rb │
│  Parkir          Transp  5rb │
├──────────────────────────────┤
│ [Preview item + Simpan]      │
│ [ketik pengeluaran...   ] ➤  │
│ Catat Rincian Tabungan Riwayat│
└──────────────────────────────┘
```
Input menempel di bawah supaya terjangkau jempol.

**Tab Rincian & Evaluasi**
1. Sisa real-time, bar bertumpuk terpakai / ditabung / sisa.
2. Batas aman harian, burn rate, proyeksi akhir periode, hari tersisa.
3. Breakdown per kategori (progress bar) dan daftar semua transaksi.
4. Alokasi tabungan periode ini (warna positif, terpisah dari konsumsi).
5. Tips & Trik (3–5 poin).

**Tab Tabungan:** total besar di atas, kartu per kantong (Setor / Pakai / Cairkan), tombol `+ Kantong`.

**Tab Riwayat:** kartu per periode, tombol `Mulai Periode Selanjutnya`, Export/Import, pengaturan cut-off.

**Aksesibilitas:** status tidak hanya dibedakan warna, mendukung dark mode, angka pakai `tabular-nums`.

## 8. Acceptance Criteria Inti

- [ ] Tiga contoh input di spec terparse dengan nominal, tipe, dan kantong yang benar.
- [ ] Setoran mengurangi Sisa tetapi tidak muncul di total konsumsi.
- [ ] `Pakai` tidak mengubah Sisa; `Cairkan` menambah Sisa.
- [ ] Sweep menambah saldo kantong tepat sebesar sisa, dan periode baru mulai dari THP baru.
- [ ] Koreksi kategori diterapkan pada input serupa berikutnya.
- [ ] Reload dan mode offline tidak menghilangkan data.
- [ ] Export lalu Import menghasilkan state identik.
